const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isValidEmail, toMySQLDate } = require('../utils/validators');

async function generatePatientCode(conn) {
  const year = new Date().getFullYear();
  const prefix = `PAT-${year}-`;
  const [rows] = await conn.execute(
    'SELECT patient_code FROM patients WHERE patient_code LIKE ? ORDER BY id DESC LIMIT 1',
    [`${prefix}%`]
  );
  let seq = 1;
  if (rows.length) {
    const tail = Number(rows[0].patient_code.replace(prefix, ''));
    if (Number.isFinite(tail) && tail >= 1) seq = tail + 1;
  } else {
    const [[cnt]] = await conn.execute('SELECT COALESCE(MAX(id), 0) AS m FROM patients');
    seq = (cnt.m || 0) + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

router.get('/patients', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const bloodGroup = cleanStr(req.query.blood_group);
    const gender = cleanStr(req.query.gender);

    let sql = `
      SELECT p.*,
             COALESCE(p.full_name, u.full_name) AS full_name,
             COALESCE(p.phone, u.phone) AS phone,
             COALESCE(p.email, u.email) AS email
      FROM patients p
      LEFT JOIN users u ON u.id = p.user_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      sql += ' AND (p.patient_code LIKE ? OR COALESCE(p.full_name, u.full_name) LIKE ? OR COALESCE(p.phone, u.phone) LIKE ? OR COALESCE(p.email, u.email) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (bloodGroup) {
      sql += ' AND UPPER(p.blood_group) = UPPER(?)';
      params.push(bloodGroup);
    }
    if (gender) {
      sql += ' AND p.gender = ?';
      params.push(gender.toUpperCase());
    }

    sql += ' ORDER BY p.id DESC LIMIT 500';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load patients' });
  }
});

router.get('/patients/:id', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT p.*,
              COALESCE(p.full_name, u.full_name) AS full_name,
              COALESCE(p.phone, u.phone) AS phone,
              COALESCE(p.email, u.email) AS email
       FROM patients p
       LEFT JOIN users u ON u.id = p.user_id
       WHERE p.id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Patient not found' });

    const [appointments] = await pool.execute(
      `SELECT a.id, a.appointment_at, a.status, a.reason, du.full_name AS doctor_name, dep.name AS department_name
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       LEFT JOIN departments dep ON dep.id = COALESCE(a.department_id, d.department_id)
       WHERE a.patient_id = ?
       ORDER BY a.appointment_at DESC LIMIT 10`,
      [id]
    );
    const [prescriptions] = await pool.execute(
      `SELECT pr.id, pr.diagnosis, pr.prescribed_at, du.full_name AS doctor_name
       FROM prescriptions pr
       JOIN doctors d ON d.id = pr.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE pr.patient_id = ?
       ORDER BY pr.prescribed_at DESC LIMIT 10`,
      [id]
    );
    const [labOrders] = await pool.execute(
      `SELECT id, test_name, status, result_value, ordered_at, completed_at
       FROM lab_orders WHERE patient_id = ? ORDER BY ordered_at DESC LIMIT 10`,
      [id]
    );
    const [invoices] = await pool.execute(
      `SELECT id, invoice_number, total, paid_amount, status, created_at
       FROM invoices WHERE patient_id = ? ORDER BY created_at DESC LIMIT 10`,
      [id]
    );

    res.json({
      data: {
        ...rows[0],
        appointments,
        prescriptions,
        lab_orders: labOrders,
        invoices
      }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load patient profile' });
  }
});

router.post('/patients', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const full_name = cleanStr(req.body.full_name);
    const phone = cleanStr(req.body.phone);
    const email = cleanStr(req.body.email)?.toLowerCase();
    const date_of_birth = toMySQLDate(req.body.date_of_birth);
    const gender = cleanStr(req.body.gender)?.toUpperCase() || 'UNDISCLOSED';
    const blood_group = cleanStr(req.body.blood_group)?.toUpperCase();
    const address = cleanStr(req.body.address);
    const emergency_contact = cleanStr(req.body.emergency_contact);
    const allergies = cleanStr(req.body.allergies);
    const medical_history = cleanStr(req.body.medical_history);

    if (!full_name) return res.status(400).json({ message: 'Patient full name is required' });
    if (!phone) return res.status(400).json({ message: 'Phone number is required' });
    if (email && !isValidEmail(email)) return res.status(400).json({ message: 'Invalid email address' });
    if (!['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'].includes(gender)) {
      return res.status(400).json({ message: 'Invalid gender value' });
    }

    await conn.beginTransaction();
    let patient_code = cleanStr(req.body.patient_code);
    if (!patient_code) {
      patient_code = await generatePatientCode(conn);
    } else {
      const [dup] = await conn.execute('SELECT id FROM patients WHERE patient_code = ?', [patient_code]);
      if (dup.length) {
        await conn.rollback();
        return res.status(409).json({ message: 'Patient ID already exists' });
      }
    }

    const [result] = await conn.execute(
      `INSERT INTO patients (patient_code, full_name, phone, email, date_of_birth, gender, blood_group, address, emergency_contact, allergies, medical_history)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [patient_code, full_name, phone, email, date_of_birth, gender, blood_group, address, emergency_contact, allergies, medical_history]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'CREATE',
      resource: 'patients',
      resourceId: result.insertId,
      details: { patient_code, full_name }
    });
    await conn.commit();

    res.status(201).json({
      message: 'Patient registered successfully',
      id: result.insertId,
      patient_code
    });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not register patient' });
  } finally {
    conn.release();
  }
});

async function updatePatient(req, res) {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM patients WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Patient not found' });

    const cur = existing[0];
    const full_name = req.body.full_name !== undefined ? cleanStr(req.body.full_name) : cur.full_name;
    const phone = req.body.phone !== undefined ? cleanStr(req.body.phone) : cur.phone;
    const email = req.body.email !== undefined ? cleanStr(req.body.email)?.toLowerCase() : cur.email;
    const date_of_birth = req.body.date_of_birth !== undefined ? toMySQLDate(req.body.date_of_birth) : cur.date_of_birth;
    const gender = req.body.gender ? String(req.body.gender).toUpperCase() : cur.gender;
    const blood_group = req.body.blood_group !== undefined ? cleanStr(req.body.blood_group)?.toUpperCase() : cur.blood_group;
    const address = req.body.address !== undefined ? cleanStr(req.body.address) : cur.address;
    const emergency_contact = req.body.emergency_contact !== undefined ? cleanStr(req.body.emergency_contact) : cur.emergency_contact;
    const allergies = req.body.allergies !== undefined ? cleanStr(req.body.allergies) : cur.allergies;
    const medical_history = req.body.medical_history !== undefined ? cleanStr(req.body.medical_history) : cur.medical_history;
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : cur.is_active;

    if (email && !isValidEmail(email)) return res.status(400).json({ message: 'Invalid email address' });

    await pool.execute(
      `UPDATE patients
       SET full_name = ?, phone = ?, email = ?, date_of_birth = ?, gender = ?,
           blood_group = ?, address = ?, emergency_contact = ?, allergies = ?, medical_history = ?, is_active = ?
       WHERE id = ?`,
      [full_name, phone, email, date_of_birth, gender, blood_group, address, emergency_contact, allergies, medical_history, is_active, id]
    );

    if (cur.user_id && (full_name || phone || email)) {
      await pool.execute(
        'UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), email = COALESCE(?, email) WHERE id = ?',
        [full_name, phone, email, cur.user_id]
      );
    }

    await logAudit(req, { action: 'UPDATE', resource: 'patients', resourceId: id, details: { full_name } });
    res.json({ message: 'Patient updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update patient' });
  }
}

router.put('/patients/:id', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), updatePatient);
router.patch('/patients/:id', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), updatePatient);

router.delete('/patients/:id', allow('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM patients WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Patient not found' });

    const [[appts]] = await pool.execute('SELECT COUNT(*) AS c FROM appointments WHERE patient_id = ?', [id]);
    const [[rxs]] = await pool.execute('SELECT COUNT(*) AS c FROM prescriptions WHERE patient_id = ?', [id]);
    const [[labs]] = await pool.execute('SELECT COUNT(*) AS c FROM lab_orders WHERE patient_id = ?', [id]);
    const [[invs]] = await pool.execute('SELECT COUNT(*) AS c FROM invoices WHERE patient_id = ?', [id]);
    const [[disp]] = await pool.execute('SELECT COUNT(*) AS c FROM medicine_dispenses WHERE patient_id = ?', [id]);

    const totalRefs = appts.c + rxs.c + labs.c + invs.c + disp.c;
    if (totalRefs > 0) {
      return res.status(409).json({
        message: `Cannot delete patient ${existing[0].patient_code}: linked medical/billing records exist (${appts.c} appointments, ${rxs.c} prescriptions, ${labs.c} lab orders, ${invs.c} invoices).`
      });
    }

    await pool.execute('DELETE FROM patients WHERE id = ?', [id]);
    await logAudit(req, {
      action: 'DELETE',
      resource: 'patients',
      resourceId: id,
      details: { patient_code: existing[0].patient_code }
    });
    res.json({ message: 'Patient deleted successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete patient' });
  }
});

module.exports = router;

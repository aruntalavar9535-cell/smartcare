const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr } = require('../utils/validators');

router.get('/prescriptions', allow('ADMIN', 'DOCTOR', 'PHARMACIST', 'NURSE'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const patientId = cleanStr(req.query.patient_id);
    const doctorId = cleanStr(req.query.doctor_id);

    let sql = `
      SELECT pr.*,
             p.patient_code,
             COALESCE(p.full_name, pu.full_name) AS patient_name,
             COALESCE(p.phone, pu.phone) AS patient_phone,
             p.blood_group, p.gender, p.date_of_birth, p.allergies,
             du.full_name AS doctor_name,
             doc.specialization,
             dep.name AS department_name
      FROM prescriptions pr
      JOIN patients p ON p.id = pr.patient_id
      LEFT JOIN users pu ON pu.id = p.user_id
      JOIN doctors doc ON doc.id = pr.doctor_id
      JOIN users du ON du.id = doc.user_id
      LEFT JOIN departments dep ON dep.id = doc.department_id
      WHERE 1=1
    `;
    const params = [];

    if (req.user.normalizedRole === 'DOCTOR' && req.user.doctor_id) {
      sql += ' AND pr.doctor_id = ?';
      params.push(req.user.doctor_id);
    }
    if (search) {
      sql += ' AND (p.patient_code LIKE ? OR COALESCE(p.full_name, pu.full_name) LIKE ? OR du.full_name LIKE ? OR pr.diagnosis LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (patientId) {
      sql += ' AND pr.patient_id = ?';
      params.push(Number(patientId));
    }
    if (doctorId) {
      sql += ' AND pr.doctor_id = ?';
      params.push(Number(doctorId));
    }

    sql += ' ORDER BY pr.id DESC LIMIT 300';
    const [rows] = await pool.execute(sql, params);

    if (rows.length) {
      const ids = rows.map(r => r.id);
      const [items] = await pool.query(
        `SELECT * FROM prescription_items WHERE prescription_id IN (${ids.map(() => '?').join(',')}) ORDER BY id ASC`,
        ids
      );
      const byRx = new Map();
      for (const item of items) {
        if (!byRx.has(item.prescription_id)) byRx.set(item.prescription_id, []);
        byRx.get(item.prescription_id).push(item);
      }
      for (const row of rows) {
        row.items = byRx.get(row.id) || [];
      }
    }

    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load prescriptions' });
  }
});

router.get('/prescriptions/:id', allow('ADMIN', 'DOCTOR', 'PHARMACIST', 'NURSE'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT pr.*,
              p.patient_code,
              COALESCE(p.full_name, pu.full_name) AS patient_name,
              COALESCE(p.phone, pu.phone) AS patient_phone,
              p.blood_group, p.gender, p.date_of_birth, p.allergies,
              du.full_name AS doctor_name,
              doc.specialization, doc.qualification, doc.license_number,
              dep.name AS department_name
       FROM prescriptions pr
       JOIN patients p ON p.id = pr.patient_id
       LEFT JOIN users pu ON pu.id = p.user_id
       JOIN doctors doc ON doc.id = pr.doctor_id
       JOIN users du ON du.id = doc.user_id
       LEFT JOIN departments dep ON dep.id = doc.department_id
       WHERE pr.id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Prescription not found' });

    const [items] = await pool.execute(
      'SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY id ASC',
      [id]
    );
    res.json({ data: { ...rows[0], items } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load prescription details' });
  }
});

router.post('/prescriptions', allow('ADMIN', 'DOCTOR'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const patient_id = Number(req.body.patient_id);
    const doctor_id = Number(req.body.doctor_id || req.user.doctor_id);
    const appointment_id = req.body.appointment_id ? Number(req.body.appointment_id) : null;
    const diagnosis = cleanStr(req.body.diagnosis);
    const notes = cleanStr(req.body.notes);
    const items = Array.isArray(req.body.items) ? req.body.items : [];

    if (!patient_id || !doctor_id) {
      return res.status(400).json({ message: 'Patient and doctor are required' });
    }
    if (!diagnosis) {
      return res.status(400).json({ message: 'Diagnosis is required' });
    }
    const validItems = items.filter(it => cleanStr(it?.medicine_name));
    if (!validItems.length) {
      return res.status(400).json({ message: 'Add at least one medicine to the prescription' });
    }

    await conn.beginTransaction();

    const [rxRes] = await conn.execute(
      `INSERT INTO prescriptions (patient_id, doctor_id, appointment_id, diagnosis, notes)
       VALUES (?, ?, ?, ?, ?)`,
      [patient_id, doctor_id, appointment_id, diagnosis, notes]
    );

    for (const item of validItems) {
      await conn.execute(
        `INSERT INTO prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration, quantity, instructions)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rxRes.insertId,
          item.medicine_id ? Number(item.medicine_id) : null,
          cleanStr(item.medicine_name),
          cleanStr(item.dosage),
          cleanStr(item.frequency),
          cleanStr(item.duration),
          Number(item.quantity) > 0 ? Math.floor(Number(item.quantity)) : 1,
          cleanStr(item.instructions)
        ]
      );
    }

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'CREATE',
      resource: 'prescriptions',
      resourceId: rxRes.insertId,
      details: { patient_id, doctor_id, itemCount: validItems.length }
    });
    await conn.commit();

    res.status(201).json({ message: 'Prescription created successfully', id: rxRes.insertId });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not create prescription' });
  } finally {
    conn.release();
  }
});

async function updatePrescription(req, res) {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const [existing] = await conn.execute('SELECT * FROM prescriptions WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Prescription not found' });

    const cur = existing[0];
    const patient_id = req.body.patient_id ? Number(req.body.patient_id) : cur.patient_id;
    const doctor_id = req.body.doctor_id ? Number(req.body.doctor_id) : cur.doctor_id;
    const appointment_id = req.body.appointment_id !== undefined ? (req.body.appointment_id ? Number(req.body.appointment_id) : null) : cur.appointment_id;
    const diagnosis = req.body.diagnosis !== undefined ? cleanStr(req.body.diagnosis) : cur.diagnosis;
    const notes = req.body.notes !== undefined ? cleanStr(req.body.notes) : cur.notes;

    await conn.beginTransaction();
    await conn.execute(
      `UPDATE prescriptions SET patient_id = ?, doctor_id = ?, appointment_id = ?, diagnosis = ?, notes = ? WHERE id = ?`,
      [patient_id, doctor_id, appointment_id, diagnosis, notes, id]
    );

    if (Array.isArray(req.body.items)) {
      const validItems = req.body.items.filter(it => cleanStr(it?.medicine_name));
      if (!validItems.length) {
        await conn.rollback();
        return res.status(400).json({ message: 'At least one medicine item is required' });
      }
      await conn.execute('DELETE FROM prescription_items WHERE prescription_id = ?', [id]);
      for (const item of validItems) {
        await conn.execute(
          `INSERT INTO prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration, quantity, instructions)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            item.medicine_id ? Number(item.medicine_id) : null,
            cleanStr(item.medicine_name),
            cleanStr(item.dosage),
            cleanStr(item.frequency),
            cleanStr(item.duration),
            Number(item.quantity) > 0 ? Math.floor(Number(item.quantity)) : 1,
            cleanStr(item.instructions)
          ]
        );
      }
    }

    await logAudit(conn, { user: req.user, ip: req.ip, action: 'UPDATE', resource: 'prescriptions', resourceId: id });
    await conn.commit();
    res.json({ message: 'Prescription updated successfully' });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not update prescription' });
  } finally {
    conn.release();
  }
}

router.put('/prescriptions/:id', allow('ADMIN', 'DOCTOR'), updatePrescription);
router.patch('/prescriptions/:id', allow('ADMIN', 'DOCTOR'), updatePrescription);

router.delete('/prescriptions/:id', allow('ADMIN', 'DOCTOR'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[disp]] = await pool.execute('SELECT COUNT(*) AS c FROM medicine_dispenses WHERE prescription_id = ?', [id]);
    if (disp.c > 0) {
      return res.status(409).json({ message: 'Cannot delete prescription because medicines have already been dispensed against it.' });
    }
    const [r] = await pool.execute('DELETE FROM prescriptions WHERE id = ?', [id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Prescription not found' });
    await logAudit(req, { action: 'DELETE', resource: 'prescriptions', resourceId: id });
    res.json({ message: 'Prescription deleted successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete prescription' });
  }
});

module.exports = router;

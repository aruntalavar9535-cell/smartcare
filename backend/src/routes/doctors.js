const router = require('express').Router();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isValidEmail, isNonNegNumber } = require('../utils/validators');

router.get('/doctors', async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const departmentId = cleanStr(req.query.department_id);
    const active = cleanStr(req.query.active);

    let sql = `
      SELECT d.*,
             u.full_name, u.email, u.phone, u.is_active AS user_is_active,
             (d.is_active AND u.is_active) AS effective_active,
             dep.name AS department_name,
             (SELECT COUNT(*) FROM appointments a WHERE a.doctor_id = d.id) AS total_appointments
      FROM doctors d
      JOIN users u ON u.id = d.user_id
      JOIN departments dep ON dep.id = d.department_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      sql += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR d.specialization LIKE ? OR d.qualification LIKE ? OR dep.name LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (departmentId) {
      sql += ' AND d.department_id = ?';
      params.push(Number(departmentId));
    }
    if (active === 'true' || active === '1') {
      sql += ' AND d.is_active = 1 AND u.is_active = 1';
    } else if (active === 'false' || active === '0') {
      sql += ' AND (d.is_active = 0 OR u.is_active = 0)';
    }

    sql += ' ORDER BY d.id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load doctors' });
  }
});

router.get('/doctors/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT d.*, u.full_name, u.email, u.phone, u.is_active AS user_is_active, u.last_login_at,
              dep.name AS department_name
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN departments dep ON dep.id = d.department_id
       WHERE d.id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Doctor not found' });

    const [appointments] = await pool.execute(
      `SELECT a.id, a.appointment_at, a.status, a.reason,
              p.patient_code, COALESCE(p.full_name, pu.full_name) AS patient_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       LEFT JOIN users pu ON pu.id = p.user_id
       WHERE a.doctor_id = ?
       ORDER BY a.appointment_at DESC
       LIMIT 15`,
      [id]
    );
    res.json({ data: { ...rows[0], recent_appointments: appointments } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load doctor profile' });
  }
});

router.post('/doctors', allow('ADMIN'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const full_name = cleanStr(req.body.full_name);
    const email = cleanStr(req.body.email)?.toLowerCase();
    const phone = cleanStr(req.body.phone);
    const password = req.body.password;
    const department_id = Number(req.body.department_id);
    const specialization = cleanStr(req.body.specialization);
    const qualification = cleanStr(req.body.qualification);
    const consultation_fee = req.body.consultation_fee !== undefined && req.body.consultation_fee !== '' ? Number(req.body.consultation_fee) : 0;
    const availability = cleanStr(req.body.availability);
    const license_number = cleanStr(req.body.license_number);
    const experience_years = req.body.experience_years !== undefined && req.body.experience_years !== '' ? Number(req.body.experience_years) : 0;
    const bio = cleanStr(req.body.bio);
    const is_active = req.body.is_active !== undefined ? Boolean(req.body.is_active) : true;

    if (!full_name) return res.status(400).json({ message: 'Doctor full name is required' });
    if (!isValidEmail(email)) return res.status(400).json({ message: 'Valid doctor email is required' });
    if (!password || String(password).length < 8) {
      return res.status(400).json({ message: 'Password is required (minimum 8 characters)' });
    }
    if (!department_id) return res.status(400).json({ message: 'Department is required' });
    if (!specialization) return res.status(400).json({ message: 'Specialization is required' });
    if (!isNonNegNumber(consultation_fee)) return res.status(400).json({ message: 'Consultation fee must be a valid non-negative amount' });

    await conn.beginTransaction();

    const [dupEmail] = await conn.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (dupEmail.length) {
      await conn.rollback();
      return res.status(409).json({ message: 'A user account with this email already exists' });
    }

    const [dept] = await conn.execute('SELECT id FROM departments WHERE id = ?', [department_id]);
    if (!dept.length) {
      await conn.rollback();
      return res.status(400).json({ message: 'Selected department does not exist' });
    }

    const passwordHash = await bcrypt.hash(String(password), 12);
    const [userRes] = await conn.execute(
      `INSERT INTO users (full_name, email, phone, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, 'DOCTOR', ?)`,
      [full_name, email, phone, passwordHash, is_active ? 1 : 0]
    );

    const [docRes] = await conn.execute(
      `INSERT INTO doctors (user_id, department_id, specialization, qualification, consultation_fee, availability, license_number, experience_years, bio, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userRes.insertId,
        department_id,
        specialization,
        qualification,
        consultation_fee,
        availability,
        license_number,
        Number.isFinite(experience_years) && experience_years >= 0 ? Math.floor(experience_years) : 0,
        bio,
        is_active ? 1 : 0
      ]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'CREATE',
      resource: 'doctors',
      resourceId: docRes.insertId,
      details: { full_name, email, department_id, specialization }
    });

    await conn.commit();
    res.status(201).json({
      message: 'Doctor and linked login account created successfully',
      id: docRes.insertId,
      user_id: userRes.insertId
    });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not create doctor record' });
  } finally {
    conn.release();
  }
});

async function updateDoctor(req, res) {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const [existing] = await conn.execute(
      `SELECT d.*, u.full_name, u.email, u.phone, u.is_active AS user_is_active
       FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ?`,
      [id]
    );
    if (!existing.length) return res.status(404).json({ message: 'Doctor not found' });

    const cur = existing[0];
    const full_name = cleanStr(req.body.full_name) ?? cur.full_name;
    const email = (cleanStr(req.body.email) ?? cur.email).toLowerCase();
    const phone = req.body.phone !== undefined ? cleanStr(req.body.phone) : cur.phone;
    const department_id = req.body.department_id ? Number(req.body.department_id) : cur.department_id;
    const specialization = cleanStr(req.body.specialization) ?? cur.specialization;
    const qualification = req.body.qualification !== undefined ? cleanStr(req.body.qualification) : cur.qualification;
    const consultation_fee = req.body.consultation_fee !== undefined && req.body.consultation_fee !== ''
      ? Number(req.body.consultation_fee)
      : cur.consultation_fee;
    const availability = req.body.availability !== undefined ? cleanStr(req.body.availability) : cur.availability;
    const license_number = req.body.license_number !== undefined ? cleanStr(req.body.license_number) : cur.license_number;
    const experience_years = req.body.experience_years !== undefined && req.body.experience_years !== ''
      ? Number(req.body.experience_years)
      : cur.experience_years;
    const bio = req.body.bio !== undefined ? cleanStr(req.body.bio) : cur.bio;
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : cur.is_active;

    if (!isValidEmail(email)) return res.status(400).json({ message: 'Valid email is required' });
    if (!isNonNegNumber(consultation_fee)) return res.status(400).json({ message: 'Invalid consultation fee' });

    await conn.beginTransaction();

    const [dupEmail] = await conn.execute('SELECT id FROM users WHERE email = ? AND id <> ?', [email, cur.user_id]);
    if (dupEmail.length) {
      await conn.rollback();
      return res.status(409).json({ message: 'Email is already registered to another user' });
    }

    await conn.execute(
      'UPDATE users SET full_name = ?, email = ?, phone = ?, is_active = ? WHERE id = ?',
      [full_name, email, phone, is_active, cur.user_id]
    );

    if (req.body.password && String(req.body.password).trim() !== '') {
      if (String(req.body.password).length < 8) {
        await conn.rollback();
        return res.status(400).json({ message: 'Password must be at least 8 characters' });
      }
      const hash = await bcrypt.hash(String(req.body.password), 12);
      await conn.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, cur.user_id]);
    }

    await conn.execute(
      `UPDATE doctors
       SET department_id = ?, specialization = ?, qualification = ?, consultation_fee = ?,
           availability = ?, license_number = ?, experience_years = ?, bio = ?, is_active = ?
       WHERE id = ?`,
      [department_id, specialization, qualification, consultation_fee, availability, license_number, experience_years, bio, is_active, id]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'UPDATE',
      resource: 'doctors',
      resourceId: id,
      details: { full_name, department_id, specialization, is_active }
    });

    await conn.commit();
    res.json({ message: 'Doctor updated successfully' });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not update doctor' });
  } finally {
    conn.release();
  }
}

router.put('/doctors/:id', allow('ADMIN'), updateDoctor);
router.patch('/doctors/:id', allow('ADMIN'), updateDoctor);

router.patch('/doctors/:id/status', allow('ADMIN'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : 1;

    const [rows] = await conn.execute('SELECT user_id FROM doctors WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ message: 'Doctor not found' });

    await conn.beginTransaction();
    await conn.execute('UPDATE doctors SET is_active = ? WHERE id = ?', [is_active, id]);
    await conn.execute('UPDATE users SET is_active = ? WHERE id = ?', [is_active, rows[0].user_id]);
    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: is_active ? 'ACTIVATE' : 'DEACTIVATE',
      resource: 'doctors',
      resourceId: id
    });
    await conn.commit();

    res.json({ message: `Doctor ${is_active ? 'activated' : 'deactivated'} successfully` });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not change doctor status' });
  } finally {
    conn.release();
  }
});

router.delete('/doctors/:id', allow('ADMIN'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const [rows] = await conn.execute(
      'SELECT d.id, d.user_id, u.full_name FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ?',
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Doctor not found' });

    const [[apptCount]] = await conn.execute('SELECT COUNT(*) AS c FROM appointments WHERE doctor_id = ?', [id]);
    const [[rxCount]] = await conn.execute('SELECT COUNT(*) AS c FROM prescriptions WHERE doctor_id = ?', [id]);
    const [[labCount]] = await conn.execute('SELECT COUNT(*) AS c FROM lab_orders WHERE doctor_id = ? OR ordered_by = ?', [id, rows[0].user_id]);

    if (apptCount.c > 0 || rxCount.c > 0 || labCount.c > 0) {
      return res.status(409).json({
        message: `Cannot delete Dr. ${rows[0].full_name} because ${apptCount.c} appointment(s), ${rxCount.c} prescription(s), and ${labCount.c} lab order(s) exist. Deactivate the doctor instead.`
      });
    }

    await conn.beginTransaction();
    await conn.execute('DELETE FROM doctors WHERE id = ?', [id]);
    await conn.execute('DELETE FROM users WHERE id = ?', [rows[0].user_id]);
    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'DELETE',
      resource: 'doctors',
      resourceId: id,
      details: { full_name: rows[0].full_name }
    });
    await conn.commit();

    res.json({ message: 'Doctor deleted successfully' });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not delete doctor' });
  } finally {
    conn.release();
  }
});

module.exports = router;

const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, toMySQLDateTime } = require('../utils/validators');

const VALID_STATUSES = ['BOOKED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];

router.get('/appointments', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const status = cleanStr(req.query.status);
    const doctorId = cleanStr(req.query.doctor_id);
    const departmentId = cleanStr(req.query.department_id);
    const patientId = cleanStr(req.query.patient_id);
    const date = cleanStr(req.query.date);

    let sql = `
      SELECT a.*,
             p.patient_code,
             COALESCE(p.full_name, pu.full_name) AS patient_name,
             COALESCE(p.phone, pu.phone) AS patient_phone,
             du.full_name AS doctor_name,
             doc.specialization,
             doc.consultation_fee,
             doc.availability AS doctor_availability,
             COALESCE(a.department_id, doc.department_id) AS resolved_department_id,
             dep.name AS department_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      LEFT JOIN users pu ON pu.id = p.user_id
      JOIN doctors doc ON doc.id = a.doctor_id
      JOIN users du ON du.id = doc.user_id
      LEFT JOIN departments dep ON dep.id = COALESCE(a.department_id, doc.department_id)
      WHERE 1=1
    `;
    const params = [];

    if (req.user.normalizedRole === 'DOCTOR' && req.user.doctor_id) {
      sql += ' AND a.doctor_id = ?';
      params.push(req.user.doctor_id);
    }
    if (search) {
      sql += ' AND (p.patient_code LIKE ? OR COALESCE(p.full_name, pu.full_name) LIKE ? OR du.full_name LIKE ? OR a.reason LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status) {
      sql += ' AND a.status = ?';
      params.push(status.toUpperCase());
    }
    if (doctorId) {
      sql += ' AND a.doctor_id = ?';
      params.push(Number(doctorId));
    }
    if (departmentId) {
      sql += ' AND COALESCE(a.department_id, doc.department_id) = ?';
      params.push(Number(departmentId));
    }
    if (patientId) {
      sql += ' AND a.patient_id = ?';
      params.push(Number(patientId));
    }
    if (date) {
      sql += ' AND DATE(a.appointment_at) = ?';
      params.push(date);
    }

    sql += ' ORDER BY a.appointment_at DESC LIMIT 400';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load appointments' });
  }
});

router.get('/appointments/availability', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'), async (req, res) => {
  try {
    const doctorId = Number(req.query.doctor_id);
    const date = cleanStr(req.query.date);
    if (!doctorId) return res.status(400).json({ message: 'doctor_id is required' });

    const [docRows] = await pool.execute(
      `SELECT d.id, d.department_id, d.availability, d.is_active, u.is_active AS user_active,
              u.full_name AS doctor_name, dep.name AS department_name, d.consultation_fee
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN departments dep ON dep.id = d.department_id
       WHERE d.id = ?`,
      [doctorId]
    );
    if (!docRows.length) return res.status(404).json({ message: 'Doctor not found' });

    let bookedSql = `
      SELECT id, appointment_at, duration_minutes, status
      FROM appointments
      WHERE doctor_id = ? AND status NOT IN ('CANCELLED', 'NO_SHOW')
    `;
    const params = [doctorId];
    if (date) {
      bookedSql += ' AND DATE(appointment_at) = ?';
      params.push(date);
    } else {
      bookedSql += ' AND appointment_at >= NOW()';
    }
    bookedSql += ' ORDER BY appointment_at ASC';

    const [booked] = await pool.execute(bookedSql, params);
    res.json({ doctor: docRows[0], bookedSlots: booked });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not check doctor availability' });
  }
});

async function checkConflict(conn, doctorId, appointmentAtStr, durationMinutes = 30, excludeId = null) {
  let sql = `
    SELECT id, appointment_at
    FROM appointments
    WHERE doctor_id = ?
      AND status NOT IN ('CANCELLED', 'NO_SHOW')
      AND ABS(TIMESTAMPDIFF(MINUTE, appointment_at, ?)) < ?
  `;
  const params = [doctorId, appointmentAtStr, durationMinutes];
  if (excludeId) {
    sql += ' AND id <> ?';
    params.push(excludeId);
  }
  sql += ' LIMIT 1';
  const [conflicts] = await conn.execute(sql, params);
  return conflicts[0] || null;
}

router.post('/appointments', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const patient_id = Number(req.body.patient_id);
    const doctor_id = Number(req.body.doctor_id);
    const appointment_at = toMySQLDateTime(req.body.appointment_at);
    const duration_minutes = Number(req.body.duration_minutes) || 30;
    const reason = cleanStr(req.body.reason);
    const notes = cleanStr(req.body.notes);
    const status = VALID_STATUSES.includes(String(req.body.status || '').toUpperCase())
      ? String(req.body.status).toUpperCase()
      : 'BOOKED';

    if (!patient_id || !doctor_id || !appointment_at) {
      return res.status(400).json({ message: 'Patient, doctor, and valid appointment date/time are required' });
    }

    await conn.beginTransaction();

    const [pat] = await conn.execute('SELECT id FROM patients WHERE id = ?', [patient_id]);
    if (!pat.length) {
      await conn.rollback();
      return res.status(400).json({ message: 'Selected patient does not exist' });
    }

    const [doc] = await conn.execute(
      `SELECT d.id, d.department_id, d.is_active, u.is_active AS user_active, u.full_name
       FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ? FOR UPDATE`,
      [doctor_id]
    );
    if (!doc.length) {
      await conn.rollback();
      return res.status(400).json({ message: 'Selected doctor does not exist' });
    }
    if (!doc[0].is_active || !doc[0].user_active) {
      await conn.rollback();
      return res.status(400).json({ message: `Dr. ${doc[0].full_name} is currently inactive and unavailable for booking` });
    }

    if (!['CANCELLED', 'NO_SHOW'].includes(status)) {
      const conflict = await checkConflict(conn, doctor_id, appointment_at, duration_minutes);
      if (conflict) {
        await conn.rollback();
        return res.status(409).json({
          message: `Scheduling conflict: Dr. ${doc[0].full_name} already has an appointment around ${new Date(conflict.appointment_at).toLocaleString()}. Choose another time slot.`
        });
      }
    }

    const [result] = await conn.execute(
      `INSERT INTO appointments (patient_id, doctor_id, department_id, appointment_at, duration_minutes, reason, notes, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [patient_id, doctor_id, doc[0].department_id, appointment_at, duration_minutes, reason, notes, status, req.user.id]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'CREATE',
      resource: 'appointments',
      resourceId: result.insertId,
      details: { patient_id, doctor_id, appointment_at, status }
    });
    await conn.commit();

    res.status(201).json({ message: 'Appointment booked successfully', id: result.insertId });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not book appointment' });
  } finally {
    conn.release();
  }
});

async function updateAppointment(req, res) {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    await conn.beginTransaction();

    const [existing] = await conn.execute('SELECT * FROM appointments WHERE id = ? FOR UPDATE', [id]);
    if (!existing.length) {
      await conn.rollback();
      return res.status(404).json({ message: 'Appointment not found' });
    }
    const cur = existing[0];

    const patient_id = req.body.patient_id ? Number(req.body.patient_id) : cur.patient_id;
    const doctor_id = req.body.doctor_id ? Number(req.body.doctor_id) : cur.doctor_id;
    const appointment_at = req.body.appointment_at ? toMySQLDateTime(req.body.appointment_at) : toMySQLDateTime(cur.appointment_at);
    const duration_minutes = req.body.duration_minutes ? Number(req.body.duration_minutes) : cur.duration_minutes;
    const reason = req.body.reason !== undefined ? cleanStr(req.body.reason) : cur.reason;
    const notes = req.body.notes !== undefined ? cleanStr(req.body.notes) : cur.notes;
    const status = req.body.status ? String(req.body.status).toUpperCase() : cur.status;

    if (!VALID_STATUSES.includes(status)) {
      await conn.rollback();
      return res.status(400).json({ message: 'Invalid appointment status' });
    }
    if (!appointment_at) {
      await conn.rollback();
      return res.status(400).json({ message: 'Invalid appointment date/time' });
    }

    const [doc] = await conn.execute('SELECT department_id FROM doctors WHERE id = ?', [doctor_id]);
    if (!doc.length) {
      await conn.rollback();
      return res.status(400).json({ message: 'Selected doctor does not exist' });
    }

    if (!['CANCELLED', 'NO_SHOW'].includes(status)) {
      const conflict = await checkConflict(conn, doctor_id, appointment_at, duration_minutes, id);
      if (conflict) {
        await conn.rollback();
        return res.status(409).json({
          message: `Scheduling conflict: Doctor already has an appointment around ${new Date(conflict.appointment_at).toLocaleString()}.`
        });
      }
    }

    await conn.execute(
      `UPDATE appointments
       SET patient_id = ?, doctor_id = ?, department_id = ?, appointment_at = ?, duration_minutes = ?, reason = ?, notes = ?, status = ?
       WHERE id = ?`,
      [patient_id, doctor_id, doc[0].department_id, appointment_at, duration_minutes, reason, notes, status, id]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'UPDATE',
      resource: 'appointments',
      resourceId: id,
      details: { doctor_id, appointment_at, status }
    });
    await conn.commit();
    res.json({ message: 'Appointment updated successfully' });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not update appointment' });
  } finally {
    conn.release();
  }
}

router.put('/appointments/:id', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR'), updateAppointment);
router.patch('/appointments/:id', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR'), updateAppointment);

router.patch('/appointments/:id/status', allow('ADMIN', 'RECEPTIONIST', 'DOCTOR'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body.status || '').toUpperCase();
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'Invalid appointment status' });
    }
    const [r] = await pool.execute('UPDATE appointments SET status = ? WHERE id = ?', [status, id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Appointment not found' });
    await logAudit(req, { action: 'STATUS_CHANGE', resource: 'appointments', resourceId: id, details: { status } });
    res.json({ message: `Appointment marked as ${status}` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update appointment status' });
  }
});

router.delete('/appointments/:id', allow('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [[rx]] = await pool.execute('SELECT COUNT(*) AS c FROM prescriptions WHERE appointment_id = ?', [id]);
    if (rx.c > 0) {
      return res.status(409).json({
        message: 'Cannot delete appointment because a clinical prescription is linked to it. Cancel it instead.'
      });
    }
    const [r] = await pool.execute('DELETE FROM appointments WHERE id = ?', [id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Appointment not found' });
    await logAudit(req, { action: 'DELETE', resource: 'appointments', resourceId: id });
    res.json({ message: 'Appointment deleted successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete appointment' });
  }
});

module.exports = router;

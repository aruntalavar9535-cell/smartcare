const router = require('express').Router();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isValidEmail, isNonNegNumber, toMySQLDate } = require('../utils/validators');

const STAFF_ROLES = ['ADMIN', 'RECEPTIONIST', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN', 'LAB_TECH'];

async function generateEmployeeCode(conn) {
  const [rows] = await conn.execute('SELECT employee_code FROM staff ORDER BY id DESC LIMIT 1');
  let seq = 1;
  if (rows.length) {
    const match = rows[0].employee_code.match(/(\d+)$/);
    if (match) seq = Number(match[1]) + 1;
  }
  return `STF-${String(seq).padStart(4, '0')}`;
}

router.get('/staff', allow('ADMIN'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const role = cleanStr(req.query.role);
    const departmentId = cleanStr(req.query.department_id);
    const active = cleanStr(req.query.active);

    let sql = `
      SELECT s.*,
             u.full_name, u.email, u.phone, u.role, u.is_active AS user_is_active, u.last_login_at,
             (s.is_active AND u.is_active) AS effective_active,
             dep.name AS department_name
      FROM staff s
      JOIN users u ON u.id = s.user_id
      LEFT JOIN departments dep ON dep.id = s.department_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      sql += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR s.employee_code LIKE ? OR s.designation LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (role) {
      if (role === 'LAB_TECHNICIAN') {
        sql += " AND u.role IN ('LAB_TECHNICIAN', 'LAB_TECH')";
      } else {
        sql += ' AND u.role = ?';
        params.push(role.toUpperCase());
      }
    }
    if (departmentId) {
      sql += ' AND s.department_id = ?';
      params.push(Number(departmentId));
    }
    if (active === 'true' || active === '1') {
      sql += ' AND s.is_active = 1 AND u.is_active = 1';
    } else if (active === 'false' || active === '0') {
      sql += ' AND (s.is_active = 0 OR u.is_active = 0)';
    }

    sql += ' ORDER BY s.id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load staff records' });
  }
});

router.post('/staff', allow('ADMIN'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const full_name = cleanStr(req.body.full_name);
    const email = cleanStr(req.body.email)?.toLowerCase();
    const phone = cleanStr(req.body.phone);
    const role = cleanStr(req.body.role)?.toUpperCase();
    const password = req.body.password;
    const department_id = req.body.department_id ? Number(req.body.department_id) : null;
    const designation = cleanStr(req.body.designation) || role;
    const shift = cleanStr(req.body.shift);
    const joining_date = toMySQLDate(req.body.joining_date);
    const salary = req.body.salary !== undefined && req.body.salary !== '' ? Number(req.body.salary) : 0;
    const address = cleanStr(req.body.address);
    const emergency_contact = cleanStr(req.body.emergency_contact);
    const is_active = req.body.is_active !== undefined ? Boolean(req.body.is_active) : true;

    if (!full_name) return res.status(400).json({ message: 'Staff full name is required' });
    if (!isValidEmail(email)) return res.status(400).json({ message: 'Valid email is required' });
    if (!STAFF_ROLES.includes(role)) return res.status(400).json({ message: 'Valid staff role is required' });
    if (!password || String(password).length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters' });
    }
    if (!isNonNegNumber(salary)) return res.status(400).json({ message: 'Salary must be non-negative' });

    await conn.beginTransaction();

    const [dupEmail] = await conn.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (dupEmail.length) {
      await conn.rollback();
      return res.status(409).json({ message: 'A user account with this email already exists' });
    }

    const employee_code = cleanStr(req.body.employee_code) || await generateEmployeeCode(conn);
    const [dupCode] = await conn.execute('SELECT id FROM staff WHERE employee_code = ?', [employee_code]);
    if (dupCode.length) {
      await conn.rollback();
      return res.status(409).json({ message: 'Employee code already exists' });
    }

    const hash = await bcrypt.hash(String(password), 12);
    const [userRes] = await conn.execute(
      `INSERT INTO users (full_name, email, phone, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [full_name, email, phone, hash, role, is_active ? 1 : 0]
    );

    const [staffRes] = await conn.execute(
      `INSERT INTO staff (user_id, employee_code, department_id, designation, shift, joining_date, salary, address, emergency_contact, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userRes.insertId, employee_code, department_id, designation, shift, joining_date, salary, address, emergency_contact, is_active ? 1 : 0]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'CREATE',
      resource: 'staff',
      resourceId: staffRes.insertId,
      details: { full_name, email, role, employee_code }
    });
    await conn.commit();

    res.status(201).json({
      message: 'Staff member and login account created successfully',
      id: staffRes.insertId,
      employee_code,
      user_id: userRes.insertId
    });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not create staff member' });
  } finally {
    conn.release();
  }
});

async function updateStaff(req, res) {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const [existing] = await conn.execute(
      `SELECT s.*, u.full_name, u.email, u.phone, u.role, u.is_active AS user_is_active
       FROM staff s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
      [id]
    );
    if (!existing.length) return res.status(404).json({ message: 'Staff record not found' });

    const cur = existing[0];
    const full_name = cleanStr(req.body.full_name) ?? cur.full_name;
    const email = (cleanStr(req.body.email) ?? cur.email).toLowerCase();
    const phone = req.body.phone !== undefined ? cleanStr(req.body.phone) : cur.phone;
    const role = req.body.role ? String(req.body.role).toUpperCase() : cur.role;
    const department_id = req.body.department_id !== undefined ? (req.body.department_id ? Number(req.body.department_id) : null) : cur.department_id;
    const designation = cleanStr(req.body.designation) ?? cur.designation;
    const shift = req.body.shift !== undefined ? cleanStr(req.body.shift) : cur.shift;
    const joining_date = req.body.joining_date !== undefined ? toMySQLDate(req.body.joining_date) : toMySQLDate(cur.joining_date);
    const salary = req.body.salary !== undefined && req.body.salary !== '' ? Number(req.body.salary) : cur.salary;
    const address = req.body.address !== undefined ? cleanStr(req.body.address) : cur.address;
    const emergency_contact = req.body.emergency_contact !== undefined ? cleanStr(req.body.emergency_contact) : cur.emergency_contact;
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : cur.is_active;

    if (!isValidEmail(email)) return res.status(400).json({ message: 'Valid email is required' });
    if (!STAFF_ROLES.includes(role)) return res.status(400).json({ message: 'Invalid staff role' });
    if (!isNonNegNumber(salary)) return res.status(400).json({ message: 'Salary must be non-negative' });

    await conn.beginTransaction();

    const [dupEmail] = await conn.execute('SELECT id FROM users WHERE email = ? AND id <> ?', [email, cur.user_id]);
    if (dupEmail.length) {
      await conn.rollback();
      return res.status(409).json({ message: 'Email is already used by another account' });
    }

    await conn.execute(
      'UPDATE users SET full_name = ?, email = ?, phone = ?, role = ?, is_active = ? WHERE id = ?',
      [full_name, email, phone, role, is_active, cur.user_id]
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
      `UPDATE staff
       SET department_id = ?, designation = ?, shift = ?, joining_date = ?, salary = ?, address = ?, emergency_contact = ?, is_active = ?
       WHERE id = ?`,
      [department_id, designation, shift, joining_date, salary, address, emergency_contact, is_active, id]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'UPDATE',
      resource: 'staff',
      resourceId: id,
      details: { full_name, role, is_active }
    });
    await conn.commit();
    res.json({ message: 'Staff member updated successfully' });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not update staff member' });
  } finally {
    conn.release();
  }
}

router.put('/staff/:id', allow('ADMIN'), updateStaff);
router.patch('/staff/:id', allow('ADMIN'), updateStaff);

router.patch('/staff/:id/status', allow('ADMIN'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : 1;
    const [rows] = await conn.execute('SELECT user_id FROM staff WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ message: 'Staff member not found' });
    if (rows[0].user_id === req.user.id && !is_active) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }

    await conn.beginTransaction();
    await conn.execute('UPDATE staff SET is_active = ? WHERE id = ?', [is_active, id]);
    await conn.execute('UPDATE users SET is_active = ? WHERE id = ?', [is_active, rows[0].user_id]);
    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: is_active ? 'ACTIVATE' : 'DEACTIVATE',
      resource: 'staff',
      resourceId: id
    });
    await conn.commit();

    res.json({ message: `Staff member ${is_active ? 'activated' : 'deactivated'} successfully` });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not update staff status' });
  } finally {
    conn.release();
  }
});

router.delete('/staff/:id', allow('ADMIN'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const [rows] = await conn.execute(
      'SELECT s.id, s.user_id, u.full_name FROM staff s JOIN users u ON u.id = s.user_id WHERE s.id = ?',
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Staff member not found' });
    const uid = rows[0].user_id;
    if (uid === req.user.id) {
      return res.status(400).json({ message: 'Cannot delete your own logged-in account' });
    }

    const [[appts]] = await conn.execute('SELECT COUNT(*) AS c FROM appointments WHERE created_by = ?', [uid]);
    const [[labs]] = await conn.execute('SELECT COUNT(*) AS c FROM lab_orders WHERE ordered_by = ?', [uid]);
    const [[pays]] = await conn.execute('SELECT COUNT(*) AS c FROM payments WHERE received_by = ?', [uid]);
    const [[disps]] = await conn.execute('SELECT COUNT(*) AS c FROM medicine_dispenses WHERE dispensed_by = ?', [uid]);

    if (appts.c + labs.c + pays.c + disps.c > 0) {
      return res.status(409).json({
        message: `Cannot delete ${rows[0].full_name} because operational records reference this account. Deactivate the staff member instead.`
      });
    }

    await conn.beginTransaction();
    await conn.execute('DELETE FROM staff WHERE id = ?', [id]);
    await conn.execute('DELETE FROM users WHERE id = ?', [uid]);
    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'DELETE',
      resource: 'staff',
      resourceId: id,
      details: { full_name: rows[0].full_name }
    });
    await conn.commit();

    res.json({ message: 'Staff member deleted successfully' });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not delete staff member' });
  } finally {
    conn.release();
  }
});

module.exports = router;

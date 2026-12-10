const router = require('express').Router();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isValidEmail } = require('../utils/validators');

const ALLOWED_ROLES = ['ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN', 'LAB_TECH', 'PATIENT'];

router.get('/users', allow('ADMIN'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const role = cleanStr(req.query.role);
    const status = cleanStr(req.query.status);

    let sql = `
      SELECT u.id, u.full_name, u.email, u.phone, u.role, u.is_active, u.last_login_at, u.created_at,
             d.id AS doctor_id, s.id AS staff_id
      FROM users u
      LEFT JOIN doctors d ON d.user_id = u.id
      LEFT JOIN staff s ON s.user_id = u.id
      WHERE 1=1
    `;
    const params = [];
    if (search) {
      sql += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (role) {
      if (role === 'LAB_TECHNICIAN') {
        sql += " AND u.role IN ('LAB_TECHNICIAN', 'LAB_TECH')";
      } else {
        sql += ' AND u.role = ?';
        params.push(role);
      }
    }
    if (status === 'active') sql += ' AND u.is_active = 1';
    if (status === 'inactive') sql += ' AND u.is_active = 0';
    sql += ' ORDER BY u.id DESC';

    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Failed to load users' });
  }
});

router.post('/users', allow('ADMIN'), async (req, res) => {
  try {
    const full_name = cleanStr(req.body.full_name || req.body.fullName);
    const email = cleanStr(req.body.email)?.toLowerCase();
    const phone = cleanStr(req.body.phone);
    const role = cleanStr(req.body.role)?.toUpperCase();
    const password = req.body.password;
    const is_active = req.body.is_active !== undefined ? Boolean(req.body.is_active) : true;

    if (!full_name) return res.status(400).json({ message: 'Full name is required' });
    if (!isValidEmail(email)) return res.status(400).json({ message: 'Valid email is required' });
    if (!ALLOWED_ROLES.includes(role)) return res.status(400).json({ message: 'Invalid role selected' });
    if (!password || String(password).length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters' });
    }

    const [dup] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (dup.length) return res.status(409).json({ message: 'Email is already registered' });

    const hash = await bcrypt.hash(String(password), 12);
    const [result] = await pool.execute(
      'INSERT INTO users (full_name, email, phone, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [full_name, email, phone, hash, role, is_active ? 1 : 0]
    );

    await logAudit(req, {
      action: 'CREATE',
      resource: 'users',
      resourceId: result.insertId,
      details: { email, role }
    });

    res.status(201).json({ message: 'User created successfully', id: result.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not create user' });
  }
});

async function updateUser(req, res) {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'User not found' });

    const cur = existing[0];
    const full_name = cleanStr(req.body.full_name || req.body.fullName) ?? cur.full_name;
    const email = (cleanStr(req.body.email) ?? cur.email).toLowerCase();
    const phone = req.body.phone !== undefined ? cleanStr(req.body.phone) : cur.phone;
    const role = req.body.role ? String(req.body.role).trim().toUpperCase() : cur.role;
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : cur.is_active;

    if (!isValidEmail(email)) return res.status(400).json({ message: 'Valid email is required' });
    if (!ALLOWED_ROLES.includes(role)) return res.status(400).json({ message: 'Invalid role' });
    if (id === req.user.id && !is_active) {
      return res.status(400).json({ message: 'You cannot deactivate your own admin account' });
    }

    const [dup] = await pool.execute('SELECT id FROM users WHERE email = ? AND id <> ?', [email, id]);
    if (dup.length) return res.status(409).json({ message: 'Email is already used by another account' });

    await pool.execute(
      'UPDATE users SET full_name = ?, email = ?, phone = ?, role = ?, is_active = ? WHERE id = ?',
      [full_name, email, phone, role, is_active, id]
    );

    if (req.body.password && String(req.body.password).trim() !== '') {
      if (String(req.body.password).length < 8) {
        return res.status(400).json({ message: 'Password must be at least 8 characters' });
      }
      const hash = await bcrypt.hash(String(req.body.password), 12);
      await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, id]);
    }

    await logAudit(req, { action: 'UPDATE', resource: 'users', resourceId: id, details: { email, role, is_active } });
    res.json({ message: 'User updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update user' });
  }
}

router.put('/users/:id', allow('ADMIN'), updateUser);
router.patch('/users/:id', allow('ADMIN'), updateUser);

router.patch('/users/:id/status', allow('ADMIN'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const is_active = req.body.is_active !== undefined ? Boolean(req.body.is_active) : true;
    if (id === req.user.id && !is_active) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }
    const [r] = await pool.execute('UPDATE users SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'User not found' });
    await pool.execute('UPDATE doctors SET is_active = ? WHERE user_id = ?', [is_active ? 1 : 0, id]);
    await pool.execute('UPDATE staff SET is_active = ? WHERE user_id = ?', [is_active ? 1 : 0, id]);
    await logAudit(req, { action: is_active ? 'ACTIVATE' : 'DEACTIVATE', resource: 'users', resourceId: id });
    res.json({ message: `User ${is_active ? 'activated' : 'deactivated'} successfully` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update user status' });
  }
});

router.get('/audit-logs', allow('ADMIN'), async (req, res) => {
  try {
    const resource = cleanStr(req.query.resource);
    const search = cleanStr(req.query.search);
    let sql = 'SELECT * FROM audit_logs WHERE 1=1';
    const params = [];
    if (resource) {
      sql += ' AND resource = ?';
      params.push(resource);
    }
    if (search) {
      sql += ' AND (user_email LIKE ? OR action LIKE ? OR resource LIKE ? OR details LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    sql += ' ORDER BY id DESC LIMIT 200';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Failed to load audit logs' });
  }
});

module.exports = router;

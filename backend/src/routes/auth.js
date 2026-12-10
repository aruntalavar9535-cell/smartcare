const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { authenticate, normalizeRole } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isValidEmail } = require('../utils/validators');

router.post('/login', async (req, res) => {
  try {
    const email = cleanStr(req.body.email)?.toLowerCase();
    const password = req.body.password;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const [rows] = await pool.execute(
      `SELECT u.id, u.full_name, u.email, u.phone, u.password_hash, u.role, u.is_active,
              d.id AS doctor_id, s.id AS staff_id
       FROM users u
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN staff s ON s.user_id = u.id
       WHERE u.email = ? LIMIT 1`,
      [email]
    );

    if (!rows.length || !rows[0].is_active || !(await bcrypt.compare(password, rows[0].password_hash))) {
      await logAudit(req, {
        user: { email, role: rows[0]?.role || null, id: rows[0]?.id || null },
        action: 'LOGIN_FAILED',
        resource: 'auth',
        details: { email }
      });
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const u = rows[0];
    await pool.execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [u.id]);

    const expiresIn = process.env.JWT_EXPIRES_IN || '8h';
    const token = jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn });
    const decoded = jwt.decode(token);

    await logAudit(req, {
      user: { id: u.id, email: u.email, role: u.role },
      action: 'LOGIN',
      resource: 'auth',
      resourceId: u.id
    });

    res.json({
      token,
      expiresAt: decoded?.exp ? decoded.exp * 1000 : null,
      user: {
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        normalizedRole: normalizeRole(u.role),
        doctorId: u.doctor_id || null,
        staffId: u.staff_id || null
      }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Login failed' });
  }
});

router.get('/me', authenticate, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      fullName: req.user.full_name,
      email: req.user.email,
      phone: req.user.phone,
      role: req.user.role,
      normalizedRole: req.user.normalizedRole,
      doctorId: req.user.doctor_id || null,
      staffId: req.user.staff_id || null
    }
  });
});

router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required' });
    }
    if (String(newPassword).length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters long' });
    }
    const [rows] = await pool.execute('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!rows.length || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }
    const hash = await bcrypt.hash(String(newPassword), 12);
    await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
    await logAudit(req, { action: 'CHANGE_PASSWORD', resource: 'users', resourceId: req.user.id });
    res.json({ message: 'Password updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not change password' });
  }
});

router.post('/logout', authenticate, async (req, res) => {
  await logAudit(req, { action: 'LOGOUT', resource: 'auth', resourceId: req.user.id });
  res.json({ message: 'Signed out successfully' });
});

module.exports = router;

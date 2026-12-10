const jwt = require('jsonwebtoken');
const pool = require('../config/db');

function normalizeRole(role) {
  if (role === 'LAB_TECH') return 'LAB_TECHNICIAN';
  return role;
}

exports.normalizeRole = normalizeRole;

exports.authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'Authentication required' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const [rows] = await pool.execute(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.is_active,
              d.id AS doctor_id, s.id AS staff_id
       FROM users u
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN staff s ON s.user_id = u.id
       WHERE u.id = ? LIMIT 1`,
      [payload.id]
    );
    if (!rows.length || !rows[0].is_active) {
      return res.status(401).json({ message: 'Account unavailable or deactivated' });
    }
    req.user = {
      ...rows[0],
      normalizedRole: normalizeRole(rows[0].role)
    };
    next();
  } catch (e) {
    return res.status(401).json({ message: 'Invalid or expired session' });
  }
};

exports.allow = (...roles) => (req, res, next) => {
  const expanded = new Set(roles.map(normalizeRole));
  if (expanded.has(normalizeRole(req.user.role))) return next();
  return res.status(403).json({ message: 'Permission denied for your role' });
};

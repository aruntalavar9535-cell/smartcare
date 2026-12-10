const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr } = require('../utils/validators');

router.get('/departments', async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    let sql = `
      SELECT dep.*,
             COUNT(DISTINCT d.id) AS doctor_count,
             COUNT(DISTINCT a.id) AS appointment_count
      FROM departments dep
      LEFT JOIN doctors d ON d.department_id = dep.id
      LEFT JOIN appointments a ON a.department_id = dep.id
      WHERE 1=1
    `;
    const params = [];
    if (search) {
      sql += ' AND (dep.name LIKE ? OR dep.description LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    sql += ' GROUP BY dep.id ORDER BY dep.id ASC';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load departments' });
  }
});

router.get('/departments/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [depts] = await pool.execute('SELECT * FROM departments WHERE id = ?', [id]);
    if (!depts.length) return res.status(404).json({ message: 'Department not found' });

    const [doctors] = await pool.execute(
      `SELECT d.*, u.full_name, u.email, u.phone, u.is_active AS user_active
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       WHERE d.department_id = ?
       ORDER BY u.full_name ASC`,
      [id]
    );
    res.json({ data: { ...depts[0], doctors } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load department details' });
  }
});

router.get('/departments/:id/doctors', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT d.*, u.full_name, u.email, u.phone
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       WHERE d.department_id = ?
       ORDER BY u.full_name ASC`,
      [id]
    );
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load department doctors' });
  }
});

router.post('/departments', allow('ADMIN'), async (req, res) => {
  try {
    const name = cleanStr(req.body.name);
    const description = cleanStr(req.body.description);
    if (!name) return res.status(400).json({ message: 'Department name is required' });

    const [dup] = await pool.execute('SELECT id FROM departments WHERE LOWER(name) = LOWER(?)', [name]);
    if (dup.length) return res.status(409).json({ message: 'Department with this name already exists' });

    const [result] = await pool.execute(
      'INSERT INTO departments (name, description) VALUES (?, ?)',
      [name, description]
    );
    await logAudit(req, { action: 'CREATE', resource: 'departments', resourceId: result.insertId, details: { name } });
    res.status(201).json({ message: 'Department created successfully', id: result.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not create department' });
  }
});

async function updateDepartment(req, res) {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM departments WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Department not found' });

    const name = cleanStr(req.body.name) ?? existing[0].name;
    const description = req.body.description !== undefined ? cleanStr(req.body.description) : existing[0].description;
    const is_active = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing[0].is_active;

    const [dup] = await pool.execute('SELECT id FROM departments WHERE LOWER(name) = LOWER(?) AND id <> ?', [name, id]);
    if (dup.length) return res.status(409).json({ message: 'Another department already uses this name' });

    await pool.execute(
      'UPDATE departments SET name = ?, description = ?, is_active = ? WHERE id = ?',
      [name, description, is_active, id]
    );
    await logAudit(req, { action: 'UPDATE', resource: 'departments', resourceId: id, details: { name } });
    res.json({ message: 'Department updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update department' });
  }
}

router.put('/departments/:id', allow('ADMIN'), updateDepartment);
router.patch('/departments/:id', allow('ADMIN'), updateDepartment);

router.delete('/departments/:id', allow('ADMIN'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM departments WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Department not found' });

    const [[docRefs]] = await pool.execute('SELECT COUNT(*) AS c FROM doctors WHERE department_id = ?', [id]);
    const [[staffRefs]] = await pool.execute('SELECT COUNT(*) AS c FROM staff WHERE department_id = ?', [id]);
    const [[apptRefs]] = await pool.execute('SELECT COUNT(*) AS c FROM appointments WHERE department_id = ?', [id]);

    if (docRefs.c > 0 || staffRefs.c > 0 || apptRefs.c > 0) {
      return res.status(409).json({
        message: `Cannot delete "${existing[0].name}" because it has ${docRefs.c} doctor(s), ${staffRefs.c} staff member(s), and ${apptRefs.c} appointment(s) linked.`
      });
    }

    await pool.execute('DELETE FROM departments WHERE id = ?', [id]);
    await logAudit(req, { action: 'DELETE', resource: 'departments', resourceId: id, details: { name: existing[0].name } });
    res.json({ message: 'Department deleted successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete department' });
  }
});

module.exports = router;

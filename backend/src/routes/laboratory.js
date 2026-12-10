const fs = require('fs');
const path = require('path');
const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isNonNegNumber } = require('../utils/validators');

const VALID_STATUSES = ['REQUESTED', 'SAMPLE_COLLECTED', 'PROCESSING', 'COMPLETED', 'CANCELLED'];
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads', 'reports');
const ALLOWED_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.txt']);

router.get('/lab_tests', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM lab_tests WHERE is_active = 1 ORDER BY category ASC, name ASC');
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load lab test catalog' });
  }
});

router.post('/lab_tests', allow('ADMIN', 'LAB_TECHNICIAN'), async (req, res) => {
  try {
    const name = cleanStr(req.body.name);
    const category = cleanStr(req.body.category) || 'General';
    const normal_range = cleanStr(req.body.normal_range);
    const unit = cleanStr(req.body.unit);
    const fee = Number(req.body.fee ?? 0);

    if (!name) return res.status(400).json({ message: 'Test name is required' });
    if (!isNonNegNumber(fee)) return res.status(400).json({ message: 'Fee must be a non-negative number' });

    const [result] = await pool.execute(
      'INSERT INTO lab_tests (name, category, normal_range, unit, fee) VALUES (?, ?, ?, ?, ?)',
      [name, category, normal_range, unit, fee]
    );
    await logAudit(req, { action: 'CREATE', resource: 'lab_tests', resourceId: result.insertId, details: { name } });
    res.status(201).json({ message: 'Lab test added to catalog', id: result.insertId });
  } catch (e) {
    console.error(e);
    res.status(400).json({ message: 'Could not add lab test (name may already exist)' });
  }
});

router.get('/lab_orders', allow('ADMIN', 'DOCTOR', 'LAB_TECHNICIAN', 'NURSE'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const status = cleanStr(req.query.status);
    const patientId = cleanStr(req.query.patient_id);

    let sql = `
      SELECT l.*,
             p.patient_code,
             COALESCE(p.full_name, pu.full_name) AS patient_name,
             COALESCE(p.phone, pu.phone) AS patient_phone,
             p.gender, p.blood_group, p.date_of_birth,
             ou.full_name AS ordered_by_name,
             du.full_name AS doctor_name
      FROM lab_orders l
      JOIN patients p ON p.id = l.patient_id
      LEFT JOIN users pu ON pu.id = p.user_id
      LEFT JOIN users ou ON ou.id = l.ordered_by
      LEFT JOIN doctors doc ON doc.id = l.doctor_id
      LEFT JOIN users du ON du.id = doc.user_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      sql += ' AND (p.patient_code LIKE ? OR COALESCE(p.full_name, pu.full_name) LIKE ? OR l.test_name LIKE ? OR l.test_category LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status) {
      sql += ' AND l.status = ?';
      params.push(status.toUpperCase());
    }
    if (patientId) {
      sql += ' AND l.patient_id = ?';
      params.push(Number(patientId));
    }

    sql += ' ORDER BY l.id DESC LIMIT 300';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load laboratory orders' });
  }
});

router.get('/lab_orders/:id', allow('ADMIN', 'DOCTOR', 'LAB_TECHNICIAN', 'NURSE'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT l.*,
              p.patient_code,
              COALESCE(p.full_name, pu.full_name) AS patient_name,
              COALESCE(p.phone, pu.phone) AS patient_phone,
              p.gender, p.blood_group, p.date_of_birth,
              ou.full_name AS ordered_by_name,
              du.full_name AS doctor_name
       FROM lab_orders l
       JOIN patients p ON p.id = l.patient_id
       LEFT JOIN users pu ON pu.id = p.user_id
       LEFT JOIN users ou ON ou.id = l.ordered_by
       LEFT JOIN doctors doc ON doc.id = l.doctor_id
       LEFT JOIN users du ON du.id = doc.user_id
       WHERE l.id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Lab order not found' });
    res.json({ data: rows[0] });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load lab order' });
  }
});

router.post('/lab_orders', allow('ADMIN', 'DOCTOR', 'LAB_TECHNICIAN'), async (req, res) => {
  try {
    const patient_id = Number(req.body.patient_id);
    const doctor_id = req.body.doctor_id ? Number(req.body.doctor_id) : (req.user.doctor_id || null);
    const lab_test_id = req.body.lab_test_id ? Number(req.body.lab_test_id) : null;
    let test_name = cleanStr(req.body.test_name);
    let test_category = cleanStr(req.body.test_category);
    let normal_range = cleanStr(req.body.normal_range);
    let fee = req.body.fee !== undefined && req.body.fee !== '' ? Number(req.body.fee) : 0;
    const instructions = cleanStr(req.body.instructions);
    const status = VALID_STATUSES.includes(String(req.body.status || '').toUpperCase())
      ? String(req.body.status).toUpperCase()
      : 'REQUESTED';

    if (!patient_id) return res.status(400).json({ message: 'Patient is required' });

    if (lab_test_id) {
      const [tests] = await pool.execute('SELECT * FROM lab_tests WHERE id = ?', [lab_test_id]);
      if (tests.length) {
        test_name = test_name || tests[0].name;
        test_category = test_category || tests[0].category;
        normal_range = normal_range || tests[0].normal_range;
        if (!req.body.fee && req.body.fee !== 0) fee = Number(tests[0].fee);
      }
    }

    if (!test_name) return res.status(400).json({ message: 'Test name is required' });
    if (!isNonNegNumber(fee)) return res.status(400).json({ message: 'Invalid test fee' });

    const [result] = await pool.execute(
      `INSERT INTO lab_orders (patient_id, doctor_id, ordered_by, lab_test_id, test_name, test_category, normal_range, instructions, status, fee, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [patient_id, doctor_id, req.user.id, lab_test_id, test_name, test_category, normal_range, instructions, status, fee, status === 'COMPLETED' ? new Date() : null]
    );

    await logAudit(req, {
      action: 'CREATE',
      resource: 'lab_orders',
      resourceId: result.insertId,
      details: { patient_id, test_name }
    });
    res.status(201).json({ message: 'Laboratory order created', id: result.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not create laboratory order' });
  }
});

async function updateLabOrder(req, res) {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM lab_orders WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Lab order not found' });

    const cur = existing[0];
    const status = req.body.status ? String(req.body.status).toUpperCase() : cur.status;
    if (!VALID_STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid lab order status' });

    const test_name = cleanStr(req.body.test_name) ?? cur.test_name;
    const test_category = req.body.test_category !== undefined ? cleanStr(req.body.test_category) : cur.test_category;
    const normal_range = req.body.normal_range !== undefined ? cleanStr(req.body.normal_range) : cur.normal_range;
    const instructions = req.body.instructions !== undefined ? cleanStr(req.body.instructions) : cur.instructions;
    const result_value = req.body.result_value !== undefined ? cleanStr(req.body.result_value) : cur.result_value;
    const result_text = req.body.result_text !== undefined ? cleanStr(req.body.result_text) : cur.result_text;
    const result_file_url = req.body.result_file_url !== undefined ? cleanStr(req.body.result_file_url) : cur.result_file_url;
    const fee = req.body.fee !== undefined && req.body.fee !== '' ? Number(req.body.fee) : cur.fee;
    const completed_at = status === 'COMPLETED' ? (cur.completed_at || new Date()) : (status === 'CANCELLED' ? null : cur.completed_at);

    await pool.execute(
      `UPDATE lab_orders
       SET test_name = ?, test_category = ?, normal_range = ?, instructions = ?, status = ?,
           result_value = ?, result_text = ?, result_file_url = ?, fee = ?, completed_at = ?
       WHERE id = ?`,
      [test_name, test_category, normal_range, instructions, status, result_value, result_text, result_file_url, fee, completed_at, id]
    );
    await logAudit(req, { action: 'UPDATE', resource: 'lab_orders', resourceId: id, details: { status, result_value } });
    res.json({ message: 'Laboratory order updated' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update laboratory order' });
  }
}

router.put('/lab_orders/:id', allow('ADMIN', 'DOCTOR', 'LAB_TECHNICIAN'), updateLabOrder);
router.patch('/lab_orders/:id', allow('ADMIN', 'DOCTOR', 'LAB_TECHNICIAN'), updateLabOrder);

router.post('/lab_orders/:id/report', allow('ADMIN', 'LAB_TECHNICIAN', 'DOCTOR'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT id FROM lab_orders WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Lab order not found' });

    const { fileName, fileDataBase64 } = req.body;
    if (!fileName || !fileDataBase64) {
      return res.status(400).json({ message: 'fileName and fileDataBase64 are required' });
    }

    const ext = path.extname(String(fileName)).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return res.status(400).json({ message: 'Unsupported file type. Allowed: PDF, PNG, JPG, JPEG, TXT' });
    }

    const cleanBase64 = String(fileDataBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ message: 'Report file must be non-empty and under 5 MB' });
    }

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const safeName = `lab_${id}_${Date.now()}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, safeName), buffer);

    const fileUrl = `/uploads/reports/${safeName}`;
    await pool.execute(
      'UPDATE lab_orders SET result_file_url = ?, report_file_name = ? WHERE id = ?',
      [fileUrl, path.basename(String(fileName)).slice(0, 200), id]
    );
    await logAudit(req, { action: 'UPLOAD_REPORT', resource: 'lab_orders', resourceId: id, details: { fileUrl } });
    res.json({ message: 'Lab report uploaded successfully', result_file_url: fileUrl, report_file_name: path.basename(String(fileName)) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not upload report' });
  }
});

router.delete('/lab_orders/:id', allow('ADMIN', 'LAB_TECHNICIAN'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT status FROM lab_orders WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Lab order not found' });
    if (existing[0].status === 'COMPLETED' && req.user.normalizedRole !== 'ADMIN') {
      return res.status(409).json({ message: 'Completed lab reports can only be deleted by an Administrator' });
    }
    await pool.execute('DELETE FROM lab_orders WHERE id = ?', [id]);
    await logAudit(req, { action: 'DELETE', resource: 'lab_orders', resourceId: id });
    res.json({ message: 'Laboratory order deleted' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete lab order' });
  }
});

module.exports = router;

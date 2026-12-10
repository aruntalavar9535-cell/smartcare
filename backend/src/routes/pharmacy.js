const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isNonNegNumber, isPosInt, toMySQLDate } = require('../utils/validators');

router.get('/medicines', allow('ADMIN', 'PHARMACIST', 'DOCTOR', 'NURSE'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const category = cleanStr(req.query.category);
    const lowStock = req.query.low_stock === 'true';
    const expiring = req.query.expiring === 'true';

    let sql = `
      SELECT *,
             (quantity <= reorder_level) AS is_low_stock,
             (expiry_date IS NOT NULL AND expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)) AS is_expiring_soon,
             (expiry_date IS NOT NULL AND expiry_date < CURDATE()) AS is_expired
      FROM medicines
      WHERE is_active = 1
    `;
    const params = [];

    if (search) {
      sql += ' AND (name LIKE ? OR category LIKE ? OR batch_number LIKE ? OR manufacturer LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (category) {
      sql += ' AND category = ?';
      params.push(category);
    }
    if (lowStock) {
      sql += ' AND quantity <= reorder_level';
    }
    if (expiring) {
      sql += ' AND expiry_date IS NOT NULL AND expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)';
    }

    sql += ' ORDER BY id DESC';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load medicines' });
  }
});

router.get('/medicines/alerts', allow('ADMIN', 'PHARMACIST', 'DOCTOR', 'NURSE'), async (req, res) => {
  try {
    const [lowStock] = await pool.query(
      'SELECT * FROM medicines WHERE is_active = 1 AND quantity <= reorder_level ORDER BY quantity ASC'
    );
    const [expiring] = await pool.query(
      'SELECT * FROM medicines WHERE is_active = 1 AND expiry_date IS NOT NULL AND expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) ORDER BY expiry_date ASC'
    );
    res.json({ lowStock, expiring });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load pharmacy alerts' });
  }
});

router.get('/medicines/dispenses', allow('ADMIN', 'PHARMACIST'), async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT md.*, m.name AS medicine_name, m.batch_number,
             p.patient_code, COALESCE(p.full_name, pu.full_name) AS patient_name,
             u.full_name AS dispensed_by_name
      FROM medicine_dispenses md
      JOIN medicines m ON m.id = md.medicine_id
      LEFT JOIN patients p ON p.id = md.patient_id
      LEFT JOIN users pu ON pu.id = p.user_id
      LEFT JOIN users u ON u.id = md.dispensed_by
      ORDER BY md.id DESC
      LIMIT 200
    `);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load dispense records' });
  }
});

router.post('/medicines', allow('ADMIN', 'PHARMACIST'), async (req, res) => {
  try {
    const name = cleanStr(req.body.name);
    const category = cleanStr(req.body.category) || 'General';
    const manufacturer = cleanStr(req.body.manufacturer);
    const description = cleanStr(req.body.description);
    const batch_number = cleanStr(req.body.batch_number);
    const quantity = Number(req.body.quantity ?? 0);
    const reorder_level = Number(req.body.reorder_level ?? 10);
    const unit_price = Number(req.body.unit_price ?? 0);
    const expiry_date = toMySQLDate(req.body.expiry_date);

    if (!name) return res.status(400).json({ message: 'Medicine name is required' });
    if (!isNonNegNumber(quantity) || !isNonNegNumber(reorder_level) || !isNonNegNumber(unit_price)) {
      return res.status(400).json({ message: 'Quantity, reorder level, and unit price must be non-negative numbers' });
    }

    const [result] = await pool.execute(
      `INSERT INTO medicines (name, category, manufacturer, description, batch_number, quantity, reorder_level, unit_price, expiry_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, category, manufacturer, description, batch_number, Math.floor(quantity), Math.floor(reorder_level), unit_price, expiry_date]
    );
    await logAudit(req, { action: 'CREATE', resource: 'medicines', resourceId: result.insertId, details: { name, quantity } });
    res.status(201).json({ message: 'Medicine added successfully', id: result.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not add medicine' });
  }
});

async function updateMedicine(req, res) {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM medicines WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Medicine not found' });

    const cur = existing[0];
    const name = cleanStr(req.body.name) ?? cur.name;
    const category = req.body.category !== undefined ? cleanStr(req.body.category) : cur.category;
    const manufacturer = req.body.manufacturer !== undefined ? cleanStr(req.body.manufacturer) : cur.manufacturer;
    const description = req.body.description !== undefined ? cleanStr(req.body.description) : cur.description;
    const batch_number = req.body.batch_number !== undefined ? cleanStr(req.body.batch_number) : cur.batch_number;
    const quantity = req.body.quantity !== undefined && req.body.quantity !== '' ? Number(req.body.quantity) : cur.quantity;
    const reorder_level = req.body.reorder_level !== undefined && req.body.reorder_level !== '' ? Number(req.body.reorder_level) : cur.reorder_level;
    const unit_price = req.body.unit_price !== undefined && req.body.unit_price !== '' ? Number(req.body.unit_price) : cur.unit_price;
    const expiry_date = req.body.expiry_date !== undefined ? toMySQLDate(req.body.expiry_date) : toMySQLDate(cur.expiry_date);

    if (!isNonNegNumber(quantity) || !isNonNegNumber(reorder_level) || !isNonNegNumber(unit_price)) {
      return res.status(400).json({ message: 'Quantity, reorder level, and price must be non-negative' });
    }

    await pool.execute(
      `UPDATE medicines
       SET name = ?, category = ?, manufacturer = ?, description = ?, batch_number = ?, quantity = ?, reorder_level = ?, unit_price = ?, expiry_date = ?
       WHERE id = ?`,
      [name, category, manufacturer, description, batch_number, Math.floor(quantity), Math.floor(reorder_level), unit_price, expiry_date, id]
    );
    await logAudit(req, { action: 'UPDATE', resource: 'medicines', resourceId: id, details: { name, quantity } });
    res.json({ message: 'Medicine updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not update medicine' });
  }
}

router.put('/medicines/:id', allow('ADMIN', 'PHARMACIST'), updateMedicine);
router.patch('/medicines/:id', allow('ADMIN', 'PHARMACIST'), updateMedicine);

router.post('/medicines/:id/dispense', allow('ADMIN', 'PHARMACIST'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const quantity = Number(req.body.quantity);
    const patient_id = req.body.patient_id ? Number(req.body.patient_id) : null;
    const prescription_id = req.body.prescription_id ? Number(req.body.prescription_id) : null;
    const notes = cleanStr(req.body.notes);

    if (!isPosInt(quantity)) {
      return res.status(400).json({ message: 'Dispense quantity must be a positive whole number' });
    }

    await conn.beginTransaction();
    const [rows] = await conn.execute('SELECT * FROM medicines WHERE id = ? AND is_active = 1 FOR UPDATE', [id]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ message: 'Medicine not found' });
    }
    const med = rows[0];
    if (med.expiry_date && new Date(med.expiry_date) < new Date(new Date().toISOString().slice(0, 10))) {
      await conn.rollback();
      return res.status(400).json({ message: `Cannot dispense ${med.name}: batch expired on ${toMySQLDate(med.expiry_date)}` });
    }
    if (med.quantity < quantity) {
      await conn.rollback();
      return res.status(400).json({ message: `Insufficient stock for ${med.name}. Available: ${med.quantity}` });
    }

    const totalAmount = Number((Number(med.unit_price) * quantity).toFixed(2));
    await conn.execute('UPDATE medicines SET quantity = quantity - ? WHERE id = ?', [quantity, id]);

    const [dispRes] = await conn.execute(
      `INSERT INTO medicine_dispenses (medicine_id, patient_id, prescription_id, quantity, unit_price, total_amount, dispensed_by, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, patient_id, prescription_id, quantity, med.unit_price, totalAmount, req.user.id, notes]
    );

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'DISPENSE',
      resource: 'medicines',
      resourceId: id,
      details: { quantity, patient_id, totalAmount, dispenseId: dispRes.insertId }
    });
    await conn.commit();

    res.status(201).json({
      message: `Dispensed ${quantity} unit(s) of ${med.name}`,
      remaining_quantity: med.quantity - quantity,
      total_amount: totalAmount
    });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not dispense medicine' });
  } finally {
    conn.release();
  }
});

router.delete('/medicines/:id', allow('ADMIN', 'PHARMACIST'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await pool.execute('SELECT * FROM medicines WHERE id = ?', [id]);
    if (!existing.length) return res.status(404).json({ message: 'Medicine not found' });

    const [[dispRefs]] = await pool.execute('SELECT COUNT(*) AS c FROM medicine_dispenses WHERE medicine_id = ?', [id]);
    const [[rxRefs]] = await pool.execute('SELECT COUNT(*) AS c FROM prescription_items WHERE medicine_id = ?', [id]);

    if (dispRefs.c > 0 || rxRefs.c > 0) {
      await pool.execute('UPDATE medicines SET is_active = 0 WHERE id = ?', [id]);
      await logAudit(req, { action: 'ARCHIVE', resource: 'medicines', resourceId: id, details: { name: existing[0].name } });
      return res.json({ message: 'Medicine archived safely because dispense/prescription history references it' });
    }

    await pool.execute('DELETE FROM medicines WHERE id = ?', [id]);
    await logAudit(req, { action: 'DELETE', resource: 'medicines', resourceId: id, details: { name: existing[0].name } });
    res.json({ message: 'Medicine deleted successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete medicine' });
  }
});

module.exports = router;

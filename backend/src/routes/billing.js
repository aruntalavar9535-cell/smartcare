const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');
const { cleanStr, isNonNegNumber } = require('../utils/validators');

const VALID_METHODS = ['CASH', 'CARD', 'UPI', 'BANK_TRANSFER', 'INSURANCE'];
const VALID_ITEM_TYPES = ['CONSULTATION', 'LABORATORY', 'PHARMACY', 'ADDITIONAL'];

async function generateInvoiceNumber(conn) {
  const year = new Date().getFullYear();
  const prefix = `INV-${year}-`;
  const [rows] = await conn.execute(
    'SELECT invoice_number FROM invoices WHERE invoice_number LIKE ? ORDER BY id DESC LIMIT 1',
    [`${prefix}%`]
  );
  let seq = 1;
  if (rows.length) {
    const tail = Number(rows[0].invoice_number.replace(prefix, ''));
    if (Number.isFinite(tail) && tail >= 1) seq = tail + 1;
  } else {
    const [[cnt]] = await conn.execute('SELECT COALESCE(MAX(id), 0) AS m FROM invoices');
    seq = (cnt.m || 0) + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

function computeInvoiceStatus(total, paidAmount, requestedStatus) {
  if (requestedStatus === 'VOID') return 'VOID';
  if (paidAmount <= 0) return 'UNPAID';
  if (paidAmount >= total) return 'PAID';
  return 'PARTIAL';
}

router.get('/invoices', allow('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const search = cleanStr(req.query.search);
    const status = cleanStr(req.query.status);
    const patientId = cleanStr(req.query.patient_id);

    let sql = `
      SELECT inv.*,
             GREATEST(inv.total - inv.paid_amount, 0) AS balance_due,
             p.patient_code,
             COALESCE(p.full_name, pu.full_name) AS patient_name,
             COALESCE(p.phone, pu.phone) AS patient_phone,
             (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = inv.id) AS item_count
      FROM invoices inv
      JOIN patients p ON p.id = inv.patient_id
      LEFT JOIN users pu ON pu.id = p.user_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      sql += ' AND (inv.invoice_number LIKE ? OR p.patient_code LIKE ? OR COALESCE(p.full_name, pu.full_name) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status) {
      sql += ' AND inv.status = ?';
      params.push(status.toUpperCase());
    }
    if (patientId) {
      sql += ' AND inv.patient_id = ?';
      params.push(Number(patientId));
    }

    sql += ' ORDER BY inv.id DESC LIMIT 300';
    const [rows] = await pool.execute(sql, params);
    res.json({ data: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load invoices' });
  }
});

router.get('/invoices/:id', allow('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute(
      `SELECT inv.*,
              GREATEST(inv.total - inv.paid_amount, 0) AS balance_due,
              p.patient_code,
              COALESCE(p.full_name, pu.full_name) AS patient_name,
              COALESCE(p.phone, pu.phone) AS patient_phone,
              COALESCE(p.email, pu.email) AS patient_email,
              p.address AS patient_address
       FROM invoices inv
       JOIN patients p ON p.id = inv.patient_id
       LEFT JOIN users pu ON pu.id = p.user_id
       WHERE inv.id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Invoice not found' });

    const [items] = await pool.execute('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC', [id]);
    const [payments] = await pool.execute(
      `SELECT pay.*, u.full_name AS received_by_name
       FROM payments pay
       LEFT JOIN users u ON u.id = pay.received_by
       WHERE pay.invoice_id = ?
       ORDER BY pay.paid_at DESC`,
      [id]
    );

    res.json({ data: { ...rows[0], items, payments } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not load invoice details' });
  }
});

router.post('/invoices', allow('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const patient_id = Number(req.body.patient_id);
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const tax = Number(req.body.tax ?? 0);
    const discount = Number(req.body.discount ?? 0);
    const notes = cleanStr(req.body.notes);
    const initialPayment = req.body.initial_payment;

    if (!patient_id) return res.status(400).json({ message: 'Patient is required' });
    const validItems = items.filter(it => cleanStr(it?.description) && isNonNegNumber(it?.unit_price));
    if (!validItems.length) {
      return res.status(400).json({ message: 'Add at least one billing line item' });
    }
    if (!isNonNegNumber(tax) || !isNonNegNumber(discount)) {
      return res.status(400).json({ message: 'Tax and discount must be non-negative numbers' });
    }

    let subtotal = 0;
    const normalizedItems = validItems.map(it => {
      const qty = Number(it.quantity) > 0 ? Number(it.quantity) : 1;
      const unitPrice = Number(it.unit_price);
      const amount = Number((qty * unitPrice).toFixed(2));
      subtotal += amount;
      const itemType = VALID_ITEM_TYPES.includes(String(it.item_type || '').toUpperCase())
        ? String(it.item_type).toUpperCase()
        : 'ADDITIONAL';
      return {
        item_type: itemType,
        description: cleanStr(it.description),
        quantity: qty,
        unit_price: unitPrice,
        amount
      };
    });

    subtotal = Number(subtotal.toFixed(2));
    const total = Number(Math.max(0, subtotal + tax - discount).toFixed(2));

    await conn.beginTransaction();

    const [pat] = await conn.execute('SELECT id FROM patients WHERE id = ?', [patient_id]);
    if (!pat.length) {
      await conn.rollback();
      return res.status(400).json({ message: 'Selected patient not found' });
    }

    let invoice_number = cleanStr(req.body.invoice_number);
    if (!invoice_number) {
      invoice_number = await generateInvoiceNumber(conn);
    } else {
      const [dup] = await conn.execute('SELECT id FROM invoices WHERE invoice_number = ?', [invoice_number]);
      if (dup.length) {
        await conn.rollback();
        return res.status(409).json({ message: 'Invoice number already exists' });
      }
    }

    let paidAmount = 0;
    if (initialPayment && Number(initialPayment.amount) > 0) {
      paidAmount = Math.min(total, Number(Number(initialPayment.amount).toFixed(2)));
    }
    const status = computeInvoiceStatus(total, paidAmount);

    const [invRes] = await conn.execute(
      `INSERT INTO invoices (invoice_number, patient_id, subtotal, tax, discount, total, paid_amount, status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [invoice_number, patient_id, subtotal, tax, discount, total, paidAmount, status, notes, req.user.id]
    );

    for (const item of normalizedItems) {
      await conn.execute(
        `INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, amount)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [invRes.insertId, item.item_type, item.description, item.quantity, item.unit_price, item.amount]
      );
    }

    if (paidAmount > 0) {
      const method = VALID_METHODS.includes(String(initialPayment.method || '').toUpperCase())
        ? String(initialPayment.method).toUpperCase()
        : 'CASH';
      await conn.execute(
        `INSERT INTO payments (invoice_id, amount, method, reference_number, received_by)
         VALUES (?, ?, ?, ?, ?)`,
        [invRes.insertId, paidAmount, method, cleanStr(initialPayment.reference_number), req.user.id]
      );
    }

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'CREATE',
      resource: 'invoices',
      resourceId: invRes.insertId,
      details: { invoice_number, patient_id, total, paidAmount, status }
    });
    await conn.commit();

    res.status(201).json({
      message: 'Invoice generated successfully',
      id: invRes.insertId,
      invoice_number,
      total,
      status
    });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not generate invoice' });
  } finally {
    conn.release();
  }
});

router.post('/invoices/:id/payments', allow('ADMIN', 'RECEPTIONIST'), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const amount = Number(req.body.amount);
    const method = String(req.body.method || '').toUpperCase();
    const reference_number = cleanStr(req.body.reference_number);

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Payment amount must be greater than zero' });
    }
    if (!VALID_METHODS.includes(method)) {
      return res.status(400).json({ message: 'Invalid payment method' });
    }

    await conn.beginTransaction();
    const [invRows] = await conn.execute('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [id]);
    if (!invRows.length) {
      await conn.rollback();
      return res.status(404).json({ message: 'Invoice not found' });
    }
    const inv = invRows[0];
    if (inv.status === 'VOID') {
      await conn.rollback();
      return res.status(400).json({ message: 'Cannot record payment on a voided invoice' });
    }

    const balance = Number((Number(inv.total) - Number(inv.paid_amount)).toFixed(2));
    if (balance <= 0) {
      await conn.rollback();
      return res.status(400).json({ message: 'Invoice is already fully paid' });
    }
    if (amount > balance + 0.01) {
      await conn.rollback();
      return res.status(400).json({ message: `Payment exceeds remaining balance (${balance.toFixed(2)})` });
    }

    const appliedAmount = Math.min(balance, Number(amount.toFixed(2)));
    const newPaid = Number((Number(inv.paid_amount) + appliedAmount).toFixed(2));
    const newStatus = computeInvoiceStatus(Number(inv.total), newPaid);

    await conn.execute(
      'INSERT INTO payments (invoice_id, amount, method, reference_number, received_by) VALUES (?, ?, ?, ?, ?)',
      [id, appliedAmount, method, reference_number, req.user.id]
    );
    await conn.execute('UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?', [newPaid, newStatus, id]);

    await logAudit(conn, {
      user: req.user,
      ip: req.ip,
      action: 'PAYMENT',
      resource: 'invoices',
      resourceId: id,
      details: { amount: appliedAmount, method, newStatus }
    });
    await conn.commit();

    res.status(201).json({
      message: 'Payment recorded successfully',
      paid_amount: newPaid,
      status: newStatus,
      balance_due: Number((Number(inv.total) - newPaid).toFixed(2))
    });
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.status(500).json({ message: 'Could not record payment' });
  } finally {
    conn.release();
  }
});

router.patch('/invoices/:id/void', allow('ADMIN'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute('SELECT status, paid_amount FROM invoices WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ message: 'Invoice not found' });
    if (Number(rows[0].paid_amount) > 0) {
      return res.status(409).json({ message: 'Cannot void an invoice with recorded payments' });
    }
    await pool.execute("UPDATE invoices SET status = 'VOID' WHERE id = ?", [id]);
    await logAudit(req, { action: 'VOID', resource: 'invoices', resourceId: id });
    res.json({ message: 'Invoice marked as VOID' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not void invoice' });
  }
});

router.delete('/invoices/:id', allow('ADMIN'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [rows] = await pool.execute('SELECT status, paid_amount FROM invoices WHERE id = ?', [id]);
    if (!rows.length) return res.status(404).json({ message: 'Invoice not found' });
    const [[payCount]] = await pool.execute('SELECT COUNT(*) AS c FROM payments WHERE invoice_id = ?', [id]);
    if (payCount.c > 0 || Number(rows[0].paid_amount) > 0) {
      return res.status(409).json({ message: 'Cannot delete an invoice that has payment transactions' });
    }
    await pool.execute('DELETE FROM invoices WHERE id = ?', [id]);
    await logAudit(req, { action: 'DELETE', resource: 'invoices', resourceId: id });
    res.json({ message: 'Invoice deleted successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Could not delete invoice' });
  }
});

module.exports = router;

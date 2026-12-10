const router = require('express').Router();
const pool = require('../config/db');

router.get('/dashboard', async (req, res) => {
  try {
    const [[patientsRow]] = await pool.query('SELECT COUNT(*) AS total FROM patients');
    const [[doctorsRow]] = await pool.query('SELECT COUNT(*) AS total FROM doctors WHERE is_active = 1');
    const [[allDoctorsRow]] = await pool.query('SELECT COUNT(*) AS total FROM doctors');
    const [[departmentsRow]] = await pool.query('SELECT COUNT(*) AS total FROM departments');
    const [[appointmentsRow]] = await pool.query('SELECT COUNT(*) AS total FROM appointments');
    const [[todayApptRow]] = await pool.query(
      'SELECT COUNT(*) AS total FROM appointments WHERE DATE(appointment_at) = CURDATE()'
    );
    const [[staffRow]] = await pool.query('SELECT COUNT(*) AS total FROM staff WHERE is_active = 1');
    const [[revenueRow]] = await pool.query(
      `SELECT
         COALESCE((SELECT SUM(amount) FROM payments), 0) AS collected_payments,
         COALESCE((SELECT SUM(total) FROM invoices WHERE status <> 'VOID'), 0) AS total_billed,
         COALESCE((SELECT SUM(amount) FROM payments WHERE MONTH(paid_at) = MONTH(CURDATE()) AND YEAR(paid_at) = YEAR(CURDATE())), 0) AS monthly_collected,
         COALESCE((SELECT SUM(total) FROM invoices WHERE status <> 'VOID' AND MONTH(created_at) = MONTH(CURDATE()) AND YEAR(created_at) = YEAR(CURDATE())), 0) AS monthly_billed`
    );
    const [[pendingInvRow]] = await pool.query(
      `SELECT COUNT(*) AS total, COALESCE(SUM(GREATEST(total - paid_amount, 0)), 0) AS pending_amount
       FROM invoices
       WHERE status IN ('UNPAID', 'PARTIAL')`
    );
    const [[lowStockRow]] = await pool.query(
      'SELECT COUNT(*) AS total FROM medicines WHERE is_active = 1 AND quantity <= reorder_level'
    );
    const [[pendingLabRow]] = await pool.query(
      "SELECT COUNT(*) AS total FROM lab_orders WHERE status IN ('REQUESTED', 'SAMPLE_COLLECTED', 'PROCESSING')"
    );

    // Monthly patient registrations (last 6 months)
    const [monthlyPatients] = await pool.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym,
             DATE_FORMAT(created_at, '%b %Y') AS label,
             COUNT(*) AS count
      FROM patients
      WHERE created_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
      GROUP BY ym, label
      ORDER BY ym ASC
    `);

    // Monthly revenue (payments collected + billed per month, last 6 months)
    const [monthlyRevenueRows] = await pool.query(`
      SELECT ym, label, SUM(collected) AS revenue, SUM(billed) AS billed
      FROM (
        SELECT DATE_FORMAT(paid_at, '%Y-%m') AS ym,
               DATE_FORMAT(paid_at, '%b %Y') AS label,
               amount AS collected,
               0 AS billed
        FROM payments
        WHERE paid_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
        UNION ALL
        SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym,
               DATE_FORMAT(created_at, '%b %Y') AS label,
               0 AS collected,
               total AS billed
        FROM invoices
        WHERE status <> 'VOID'
          AND created_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
      ) t
      GROUP BY ym, label
      ORDER BY ym ASC
    `);

    // Appointment statistics by status
    const [appointmentStats] = await pool.query(`
      SELECT status, COUNT(*) AS count
      FROM appointments
      GROUP BY status
    `);

    // Department-wise patient & appointment distribution
    const [departmentDistribution] = await pool.query(`
      SELECT dep.id, dep.name,
             COUNT(DISTINCT a.patient_id) AS patient_count,
             COUNT(a.id) AS appointment_count,
             COUNT(DISTINCT doc.id) AS doctor_count
      FROM departments dep
      LEFT JOIN doctors doc ON doc.department_id = dep.id
      LEFT JOIN appointments a ON (a.department_id = dep.id OR a.doctor_id = doc.id)
      GROUP BY dep.id, dep.name
      ORDER BY patient_count DESC, appointment_count DESC, dep.id ASC
    `);

    const [recentAppointments] = await pool.query(`
      SELECT a.id, a.appointment_at, a.status, a.reason,
             p.id AS patient_id, p.patient_code,
             COALESCE(p.full_name, pu.full_name) AS patient_name,
             du.full_name AS doctor_name,
             dep.name AS department_name
      FROM appointments a
      JOIN patients p ON p.id = a.patient_id
      LEFT JOIN users pu ON pu.id = p.user_id
      JOIN doctors doc ON doc.id = a.doctor_id
      JOIN users du ON du.id = doc.user_id
      LEFT JOIN departments dep ON dep.id = COALESCE(a.department_id, doc.department_id)
      ORDER BY a.appointment_at DESC
      LIMIT 8
    `);

    const [lowStockList] = await pool.query(`
      SELECT id, name, category, quantity, reorder_level, expiry_date
      FROM medicines
      WHERE is_active = 1 AND quantity <= reorder_level
      ORDER BY quantity ASC
      LIMIT 5
    `);

    const totalRevenue = Number(revenueRow.collected_payments || 0) || Number(revenueRow.total_billed || 0);
    const monthlyBilling = Number(revenueRow.monthly_collected || 0) || Number(revenueRow.monthly_billed || 0);

    res.json({
      stats: {
        patients: patientsRow.total,
        doctors: doctorsRow.total,
        allDoctors: allDoctorsRow.total,
        departments: departmentsRow.total,
        totalAppointments: appointmentsRow.total,
        todayAppointments: todayApptRow.total,
        staff: staffRow.total,
        totalRevenue,
        collectedRevenue: Number(revenueRow.collected_payments || 0),
        totalBilled: Number(revenueRow.total_billed || 0),
        monthlyBilling,
        pendingInvoices: pendingInvRow.total,
        pendingAmount: Number(pendingInvRow.pending_amount || 0),
        lowStockMedicines: lowStockRow.total,
        pendingLabOrders: pendingLabRow.total
      },
      charts: {
        monthlyPatients,
        monthlyRevenue: monthlyRevenueRows,
        appointmentStats,
        departmentDistribution
      },
      recentAppointments,
      lowStockList
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Dashboard unavailable' });
  }
});

module.exports = router;

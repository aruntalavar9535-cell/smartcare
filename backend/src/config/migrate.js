const pool = require('./db');

async function columnExists(conn, tableName, columnName) {
  const [rows] = await conn.execute(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

async function addColumnIfMissing(conn, tableName, columnName, definition) {
  if (!(await columnExists(conn, tableName, columnName))) {
    await conn.query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

async function fkExists(conn, tableName, constraintName) {
  const [rows] = await conn.execute(
    `SELECT 1 FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    [tableName, constraintName]
  );
  return rows.length > 0;
}

async function addFkIfMissing(conn, tableName, constraintName, sql) {
  if (!(await fkExists(conn, tableName, constraintName))) {
    await conn.query(`ALTER TABLE ${tableName} ADD CONSTRAINT ${constraintName} ${sql}`);
  }
}

const migrations = [
  {
    id: '001_upgrade_hms_v2',
    description: 'Upgrade SmartCare HMS tables for full multi-specialty hospital operations',
    async up(conn) {
      // 1. Users: support LAB_TECHNICIAN alongside existing roles + audit timestamps
      await conn.query(
        `ALTER TABLE users MODIFY COLUMN role ENUM('ADMIN','RECEPTIONIST','DOCTOR','NURSE','PHARMACIST','LAB_TECH','LAB_TECHNICIAN','PATIENT') NOT NULL`
      );
      await addColumnIfMissing(conn, 'users', 'last_login_at', 'DATETIME NULL');
      await addColumnIfMissing(conn, 'users', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

      // 2. Departments: active flag & updated_at, preserve existing 12 departments
      await addColumnIfMissing(conn, 'departments', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE');
      await addColumnIfMissing(conn, 'departments', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      await conn.query(`
        INSERT IGNORE INTO departments(name, description) VALUES
        ('General Medicine','Diagnosis and primary medical care'),
        ('Cardiology','Heart and cardiovascular care'),
        ('Neurology','Brain and nervous system care'),
        ('Orthopedics','Bones, joints and musculoskeletal care'),
        ('Pediatrics','Medical care for infants and children'),
        ('Gynecology','Women health services'),
        ('Dermatology','Skin, hair and nail care'),
        ('ENT','Ear, nose and throat care'),
        ('Ophthalmology','Eye care'),
        ('Emergency Medicine','Emergency and urgent care'),
        ('Radiology','Medical imaging'),
        ('Dentistry','Oral and dental care')
      `);

      // 3. Doctors: active status, license, experience, bio, timestamps
      await addColumnIfMissing(conn, 'doctors', 'license_number', 'VARCHAR(80) NULL');
      await addColumnIfMissing(conn, 'doctors', 'experience_years', 'INT UNSIGNED NOT NULL DEFAULT 0');
      await addColumnIfMissing(conn, 'doctors', 'bio', 'TEXT NULL');
      await addColumnIfMissing(conn, 'doctors', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE');
      await addColumnIfMissing(conn, 'doctors', 'created_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP');
      await addColumnIfMissing(conn, 'doctors', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

      // 4. Patients: direct demographics + medical history + active flag
      await addColumnIfMissing(conn, 'patients', 'full_name', 'VARCHAR(120) NULL AFTER patient_code');
      await addColumnIfMissing(conn, 'patients', 'phone', 'VARCHAR(25) NULL AFTER full_name');
      await addColumnIfMissing(conn, 'patients', 'email', 'VARCHAR(190) NULL AFTER phone');
      await addColumnIfMissing(conn, 'patients', 'medical_history', 'TEXT NULL AFTER allergies');
      await addColumnIfMissing(conn, 'patients', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE');
      await addColumnIfMissing(conn, 'patients', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      await conn.query(`
        UPDATE patients p
        LEFT JOIN users u ON u.id = p.user_id
        SET p.full_name = COALESCE(p.full_name, u.full_name),
            p.phone = COALESCE(p.phone, u.phone),
            p.email = COALESCE(p.email, u.email)
        WHERE p.user_id IS NOT NULL
      `);

      // 5. Appointments: department link, duration, notes
      await addColumnIfMissing(conn, 'appointments', 'department_id', 'BIGINT UNSIGNED NULL AFTER doctor_id');
      await addColumnIfMissing(conn, 'appointments', 'duration_minutes', 'INT UNSIGNED NOT NULL DEFAULT 30 AFTER appointment_at');
      await addColumnIfMissing(conn, 'appointments', 'notes', 'TEXT NULL AFTER reason');
      await addColumnIfMissing(conn, 'appointments', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      await addFkIfMissing(conn, 'appointments', 'fk_appointments_department', 'FOREIGN KEY (department_id) REFERENCES departments(id)');
      await conn.query(`
        UPDATE appointments a
        JOIN doctors d ON d.id = a.doctor_id
        SET a.department_id = d.department_id
        WHERE a.department_id IS NULL
      `);

      // 6. Prescriptions & prescription_items
      await addColumnIfMissing(conn, 'prescriptions', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      await addColumnIfMissing(conn, 'prescription_items', 'medicine_id', 'BIGINT UNSIGNED NULL AFTER prescription_id');
      await addColumnIfMissing(conn, 'prescription_items', 'quantity', 'INT UNSIGNED NOT NULL DEFAULT 1 AFTER duration');
      await addFkIfMissing(conn, 'prescription_items', 'fk_prescription_items_medicine', 'FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE SET NULL');

      // 7. Medicines & medicine_dispenses
      await addColumnIfMissing(conn, 'medicines', 'manufacturer', 'VARCHAR(120) NULL AFTER category');
      await addColumnIfMissing(conn, 'medicines', 'description', 'VARCHAR(500) NULL AFTER manufacturer');
      await addColumnIfMissing(conn, 'medicines', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE');
      await addColumnIfMissing(conn, 'medicines', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

      await conn.query(`
        CREATE TABLE IF NOT EXISTS medicine_dispenses (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          medicine_id BIGINT UNSIGNED NOT NULL,
          patient_id BIGINT UNSIGNED NULL,
          prescription_id BIGINT UNSIGNED NULL,
          quantity INT UNSIGNED NOT NULL,
          unit_price DECIMAL(10,2) NOT NULL DEFAULT 0,
          total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
          dispensed_by BIGINT UNSIGNED NULL,
          notes VARCHAR(500) NULL,
          dispensed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (medicine_id) REFERENCES medicines(id),
          FOREIGN KEY (patient_id) REFERENCES patients(id),
          FOREIGN KEY (prescription_id) REFERENCES prescriptions(id),
          FOREIGN KEY (dispensed_by) REFERENCES users(id)
        )
      `);

      // 8. Lab tests catalog & lab_orders enhancements
      await conn.query(`
        CREATE TABLE IF NOT EXISTS lab_tests (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(160) NOT NULL UNIQUE,
          category VARCHAR(100) NOT NULL DEFAULT 'General',
          normal_range VARCHAR(160) NULL,
          unit VARCHAR(40) NULL,
          fee DECIMAL(10,2) NOT NULL DEFAULT 0,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await conn.query(`
        INSERT IGNORE INTO lab_tests(name, category, normal_range, unit, fee) VALUES
        ('Complete Blood Count (CBC)', 'Hematology', 'WBC 4.0-11.0 / Hb 12-17', '10^9/L', 450.00),
        ('Lipid Profile', 'Biochemistry', 'Total Cholesterol < 200', 'mg/dL', 800.00),
        ('Fasting Blood Glucose', 'Biochemistry', '70 - 99', 'mg/dL', 250.00),
        ('HbA1c (Glycated Hemoglobin)', 'Biochemistry', '4.0 - 5.6', '%', 650.00),
        ('Liver Function Test (LFT)', 'Biochemistry', 'ALT 7-56 / AST 10-40', 'U/L', 900.00),
        ('Kidney Function Test (KFT)', 'Biochemistry', 'Creatinine 0.6 - 1.2', 'mg/dL', 850.00),
        ('Thyroid Profile (T3, T4, TSH)', 'Endocrinology', 'TSH 0.4 - 4.0', 'mIU/L', 750.00),
        ('Urine Routine & Microscopy', 'Pathology', 'Clear / Negative', '-', 300.00),
        ('12-Lead ECG', 'Cardiology', 'Normal Sinus Rhythm', 'bpm', 500.00),
        ('Chest X-Ray (PA View)', 'Radiology', 'Normal lung fields', '-', 700.00),
        ('Vitamin D (25-OH)', 'Biochemistry', '30 - 100', 'ng/mL', 1200.00),
        ('C-Reactive Protein (CRP)', 'Immunology', '< 5.0', 'mg/L', 550.00)
      `);

      await addColumnIfMissing(conn, 'lab_orders', 'doctor_id', 'BIGINT UNSIGNED NULL AFTER patient_id');
      await addColumnIfMissing(conn, 'lab_orders', 'lab_test_id', 'BIGINT UNSIGNED NULL AFTER ordered_by');
      await addColumnIfMissing(conn, 'lab_orders', 'test_category', 'VARCHAR(100) NULL AFTER test_name');
      await addColumnIfMissing(conn, 'lab_orders', 'normal_range', 'VARCHAR(160) NULL AFTER test_category');
      await addColumnIfMissing(conn, 'lab_orders', 'result_value', 'VARCHAR(160) NULL AFTER result_text');
      await addColumnIfMissing(conn, 'lab_orders', 'fee', 'DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER result_file_url');
      await addColumnIfMissing(conn, 'lab_orders', 'report_file_name', 'VARCHAR(255) NULL AFTER result_file_url');
      await addColumnIfMissing(conn, 'lab_orders', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      await addFkIfMissing(conn, 'lab_orders', 'fk_lab_orders_doctor', 'FOREIGN KEY (doctor_id) REFERENCES doctors(id)');
      await addFkIfMissing(conn, 'lab_orders', 'fk_lab_orders_test', 'FOREIGN KEY (lab_test_id) REFERENCES lab_tests(id) ON DELETE SET NULL');

      // 9. Invoices & invoice_items enhancements
      await addColumnIfMissing(conn, 'invoices', 'discount', 'DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER tax');
      await addColumnIfMissing(conn, 'invoices', 'paid_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER total');
      await addColumnIfMissing(conn, 'invoices', 'notes', 'TEXT NULL AFTER status');
      await addColumnIfMissing(conn, 'invoices', 'created_by', 'BIGINT UNSIGNED NULL AFTER notes');
      await addColumnIfMissing(conn, 'invoices', 'updated_at', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
      await addFkIfMissing(conn, 'invoices', 'fk_invoices_created_by', 'FOREIGN KEY (created_by) REFERENCES users(id)');
      await addColumnIfMissing(conn, 'invoice_items', 'item_type', "ENUM('CONSULTATION','LABORATORY','PHARMACY','ADDITIONAL') NOT NULL DEFAULT 'ADDITIONAL' AFTER invoice_id");

      // 10. Staff table
      await conn.query(`
        CREATE TABLE IF NOT EXISTS staff (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL UNIQUE,
          employee_code VARCHAR(30) NOT NULL UNIQUE,
          department_id BIGINT UNSIGNED NULL,
          designation VARCHAR(120) NOT NULL,
          shift VARCHAR(80) NULL,
          joining_date DATE NULL,
          salary DECIMAL(12,2) NOT NULL DEFAULT 0,
          address TEXT NULL,
          emergency_contact VARCHAR(120) NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id),
          FOREIGN KEY (department_id) REFERENCES departments(id)
        )
      `);

      // 11. Audit logs table
      await conn.query(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NULL,
          user_email VARCHAR(190) NULL,
          user_role VARCHAR(40) NULL,
          action VARCHAR(80) NOT NULL,
          resource VARCHAR(80) NOT NULL,
          resource_id VARCHAR(80) NULL,
          details TEXT NULL,
          ip_address VARCHAR(64) NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_audit_created (created_at),
          INDEX idx_audit_resource (resource, resource_id)
        )
      `);
    }
  }
];

async function runMigrations() {
  const conn = await pool.getConnection();
  try {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(120) PRIMARY KEY,
        description VARCHAR(255) NULL,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const [appliedRows] = await conn.query('SELECT id FROM schema_migrations');
    const applied = new Set(appliedRows.map(r => r.id));

    for (const migration of migrations) {
      if (applied.has(migration.id)) continue;
      await migration.up(conn);
      await conn.execute(
        'INSERT INTO schema_migrations (id, description) VALUES (?, ?)',
        [migration.id, migration.description]
      );
      console.log(`Applied migration: ${migration.id}`);
    }
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  runMigrations()
    .then(async () => {
      console.log('Migrations completed successfully.');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { runMigrations };

CREATE DATABASE IF NOT EXISTS smartcare_hms CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE smartcare_hms;

CREATE TABLE IF NOT EXISTS users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 full_name VARCHAR(120) NOT NULL,
 email VARCHAR(190) NOT NULL UNIQUE,
 phone VARCHAR(25),
 password_hash VARCHAR(255) NOT NULL,
 role ENUM('ADMIN','RECEPTIONIST','DOCTOR','NURSE','PHARMACIST','LAB_TECH','PATIENT') NOT NULL,
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS departments (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(120) NOT NULL UNIQUE,
 description VARCHAR(500),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS doctors (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL UNIQUE,
 department_id BIGINT UNSIGNED NOT NULL,
 specialization VARCHAR(120) NOT NULL,
 qualification VARCHAR(160),
 consultation_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
 availability VARCHAR(255),
 FOREIGN KEY (user_id) REFERENCES users(id),
 FOREIGN KEY (department_id) REFERENCES departments(id)
);
CREATE TABLE IF NOT EXISTS patients (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED UNIQUE,
 patient_code VARCHAR(30) NOT NULL UNIQUE,
 date_of_birth DATE,
 gender ENUM('MALE','FEMALE','OTHER','UNDISCLOSED') DEFAULT 'UNDISCLOSED',
 blood_group VARCHAR(5),
 address TEXT,
 emergency_contact VARCHAR(120),
 allergies TEXT,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS appointments (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 patient_id BIGINT UNSIGNED NOT NULL,
 doctor_id BIGINT UNSIGNED NOT NULL,
 appointment_at DATETIME NOT NULL,
 reason VARCHAR(500),
 status ENUM('BOOKED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW') DEFAULT 'BOOKED',
 created_by BIGINT UNSIGNED,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (patient_id) REFERENCES patients(id),
 FOREIGN KEY (doctor_id) REFERENCES doctors(id),
 FOREIGN KEY (created_by) REFERENCES users(id),
 INDEX idx_appointment_date (appointment_at),
 INDEX idx_appointment_doctor (doctor_id, appointment_at)
);
CREATE TABLE IF NOT EXISTS prescriptions (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 patient_id BIGINT UNSIGNED NOT NULL,
 doctor_id BIGINT UNSIGNED NOT NULL,
 appointment_id BIGINT UNSIGNED,
 diagnosis TEXT,
 notes TEXT,
 prescribed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (patient_id) REFERENCES patients(id),
 FOREIGN KEY (doctor_id) REFERENCES doctors(id),
 FOREIGN KEY (appointment_id) REFERENCES appointments(id)
);
CREATE TABLE IF NOT EXISTS prescription_items (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 prescription_id BIGINT UNSIGNED NOT NULL,
 medicine_name VARCHAR(160) NOT NULL,
 dosage VARCHAR(100),
 frequency VARCHAR(100),
 duration VARCHAR(100),
 instructions VARCHAR(500),
 FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS lab_orders (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 patient_id BIGINT UNSIGNED NOT NULL,
 ordered_by BIGINT UNSIGNED NOT NULL,
 test_name VARCHAR(160) NOT NULL,
 instructions TEXT,
 status ENUM('REQUESTED','SAMPLE_COLLECTED','PROCESSING','COMPLETED','CANCELLED') DEFAULT 'REQUESTED',
 result_text TEXT,
 result_file_url VARCHAR(500),
 ordered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 completed_at DATETIME,
 FOREIGN KEY (patient_id) REFERENCES patients(id),
 FOREIGN KEY (ordered_by) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS medicines (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(160) NOT NULL,
 category VARCHAR(100),
 batch_number VARCHAR(80),
 quantity INT UNSIGNED NOT NULL DEFAULT 0,
 reorder_level INT UNSIGNED NOT NULL DEFAULT 10,
 unit_price DECIMAL(10,2) NOT NULL DEFAULT 0,
 expiry_date DATE,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS invoices (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 invoice_number VARCHAR(40) NOT NULL UNIQUE,
 patient_id BIGINT UNSIGNED NOT NULL,
 subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
 tax DECIMAL(12,2) NOT NULL DEFAULT 0,
 total DECIMAL(12,2) NOT NULL DEFAULT 0,
 status ENUM('UNPAID','PARTIAL','PAID','VOID') DEFAULT 'UNPAID',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (patient_id) REFERENCES patients(id)
);
CREATE TABLE IF NOT EXISTS invoice_items (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 invoice_id BIGINT UNSIGNED NOT NULL,
 description VARCHAR(255) NOT NULL,
 quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
 unit_price DECIMAL(12,2) NOT NULL,
 amount DECIMAL(12,2) NOT NULL,
 FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS payments (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 invoice_id BIGINT UNSIGNED NOT NULL,
 amount DECIMAL(12,2) NOT NULL,
 method ENUM('CASH','CARD','UPI','BANK_TRANSFER','INSURANCE') NOT NULL,
 reference_number VARCHAR(120),
 received_by BIGINT UNSIGNED,
 paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (invoice_id) REFERENCES invoices(id),
 FOREIGN KEY (received_by) REFERENCES users(id)
);

INSERT IGNORE INTO departments(name,description) VALUES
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
('Dentistry','Oral and dental care');

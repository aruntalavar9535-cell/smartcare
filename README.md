# SmartCare HMS

A starter implementation for a multi-specialty Hospital Management System using React + Vite, Node.js + Express, and MySQL.

## Requirements
- Node.js 20+
- MySQL 8+

## Setup
1. Create a MySQL database and run `backend/database/schema.sql`.
2. Copy `backend/.env.example` to `backend/.env` and update credentials and JWT secret.
3. In `backend/`: `npm install`, `npm run seed`, then `npm run dev`.
4. In `frontend/`: `npm install`, copy `.env.example` to `.env`, then `npm run dev`.
5. Open the Vite URL (normally http://localhost:5173).

Seeded administrator: `admin@smartcare.local` / `Admin@12345`
Change this password immediately after first login. The seed script refuses to overwrite an existing admin.

## Included
- JWT authentication, bcrypt password hashing, role-based API authorization
- Departments, doctors, patients, appointments, prescriptions, lab orders, medicines, invoices
- React login and role-aware dashboard with CRUD screens for core records
- Parameterized SQL queries and basic request validation

## Important
This is an educational starter, not a certified clinical system. Before real hospital use, add formal security review, audit logging, backups, consent/privacy workflows, stronger validation, encryption at rest, disaster recovery, and applicable legal/regulatory compliance. Do not enter real patient data into a development deployment.

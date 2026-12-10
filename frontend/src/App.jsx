import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { Loader } from './components/UI';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import PatientsPage from './pages/PatientsPage';
import DoctorsPage from './pages/DoctorsPage';
import DepartmentsPage from './pages/DepartmentsPage';
import AppointmentsPage from './pages/AppointmentsPage';
import PrescriptionsPage from './pages/PrescriptionsPage';
import PharmacyPage from './pages/PharmacyPage';
import LaboratoryPage from './pages/LaboratoryPage';
import BillingPage from './pages/BillingPage';
import StaffPage from './pages/StaffPage';
import UsersSecurityPage from './pages/UsersSecurityPage';

function ProtectedRoute({ roles, children }) {
  const { token, user, checking, hasRole } = useAuth();
  if (checking) return <div className="full-center"><Loader text="Verifying session…" /></div>;
  if (!token || !user) return <Navigate to="/login" replace />;
  if (roles && !hasRole(...roles)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const { token, user, checking } = useAuth();

  if (checking) {
    return <div className="full-center"><Loader text="Initializing SmartCare HMS…" /></div>;
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={token && user ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        path="/*"
        element={(
          <ProtectedRoute>
            <Layout>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route
                  path="/patients"
                  element={<ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE']}><PatientsPage /></ProtectedRoute>}
                />
                <Route
                  path="/doctors"
                  element={<ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'DOCTOR']}><DoctorsPage /></ProtectedRoute>}
                />
                <Route
                  path="/departments"
                  element={<ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'DOCTOR']}><DepartmentsPage /></ProtectedRoute>}
                />
                <Route
                  path="/appointments"
                  element={<ProtectedRoute roles={['ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE']}><AppointmentsPage /></ProtectedRoute>}
                />
                <Route
                  path="/prescriptions"
                  element={<ProtectedRoute roles={['ADMIN', 'DOCTOR', 'PHARMACIST', 'NURSE']}><PrescriptionsPage /></ProtectedRoute>}
                />
                <Route
                  path="/medicines"
                  element={<ProtectedRoute roles={['ADMIN', 'PHARMACIST', 'DOCTOR', 'NURSE']}><PharmacyPage /></ProtectedRoute>}
                />
                <Route
                  path="/lab_orders"
                  element={<ProtectedRoute roles={['ADMIN', 'DOCTOR', 'LAB_TECHNICIAN', 'NURSE']}><LaboratoryPage /></ProtectedRoute>}
                />
                <Route
                  path="/invoices"
                  element={<ProtectedRoute roles={['ADMIN', 'RECEPTIONIST']}><BillingPage /></ProtectedRoute>}
                />
                <Route
                  path="/staff"
                  element={<ProtectedRoute roles={['ADMIN']}><StaffPage /></ProtectedRoute>}
                />
                <Route
                  path="/users"
                  element={<ProtectedRoute roles={['ADMIN']}><UsersSecurityPage /></ProtectedRoute>}
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          </ProtectedRoute>
        )}
      />
    </Routes>
  );
}

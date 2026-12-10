import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, Stethoscope, Building2, CalendarDays,
  FileText, Pill, FlaskConical, Receipt, UserCog, ShieldCheck,
  LogOut, Menu, X, HeartPulse, KeyRound
} from 'lucide-react';
import api from '../services/api';
import { useAuth, normalizeRole } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal, getErrMsg } from './UI';

export const NAV_ITEMS = [
  { name: 'Dashboard', path: '/', roles: ['ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN'], icon: LayoutDashboard },
  { name: 'Patients', path: '/patients', roles: ['ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'], icon: Users },
  { name: 'Doctors', path: '/doctors', roles: ['ADMIN', 'RECEPTIONIST', 'DOCTOR'], icon: Stethoscope },
  { name: 'Departments', path: '/departments', roles: ['ADMIN', 'RECEPTIONIST', 'DOCTOR'], icon: Building2 },
  { name: 'Appointments', path: '/appointments', roles: ['ADMIN', 'RECEPTIONIST', 'DOCTOR', 'NURSE'], icon: CalendarDays },
  { name: 'Prescriptions', path: '/prescriptions', roles: ['ADMIN', 'DOCTOR', 'PHARMACIST', 'NURSE'], icon: FileText },
  { name: 'Pharmacy', path: '/medicines', roles: ['ADMIN', 'PHARMACIST', 'DOCTOR', 'NURSE'], icon: Pill },
  { name: 'Laboratory', path: '/lab_orders', roles: ['ADMIN', 'DOCTOR', 'LAB_TECHNICIAN', 'NURSE'], icon: FlaskConical },
  { name: 'Billing & Invoices', path: '/invoices', roles: ['ADMIN', 'RECEPTIONIST'], icon: Receipt },
  { name: 'Staff', path: '/staff', roles: ['ADMIN'], icon: UserCog },
  { name: 'Users & Security', path: '/users', roles: ['ADMIN'], icon: ShieldCheck }
];

export default function Layout({ children }) {
  const { user, logout, hasRole } = useAuth();
  const toast = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwdBusy, setPwdBusy] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();

  const visibleNav = NAV_ITEMS.filter((item) => hasRole(...item.roles));
  const currentPage = NAV_ITEMS.find((item) => item.path === location.pathname)?.name || 'Dashboard';

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    if (pwdForm.newPassword.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    setPwdBusy(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: pwdForm.currentPassword,
        newPassword: pwdForm.newPassword
      });
      toast.success('Password updated successfully');
      setPwdOpen(false);
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      toast.error(getErrMsg(err, 'Failed to change password'));
    } finally {
      setPwdBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <aside className={sidebarOpen ? 'sidebar show' : 'sidebar'}>
        <div className="logo">
          <span><HeartPulse size={22} /></span>
          <div>
            <b>SmartCare</b>
            <small>Hospital Management</small>
          </div>
          <button type="button" className="mobile-close" onClick={() => setSidebarOpen(false)}>
            <X size={20} />
          </button>
        </div>

        <div className="nav-caption">CLINICAL &amp; ADMIN WORKSPACE</div>
        <nav>
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setSidebarOpen(false)}
                className={active ? 'active' : ''}
              >
                <Icon size={18} />
                <span>{item.name}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="user-mini">
            <div className="avatar">{user?.fullName?.[0]?.toUpperCase() || 'U'}</div>
            <div className="user-mini-meta">
              <b>{user?.fullName}</b>
              <small>{normalizeRole(user?.role)?.replace('_', ' ')}</small>
            </div>
          </div>
          <div className="sidebar-actions">
            <button type="button" className="logout" onClick={() => setPwdOpen(true)}>
              <KeyRound size={16} /> Change password
            </button>
            <button type="button" className="logout" onClick={handleLogout}>
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      </aside>

      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}

      <section className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="mobile-menu" onClick={() => setSidebarOpen(true)}>
              <Menu size={22} />
            </button>
            <div className="breadcrumb">
              <span className="muted">SmartCare HMS / </span>
              <b>{currentPage}</b>
            </div>
          </div>
          <div className="top-user">
            <span className="status-dot" />
            <span className="hide-sm">MySQL Connected</span>
            <span className="role-chip">{normalizeRole(user?.role)?.replace('_', ' ')}</span>
            <div className="avatar small-avatar">{user?.fullName?.[0]?.toUpperCase() || 'U'}</div>
          </div>
        </header>

        <main className="content">{children}</main>
      </section>

      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="Change Account Password"
        subtitle="Update your password for SmartCare HMS"
        size="sm"
      >
        <form onSubmit={handleChangePassword}>
          <label>
            Current Password
            <input
              type="password"
              required
              value={pwdForm.currentPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
            />
          </label>
          <label>
            New Password (min 8 chars)
            <input
              type="password"
              required
              minLength={8}
              value={pwdForm.newPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
            />
          </label>
          <label>
            Confirm New Password
            <input
              type="password"
              required
              minLength={8}
              value={pwdForm.confirmPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
            />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setPwdOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={pwdBusy}>
              {pwdBusy ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

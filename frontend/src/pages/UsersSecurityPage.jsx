import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Pencil, Power } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, StatusBadge, Loader, EmptyState,
  formatDateTime, getErrMsg
} from '../components/UI';

const ROLES = ['ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN'];

export default function UsersSecurityPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', role: 'RECEPTIONIST', password: '', is_active: true });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (roleFilter) params.role = roleFilter;

      const [uRes, aRes] = await Promise.all([
        api.get('/users', { params }),
        api.get('/audit-logs', { params: search.trim() ? { search: search.trim() } : {} })
      ]);
      setUsers(uRes.data.data || []);
      setAuditLogs(aRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load security records'));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setForm({ full_name: '', email: '', phone: '', role: 'RECEPTIONIST', password: '', is_active: true });
    setFormOpen(true);
  }

  function openEdit(u) {
    setEditing(u);
    setForm({
      full_name: u.full_name || '',
      email: u.email || '',
      phone: u.phone || '',
      role: u.role === 'LAB_TECH' ? 'LAB_TECHNICIAN' : u.role,
      password: '',
      is_active: Boolean(u.is_active)
    });
    setFormOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        const payload = { ...form };
        if (!payload.password) delete payload.password;
        await api.put(`/users/${editing.id}`, payload);
        toast.success('User account updated');
      } else {
        await api.post('/users', form);
        toast.success('User account created');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save user'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(u) {
    try {
      await api.patch(`/users/${u.id}/status`, { is_active: !u.is_active });
      toast.success(`Account ${!u.is_active ? 'activated' : 'deactivated'}`);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not update status'));
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="ACCESS CONTROL"
        title="Users & Security"
        subtitle="Manage role-based accounts, session access, and MySQL audit trail."
        actions={(
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> Create User Account
          </button>
        )}
      />

      <div className="tabs">
        <button type="button" className={tab === 'users' ? 'tab active' : 'tab'} onClick={() => setTab('users')}>
          User Accounts ({users.length})
        </button>
        <button type="button" className={tab === 'audit' ? 'tab active' : 'tab'} onClick={() => setTab('audit')}>
          Audit Logs ({auditLogs.length})
        </button>
      </div>

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-filters">
            <div className="search">
              <Search size={16} />
              <input
                placeholder={tab === 'users' ? 'Search name, email, phone…' : 'Search audit action, resource, email…'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {tab === 'users' && (
              <select className="filter-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="">All Roles</option>
                {ROLES.map((r) => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}
              </select>
            )}
          </div>
          <button type="button" className="outline" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>

        {loading ? <Loader /> : tab === 'users' ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Linked Profile</th>
                  <th>Last Login</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.length ? users.map((u) => (
                  <tr key={u.id}>
                    <td><b>{u.full_name}</b><small>{u.email} {u.phone ? `· ${u.phone}` : ''}</small></td>
                    <td><span className="code-badge">{u.role.replace('_', ' ')}</span></td>
                    <td>{u.doctor_id ? `Doctor #${u.doctor_id}` : u.staff_id ? `Staff #${u.staff_id}` : 'System User'}</td>
                    <td>{formatDateTime(u.last_login_at)}</td>
                    <td><StatusBadge value={u.is_active ? 'ACTIVE' : 'INACTIVE'} /></td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="Edit user" onClick={() => openEdit(u)}>
                          <Pencil size={15} />
                        </button>
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            className={`icon-action ${u.is_active ? 'warn' : 'ok'}`}
                            title={u.is_active ? 'Deactivate account' : 'Activate account'}
                            onClick={() => toggleStatus(u)}
                          >
                            <Power size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : <tr><td colSpan="6"><EmptyState text="No users found." /></td></tr>}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Resource</th><th>Details</th></tr>
              </thead>
              <tbody>
                {auditLogs.length ? auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td>{formatDateTime(l.created_at)}</td>
                    <td><b>{l.user_email || 'System'}</b><small>{l.user_role || '—'}</small></td>
                    <td><span className="code-badge">{l.action}</span></td>
                    <td>{l.resource} {l.resource_id ? `#${l.resource_id}` : ''}</td>
                    <td className="wrap-cell">{l.details || '—'}</td>
                  </tr>
                )) : <tr><td colSpan="5"><EmptyState text="No audit logs yet." /></td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit User — ${editing.full_name}` : 'Create User Account'}
        size="md"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Full Name *
              <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </label>
            <label>
              Email Address *
              <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label>
              Phone Number
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label>
              Role *
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {ROLES.map((r) => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}
              </select>
            </label>
          </div>
          <label>
            {editing ? 'Reset Password (leave blank to keep current)' : 'Password (min 8 chars) *'}
            <input
              type="password"
              required={!editing}
              minLength={editing ? undefined : 8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            <span>Account active</span>
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Update User' : 'Create User'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

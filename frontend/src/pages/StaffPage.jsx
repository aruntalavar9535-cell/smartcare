import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Pencil, Power, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatCurrency, formatDate, toDateInputValue, getErrMsg
} from '../components/UI';

const STAFF_ROLES = ['RECEPTIONIST', 'NURSE', 'PHARMACIST', 'LAB_TECHNICIAN', 'ADMIN'];

const EMPTY_STAFF = {
  full_name: '',
  email: '',
  phone: '',
  password: '',
  role: 'RECEPTIONIST',
  department_id: '',
  designation: '',
  shift: 'Day Shift (8 AM - 4 PM)',
  joining_date: '',
  salary: '0',
  address: '',
  emergency_contact: '',
  is_active: true
};

export default function StaffPage() {
  const toast = useToast();

  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_STAFF);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (roleFilter) params.role = roleFilter;
      if (deptFilter) params.department_id = deptFilter;

      const [staffRes, depRes] = await Promise.all([
        api.get('/staff', { params }),
        api.get('/departments')
      ]);
      setStaff(staffRes.data.data || []);
      setDepartments(depRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load staff'));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, deptFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setForm({ ...EMPTY_STAFF, joining_date: new Date().toISOString().slice(0, 10) });
    setFormOpen(true);
  }

  function openEdit(s) {
    setEditing(s);
    setForm({
      full_name: s.full_name || '',
      email: s.email || '',
      phone: s.phone || '',
      password: '',
      role: s.role === 'LAB_TECH' ? 'LAB_TECHNICIAN' : s.role,
      department_id: s.department_id ? String(s.department_id) : '',
      designation: s.designation || '',
      shift: s.shift || '',
      joining_date: toDateInputValue(s.joining_date),
      salary: String(s.salary ?? 0),
      address: s.address || '',
      emergency_contact: s.emergency_contact || '',
      is_active: Boolean(s.effective_active)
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
        await api.put(`/staff/${editing.id}`, payload);
        toast.success('Staff member updated');
      } else {
        await api.post('/staff', form);
        toast.success('Staff member & login account created');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save staff member'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(s) {
    const next = !s.effective_active;
    try {
      await api.patch(`/staff/${s.id}/status`, { is_active: next });
      toast.success(`${s.full_name} ${next ? 'activated' : 'deactivated'}`);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not update staff status'));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/staff/${deleteTarget.id}`);
      toast.success('Staff member deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete staff member'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="HOSPITAL WORKFORCE"
        title="Staff Management"
        subtitle="Manage nurses, receptionists, pharmacists, lab technicians, and their secure login accounts."
        actions={(
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> Add Staff Member
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-filters">
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search name, code, email, designation…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="filter-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">All Roles</option>
              {STAFF_ROLES.map((r) => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}
            </select>
            <select className="filter-select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="">All Departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <button type="button" className="outline" onClick={load}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>

        {loading ? <Loader /> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Emp Code</th>
                  <th>Staff Member</th>
                  <th>Role &amp; Designation</th>
                  <th>Department &amp; Shift</th>
                  <th>Joined / Salary</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {staff.length ? staff.map((s) => (
                  <tr key={s.id}>
                    <td><span className="code-badge">{s.employee_code}</span></td>
                    <td><b>{s.full_name}</b><small>{s.email} {s.phone ? `· ${s.phone}` : ''}</small></td>
                    <td><b>{s.role.replace('_', ' ')}</b><small>{s.designation}</small></td>
                    <td>{s.department_name || 'Hospital-wide'}<small>{s.shift || '—'}</small></td>
                    <td>{formatDate(s.joining_date)}<small>{formatCurrency(s.salary)}</small></td>
                    <td><StatusBadge value={s.effective_active ? 'ACTIVE' : 'INACTIVE'} /></td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="Edit staff" onClick={() => openEdit(s)}>
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className={`icon-action ${s.effective_active ? 'warn' : 'ok'}`}
                          title={s.effective_active ? 'Deactivate' : 'Activate'}
                          onClick={() => toggleStatus(s)}
                        >
                          <Power size={15} />
                        </button>
                        <button type="button" className="icon-action danger" title="Delete staff" onClick={() => setDeleteTarget(s)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="7"><EmptyState text="No staff members added yet." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.full_name}` : 'Add Staff Member'}
        subtitle="Automatically creates or updates a role-protected user login in MySQL."
        size="lg"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Full Name *
              <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </label>
            <label>
              Email Address (Login ID) *
              <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label>
              Phone Number
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label>
              {editing ? 'Reset Password (optional)' : 'Password (min 8 chars) *'}
              <input
                type="password"
                required={!editing}
                minLength={editing ? undefined : 8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </label>
            <label>
              System Role *
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {STAFF_ROLES.map((r) => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}
              </select>
            </label>
            <label>
              Department (optional)
              <select value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}>
                <option value="">Hospital-wide / General</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label>
              Designation *
              <input required value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="Senior Staff Nurse / Front Desk Lead" />
            </label>
            <label>
              Shift
              <input value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })} />
            </label>
            <label>
              Joining Date
              <input type="date" value={form.joining_date} onChange={(e) => setForm({ ...form, joining_date: e.target.value })} />
            </label>
            <label>
              Monthly Salary (₹)
              <input type="number" min="0" step="0.01" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} />
            </label>
          </div>
          <div className="form-grid">
            <label>
              Emergency Contact
              <input value={form.emergency_contact} onChange={(e) => setForm({ ...form, emergency_contact: e.target.value })} />
            </label>
            <label>
              Address
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </label>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            <span>Active employee (login enabled)</span>
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Update Staff' : 'Create Staff'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Staff Member"
        message={`Delete ${deleteTarget?.full_name} (${deleteTarget?.employee_code})? If operational records reference this user, deactivate them instead.`}
      />
    </div>
  );
}

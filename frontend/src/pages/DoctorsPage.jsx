import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Eye, Pencil, Trash2, Power } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatCurrency, formatDateTime, getErrMsg
} from '../components/UI';

const EMPTY_FORM = {
  full_name: '',
  email: '',
  phone: '',
  password: '',
  department_id: '',
  specialization: '',
  qualification: '',
  consultation_fee: '500',
  availability: 'Mon-Sat, 9:00 AM - 2:00 PM',
  license_number: '',
  experience_years: '0',
  bio: '',
  is_active: true
};

export default function DoctorsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const isAdmin = hasRole('ADMIN');

  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [activeFilter, setActiveFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [profile, setProfile] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (deptFilter) params.department_id = deptFilter;
      if (activeFilter !== '') params.active = activeFilter;
      const [docRes, depRes] = await Promise.all([
        api.get('/doctors', { params }),
        api.get('/departments')
      ]);
      setDoctors(docRes.data.data || []);
      setDepartments(depRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load doctors'));
    } finally {
      setLoading(false);
    }
  }, [search, deptFilter, activeFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, department_id: departments[0]?.id ? String(departments[0].id) : '' });
    setFormOpen(true);
  }

  function openEdit(doc) {
    setEditing(doc);
    setForm({
      full_name: doc.full_name || '',
      email: doc.email || '',
      phone: doc.phone || '',
      password: '',
      department_id: String(doc.department_id || ''),
      specialization: doc.specialization || '',
      qualification: doc.qualification || '',
      consultation_fee: String(doc.consultation_fee ?? 0),
      availability: doc.availability || '',
      license_number: doc.license_number || '',
      experience_years: String(doc.experience_years ?? 0),
      bio: doc.bio || '',
      is_active: Boolean(doc.effective_active)
    });
    setFormOpen(true);
  }

  async function openProfile(doc) {
    try {
      const res = await api.get(`/doctors/${doc.id}`);
      setProfile(res.data.data);
      setProfileOpen(true);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load doctor profile'));
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        const payload = { ...form };
        if (!payload.password) delete payload.password;
        await api.put(`/doctors/${editing.id}`, payload);
        toast.success('Doctor details updated');
      } else {
        await api.post('/doctors', form);
        toast.success('Doctor and user login created');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save doctor'));
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(doc) {
    const next = !doc.effective_active;
    try {
      await api.patch(`/doctors/${doc.id}/status`, { is_active: next });
      toast.success(`Dr. ${doc.full_name} ${next ? 'activated' : 'deactivated'}`);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Status update failed'));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/doctors/${deleteTarget.id}`);
      toast.success('Doctor deleted successfully');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete doctor'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="MEDICAL STAFF"
        title="Doctor Management"
        subtitle="Manage multi-specialty doctors, linked login accounts, consultation fees, and schedules."
        actions={isAdmin && (
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> Add Doctor
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-filters">
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search name, email, specialization…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="filter-select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <select className="filter-select" value={activeFilter} onChange={(e) => setActiveFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="true">Active Only</option>
              <option value="false">Inactive Only</option>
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
                  <th>Doctor</th>
                  <th>Department</th>
                  <th>Qualification &amp; License</th>
                  <th>Fee</th>
                  <th>Availability</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {doctors.length ? doctors.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <b>{d.full_name}</b>
                      <small>{d.email} {d.phone ? `· ${d.phone}` : ''}</small>
                    </td>
                    <td>
                      <b>{d.department_name}</b>
                      <small>{d.specialization}</small>
                    </td>
                    <td>
                      {d.qualification || '—'}
                      <small>{d.experience_years ? `${d.experience_years} yrs exp` : ''} {d.license_number ? `· ${d.license_number}` : ''}</small>
                    </td>
                    <td><b>{formatCurrency(d.consultation_fee)}</b></td>
                    <td className="wrap-cell">{d.availability || '—'}</td>
                    <td><StatusBadge value={d.effective_active ? 'ACTIVE' : 'INACTIVE'} /></td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="View profile" onClick={() => openProfile(d)}>
                          <Eye size={15} />
                        </button>
                        {isAdmin && (
                          <>
                            <button type="button" className="icon-action" title="Edit doctor" onClick={() => openEdit(d)}>
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className={`icon-action ${d.effective_active ? 'warn' : 'ok'}`}
                              title={d.effective_active ? 'Deactivate doctor' : 'Activate doctor'}
                              onClick={() => toggleStatus(d)}
                            >
                              <Power size={15} />
                            </button>
                            <button type="button" className="icon-action danger" title="Delete doctor" onClick={() => setDeleteTarget(d)}>
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="7"><EmptyState text="No doctors match your filters." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Dr. ${editing.full_name}` : 'Add New Doctor'}
        subtitle={editing ? 'Updates both doctor profile and linked user account.' : 'Automatically creates a DOCTOR login account inside a MySQL transaction.'}
        size="lg"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Full Name *
              <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Dr. Ananya Rao" />
            </label>
            <label>
              Email Address (Login ID) *
              <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="ananya.rao@smartcare.local" />
            </label>
            <label>
              Phone Number
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="9876543210" />
            </label>
            <label>
              {editing ? 'Reset Password (leave blank to keep)' : 'Login Password (min 8 chars) *'}
              <input
                type="password"
                required={!editing}
                minLength={editing ? undefined : 8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={editing ? 'Optional new password' : 'Minimum 8 characters'}
              />
            </label>
            <label>
              Department *
              <select required value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}>
                <option value="">Select department</option>
                {departments.map((dep) => (
                  <option key={dep.id} value={dep.id}>{dep.name}</option>
                ))}
              </select>
            </label>
            <label>
              Specialization *
              <input required value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value })} placeholder="Interventional Cardiology" />
            </label>
            <label>
              Qualification
              <input value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} placeholder="MBBS, MD, DM" />
            </label>
            <label>
              Consultation Fee (₹) *
              <input type="number" min="0" step="0.01" required value={form.consultation_fee} onChange={(e) => setForm({ ...form, consultation_fee: e.target.value })} />
            </label>
            <label>
              Medical License No.
              <input value={form.license_number} onChange={(e) => setForm({ ...form, license_number: e.target.value })} placeholder="MCI-12345" />
            </label>
            <label>
              Experience (Years)
              <input type="number" min="0" value={form.experience_years} onChange={(e) => setForm({ ...form, experience_years: e.target.value })} />
            </label>
          </div>
          <label>
            Availability Schedule
            <input value={form.availability} onChange={(e) => setForm({ ...form, availability: e.target.value })} placeholder="Mon-Sat, 9:00 AM - 2:00 PM" />
          </label>
          <label>
            Profile Bio / Notes
            <textarea rows={2} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            <span>Active doctor (available for appointments and login)</span>
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Doctor' : 'Create Doctor'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title={profile ? `Dr. ${profile.full_name}` : 'Doctor Profile'}
        subtitle={profile ? `${profile.department_name} · ${profile.specialization}` : ''}
        size="lg"
      >
        {profile && (
          <div className="profile-content">
            <div className="kv-grid">
              <div><small>Email</small><b>{profile.email}</b></div>
              <div><small>Phone</small><b>{profile.phone || '—'}</b></div>
              <div><small>Qualification</small><b>{profile.qualification || '—'}</b></div>
              <div><small>License No.</small><b>{profile.license_number || '—'}</b></div>
              <div><small>Consultation Fee</small><b>{formatCurrency(profile.consultation_fee)}</b></div>
              <div><small>Experience</small><b>{profile.experience_years || 0} years</b></div>
              <div><small>Availability</small><b>{profile.availability || '—'}</b></div>
              <div><small>Status</small><StatusBadge value={profile.is_active && profile.user_is_active ? 'ACTIVE' : 'INACTIVE'} /></div>
            </div>
            {profile.bio && (
              <div className="info-box">
                <small>Clinical Bio</small>
                <p>{profile.bio}</p>
              </div>
            )}
            <h3 className="subhead">Recent Appointments</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Patient</th><th>Code</th><th>Date &amp; Time</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {profile.recent_appointments?.length ? profile.recent_appointments.map((a) => (
                    <tr key={a.id}>
                      <td>{a.patient_name || a.patient_code}</td>
                      <td>{a.patient_code}</td>
                      <td>{formatDateTime(a.appointment_at)}</td>
                      <td><StatusBadge value={a.status} /></td>
                    </tr>
                  )) : <tr><td colSpan="4"><EmptyState text="No appointments recorded for this doctor yet." /></td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Doctor"
        message={`Are you sure you want to delete Dr. ${deleteTarget?.full_name}? This will also remove their user account if no clinical records depend on them.`}
      />
    </div>
  );
}

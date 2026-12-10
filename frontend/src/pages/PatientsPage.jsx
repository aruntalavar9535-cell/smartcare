import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Eye, Pencil, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatDate, formatDateTime, formatCurrency, toDateInputValue, getErrMsg
} from '../components/UI';

const EMPTY_PATIENT = {
  patient_code: '',
  full_name: '',
  phone: '',
  email: '',
  date_of_birth: '',
  gender: 'UNDISCLOSED',
  blood_group: '',
  address: '',
  emergency_contact: '',
  allergies: '',
  medical_history: ''
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export default function PatientsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canDelete = hasRole('ADMIN', 'RECEPTIONIST');

  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [bloodFilter, setBloodFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_PATIENT);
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
      if (bloodFilter) params.blood_group = bloodFilter;
      if (genderFilter) params.gender = genderFilter;
      const res = await api.get('/patients', { params });
      setPatients(res.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load patients'));
    } finally {
      setLoading(false);
    }
  }, [search, bloodFilter, genderFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_PATIENT);
    setFormOpen(true);
  }

  function openEdit(p) {
    setEditing(p);
    setForm({
      patient_code: p.patient_code || '',
      full_name: p.full_name || '',
      phone: p.phone || '',
      email: p.email || '',
      date_of_birth: toDateInputValue(p.date_of_birth),
      gender: p.gender || 'UNDISCLOSED',
      blood_group: (p.blood_group || '').toUpperCase(),
      address: p.address || '',
      emergency_contact: p.emergency_contact || '',
      allergies: p.allergies || '',
      medical_history: p.medical_history || ''
    });
    setFormOpen(true);
  }

  async function openProfile(p) {
    try {
      const res = await api.get(`/patients/${p.id}`);
      setProfile(res.data.data);
      setProfileOpen(true);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load patient details'));
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/patients/${editing.id}`, form);
        toast.success('Patient details updated');
      } else {
        const res = await api.post('/patients', form);
        toast.success(`Patient registered (${res.data.patient_code})`);
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save patient'));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/patients/${deleteTarget.id}`);
      toast.success('Patient record deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete patient'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="PATIENT REGISTRY"
        title="Patient Management"
        subtitle="Register patients with auto-generated unique IDs, demographics, allergies, and medical history."
        actions={(
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> Register Patient
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-filters">
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search Patient ID, name, or phone…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="filter-select" value={bloodFilter} onChange={(e) => setBloodFilter(e.target.value)}>
              <option value="">All Blood Groups</option>
              {BLOOD_GROUPS.map((bg) => <option key={bg} value={bg}>{bg}</option>)}
            </select>
            <select className="filter-select" value={genderFilter} onChange={(e) => setGenderFilter(e.target.value)}>
              <option value="">All Genders</option>
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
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
                  <th>Patient ID</th>
                  <th>Name &amp; Contact</th>
                  <th>Gender &amp; DOB</th>
                  <th>Blood Group</th>
                  <th>Emergency Contact</th>
                  <th>Allergies</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {patients.length ? patients.map((p) => (
                  <tr key={p.id}>
                    <td><span className="code-badge">{p.patient_code}</span></td>
                    <td>
                      <b>{p.full_name || 'Unnamed Patient'}</b>
                      <small>{p.phone || '—'} {p.email ? `· ${p.email}` : ''}</small>
                    </td>
                    <td>
                      {p.gender}
                      <small>DOB: {formatDate(p.date_of_birth)}</small>
                    </td>
                    <td>{p.blood_group ? <span className="pill pill-booked">{p.blood_group.toUpperCase()}</span> : '—'}</td>
                    <td>{p.emergency_contact || '—'}</td>
                    <td className="wrap-cell">{p.allergies || 'None noted'}</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="View full record" onClick={() => openProfile(p)}>
                          <Eye size={15} />
                        </button>
                        <button type="button" className="icon-action" title="Edit patient" onClick={() => openEdit(p)}>
                          <Pencil size={15} />
                        </button>
                        {canDelete && (
                          <button type="button" className="icon-action danger" title="Delete patient" onClick={() => setDeleteTarget(p)}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="7"><EmptyState text="No patients found." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Patient (${editing.patient_code})` : 'Register New Patient'}
        subtitle={editing ? 'Update patient demographic and clinical profile.' : 'Leave Patient ID blank to auto-generate a unique hospital ID.'}
        size="lg"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Patient ID (auto-generated if blank)
              <input
                disabled={Boolean(editing)}
                value={form.patient_code}
                onChange={(e) => setForm({ ...form, patient_code: e.target.value })}
                placeholder="Auto-generated e.g. PAT-2026-0002"
              />
            </label>
            <label>
              Full Name *
              <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Rahul Verma" />
            </label>
            <label>
              Phone Number *
              <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="9876543210" />
            </label>
            <label>
              Email Address
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="rahul@example.com" />
            </label>
            <label>
              Date of Birth
              <input type="date" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
            </label>
            <label>
              Gender
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
                <option value="UNDISCLOSED">Undisclosed</option>
              </select>
            </label>
            <label>
              Blood Group
              <select value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })}>
                <option value="">Select</option>
                {BLOOD_GROUPS.map((bg) => <option key={bg} value={bg}>{bg}</option>)}
              </select>
            </label>
            <label>
              Emergency Contact
              <input value={form.emergency_contact} onChange={(e) => setForm({ ...form, emergency_contact: e.target.value })} placeholder="Name & Phone" />
            </label>
          </div>
          <label>
            Residential Address
            <textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </label>
          <div className="form-grid">
            <label>
              Known Allergies
              <textarea rows={2} value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} placeholder="Penicillin, Peanuts, etc." />
            </label>
            <label>
              Medical History
              <textarea rows={2} value={form.medical_history} onChange={(e) => setForm({ ...form, medical_history: e.target.value })} placeholder="Hypertension, Diabetes, prior surgeries…" />
            </label>
          </div>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Patient' : 'Register Patient'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title={profile ? `${profile.full_name || 'Patient'} (${profile.patient_code})` : 'Patient Details'}
        subtitle={profile ? `Registered on ${formatDate(profile.created_at)}` : ''}
        size="lg"
      >
        {profile && (
          <div className="profile-content">
            <div className="kv-grid">
              <div><small>Phone</small><b>{profile.phone || '—'}</b></div>
              <div><small>Email</small><b>{profile.email || '—'}</b></div>
              <div><small>Date of Birth</small><b>{formatDate(profile.date_of_birth)}</b></div>
              <div><small>Gender</small><b>{profile.gender}</b></div>
              <div><small>Blood Group</small><b>{profile.blood_group || '—'}</b></div>
              <div><small>Emergency Contact</small><b>{profile.emergency_contact || '—'}</b></div>
            </div>
            <div className="two-col">
              <div className="info-box">
                <small>Allergies</small>
                <p>{profile.allergies || 'None reported'}</p>
              </div>
              <div className="info-box">
                <small>Medical History</small>
                <p>{profile.medical_history || 'No history recorded'}</p>
              </div>
            </div>
            {profile.address && (
              <div className="info-box">
                <small>Address</small>
                <p>{profile.address}</p>
              </div>
            )}

            <h3 className="subhead">Appointments ({profile.appointments?.length || 0})</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Doctor</th><th>Department</th><th>Date &amp; Time</th><th>Status</th></tr></thead>
                <tbody>
                  {profile.appointments?.length ? profile.appointments.map((a) => (
                    <tr key={a.id}>
                      <td>{a.doctor_name}</td>
                      <td>{a.department_name || '—'}</td>
                      <td>{formatDateTime(a.appointment_at)}</td>
                      <td><StatusBadge value={a.status} /></td>
                    </tr>
                  )) : <tr><td colSpan="4"><EmptyState text="No appointments yet." /></td></tr>}
                </tbody>
              </table>
            </div>

            <h3 className="subhead">Invoices ({profile.invoices?.length || 0})</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Invoice #</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead>
                <tbody>
                  {profile.invoices?.length ? profile.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>{inv.invoice_number}</td>
                      <td>{formatCurrency(inv.total)}</td>
                      <td>{formatCurrency(inv.paid_amount)}</td>
                      <td><StatusBadge value={inv.status} /></td>
                    </tr>
                  )) : <tr><td colSpan="4"><EmptyState text="No invoices yet." /></td></tr>}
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
        title="Delete Patient Record"
        message={`Delete patient ${deleteTarget?.full_name || deleteTarget?.patient_code} (${deleteTarget?.patient_code})? Deletion is blocked automatically if medical or billing records exist.`}
      />
    </div>
  );
}

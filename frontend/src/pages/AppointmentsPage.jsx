import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, CalendarClock, CheckCircle, XCircle, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatDateTime, formatCurrency, toDateTimeInputValue, getErrMsg
} from '../components/UI';

const STATUSES = ['BOOKED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];

const EMPTY_APPT = {
  patient_id: '',
  doctor_id: '',
  appointment_at: '',
  duration_minutes: '30',
  reason: '',
  notes: '',
  status: 'BOOKED'
};

export default function AppointmentsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canManage = hasRole('ADMIN', 'RECEPTIONIST', 'DOCTOR');
  const canDelete = hasRole('ADMIN', 'RECEPTIONIST');

  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_APPT);
  const [availabilityInfo, setAvailabilityInfo] = useState(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;
      if (deptFilter) params.department_id = deptFilter;
      if (dateFilter) params.date = dateFilter;

      const [apptRes, patRes, docRes, depRes] = await Promise.all([
        api.get('/appointments', { params }),
        api.get('/patients'),
        api.get('/doctors'),
        api.get('/departments')
      ]);
      setAppointments(apptRes.data.data || []);
      setPatients(patRes.data.data || []);
      setDoctors(docRes.data.data || []);
      setDepartments(depRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load appointments'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, deptFilter, dateFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  // Check doctor availability & booked slots whenever doctor or date changes
  useEffect(() => {
    let active = true;
    async function checkAvail() {
      if (!formOpen || !form.doctor_id) {
        setAvailabilityInfo(null);
        return;
      }
      try {
        const dateOnly = form.appointment_at ? form.appointment_at.slice(0, 10) : undefined;
        const res = await api.get('/appointments/availability', {
          params: { doctor_id: form.doctor_id, date: dateOnly }
        });
        if (active) setAvailabilityInfo(res.data);
      } catch {
        if (active) setAvailabilityInfo(null);
      }
    }
    checkAvail();
    return () => { active = false; };
  }, [formOpen, form.doctor_id, form.appointment_at]);

  function openBook() {
    setEditing(null);
    const activeDoc = doctors.find((d) => d.effective_active);
    setForm({
      ...EMPTY_APPT,
      patient_id: patients[0]?.id ? String(patients[0].id) : '',
      doctor_id: activeDoc?.id ? String(activeDoc.id) : ''
    });
    setFormOpen(true);
  }

  function openReschedule(appt) {
    setEditing(appt);
    setForm({
      patient_id: String(appt.patient_id),
      doctor_id: String(appt.doctor_id),
      appointment_at: toDateTimeInputValue(appt.appointment_at),
      duration_minutes: String(appt.duration_minutes || 30),
      reason: appt.reason || '',
      notes: appt.notes || '',
      status: appt.status
    });
    setFormOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/appointments/${editing.id}`, form);
        toast.success('Appointment updated');
      } else {
        await api.post('/appointments', form);
        toast.success('Appointment booked successfully');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save appointment'));
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(appt, status) {
    try {
      await api.patch(`/appointments/${appt.id}/status`, { status });
      toast.success(`Appointment marked as ${status.replace('_', ' ')}`);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not update status'));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/appointments/${deleteTarget.id}`);
      toast.success('Appointment deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete appointment'));
    } finally {
      setDeleting(false);
    }
  }

  const selectedDoctor = doctors.find((d) => String(d.id) === String(form.doctor_id));

  return (
    <div>
      <PageHeader
        eyebrow="CONSULTATIONS"
        title="Appointment Scheduling"
        subtitle="Book consultations with automatic department assignment and conflict prevention."
        actions={canManage && (
          <button type="button" className="primary" onClick={openBook}>
            <Plus size={17} /> Book Appointment
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-filters">
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search patient, doctor, reason…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select>
            <select className="filter-select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="">All Departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <input type="date" className="filter-select" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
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
                  <th>Patient</th>
                  <th>Doctor &amp; Department</th>
                  <th>Date &amp; Time</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {appointments.length ? appointments.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <b>{a.patient_name || a.patient_code}</b>
                      <small>{a.patient_code} {a.patient_phone ? `· ${a.patient_phone}` : ''}</small>
                    </td>
                    <td>
                      <b>{a.doctor_name}</b>
                      <small>{a.department_name || a.specialization}</small>
                    </td>
                    <td>
                      <b>{formatDateTime(a.appointment_at)}</b>
                      <small>{a.duration_minutes || 30} min slot</small>
                    </td>
                    <td className="wrap-cell">{a.reason || '—'}</td>
                    <td><StatusBadge value={a.status} /></td>
                    <td>
                      <div className="row-actions">
                        {canManage && (
                          <>
                            <button type="button" className="icon-action" title="Reschedule / Edit" onClick={() => openReschedule(a)}>
                              <CalendarClock size={15} />
                            </button>
                            {a.status === 'BOOKED' && (
                              <button type="button" className="icon-action ok" title="Confirm" onClick={() => updateStatus(a, 'CONFIRMED')}>
                                <CheckCircle size={15} />
                              </button>
                            )}
                            {['BOOKED', 'CONFIRMED'].includes(a.status) && (
                              <>
                                <button type="button" className="icon-action ok" title="Mark Completed" onClick={() => updateStatus(a, 'COMPLETED')}>
                                  Done
                                </button>
                                <button type="button" className="icon-action warn" title="Cancel Appointment" onClick={() => updateStatus(a, 'CANCELLED')}>
                                  <XCircle size={15} />
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {canDelete && (
                          <button type="button" className="icon-action danger" title="Delete appointment" onClick={() => setDeleteTarget(a)}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="6"><EmptyState text="No appointments found." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Reschedule / Update Appointment' : 'Book New Appointment'}
        subtitle="Department is assigned automatically from the selected doctor."
        size="lg"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Patient *
              <select required value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })}>
                <option value="">Select patient</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.patient_code} — {p.full_name || 'Unnamed'} ({p.phone || 'No phone'})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Doctor *
              <select required value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}>
                <option value="">Select doctor</option>
                {doctors.filter((d) => d.effective_active || String(d.id) === String(form.doctor_id)).map((d) => (
                  <option key={d.id} value={d.id}>
                    Dr. {d.full_name} — {d.department_name} ({formatCurrency(d.consultation_fee)})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Department (Auto-assigned)
              <input readOnly value={selectedDoctor?.department_name || 'Select a doctor first'} />
            </label>
            <label>
              Appointment Date &amp; Time *
              <input
                type="datetime-local"
                required
                value={form.appointment_at}
                onChange={(e) => setForm({ ...form, appointment_at: e.target.value })}
              />
            </label>
            <label>
              Slot Duration (Minutes)
              <select value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })}>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="60">60 minutes</option>
              </select>
            </label>
            <label>
              Status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
            </label>
          </div>

          {selectedDoctor && (
            <div className="availability-box">
              <div>
                <b>Doctor Availability:</b> {selectedDoctor.availability || 'Not specified'} · Fee: {formatCurrency(selectedDoctor.consultation_fee)}
              </div>
              {availabilityInfo?.bookedSlots?.length > 0 && (
                <div className="booked-chips">
                  <small>Booked slots on selected day:</small>
                  <div className="chip-row">
                    {availabilityInfo.bookedSlots.map((slot) => (
                      <span key={slot.id} className="slot-chip">
                        {formatDateTime(slot.appointment_at)} ({slot.status})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <label>
            Reason for Visit
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Chest pain follow-up, routine checkup…" />
          </label>
          <label>
            Clinical Notes
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Appointment' : 'Book Appointment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Appointment"
        message={`Delete appointment for ${deleteTarget?.patient_name || deleteTarget?.patient_code} with ${deleteTarget?.doctor_name}?`}
      />
    </div>
  );
}

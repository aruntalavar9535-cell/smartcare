import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Eye, Pencil, Trash2, Printer } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, Loader, EmptyState,
  formatDateTime, getErrMsg
} from '../components/UI';

const EMPTY_ITEM = {
  medicine_id: '',
  medicine_name: '',
  dosage: '',
  frequency: '1-0-1',
  duration: '5 days',
  quantity: '10',
  instructions: ''
};

export default function PrescriptionsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canEdit = hasRole('ADMIN', 'DOCTOR');

  const [prescriptions, setPrescriptions] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ patient_id: '', doctor_id: '', appointment_id: '', diagnosis: '', notes: '', items: [{ ...EMPTY_ITEM }] });
  const [saving, setSaving] = useState(false);

  const [viewRx, setViewRx] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rxRes, patRes, docRes, medRes, apptRes] = await Promise.all([
        api.get('/prescriptions', { params: search.trim() ? { search: search.trim() } : {} }),
        api.get('/patients'),
        api.get('/doctors'),
        api.get('/medicines'),
        api.get('/appointments')
      ]);
      setPrescriptions(rxRes.data.data || []);
      setPatients(patRes.data.data || []);
      setDoctors(docRes.data.data || []);
      setMedicines(medRes.data.data || []);
      setAppointments(apptRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load prescriptions'));
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setForm({
      patient_id: patients[0]?.id ? String(patients[0].id) : '',
      doctor_id: doctors[0]?.id ? String(doctors[0].id) : '',
      appointment_id: '',
      diagnosis: '',
      notes: '',
      items: [{ ...EMPTY_ITEM }]
    });
    setFormOpen(true);
  }

  function openEdit(rx) {
    setEditing(rx);
    setForm({
      patient_id: String(rx.patient_id),
      doctor_id: String(rx.doctor_id),
      appointment_id: rx.appointment_id ? String(rx.appointment_id) : '',
      diagnosis: rx.diagnosis || '',
      notes: rx.notes || '',
      items: rx.items?.length
        ? rx.items.map((it) => ({
            medicine_id: it.medicine_id ? String(it.medicine_id) : '',
            medicine_name: it.medicine_name || '',
            dosage: it.dosage || '',
            frequency: it.frequency || '',
            duration: it.duration || '',
            quantity: String(it.quantity || 1),
            instructions: it.instructions || ''
          }))
        : [{ ...EMPTY_ITEM }]
    });
    setFormOpen(true);
  }

  function updateItem(idx, patch) {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it))
    }));
  }

  function selectCatalogMedicine(idx, medId) {
    const found = medicines.find((m) => String(m.id) === String(medId));
    if (found) {
      updateItem(idx, { medicine_id: String(found.id), medicine_name: found.name });
    } else {
      updateItem(idx, { medicine_id: '' });
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/prescriptions/${editing.id}`, form);
        toast.success('Prescription updated');
      } else {
        await api.post('/prescriptions', form);
        toast.success('Prescription created');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save prescription'));
    } finally {
      setSaving(false);
    }
  }

  async function openView(rx) {
    try {
      const res = await api.get(`/prescriptions/${rx.id}`);
      setViewRx(res.data.data);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not open prescription'));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/prescriptions/${deleteTarget.id}`);
      toast.success('Prescription deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete prescription'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="CLINICAL ORDERS"
        title="Prescription Management"
        subtitle="Create multi-medicine prescriptions, clinical diagnoses, and printable Rx sheets."
        actions={canEdit && (
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> New Prescription
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="search">
            <Search size={16} />
            <input
              placeholder="Search patient, doctor, or diagnosis…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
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
                  <th>Rx #</th>
                  <th>Patient</th>
                  <th>Doctor</th>
                  <th>Diagnosis</th>
                  <th>Medicines</th>
                  <th>Prescribed At</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {prescriptions.length ? prescriptions.map((rx) => (
                  <tr key={rx.id}>
                    <td><span className="code-badge">RX-{rx.id}</span></td>
                    <td><b>{rx.patient_name || rx.patient_code}</b><small>{rx.patient_code}</small></td>
                    <td><b>{rx.doctor_name}</b><small>{rx.department_name || rx.specialization}</small></td>
                    <td className="wrap-cell">{rx.diagnosis || '—'}</td>
                    <td>{rx.items?.length || 0} item(s)</td>
                    <td>{formatDateTime(rx.prescribed_at)}</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="View & Print Rx" onClick={() => openView(rx)}>
                          <Eye size={15} />
                        </button>
                        {canEdit && (
                          <>
                            <button type="button" className="icon-action" title="Edit Rx" onClick={() => openEdit(rx)}>
                              <Pencil size={15} />
                            </button>
                            <button type="button" className="icon-action danger" title="Delete Rx" onClick={() => setDeleteTarget(rx)}>
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="7"><EmptyState text="No prescriptions found." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Prescription RX-${editing.id}` : 'Create Prescription'}
        subtitle="Select patient, doctor, diagnosis, and prescribed medicines."
        size="xl"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Patient *
              <select required value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })}>
                <option value="">Select patient</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.patient_code} — {p.full_name || 'Unnamed'}</option>
                ))}
              </select>
            </label>
            <label>
              Prescribing Doctor *
              <select required value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}>
                <option value="">Select doctor</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>Dr. {d.full_name} ({d.department_name})</option>
                ))}
              </select>
            </label>
            <label>
              Linked Appointment (optional)
              <select value={form.appointment_id} onChange={(e) => setForm({ ...form, appointment_id: e.target.value })}>
                <option value="">None</option>
                {appointments
                  .filter((a) => !form.patient_id || String(a.patient_id) === String(form.patient_id))
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      #{a.id} — {formatDateTime(a.appointment_at)} ({a.doctor_name})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Diagnosis *
              <input required value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} placeholder="Acute viral pharyngitis" />
            </label>
          </div>
          <label>
            Clinical Notes / Advice
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Rest, hydration, follow up in 5 days…" />
          </label>

          <div className="line-items-head">
            <h3>Prescribed Medicines</h3>
            <button
              type="button"
              className="outline small-btn"
              onClick={() => setForm((p) => ({ ...p, items: [...p.items, { ...EMPTY_ITEM }] }))}
            >
              <Plus size={14} /> Add Medicine
            </button>
          </div>

          <div className="line-items-list">
            {form.items.map((item, idx) => (
              <div key={idx} className="line-item-card">
                <div className="form-grid three">
                  <label>
                    Pick from Pharmacy (optional)
                    <select value={item.medicine_id} onChange={(e) => selectCatalogMedicine(idx, e.target.value)}>
                      <option value="">Custom medicine name</option>
                      {medicines.map((m) => (
                        <option key={m.id} value={m.id}>{m.name} (Stock: {m.quantity})</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Medicine Name *
                    <input required value={item.medicine_name} onChange={(e) => updateItem(idx, { medicine_name: e.target.value })} placeholder="Amoxicillin 500mg" />
                  </label>
                  <label>
                    Dosage
                    <input value={item.dosage} onChange={(e) => updateItem(idx, { dosage: e.target.value })} placeholder="500 mg" />
                  </label>
                  <label>
                    Frequency
                    <input value={item.frequency} onChange={(e) => updateItem(idx, { frequency: e.target.value })} placeholder="1-0-1 (Twice daily)" />
                  </label>
                  <label>
                    Duration
                    <input value={item.duration} onChange={(e) => updateItem(idx, { duration: e.target.value })} placeholder="5 days" />
                  </label>
                  <label>
                    Instructions
                    <input value={item.instructions} onChange={(e) => updateItem(idx, { instructions: e.target.value })} placeholder="After food" />
                  </label>
                </div>
                {form.items.length > 1 && (
                  <button
                    type="button"
                    className="remove-row-btn"
                    onClick={() => setForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Prescription' : 'Save Prescription'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewRx)}
        onClose={() => setViewRx(null)}
        title={viewRx ? `Prescription RX-${viewRx.id}` : 'Prescription'}
        size="lg"
      >
        {viewRx && (
          <div className="printable-doc">
            <div className="doc-header">
              <div>
                <h2>SmartCare Multi-Specialty Hospital</h2>
                <p className="muted">Clinical Prescription Sheet · {formatDateTime(viewRx.prescribed_at)}</p>
              </div>
              <button type="button" className="primary no-print" onClick={() => window.print()}>
                <Printer size={16} /> Print Rx
              </button>
            </div>
            <div className="kv-grid">
              <div><small>Patient</small><b>{viewRx.patient_name || viewRx.patient_code} ({viewRx.patient_code})</b></div>
              <div><small>Gender / Blood Group</small><b>{viewRx.gender} / {viewRx.blood_group || '—'}</b></div>
              <div><small>Doctor</small><b>Dr. {viewRx.doctor_name}</b></div>
              <div><small>Department</small><b>{viewRx.department_name || viewRx.specialization}</b></div>
            </div>
            {viewRx.allergies && (
              <div className="alert"><b>Allergies:</b> {viewRx.allergies}</div>
            )}
            <div className="info-box">
              <small>Diagnosis</small>
              <p><b>{viewRx.diagnosis}</b></p>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>#</th><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr>
                </thead>
                <tbody>
                  {viewRx.items?.map((it, i) => (
                    <tr key={it.id || i}>
                      <td>{i + 1}</td>
                      <td><b>{it.medicine_name}</b></td>
                      <td>{it.dosage || '—'}</td>
                      <td>{it.frequency || '—'}</td>
                      <td>{it.duration || '—'}</td>
                      <td>{it.instructions || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {viewRx.notes && (
              <div className="info-box" style={{ marginTop: 14 }}>
                <small>Clinical Advice</small>
                <p>{viewRx.notes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Prescription"
        message={`Delete prescription RX-${deleteTarget?.id} for ${deleteTarget?.patient_name || deleteTarget?.patient_code}?`}
      />
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Pencil, Trash2, PackageMinus, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, Loader, EmptyState,
  formatCurrency, formatDate, formatDateTime, toDateInputValue, getErrMsg
} from '../components/UI';

const CATEGORIES = ['Antibiotic', 'Analgesic', 'Cardiovascular', 'Antidiabetic', 'Gastrointestinal', 'Respiratory', 'Vitamin & Supplement', 'General'];

const EMPTY_MED = {
  name: '',
  category: 'General',
  manufacturer: '',
  batch_number: '',
  quantity: '50',
  reorder_level: '10',
  unit_price: '0',
  expiry_date: '',
  description: ''
};

export default function PharmacyPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canEdit = hasRole('ADMIN', 'PHARMACIST');

  const [tab, setTab] = useState('inventory');
  const [medicines, setMedicines] = useState([]);
  const [dispenses, setDispenses] = useState([]);
  const [patients, setPatients] = useState([]);
  const [alerts, setAlerts] = useState({ lowStock: [], expiring: [] });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_MED);
  const [saving, setSaving] = useState(false);

  const [dispenseTarget, setDispenseTarget] = useState(null);
  const [dispenseForm, setDispenseForm] = useState({ patient_id: '', quantity: '1', notes: '' });
  const [dispensing, setDispensing] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (categoryFilter) params.category = categoryFilter;
      if (lowStockOnly) params.low_stock = 'true';

      const reqs = [
        api.get('/medicines', { params }),
        api.get('/medicines/alerts'),
        api.get('/patients')
      ];
      if (canEdit) reqs.push(api.get('/medicines/dispenses'));

      const [medRes, alertRes, patRes, dispRes] = await Promise.all(reqs);
      setMedicines(medRes.data.data || []);
      setAlerts(alertRes.data || { lowStock: [], expiring: [] });
      setPatients(patRes.data.data || []);
      if (dispRes) setDispenses(dispRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load pharmacy data'));
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, lowStockOnly, canEdit, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_MED);
    setFormOpen(true);
  }

  function openEdit(m) {
    setEditing(m);
    setForm({
      name: m.name || '',
      category: m.category || 'General',
      manufacturer: m.manufacturer || '',
      batch_number: m.batch_number || '',
      quantity: String(m.quantity ?? 0),
      reorder_level: String(m.reorder_level ?? 10),
      unit_price: String(m.unit_price ?? 0),
      expiry_date: toDateInputValue(m.expiry_date),
      description: m.description || ''
    });
    setFormOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/medicines/${editing.id}`, form);
        toast.success('Medicine updated');
      } else {
        await api.post('/medicines', form);
        toast.success('Medicine added to inventory');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save medicine'));
    } finally {
      setSaving(false);
    }
  }

  function openDispense(m) {
    setDispenseTarget(m);
    setDispenseForm({ patient_id: patients[0]?.id ? String(patients[0].id) : '', quantity: '1', notes: '' });
  }

  async function handleDispense(e) {
    e.preventDefault();
    if (!dispenseTarget) return;
    setDispensing(true);
    try {
      const res = await api.post(`/medicines/${dispenseTarget.id}/dispense`, dispenseForm);
      toast.success(res.data.message);
      setDispenseTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Dispense failed'));
    } finally {
      setDispensing(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.delete(`/medicines/${deleteTarget.id}`);
      toast.success(res.data.message);
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete medicine'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="PHARMACY"
        title="Pharmacy & Inventory"
        subtitle="Track medicine batches, low-stock alerts, expiry dates, and dispensing."
        actions={canEdit && (
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> Add Medicine
          </button>
        )}
      />

      {(alerts.lowStock.length > 0 || alerts.expiring.length > 0) && (
        <div className="alert-strip">
          {alerts.lowStock.length > 0 && (
            <button type="button" className="mini-alert warn" onClick={() => setLowStockOnly((v) => !v)}>
              <AlertTriangle size={16} />
              <span><b>{alerts.lowStock.length}</b> medicine(s) low on stock — click to {lowStockOnly ? 'show all' : 'filter'}</span>
            </button>
          )}
          {alerts.expiring.length > 0 && (
            <div className="mini-alert danger">
              <AlertTriangle size={16} />
              <span><b>{alerts.expiring.length}</b> batch(es) expired or expiring within 30 days</span>
            </div>
          )}
        </div>
      )}

      {canEdit && (
        <div className="tabs">
          <button type="button" className={tab === 'inventory' ? 'tab active' : 'tab'} onClick={() => setTab('inventory')}>
            Medicine Inventory ({medicines.length})
          </button>
          <button type="button" className={tab === 'dispenses' ? 'tab active' : 'tab'} onClick={() => setTab('dispenses')}>
            Dispense History ({dispenses.length})
          </button>
        </div>
      )}

      {tab === 'inventory' ? (
        <div className="panel">
          <div className="toolbar">
            <div className="toolbar-filters">
              <div className="search">
                <Search size={16} />
                <input
                  placeholder="Search medicine, category, batch…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="filter-select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <label className="checkbox-inline">
                <input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
                <span>Low stock only</span>
              </label>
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
                    <th>Medicine</th>
                    <th>Category &amp; Batch</th>
                    <th>Stock</th>
                    <th>Unit Price</th>
                    <th>Expiry Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {medicines.length ? medicines.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <b>{m.name}</b>
                        <small>{m.manufacturer || '—'}</small>
                      </td>
                      <td>
                        {m.category || 'General'}
                        <small>Batch: {m.batch_number || '—'}</small>
                      </td>
                      <td>
                        <span className={`pill ${m.is_low_stock ? 'pill-cancelled' : 'pill-completed'}`}>
                          {m.quantity} units
                        </span>
                        <small>Reorder ≤ {m.reorder_level}</small>
                      </td>
                      <td><b>{formatCurrency(m.unit_price)}</b></td>
                      <td>
                        <span className={m.is_expired ? 'text-danger' : m.is_expiring_soon ? 'text-warn' : ''}>
                          {formatDate(m.expiry_date)}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {canEdit && (
                            <>
                              <button type="button" className="icon-action ok" title="Dispense medicine" onClick={() => openDispense(m)}>
                                <PackageMinus size={15} />
                              </button>
                              <button type="button" className="icon-action" title="Edit medicine" onClick={() => openEdit(m)}>
                                <Pencil size={15} />
                              </button>
                              <button type="button" className="icon-action danger" title="Delete medicine" onClick={() => setDeleteTarget(m)}>
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="6"><EmptyState text="No medicines in inventory." /></td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Medicine</th><th>Patient</th><th>Qty</th><th>Total</th><th>Dispensed By</th><th>Notes</th></tr>
              </thead>
              <tbody>
                {dispenses.length ? dispenses.map((d) => (
                  <tr key={d.id}>
                    <td>{formatDateTime(d.dispensed_at)}</td>
                    <td><b>{d.medicine_name}</b><small>{d.batch_number || ''}</small></td>
                    <td>{d.patient_name ? `${d.patient_name} (${d.patient_code})` : 'Walk-in'}</td>
                    <td>{d.quantity}</td>
                    <td><b>{formatCurrency(d.total_amount)}</b></td>
                    <td>{d.dispensed_by_name || '—'}</td>
                    <td>{d.notes || '—'}</td>
                  </tr>
                )) : (
                  <tr><td colSpan="7"><EmptyState text="No medicines dispensed yet." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add Medicine'}
        subtitle="Maintain stock levels, pricing, and expiry tracking."
        size="md"
      >
        <form onSubmit={handleSave}>
          <div className="form-grid">
            <label>
              Medicine Name *
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Paracetamol 650mg" />
            </label>
            <label>
              Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label>
              Manufacturer
              <input value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} placeholder="Cipla / Sun Pharma" />
            </label>
            <label>
              Batch Number
              <input value={form.batch_number} onChange={(e) => setForm({ ...form, batch_number: e.target.value })} placeholder="BCH-2026-09" />
            </label>
            <label>
              Stock Quantity *
              <input type="number" min="0" required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </label>
            <label>
              Reorder Alert Level *
              <input type="number" min="0" required value={form.reorder_level} onChange={(e) => setForm({ ...form, reorder_level: e.target.value })} />
            </label>
            <label>
              Unit Price (₹) *
              <input type="number" min="0" step="0.01" required value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} />
            </label>
            <label>
              Expiry Date
              <input type="date" value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} />
            </label>
          </div>
          <label>
            Description / Storage Notes
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Medicine' : 'Save Medicine'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(dispenseTarget)}
        onClose={() => setDispenseTarget(null)}
        title={dispenseTarget ? `Dispense ${dispenseTarget.name}` : 'Dispense Medicine'}
        subtitle={dispenseTarget ? `Available stock: ${dispenseTarget.quantity} · Unit price: ${formatCurrency(dispenseTarget.unit_price)}` : ''}
        size="sm"
      >
        {dispenseTarget && (
          <form onSubmit={handleDispense}>
            <label>
              Patient (optional)
              <select value={dispenseForm.patient_id} onChange={(e) => setDispenseForm({ ...dispenseForm, patient_id: e.target.value })}>
                <option value="">Walk-in / General Sale</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.patient_code} — {p.full_name || 'Unnamed'}</option>
                ))}
              </select>
            </label>
            <label>
              Quantity to Dispense *
              <input
                type="number"
                min="1"
                max={dispenseTarget.quantity}
                required
                value={dispenseForm.quantity}
                onChange={(e) => setDispenseForm({ ...dispenseForm, quantity: e.target.value })}
              />
            </label>
            <div className="info-box">
              <small>Total Amount</small>
              <p><b>{formatCurrency(Number(dispenseForm.quantity || 0) * Number(dispenseTarget.unit_price || 0))}</b></p>
            </div>
            <label>
              Dispensing Notes
              <input value={dispenseForm.notes} onChange={(e) => setDispenseForm({ ...dispenseForm, notes: e.target.value })} placeholder="Prescription ref or instructions" />
            </label>
            <div className="modal-actions">
              <button type="button" className="outline" onClick={() => setDispenseTarget(null)}>Cancel</button>
              <button type="submit" className="primary" disabled={dispensing}>
                {dispensing ? 'Dispensing…' : 'Confirm Dispense'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Medicine"
        message={`Remove "${deleteTarget?.name}"? Medicines with dispense or prescription history are safely archived instead of hard-deleted.`}
      />
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Eye, CreditCard, Printer, Trash2, Ban } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatCurrency, formatDateTime, getErrMsg
} from '../components/UI';

const ITEM_TYPES = ['CONSULTATION', 'LABORATORY', 'PHARMACY', 'ADDITIONAL'];
const PAYMENT_METHODS = ['CASH', 'CARD', 'UPI', 'BANK_TRANSFER', 'INSURANCE'];
const INVOICE_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'VOID'];

const EMPTY_ITEM = { item_type: 'CONSULTATION', description: '', quantity: '1', unit_price: '500' };

export default function BillingPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const isAdmin = hasRole('ADMIN');

  const [invoices, setInvoices] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    patient_id: '',
    items: [{ ...EMPTY_ITEM }],
    tax: '0',
    discount: '0',
    notes: '',
    collectNow: false,
    paymentAmount: '',
    paymentMethod: 'CASH',
    reference_number: ''
  });
  const [saving, setSaving] = useState(false);

  const [viewInv, setViewInv] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'CASH', reference_number: '' });
  const [paying, setPaying] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;

      const [invRes, patRes, docRes] = await Promise.all([
        api.get('/invoices', { params }),
        api.get('/patients'),
        api.get('/doctors')
      ]);
      setInvoices(invRes.data.data || []);
      setPatients(patRes.data.data || []);
      setDoctors(docRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load invoices'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openCreate() {
    const firstDoc = doctors[0];
    setForm({
      patient_id: patients[0]?.id ? String(patients[0].id) : '',
      items: [
        firstDoc
          ? { item_type: 'CONSULTATION', description: `Consultation - Dr. ${firstDoc.full_name}`, quantity: '1', unit_price: String(firstDoc.consultation_fee || 500) }
          : { ...EMPTY_ITEM }
      ],
      tax: '0',
      discount: '0',
      notes: '',
      collectNow: false,
      paymentAmount: '',
      paymentMethod: 'CASH',
      reference_number: ''
    });
    setCreateOpen(true);
  }

  function updateItem(idx, patch) {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it))
    }));
  }

  const subtotal = form.items.reduce((sum, it) => {
    const q = Number(it.quantity || 0);
    const p = Number(it.unit_price || 0);
    return sum + (Number.isFinite(q * p) ? q * p : 0);
  }, 0);
  const grandTotal = Math.max(0, subtotal + Number(form.tax || 0) - Number(form.discount || 0));

  async function handleCreateInvoice(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        patient_id: form.patient_id,
        items: form.items,
        tax: Number(form.tax || 0),
        discount: Number(form.discount || 0),
        notes: form.notes
      };
      if (form.collectNow && Number(form.paymentAmount || grandTotal) > 0) {
        payload.initial_payment = {
          amount: Number(form.paymentAmount || grandTotal),
          method: form.paymentMethod,
          reference_number: form.reference_number
        };
      }
      const res = await api.post('/invoices', payload);
      toast.success(`Invoice ${res.data.invoice_number} generated`);
      setCreateOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not generate invoice'));
    } finally {
      setSaving(false);
    }
  }

  async function openView(inv) {
    try {
      const res = await api.get(`/invoices/${inv.id}`);
      setViewInv(res.data.data);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load invoice details'));
    }
  }

  function openPayment(inv) {
    const due = Math.max(0, Number(inv.total) - Number(inv.paid_amount || 0));
    setPayTarget(inv);
    setPayForm({ amount: due.toFixed(2), method: 'CASH', reference_number: '' });
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    if (!payTarget) return;
    setPaying(true);
    try {
      await api.post(`/invoices/${payTarget.id}/payments`, payForm);
      toast.success('Payment recorded successfully');
      setPayTarget(null);
      load();
      if (viewInv && viewInv.id === payTarget.id) {
        openView(payTarget);
      }
    } catch (err) {
      toast.error(getErrMsg(err, 'Payment recording failed'));
    } finally {
      setPaying(false);
    }
  }

  async function voidInvoice(inv) {
    try {
      await api.patch(`/invoices/${inv.id}/void`);
      toast.success(`Invoice ${inv.invoice_number} voided`);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not void invoice'));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/invoices/${deleteTarget.id}`);
      toast.success('Invoice deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete invoice'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="REVENUE & BILLING"
        title="Billing & Invoices"
        subtitle="Generate itemized patient bills across consultation, lab, pharmacy, and hospital services."
        actions={(
          <button type="button" className="primary" onClick={openCreate}>
            <Plus size={17} /> Generate Invoice
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-filters">
            <div className="search">
              <Search size={16} />
              <input
                placeholder="Search invoice # or patient…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {INVOICE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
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
                  <th>Invoice #</th>
                  <th>Patient</th>
                  <th>Total</th>
                  <th>Paid</th>
                  <th>Balance Due</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length ? invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td><span className="code-badge">{inv.invoice_number}</span></td>
                    <td><b>{inv.patient_name || inv.patient_code}</b><small>{inv.patient_code}</small></td>
                    <td><b>{formatCurrency(inv.total)}</b><small>{inv.item_count} item(s)</small></td>
                    <td>{formatCurrency(inv.paid_amount)}</td>
                    <td><b>{formatCurrency(inv.balance_due)}</b></td>
                    <td><StatusBadge value={inv.status} /></td>
                    <td>{formatDateTime(inv.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="View & Print Invoice" onClick={() => openView(inv)}>
                          <Eye size={15} />
                        </button>
                        {['UNPAID', 'PARTIAL'].includes(inv.status) && (
                          <button type="button" className="icon-action ok" title="Record Payment" onClick={() => openPayment(inv)}>
                            <CreditCard size={15} />
                          </button>
                        )}
                        {isAdmin && inv.status === 'UNPAID' && Number(inv.paid_amount) === 0 && (
                          <button type="button" className="icon-action warn" title="Void Invoice" onClick={() => voidInvoice(inv)}>
                            <Ban size={15} />
                          </button>
                        )}
                        {isAdmin && (
                          <button type="button" className="icon-action danger" title="Delete Invoice" onClick={() => setDeleteTarget(inv)}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="8"><EmptyState text="No invoices generated yet." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Generate Patient Invoice"
        subtitle="Add consultation, laboratory, pharmacy, or additional hospital charges."
        size="xl"
      >
        <form onSubmit={handleCreateInvoice}>
          <label>
            Patient *
            <select required value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })}>
              <option value="">Select patient</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>{p.patient_code} — {p.full_name || 'Unnamed'}</option>
              ))}
            </select>
          </label>

          <div className="line-items-head">
            <h3>Invoice Line Items</h3>
            <div className="row-actions">
              <button
                type="button"
                className="outline small-btn"
                onClick={() => setForm((p) => ({ ...p, items: [...p.items, { ...EMPTY_ITEM, item_type: 'LABORATORY', description: 'Laboratory Investigation', unit_price: '450' }] }))}
              >
                + Lab Charge
              </button>
              <button
                type="button"
                className="outline small-btn"
                onClick={() => setForm((p) => ({ ...p, items: [...p.items, { ...EMPTY_ITEM, item_type: 'PHARMACY', description: 'Pharmacy Medicines', unit_price: '250' }] }))}
              >
                + Pharmacy
              </button>
              <button
                type="button"
                className="outline small-btn"
                onClick={() => setForm((p) => ({ ...p, items: [...p.items, { ...EMPTY_ITEM, item_type: 'ADDITIONAL', description: '', unit_price: '0' }] }))}
              >
                <Plus size={14} /> Add Item
              </button>
            </div>
          </div>

          <div className="line-items-list">
            {form.items.map((item, idx) => (
              <div key={idx} className="line-item-card">
                <div className="form-grid four">
                  <label>
                    Charge Category
                    <select value={item.item_type} onChange={(e) => updateItem(idx, { item_type: e.target.value })}>
                      {ITEM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label>
                    Description *
                    <input required value={item.description} onChange={(e) => updateItem(idx, { description: e.target.value })} placeholder="Service or item description" />
                  </label>
                  <label>
                    Qty *
                    <input type="number" min="1" step="0.01" required value={item.quantity} onChange={(e) => updateItem(idx, { quantity: e.target.value })} />
                  </label>
                  <label>
                    Unit Price (₹) *
                    <input type="number" min="0" step="0.01" required value={item.unit_price} onChange={(e) => updateItem(idx, { unit_price: e.target.value })} />
                  </label>
                </div>
                <div className="line-item-foot">
                  <span>Line Total: <b>{formatCurrency(Number(item.quantity || 0) * Number(item.unit_price || 0))}</b></span>
                  {form.items.length > 1 && (
                    <button type="button" className="remove-row-btn" onClick={() => setForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}>
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="form-grid three">
            <label>
              Tax (₹)
              <input type="number" min="0" step="0.01" value={form.tax} onChange={(e) => setForm({ ...form, tax: e.target.value })} />
            </label>
            <label>
              Discount (₹)
              <input type="number" min="0" step="0.01" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} />
            </label>
            <div className="total-summary-box">
              <small>Subtotal: {formatCurrency(subtotal)}</small>
              <strong>Total: {formatCurrency(grandTotal)}</strong>
            </div>
          </div>

          <label>
            Notes
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional billing notes" />
          </label>

          <label className="checkbox-row">
            <input type="checkbox" checked={form.collectNow} onChange={(e) => setForm({ ...form, collectNow: e.target.checked, paymentAmount: grandTotal.toFixed(2) })} />
            <span>Record immediate payment with this invoice</span>
          </label>

          {form.collectNow && (
            <div className="form-grid three">
              <label>
                Payment Amount (₹)
                <input type="number" min="0.01" max={grandTotal} step="0.01" value={form.paymentAmount} onChange={(e) => setForm({ ...form, paymentAmount: e.target.value })} />
              </label>
              <label>
                Payment Method
                <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
                </select>
              </label>
              <label>
                Transaction / Ref #
                <input value={form.reference_number} onChange={(e) => setForm({ ...form, reference_number: e.target.value })} placeholder="UPI/Card ref" />
              </label>
            </div>
          )}

          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>{saving ? 'Generating…' : 'Create Invoice'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Record Payment — ${payTarget?.invoice_number}`}
        subtitle={`Total: ${formatCurrency(payTarget?.total)} · Paid: ${formatCurrency(payTarget?.paid_amount)} · Due: ${formatCurrency(payTarget?.balance_due)}`}
        size="sm"
      >
        <form onSubmit={handleRecordPayment}>
          <label>
            Payment Amount (₹) *
            <input
              type="number"
              min="0.01"
              max={payTarget?.balance_due}
              step="0.01"
              required
              value={payForm.amount}
              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
            />
          </label>
          <label>
            Payment Method *
            <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
            </select>
          </label>
          <label>
            Reference Number
            <input value={payForm.reference_number} onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })} placeholder="UTR / Receipt / Card Last 4" />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setPayTarget(null)}>Cancel</button>
            <button type="submit" className="primary" disabled={paying}>{paying ? 'Recording…' : 'Record Payment'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(viewInv)} onClose={() => setViewInv(null)} title={viewInv ? `Invoice ${viewInv.invoice_number}` : 'Invoice'} size="lg">
        {viewInv && (
          <div className="printable-doc">
            <div className="doc-header">
              <div>
                <h2>SmartCare Multi-Specialty Hospital</h2>
                <p className="muted">Tax Invoice · {viewInv.invoice_number} · {formatDateTime(viewInv.created_at)}</p>
              </div>
              <div className="row-actions no-print">
                {['UNPAID', 'PARTIAL'].includes(viewInv.status) && (
                  <button type="button" className="outline" onClick={() => openPayment(viewInv)}>
                    <CreditCard size={15} /> Pay
                  </button>
                )}
                <button type="button" className="primary" onClick={() => window.print()}>
                  <Printer size={15} /> Print Invoice
                </button>
              </div>
            </div>

            <div className="kv-grid">
              <div><small>Patient</small><b>{viewInv.patient_name || viewInv.patient_code} ({viewInv.patient_code})</b></div>
              <div><small>Phone</small><b>{viewInv.patient_phone || '—'}</b></div>
              <div><small>Status</small><StatusBadge value={viewInv.status} /></div>
              <div><small>Balance Due</small><b>{formatCurrency(viewInv.balance_due)}</b></div>
            </div>

            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead><tr><th>Category</th><th>Description</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr></thead>
                <tbody>
                  {viewInv.items?.map((it) => (
                    <tr key={it.id}>
                      <td>{it.item_type}</td>
                      <td><b>{it.description}</b></td>
                      <td>{it.quantity}</td>
                      <td>{formatCurrency(it.unit_price)}</td>
                      <td><b>{formatCurrency(it.amount)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="invoice-totals">
              <div><span>Subtotal</span><b>{formatCurrency(viewInv.subtotal)}</b></div>
              <div><span>Tax</span><b>{formatCurrency(viewInv.tax)}</b></div>
              <div><span>Discount</span><b>- {formatCurrency(viewInv.discount)}</b></div>
              <div className="grand"><span>Total</span><b>{formatCurrency(viewInv.total)}</b></div>
              <div><span>Paid</span><b>{formatCurrency(viewInv.paid_amount)}</b></div>
              <div><span>Balance Due</span><b>{formatCurrency(viewInv.balance_due)}</b></div>
            </div>

            {viewInv.payments?.length > 0 && (
              <>
                <h3 className="subhead">Payment History</h3>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Received By</th><th>Amount</th></tr></thead>
                    <tbody>
                      {viewInv.payments.map((p) => (
                        <tr key={p.id}>
                          <td>{formatDateTime(p.paid_at)}</td>
                          <td>{p.method}</td>
                          <td>{p.reference_number || '—'}</td>
                          <td>{p.received_by_name || '—'}</td>
                          <td><b>{formatCurrency(p.amount)}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Invoice"
        message={`Delete invoice ${deleteTarget?.invoice_number}? Invoices with recorded payments cannot be deleted.`}
      />
    </div>
  );
}

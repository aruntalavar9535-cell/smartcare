import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, FlaskConical, Upload, Eye, Printer, Trash2, FileCheck2 } from 'lucide-react';
import api, { API_ORIGIN } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatCurrency, formatDateTime, getErrMsg
} from '../components/UI';

const LAB_STATUSES = ['REQUESTED', 'SAMPLE_COLLECTED', 'PROCESSING', 'COMPLETED', 'CANCELLED'];

export default function LaboratoryPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canOrder = hasRole('ADMIN', 'DOCTOR', 'LAB_TECHNICIAN');
  const canDelete = hasRole('ADMIN', 'LAB_TECHNICIAN');

  const [tab, setTab] = useState('orders');
  const [orders, setOrders] = useState([]);
  const [tests, setTests] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [orderOpen, setOrderOpen] = useState(false);
  const [orderForm, setOrderForm] = useState({
    patient_id: '', doctor_id: '', lab_test_id: '', test_name: '', test_category: '', normal_range: '', fee: '0', instructions: ''
  });
  const [savingOrder, setSavingOrder] = useState(false);

  const [resultTarget, setResultTarget] = useState(null);
  const [resultForm, setResultForm] = useState({ status: 'PROCESSING', result_value: '', result_text: '', normal_range: '' });
  const [savingResult, setSavingResult] = useState(false);

  const [uploadTarget, setUploadTarget] = useState(null);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [viewOrder, setViewOrder] = useState(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testForm, setTestForm] = useState({ name: '', category: 'Biochemistry', normal_range: '', unit: '', fee: '500' });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;

      const [ordRes, testRes, patRes, docRes] = await Promise.all([
        api.get('/lab_orders', { params }),
        api.get('/lab_tests'),
        api.get('/patients'),
        api.get('/doctors')
      ]);
      setOrders(ordRes.data.data || []);
      setTests(testRes.data.data || []);
      setPatients(patRes.data.data || []);
      setDoctors(docRes.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load laboratory records'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  function openNewOrder() {
    const firstTest = tests[0];
    setOrderForm({
      patient_id: patients[0]?.id ? String(patients[0].id) : '',
      doctor_id: doctors[0]?.id ? String(doctors[0].id) : '',
      lab_test_id: firstTest ? String(firstTest.id) : '',
      test_name: firstTest ? firstTest.name : '',
      test_category: firstTest ? firstTest.category : '',
      normal_range: firstTest ? (firstTest.normal_range || '') : '',
      fee: firstTest ? String(firstTest.fee || 0) : '0',
      instructions: ''
    });
    setOrderOpen(true);
  }

  function handleSelectTest(testId) {
    const t = tests.find((x) => String(x.id) === String(testId));
    if (t) {
      setOrderForm((prev) => ({
        ...prev,
        lab_test_id: String(t.id),
        test_name: t.name,
        test_category: t.category,
        normal_range: t.normal_range || '',
        fee: String(t.fee ?? 0)
      }));
    } else {
      setOrderForm((prev) => ({ ...prev, lab_test_id: '' }));
    }
  }

  async function saveOrder(e) {
    e.preventDefault();
    setSavingOrder(true);
    try {
      await api.post('/lab_orders', orderForm);
      toast.success('Laboratory order created');
      setOrderOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not create lab order'));
    } finally {
      setSavingOrder(false);
    }
  }

  function openResultModal(ord) {
    setResultTarget(ord);
    setResultForm({
      status: ord.status || 'PROCESSING',
      result_value: ord.result_value || '',
      result_text: ord.result_text || '',
      normal_range: ord.normal_range || ''
    });
  }

  async function saveResult(e) {
    e.preventDefault();
    if (!resultTarget) return;
    setSavingResult(true);
    try {
      await api.put(`/lab_orders/${resultTarget.id}`, resultForm);
      toast.success('Lab order status and results updated');
      setResultTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not update lab order'));
    } finally {
      setSavingResult(false);
    }
  }

  async function handleFileUpload(e) {
    e.preventDefault();
    if (!uploadTarget || !uploadFile) return;
    setUploading(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(uploadFile);
      });
      await api.post(`/lab_orders/${uploadTarget.id}/report`, {
        fileName: uploadFile.name,
        fileDataBase64: base64
      });
      toast.success('Lab report file uploaded');
      setUploadTarget(null);
      setUploadFile(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Report upload failed'));
    } finally {
      setUploading(false);
    }
  }

  async function saveCatalogTest(e) {
    e.preventDefault();
    try {
      await api.post('/lab_tests', testForm);
      toast.success('Test added to catalog');
      setTestOpen(false);
      setTestForm({ name: '', category: 'Biochemistry', normal_range: '', unit: '', fee: '500' });
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not add test'));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/lab_orders/${deleteTarget.id}`);
      toast.success('Lab order deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete lab order'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="DIAGNOSTICS"
        title="Laboratory Management"
        subtitle="Create diagnostic test orders, track sample processing, enter results, and upload printable reports."
        actions={canOrder && (
          <div className="heading-actions">
            <button type="button" className="outline" onClick={() => setTestOpen(true)}>
              <Plus size={16} /> Add Catalog Test
            </button>
            <button type="button" className="primary" onClick={openNewOrder}>
              <Plus size={17} /> Order Lab Test
            </button>
          </div>
        )}
      />

      <div className="tabs">
        <button type="button" className={tab === 'orders' ? 'tab active' : 'tab'} onClick={() => setTab('orders')}>
          Lab Orders ({orders.length})
        </button>
        <button type="button" className={tab === 'catalog' ? 'tab active' : 'tab'} onClick={() => setTab('catalog')}>
          Test Catalog ({tests.length})
        </button>
      </div>

      {tab === 'orders' ? (
        <div className="panel">
          <div className="toolbar">
            <div className="toolbar-filters">
              <div className="search">
                <Search size={16} />
                <input
                  placeholder="Search patient, test name, category…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                {LAB_STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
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
                    <th>Order #</th>
                    <th>Patient</th>
                    <th>Test &amp; Category</th>
                    <th>Result</th>
                    <th>Status</th>
                    <th>Ordered At</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.length ? orders.map((o) => (
                    <tr key={o.id}>
                      <td><span className="code-badge">LAB-{o.id}</span></td>
                      <td><b>{o.patient_name || o.patient_code}</b><small>{o.patient_code}</small></td>
                      <td>
                        <b>{o.test_name}</b>
                        <small>{o.test_category || 'General'} · {formatCurrency(o.fee)}</small>
                      </td>
                      <td>
                        <b>{o.result_value || 'Pending'}</b>
                        <small>{o.report_file_name ? `Attached: ${o.report_file_name}` : o.normal_range ? `Ref: ${o.normal_range}` : ''}</small>
                      </td>
                      <td><StatusBadge value={o.status} /></td>
                      <td>{formatDateTime(o.ordered_at)}</td>
                      <td>
                        <div className="row-actions">
                          <button type="button" className="icon-action" title="View & Print Report" onClick={() => setViewOrder(o)}>
                            <Eye size={15} />
                          </button>
                          {canOrder && (
                            <>
                              <button type="button" className="icon-action ok" title="Update Status & Enter Results" onClick={() => openResultModal(o)}>
                                <FileCheck2 size={15} />
                              </button>
                              <button type="button" className="icon-action" title="Upload Report File" onClick={() => { setUploadTarget(o); setUploadFile(null); }}>
                                <Upload size={15} />
                              </button>
                            </>
                          )}
                          {canDelete && (
                            <button type="button" className="icon-action danger" title="Delete Order" onClick={() => setDeleteTarget(o)}>
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="7"><EmptyState text="No laboratory orders found." /></td></tr>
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
                <tr><th>Test Name</th><th>Category</th><th>Normal Range</th><th>Unit</th><th>Standard Fee</th></tr>
              </thead>
              <tbody>
                {tests.map((t) => (
                  <tr key={t.id}>
                    <td><b>{t.name}</b></td>
                    <td>{t.category}</td>
                    <td>{t.normal_range || '—'}</td>
                    <td>{t.unit || '—'}</td>
                    <td><b>{formatCurrency(t.fee)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={orderOpen} onClose={() => setOrderOpen(false)} title="Create Laboratory Order" subtitle="Select patient and diagnostic test." size="md">
        <form onSubmit={saveOrder}>
          <div className="form-grid">
            <label>
              Patient *
              <select required value={orderForm.patient_id} onChange={(e) => setOrderForm({ ...orderForm, patient_id: e.target.value })}>
                <option value="">Select patient</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.patient_code} — {p.full_name || 'Unnamed'}</option>
                ))}
              </select>
            </label>
            <label>
              Referring Doctor
              <select value={orderForm.doctor_id} onChange={(e) => setOrderForm({ ...orderForm, doctor_id: e.target.value })}>
                <option value="">Self / Walk-in</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>Dr. {d.full_name}</option>
                ))}
              </select>
            </label>
            <label>
              Select Test from Catalog
              <select value={orderForm.lab_test_id} onChange={(e) => handleSelectTest(e.target.value)}>
                <option value="">Custom test</option>
                {tests.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({formatCurrency(t.fee)})</option>
                ))}
              </select>
            </label>
            <label>
              Test Name *
              <input required value={orderForm.test_name} onChange={(e) => setOrderForm({ ...orderForm, test_name: e.target.value })} />
            </label>
            <label>
              Category
              <input value={orderForm.test_category} onChange={(e) => setOrderForm({ ...orderForm, test_category: e.target.value })} />
            </label>
            <label>
              Test Fee (₹)
              <input type="number" min="0" step="0.01" value={orderForm.fee} onChange={(e) => setOrderForm({ ...orderForm, fee: e.target.value })} />
            </label>
          </div>
          <label>
            Reference Normal Range
            <input value={orderForm.normal_range} onChange={(e) => setOrderForm({ ...orderForm, normal_range: e.target.value })} />
          </label>
          <label>
            Sample / Preparation Instructions
            <textarea rows={2} value={orderForm.instructions} onChange={(e) => setOrderForm({ ...orderForm, instructions: e.target.value })} placeholder="Fasting 8-10 hours prior to sample collection" />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setOrderOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={savingOrder}>{savingOrder ? 'Ordering…' : 'Create Lab Order'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resultTarget)}
        onClose={() => setResultTarget(null)}
        title={resultTarget ? `Update Lab Order LAB-${resultTarget.id}` : 'Update Results'}
        subtitle={resultTarget ? `${resultTarget.test_name} · ${resultTarget.patient_name || resultTarget.patient_code}` : ''}
        size="md"
      >
        <form onSubmit={saveResult}>
          <div className="form-grid">
            <label>
              Order Status *
              <select value={resultForm.status} onChange={(e) => setResultForm({ ...resultForm, status: e.target.value })}>
                {LAB_STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
            </label>
            <label>
              Measured Result Value
              <input value={resultForm.result_value} onChange={(e) => setResultForm({ ...resultForm, result_value: e.target.value })} placeholder="e.g. 92 mg/dL or Normal" />
            </label>
          </div>
          <label>
            Reference Range
            <input value={resultForm.normal_range} onChange={(e) => setResultForm({ ...resultForm, normal_range: e.target.value })} />
          </label>
          <label>
            Detailed Pathologist / Technician Findings
            <textarea rows={4} value={resultForm.result_text} onChange={(e) => setResultForm({ ...resultForm, result_text: e.target.value })} placeholder="Enter observations and clinical interpretation…" />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setResultTarget(null)}>Cancel</button>
            <button type="submit" className="primary" disabled={savingResult}>{savingResult ? 'Saving…' : 'Save Results'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(uploadTarget)}
        onClose={() => setUploadTarget(null)}
        title={`Upload Lab Report (LAB-${uploadTarget?.id})`}
        subtitle="Accepted formats: PDF, PNG, JPG, JPEG, TXT (max 5 MB)"
        size="sm"
      >
        <form onSubmit={handleFileUpload}>
          <label>
            Choose Report File *
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.txt"
              required
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setUploadTarget(null)}>Cancel</button>
            <button type="submit" className="primary" disabled={uploading || !uploadFile}>
              {uploading ? 'Uploading…' : 'Upload Report'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewOrder)}
        onClose={() => setViewOrder(null)}
        title={viewOrder ? `Laboratory Report LAB-${viewOrder.id}` : 'Lab Report'}
        size="lg"
      >
        {viewOrder && (
          <div className="printable-doc">
            <div className="doc-header">
              <div>
                <h2>SmartCare Diagnostic Laboratory</h2>
                <p className="muted">Ordered: {formatDateTime(viewOrder.ordered_at)} {viewOrder.completed_at ? `· Completed: ${formatDateTime(viewOrder.completed_at)}` : ''}</p>
              </div>
              <button type="button" className="primary no-print" onClick={() => window.print()}>
                <Printer size={16} /> Print Report
              </button>
            </div>
            <div className="kv-grid">
              <div><small>Patient</small><b>{viewOrder.patient_name || viewOrder.patient_code} ({viewOrder.patient_code})</b></div>
              <div><small>Referring Doctor</small><b>{viewOrder.doctor_name ? `Dr. ${viewOrder.doctor_name}` : viewOrder.ordered_by_name || '—'}</b></div>
              <div><small>Test Name</small><b>{viewOrder.test_name}</b></div>
              <div><small>Status</small><StatusBadge value={viewOrder.status} /></div>
            </div>
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead><tr><th>Parameter / Test</th><th>Result Value</th><th>Normal Range</th></tr></thead>
                <tbody>
                  <tr>
                    <td><b>{viewOrder.test_name}</b><small>{viewOrder.test_category || ''}</small></td>
                    <td><b>{viewOrder.result_value || 'Pending'}</b></td>
                    <td>{viewOrder.normal_range || '—'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {viewOrder.result_text && (
              <div className="info-box" style={{ marginTop: 14 }}>
                <small>Findings &amp; Interpretation</small>
                <p>{viewOrder.result_text}</p>
              </div>
            )}
            {viewOrder.result_file_url && (
              <div className="info-box no-print" style={{ marginTop: 14 }}>
                <small>Uploaded Report Attachment</small>
                <p>
                  <a href={`${API_ORIGIN}${viewOrder.result_file_url}`} target="_blank" rel="noreferrer" className="text-link">
                    <FlaskConical size={14} /> Open {viewOrder.report_file_name || 'Uploaded Report'} →
                  </a>
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={testOpen} onClose={() => setTestOpen(false)} title="Add Test to Lab Catalog" size="sm">
        <form onSubmit={saveCatalogTest}>
          <label>Test Name *<input required value={testForm.name} onChange={(e) => setTestForm({ ...testForm, name: e.target.value })} /></label>
          <label>Category *<input required value={testForm.category} onChange={(e) => setTestForm({ ...testForm, category: e.target.value })} /></label>
          <label>Normal Range<input value={testForm.normal_range} onChange={(e) => setTestForm({ ...testForm, normal_range: e.target.value })} /></label>
          <div className="form-grid">
            <label>Unit<input value={testForm.unit} onChange={(e) => setTestForm({ ...testForm, unit: e.target.value })} /></label>
            <label>Fee (₹) *<input type="number" min="0" step="0.01" required value={testForm.fee} onChange={(e) => setTestForm({ ...testForm, fee: e.target.value })} /></label>
          </div>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setTestOpen(false)}>Cancel</button>
            <button type="submit" className="primary">Add Test</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Lab Order"
        message={`Delete laboratory order LAB-${deleteTarget?.id} (${deleteTarget?.test_name})?`}
      />
    </div>
  );
}

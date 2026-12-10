import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, RefreshCw, Users, Pencil, Trash2 } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  PageHeader, Modal, ConfirmDialog, StatusBadge, Loader, EmptyState,
  formatCurrency, getErrMsg
} from '../components/UI';

export default function DepartmentsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const isAdmin = hasRole('ADMIN');

  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [saving, setSaving] = useState(false);

  const [deptDetail, setDeptDetail] = useState(null);
  const [doctorsOpen, setDoctorsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/departments', { params: search.trim() ? { search: search.trim() } : {} });
      setDepartments(res.data.data || []);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load departments'));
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
    setForm({ name: '', description: '' });
    setFormOpen(true);
  }

  function openEdit(dep) {
    setEditing(dep);
    setForm({ name: dep.name || '', description: dep.description || '' });
    setFormOpen(true);
  }

  async function viewDoctors(dep) {
    try {
      const res = await api.get(`/departments/${dep.id}`);
      setDeptDetail(res.data.data);
      setDoctorsOpen(true);
    } catch (e) {
      toast.error(getErrMsg(e, 'Could not load department doctors'));
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/departments/${editing.id}`, form);
        toast.success('Department updated');
      } else {
        await api.post('/departments', form);
        toast.success('Department created');
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not save department'));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/departments/${deleteTarget.id}`);
      toast.success('Department deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete department'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="SPECIALTIES"
        title="Department Management"
        subtitle="Multi-specialty clinical departments, assigned doctors, and visit volume."
        actions={isAdmin && (
          <button type="button" className="primary" onClick={openAdd}>
            <Plus size={17} /> Add Department
          </button>
        )}
      />

      <div className="panel">
        <div className="toolbar">
          <div className="search">
            <Search size={16} />
            <input
              placeholder="Search departments…"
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
                  <th>ID</th>
                  <th>Department Name</th>
                  <th>Description</th>
                  <th>Doctors</th>
                  <th>Appointments</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {departments.length ? departments.map((dep) => (
                  <tr key={dep.id}>
                    <td><span className="code-badge">#{dep.id}</span></td>
                    <td><b>{dep.name}</b></td>
                    <td className="wrap-cell">{dep.description || '—'}</td>
                    <td>
                      <button type="button" className="link-pill" onClick={() => viewDoctors(dep)}>
                        <Users size={13} /> {dep.doctor_count ?? 0} doctor(s)
                      </button>
                    </td>
                    <td>{dep.appointment_count ?? 0}</td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="icon-action" title="View department doctors" onClick={() => viewDoctors(dep)}>
                          <Users size={15} />
                        </button>
                        {isAdmin && (
                          <>
                            <button type="button" className="icon-action" title="Edit department" onClick={() => openEdit(dep)}>
                              <Pencil size={15} />
                            </button>
                            <button type="button" className="icon-action danger" title="Delete department" onClick={() => setDeleteTarget(dep)}>
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="6"><EmptyState text="No departments found." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add New Department'}
        subtitle="Manage hospital clinical specialties."
        size="sm"
      >
        <form onSubmit={handleSave}>
          <label>
            Department Name *
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Oncology" />
          </label>
          <label>
            Description
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="modal-actions">
            <button type="button" className="outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Update Department' : 'Create Department'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={doctorsOpen}
        onClose={() => setDoctorsOpen(false)}
        title={deptDetail ? `${deptDetail.name} — Assigned Doctors` : 'Department Doctors'}
        subtitle={deptDetail?.description || ''}
        size="lg"
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Doctor</th><th>Specialization</th><th>Qualification</th><th>Fee</th><th>Availability</th><th>Status</th></tr>
            </thead>
            <tbody>
              {deptDetail?.doctors?.length ? deptDetail.doctors.map((doc) => (
                <tr key={doc.id}>
                  <td><b>{doc.full_name}</b><small>{doc.email}</small></td>
                  <td>{doc.specialization}</td>
                  <td>{doc.qualification || '—'}</td>
                  <td>{formatCurrency(doc.consultation_fee)}</td>
                  <td>{doc.availability || '—'}</td>
                  <td><StatusBadge value={doc.is_active && doc.user_active ? 'ACTIVE' : 'INACTIVE'} /></td>
                </tr>
              )) : (
                <tr><td colSpan="6"><EmptyState text="No doctors assigned to this department yet." /></td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title="Delete Department"
        message={`Delete "${deleteTarget?.name}"? Departments with linked doctors, staff, or appointments are protected from deletion.`}
      />
    </div>
  );
}

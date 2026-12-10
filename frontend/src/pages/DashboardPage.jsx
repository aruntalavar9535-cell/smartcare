import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, Stethoscope, Building2, CalendarDays, CalendarCheck2,
  UserCog, IndianRupee, Receipt, RefreshCw, AlertTriangle, FlaskConical
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
  AreaChart, Area, PieChart, Pie, Cell, Legend
} from 'recharts';
import api from '../services/api';
import { PageHeader, StatusBadge, Loader, formatCurrency, formatDateTime, formatDate, getErrMsg } from '../components/UI';

const PIE_COLORS = ['#0d9488', '#2563eb', '#16a34a', '#dc2626', '#d97706'];

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/dashboard');
      setData(res.data);
      setErr('');
    } catch (e) {
      setErr(getErrMsg(e, 'Dashboard data could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const stats = data?.stats || {};
  const charts = data?.charts || {};

  const kpis = [
    { label: 'Total Patients', value: stats.patients ?? '—', sub: 'Registered in MySQL', icon: Users, to: '/patients' },
    { label: 'Active Doctors', value: stats.doctors ?? '—', sub: `${stats.allDoctors ?? 0} total specialists`, icon: Stethoscope, to: '/doctors' },
    { label: 'Departments', value: stats.departments ?? '—', sub: 'Multi-specialty units', icon: Building2, to: '/departments' },
    { label: 'Total Appointments', value: stats.totalAppointments ?? '—', sub: 'All scheduled visits', icon: CalendarDays, to: '/appointments' },
    { label: "Today's Appointments", value: stats.todayAppointments ?? '—', sub: 'Scheduled for today', icon: CalendarCheck2, to: '/appointments' },
    { label: 'Total Staff', value: stats.staff ?? '—', sub: 'Active hospital staff', icon: UserCog, to: '/staff' },
    { label: 'Total Revenue', value: stats.totalRevenue !== undefined ? formatCurrency(stats.totalRevenue) : '—', sub: `Collected: ${formatCurrency(stats.collectedRevenue || 0)}`, icon: IndianRupee, to: '/invoices' },
    { label: 'Pending Invoices', value: stats.pendingInvoices ?? '—', sub: `Due: ${formatCurrency(stats.pendingAmount || 0)}`, icon: Receipt, to: '/invoices' }
  ];

  const appointmentStats = (charts.appointmentStats || []).map((item) => ({
    name: String(item.status || '').replace('_', ' '),
    value: Number(item.count || 0)
  }));

  const deptData = (charts.departmentDistribution || []).slice(0, 8).map((d) => ({
    name: d.name.length > 14 ? `${d.name.slice(0, 13)}…` : d.name,
    patients: Number(d.patient_count || 0),
    appointments: Number(d.appointment_count || 0)
  }));

  return (
    <div>
      <PageHeader
        eyebrow="HOSPITAL OVERVIEW"
        title="Executive Admin Dashboard"
        subtitle="Real-time clinical, operational, and financial metrics powered by MySQL."
        actions={(
          <button type="button" className="outline" onClick={load} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} /> Refresh
          </button>
        )}
      />

      {err && <div className="alert">{err}</div>}
      {loading && !data ? <Loader text="Loading hospital analytics…" /> : (
        <>
          <div className="stat-grid">
            {kpis.map((k) => {
              const Icon = k.icon;
              return (
                <Link to={k.to} className="stat-card stat-link" key={k.label}>
                  <div className="stat-top">
                    <span>{k.label}</span>
                    <i><Icon size={18} /></i>
                  </div>
                  <strong>{k.value}</strong>
                  <small>{k.sub}</small>
                </Link>
              );
            })}
          </div>

          {(stats.lowStockMedicines > 0 || stats.pendingLabOrders > 0) && (
            <div className="alert-strip">
              {stats.lowStockMedicines > 0 && (
                <Link to="/medicines" className="mini-alert warn">
                  <AlertTriangle size={16} />
                  <span><b>{stats.lowStockMedicines}</b> medicine(s) at or below reorder level</span>
                </Link>
              )}
              {stats.pendingLabOrders > 0 && (
                <Link to="/lab_orders" className="mini-alert info">
                  <FlaskConical size={16} />
                  <span><b>{stats.pendingLabOrders}</b> laboratory order(s) awaiting completion</span>
                </Link>
              )}
            </div>
          )}

          <div className="chart-grid">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Monthly Patient Registrations</h2>
                  <p className="muted">New patient enrollments over the last 6 months</p>
                </div>
              </div>
              {charts.monthlyPatients?.length ? (
                <div className="chart-box">
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={charts.monthlyPatients}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#edf2f3" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Patients" fill="#0d9488" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="empty">No monthly patient registration data yet.</p>}
            </div>

            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Monthly Revenue</h2>
                  <p className="muted">Collected payments vs billed invoice totals</p>
                </div>
              </div>
              {charts.monthlyRevenue?.length ? (
                <div className="chart-box">
                  <ResponsiveContainer width="100%" height={260}>
                    <AreaChart data={charts.monthlyRevenue}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#edf2f3" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Area type="monotone" dataKey="billed" name="Billed (₹)" stroke="#2563eb" fill="#dbeafe" />
                      <Area type="monotone" dataKey="revenue" name="Collected (₹)" stroke="#0d9488" fill="#ccfbf1" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="empty">No billing or payment transactions recorded yet.</p>}
            </div>

            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Appointment Statistics</h2>
                  <p className="muted">Breakdown by consultation status</p>
                </div>
              </div>
              {appointmentStats.length ? (
                <div className="chart-box">
                  <ResponsiveContainer width="100%" height={260}>
                    <PieChart>
                      <Pie data={appointmentStats} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={88} paddingAngle={3} label>
                        {appointmentStats.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="empty">No appointments scheduled yet.</p>}
            </div>

            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Department-wise Patient Distribution</h2>
                  <p className="muted">Patients &amp; appointments across specialties</p>
                </div>
              </div>
              {deptData.length ? (
                <div className="chart-box">
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={deptData} layout="vertical" margin={{ left: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#edf2f3" />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="patients" name="Patients" fill="#0d9488" radius={[0, 4, 4, 0]} />
                      <Bar dataKey="appointments" name="Appointments" fill="#0ea5e9" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="empty">No department activity yet.</p>}
            </div>
          </div>

          <div className="two-col">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Recent Appointments</h2>
                  <p className="muted">Latest patient consultations</p>
                </div>
                <Link className="text-link" to="/appointments">View all →</Link>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Doctor</th>
                      <th>Department</th>
                      <th>Scheduled At</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.recentAppointments?.length ? data.recentAppointments.map((r) => (
                      <tr key={r.id}>
                        <td><b>{r.patient_name || r.patient_code}</b><small>{r.patient_code}</small></td>
                        <td>{r.doctor_name}</td>
                        <td>{r.department_name || '—'}</td>
                        <td>{formatDateTime(r.appointment_at)}</td>
                        <td><StatusBadge value={r.status} /></td>
                      </tr>
                    )) : (
                      <tr><td colSpan="5" className="empty">No appointments found yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Low-Stock Pharmacy Alerts</h2>
                  <p className="muted">Medicines needing immediate restock</p>
                </div>
                <Link className="text-link" to="/medicines">Open pharmacy →</Link>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Stock</th>
                      <th>Reorder</th>
                      <th>Expiry</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.lowStockList?.length ? data.lowStockList.map((m) => (
                      <tr key={m.id}>
                        <td><b>{m.name}</b><small>{m.category || 'General'}</small></td>
                        <td><span className="pill pill-cancelled">{m.quantity}</span></td>
                        <td>{m.reorder_level}</td>
                        <td>{formatDate(m.expiry_date)}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan="4" className="empty">All medicines are sufficiently stocked.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

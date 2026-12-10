import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeartPulse } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getErrMsg } from '../components/UI';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: 'admin@smartcare.local', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/auth/login', form);
      login(data.token, data.user, data.expiresAt);
      navigate('/', { replace: true });
    } catch (err) {
      setError(getErrMsg(err, 'Unable to sign in. Check API connection.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mark">
          <HeartPulse size={22} />
        </div>
        <p className="eyebrow">SMARTCARE HOSPITAL</p>
        <h1>Welcome back</h1>
        <p className="muted">Sign in to your multi-specialty hospital workspace.</p>
        {error && <div className="alert">{error}</div>}
        <label>
          Email address
          <input
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            placeholder="Enter password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>
        <button className="primary full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="hint">Demo admin: admin@smartcare.local · Admin@12345</p>
      </form>
    </main>
  );
}

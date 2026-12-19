import React, { useState } from 'react';
import { api, setToken } from '../api';

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'join'
  const [form, setForm] = useState({
    tenantName: '',
    inviteCode: '',
    name: '',
    email: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const update = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      let res;
      if (mode === 'login') {
        res = await api.login({ email: form.email, password: form.password });
      } else if (mode === 'signup') {
        res = await api.signup({
          tenantName: form.tenantName,
          name: form.name,
          email: form.email,
          password: form.password,
        });
      } else {
        res = await api.join({
          inviteCode: form.inviteCode,
          name: form.name,
          email: form.email,
          password: form.password,
        });
      }
      setToken(res.token);
      onAuthenticated();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div style={{ marginBottom: 18 }}>
          <div className="brand" style={{ marginBottom: 6 }}>
            <span>CampusDrive</span>
            <span className="brand-badge">ABES Multi-Tenant Vault</span>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            Isolated cloud file storage for ABES clubs &amp; departments (15 MB quota · 3 versions · 10-min share links).
          </p>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => { setMode('login'); setError(''); }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => { setMode('signup'); setError(''); }}
          >
            Create Tenant
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'join' ? 'active' : ''}`}
            onClick={() => { setMode('join'); setError(''); }}
          >
            Join Tenant
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <div className="field">
              <label>Club or Department Name (Tenant)</label>
              <input
                type="text"
                placeholder="e.g., ABES Robotics Club"
                value={form.tenantName}
                onChange={update('tenantName')}
                required
              />
            </div>
          )}

          {mode === 'join' && (
            <div className="field">
              <label>Tenant Invite Code</label>
              <input
                type="text"
                placeholder="e.g., ROBO-A1B2C3"
                value={form.inviteCode}
                onChange={update('inviteCode')}
                required
              />
            </div>
          )}

          {mode !== 'login' && (
            <div className="field">
              <label>Your Full Name</label>
              <input
                type="text"
                placeholder="e.g., Aarav Sharma"
                value={form.name}
                onChange={update('name')}
                required
              />
            </div>
          )}

          <div className="field">
            <label>Email</label>
            <input
              type="email"
              placeholder="you@abes.ac.in"
              value={form.email}
              onChange={update('email')}
              required
            />
          </div>

          <div className="field">
            <label>Password</label>
            <input
              type="password"
              placeholder="Minimum 6 characters"
              value={form.password}
              onChange={update('password')}
              minLength={6}
              required
            />
          </div>

          <button className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign In to Workspace'
              : mode === 'signup'
              ? 'Create Tenant Workspace (Owner)'
              : 'Join Workspace (Member)'}
          </button>
        </form>
      </div>
    </div>
  );
}

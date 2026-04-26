import React, { useState, useEffect } from 'react';
import './App.css';
import BillAnalyzer from './BillAnalyzer';

const API_BASE = process.env.REACT_APP_API_URL || '/api';

const DEFAULT_FORM = {
  provider: 'AWS',
  instanceType: 'small',
  hours: '',
  storage: '',
};

export default function App() {
  const [tab, setTab] = useState('estimator');
  const [form, setForm] = useState(DEFAULT_FORM);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchHistory();
  }, []);

  const fetchHistory = async () => {
    try {
      const res = await fetch(`${API_BASE}/history`);
      const data = await res.json();
      setHistory(data);
    } catch {
      // silently ignore history load failure
    }
  };

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const { hours, storage } = form;

    if (!hours || !storage || Number(hours) <= 0 || Number(storage) < 0) {
      setError('Please enter valid hours (> 0) and storage (>= 0).');
      return;
    }

    setLoading(true);
    setError('');
    setResult(null);

    try {
      const res = await fetch(`${API_BASE}/estimate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: form.provider,
          instanceType: form.instanceType,
          hours: Number(hours),
          storage: Number(storage),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Something went wrong.');
      } else {
        setResult(data);
        fetchHistory();
      }
    } catch {
      setError('Cannot reach the server. Make sure the backend is running.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app">
      <h1>Cloud Cost Estimator</h1>
      <p className="subtitle">Estimate workload costs or analyse a real cloud bill</p>

      {/* Tabs */}
      <div className="tabs">
        <button className={`tab${tab === 'estimator' ? ' tab-active' : ''}`} onClick={() => setTab('estimator')}>
          Cost Estimator
        </button>
        <button className={`tab${tab === 'analyzer' ? ' tab-active' : ''}`} onClick={() => setTab('analyzer')}>
          Bill Analyzer
        </button>
      </div>

      {/* ── Cost Estimator tab ── */}
      {tab === 'estimator' && (
        <>
          <div className="card">
            <h2>Enter Workload Details</h2>
            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <div className="form-group">
                  <label>Cloud Provider</label>
                  <select name="provider" value={form.provider} onChange={handleChange}>
                    <option value="AWS">AWS</option>
                    <option value="Azure">Azure</option>
                    <option value="GCP">GCP</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Instance Type</label>
                  <select name="instanceType" value={form.instanceType} onChange={handleChange}>
                    <option value="small">Small — $0.02 / hr</option>
                    <option value="medium">Medium — $0.05 / hr</option>
                    <option value="large">Large — $0.10 / hr</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Usage Hours / Month</label>
                  <input
                    type="number"
                    name="hours"
                    placeholder="e.g. 720"
                    min="1"
                    max="744"
                    value={form.hours}
                    onChange={handleChange}
                  />
                </div>

                <div className="form-group">
                  <label>Storage (GB)</label>
                  <input
                    type="number"
                    name="storage"
                    placeholder="e.g. 100"
                    min="0"
                    value={form.storage}
                    onChange={handleChange}
                  />
                </div>
              </div>

              {error && <div className="error">{error}</div>}

              <button className="btn" type="submit" disabled={loading}>
                {loading ? 'Calculating...' : 'Calculate Cost'}
              </button>
            </form>
          </div>

          {result && (
            <div className="result">
              <h3>Estimation Result</h3>
              <div className="result-grid">
                <span className="label">Provider</span>
                <span className="value">{result.provider}</span>

                <span className="label">Instance</span>
                <span className="value">{result.instanceType}</span>

                <span className="label">Hours</span>
                <span className="value">{result.hours} hrs</span>

                <span className="label">Storage</span>
                <span className="value">{result.storage} GB</span>

                <span className="label">Compute Cost</span>
                <span className="value">${result.computeCost}</span>

                <span className="label">Storage Cost</span>
                <span className="value">${result.storageCost}</span>
              </div>
              <div className="total-cost">Total: ${result.totalCost} / month</div>
            </div>
          )}

          <div className="card">
            <h2>
              Estimation History
              <button className="refresh-btn" onClick={fetchHistory}>Refresh</button>
            </h2>
            {history.length === 0 ? (
              <p className="empty">No estimations yet. Submit one above!</p>
            ) : (
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Instance</th>
                    <th>Hours</th>
                    <th>Storage (GB)</th>
                    <th>Total Cost</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item._id}>
                      <td>{item.provider}</td>
                      <td>{item.instanceType}</td>
                      <td>{item.hours}</td>
                      <td>{item.storage}</td>
                      <td>${item.totalCost}</td>
                      <td>{new Date(item.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* ── Bill Analyzer tab ── */}
      {tab === 'analyzer' && <BillAnalyzer />}
    </div>
  );
}

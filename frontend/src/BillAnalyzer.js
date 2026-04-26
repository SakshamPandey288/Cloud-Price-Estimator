import React, { useState, useCallback, useEffect } from 'react';
import Papa from 'papaparse';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  PieChart, Pie, Cell,
  AreaChart, Area,
  LineChart, Line,
} from 'recharts';

const API_BASE = process.env.REACT_APP_API_URL || '/api';
const COLORS = ['#4a6cf7', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#f97316', '#84cc16', '#ec4899', '#6366f1'];
const CMP_COLORS = ['#4a6cf7', '#10b981'];

function normalize(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

function findColumn(headers, candidates) {
  const norm = headers.map(normalize);
  for (const c of candidates) {
    const idx = norm.findIndex(h => h === c || h.includes(c) || c.includes(h));
    if (idx !== -1) return headers[idx];
  }
  return null;
}

function detectColumns(headers) {
  return {
    date: findColumn(headers, ['usagestartdate', 'billingperiodstartdate', 'usagestart', 'date', 'month', 'period', 'billingperiod']),
    service: findColumn(headers, ['lineitemproductcode', 'productproductname', 'productname', 'servicedescription', 'metercategory', 'servicename', 'meteringservice', 'service', 'product']),
    cost: findColumn(headers, ['lineitemunblendedcost', 'pretaxcost', 'costinbillingcurrency', 'billedcost', 'cost', 'amount', 'charge', 'total']),
    provider: findColumn(headers, ['provider', 'cloudprovider', 'cloud', 'vendor']),
    region: findColumn(headers, ['productregion', 'locationregion', 'resourcelocation', 'region', 'location', 'availabilityzone']),
  };
}

function parseMonth(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (/^\d{4}-\d{2}/.test(dateStr)) return dateStr.substring(0, 7);
  return String(dateStr).substring(0, 7);
}

const fmt = (v) => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function shortName(s, max = 20) { return s.length > max ? s.slice(0, max) + '…' : s; }

const ChartTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <p className="tooltip-label">{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color || '#4a6cf7' }}>
          {p.name && p.name !== 'cost' ? `${p.name}: ` : ''}{fmt(p.value)}
        </p>
      ))}
    </div>
  );
};

function buildComparisonData(a, b) {
  // merged service data — top 10 by combined cost
  const svcMap = {};
  a.byService.forEach(s => { svcMap[s.name] = { ...svcMap[s.name], a: s.cost }; });
  b.byService.forEach(s => { svcMap[s.name] = { ...svcMap[s.name], b: s.cost }; });
  const services = Object.entries(svcMap)
    .map(([name, v]) => ({ name: shortName(name, 18), [a.filename]: +(v.a || 0).toFixed(2), [b.filename]: +(v.b || 0).toFixed(2), _max: Math.max(v.a || 0, v.b || 0) }))
    .sort((x, y) => y._max - x._max)
    .slice(0, 10);

  // merged monthly timeline
  const monthSet = new Set([...a.byMonth.map(m => m.month), ...b.byMonth.map(m => m.month)]);
  const months = [...monthSet].sort().map(month => ({
    month,
    [a.filename]: +(a.byMonth.find(m => m.month === month)?.cost || 0).toFixed(2),
    [b.filename]: +(b.byMonth.find(m => m.month === month)?.cost || 0).toFixed(2),
  }));

  return { services, months };
}

// ─────────────────────────────────────────────────────────────────────────────

export default function BillAnalyzer() {
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [data, setData] = useState(null);

  const [savedBills, setSavedBills] = useState([]);
  const [billsLoading, setBillsLoading] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle'); // idle | saving | saved | error

  const [compareIds, setCompareIds] = useState([]);
  const [compareView, setCompareView] = useState(false);

  useEffect(() => { fetchSavedBills(); }, []);

  const fetchSavedBills = async () => {
    setBillsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/bills`);
      if (res.ok) setSavedBills(await res.json());
    } catch { /* backend may not be running */ }
    finally { setBillsLoading(false); }
  };

  const saveBill = async () => {
    if (!data) return;
    setSaveStatus('saving');
    try {
      const res = await fetch(`${API_BASE}/bills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: fileName,
          totalCost: data.totalCost,
          rowCount: data.rowCount,
          serviceCount: data.serviceCount,
          byService: data.byService,
          byMonth: data.byMonth,
          byProvider: data.byProvider,
          byRegion: data.byRegion,
        }),
      });
      if (!res.ok) throw new Error();
      setSaveStatus('saved');
      fetchSavedBills();
    } catch {
      setSaveStatus('error');
    }
  };

  const deleteBill = async (id) => {
    try {
      await fetch(`${API_BASE}/bills/${id}`, { method: 'DELETE' });
      setSavedBills(prev => prev.filter(b => b._id !== id));
      setCompareIds(prev => prev.filter(c => c !== id));
    } catch { /* silently ignore */ }
  };

  const toggleCompare = (id) => {
    setCompareIds(prev => {
      if (prev.includes(id)) return prev.filter(c => c !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const processCSV = useCallback((file) => {
    setParseError('');
    setFileName(file.name);
    setSaveStatus('idle');

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: ({ data: rows }) => {
        if (!rows?.length) { setParseError('CSV file is empty.'); return; }

        const headers = Object.keys(rows[0]);
        const cols = detectColumns(headers);

        if (!cols.cost) {
          setParseError(`Could not find a cost column. Expected "cost", "amount", "charge", or similar.\nFound: ${headers.join(', ')}`);
          return;
        }

        const parsed = rows
          .map(r => ({
            cost: parseFloat(String(r[cols.cost] ?? '').replace(/[$,\s]/g, '')) || 0,
            service: cols.service ? (r[cols.service] || 'Unknown') : 'Unknown',
            month: cols.date ? parseMonth(r[cols.date]) : null,
            provider: cols.provider ? (r[cols.provider] || 'Unknown') : null,
            region: cols.region ? (r[cols.region] || 'Unknown') : null,
          }))
          .filter(r => r.cost > 0);

        if (!parsed.length) { setParseError('No rows with cost > 0 found.'); return; }

        const totalCost = parsed.reduce((s, r) => s + r.cost, 0);

        const svcMap = {};
        parsed.forEach(r => { svcMap[r.service] = (svcMap[r.service] || 0) + r.cost; });
        const byService = Object.entries(svcMap)
          .sort((a, b) => b[1] - a[1])
          .map(([name, cost]) => ({ name: shortName(name, 22), cost: +cost.toFixed(2) }));

        const monthMap = {};
        parsed.forEach(r => { if (r.month) monthMap[r.month] = (monthMap[r.month] || 0) + r.cost; });
        const byMonth = Object.entries(monthMap)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([month, cost]) => ({ month, cost: +cost.toFixed(2) }));

        const provMap = {};
        parsed.forEach(r => { if (r.provider) provMap[r.provider] = (provMap[r.provider] || 0) + r.cost; });
        const byProvider = Object.entries(provMap).map(([name, cost]) => ({ name, value: +cost.toFixed(2) }));

        const regMap = {};
        parsed.forEach(r => { if (r.region) regMap[r.region] = (regMap[r.region] || 0) + r.cost; });
        const byRegion = Object.entries(regMap)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([name, cost]) => ({ name: shortName(name, 16), cost: +cost.toFixed(2) }));

        setData({
          totalCost, rowCount: parsed.length, serviceCount: Object.keys(svcMap).length,
          byService, byMonth, byProvider, byRegion,
          hasProvider: byProvider.length > 1,
          hasRegion: byRegion.length > 0,
          hasTimeline: byMonth.length > 1,
        });
      },
      error: (err) => setParseError(`Failed to parse CSV: ${err.message}`),
    });
  }, []);

  const handleFile = useCallback((file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) { setParseError('Please upload a .csv file.'); return; }
    processCSV(file);
  }, [processCSV]);

  const handleDrop = useCallback((e) => {
    e.preventDefault(); setIsDragging(false); handleFile(e.dataTransfer.files[0]);
  }, [handleFile]);

  const reset = () => { setData(null); setFileName(''); setParseError(''); setSaveStatus('idle'); };

  // ── Comparison view ────────────────────────────────────────────
  if (compareView && compareIds.length === 2) {
    const billA = savedBills.find(b => b._id === compareIds[0]);
    const billB = savedBills.find(b => b._id === compareIds[1]);
    if (!billA || !billB) { setCompareView(false); return null; }
    const { services, months } = buildComparisonData(billA, billB);
    const diff = billB.totalCost - billA.totalCost;

    return (
      <div className="analyzer-dashboard">
        <div className="analysis-header card">
          <div>
            <div className="analysis-title">Bill Comparison</div>
            <div className="analysis-sub">{billA.filename} vs {billB.filename}</div>
          </div>
          <button className="btn-outline" onClick={() => setCompareView(false)}>Back to Bills</button>
        </div>

        {/* Cost summary */}
        <div className="stats-grid">
          <div className="stat-card" style={{ borderLeft: `4px solid ${CMP_COLORS[0]}` }}>
            <div className="stat-label">{shortName(billA.filename, 24)}</div>
            <div className="stat-value" style={{ color: CMP_COLORS[0] }}>{fmt(billA.totalCost)}</div>
            <div style={{ fontSize: '0.78rem', color: '#888', marginTop: 4 }}>{new Date(billA.createdAt).toLocaleDateString()}</div>
          </div>
          <div className="stat-card" style={{ borderLeft: `4px solid ${CMP_COLORS[1]}` }}>
            <div className="stat-label">{shortName(billB.filename, 24)}</div>
            <div className="stat-value" style={{ color: CMP_COLORS[1] }}>{fmt(billB.totalCost)}</div>
            <div style={{ fontSize: '0.78rem', color: '#888', marginTop: 4 }}>{new Date(billB.createdAt).toLocaleDateString()}</div>
          </div>
          <div className={`stat-card ${diff > 0 ? 'stat-higher' : 'stat-lower'}`}>
            <div className="stat-label">Difference</div>
            <div className="stat-value">{diff > 0 ? '+' : ''}{fmt(diff)}</div>
            <div style={{ fontSize: '0.78rem', marginTop: 4, color: diff > 0 ? '#b91c1c' : '#065f46' }}>
              {diff > 0 ? 'B costs more' : diff < 0 ? 'B costs less' : 'Same cost'}
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Change</div>
            <div className="stat-value">
              {billA.totalCost > 0 ? `${diff > 0 ? '+' : ''}${((diff / billA.totalCost) * 100).toFixed(1)}%` : '—'}
            </div>
          </div>
        </div>

        {/* Service comparison grouped bar */}
        <div className="card chart-card">
          <h3>Service Cost Comparison (Top 10)</h3>
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={services} margin={{ top: 5, right: 20, left: 10, bottom: 70 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="name" angle={-35} textAnchor="end" tick={{ fontSize: 10 }} interval={0} />
              <YAxis tickFormatter={v => `$${v}`} tick={{ fontSize: 11 }} width={70} />
              <Tooltip content={<ChartTooltip />} />
              <Legend verticalAlign="top" />
              <Bar dataKey={billA.filename} fill={CMP_COLORS[0]} radius={[3, 3, 0, 0]} maxBarSize={30} />
              <Bar dataKey={billB.filename} fill={CMP_COLORS[1]} radius={[3, 3, 0, 0]} maxBarSize={30} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Timeline comparison */}
        {months.length > 1 && (
          <div className="card chart-card">
            <h3>Cost Over Time — Comparison</h3>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={months} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={v => `$${v}`} tick={{ fontSize: 11 }} width={70} />
                <Tooltip content={<ChartTooltip />} />
                <Legend />
                <Line type="monotone" dataKey={billA.filename} stroke={CMP_COLORS[0]} strokeWidth={2} dot={{ r: 4 }} />
                <Line type="monotone" dataKey={billB.filename} stroke={CMP_COLORS[1]} strokeWidth={2} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    );
  }

  // ── Saved bills panel (shared across upload + analysis screens) ─
  const SavedBillsPanel = () => (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <h2 style={{ borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
          Saved Bills
          {savedBills.length > 0 && (
            <span style={{ fontWeight: 400, color: '#888', fontSize: '0.85rem', marginLeft: 8 }}>
              ({savedBills.length})
            </span>
          )}
        </h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {compareIds.length === 2 && (
            <button className="btn" style={{ padding: '8px 16px', marginTop: 0 }} onClick={() => setCompareView(true)}>
              Compare Selected
            </button>
          )}
          {compareIds.length > 0 && compareIds.length < 2 && (
            <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>Select one more to compare</span>
          )}
          <button className="refresh-btn" onClick={fetchSavedBills}>Refresh</button>
        </div>
      </div>

      {billsLoading ? (
        <p className="empty">Loading…</p>
      ) : savedBills.length === 0 ? (
        <p className="empty">No saved bills yet. Upload and save a bill above.</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="history-table">
            <thead>
              <tr>
                <th style={{ width: 32 }}>Cmp</th>
                <th>Filename</th>
                <th>Total Cost</th>
                <th>Line Items</th>
                <th>Services</th>
                <th>Saved On</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {savedBills.map(bill => (
                <tr key={bill._id} className={compareIds.includes(bill._id) ? 'row-selected' : ''}>
                  <td>
                    <input
                      type="checkbox"
                      checked={compareIds.includes(bill._id)}
                      onChange={() => toggleCompare(bill._id)}
                    />
                  </td>
                  <td style={{ fontWeight: 500 }}>{bill.filename}</td>
                  <td><strong>{fmt(bill.totalCost)}</strong></td>
                  <td>{bill.rowCount?.toLocaleString()}</td>
                  <td>{bill.serviceCount}</td>
                  <td>{new Date(bill.createdAt).toLocaleDateString()}</td>
                  <td>
                    <button
                      className="delete-btn"
                      onClick={() => deleteBill(bill._id)}
                      title="Delete"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {compareIds.length > 0 && (
            <p style={{ fontSize: '0.78rem', color: '#6b7280', marginTop: 8 }}>
              {compareIds.length}/2 selected for comparison
            </p>
          )}
        </div>
      )}
    </div>
  );

  // ── Upload screen ──────────────────────────────────────────────
  if (!data) {
    return (
      <div className="analyzer-dashboard">
        <div className="card">
          <h2>Upload Cloud Bill CSV</h2>
          <div
            className={`drop-zone${isDragging ? ' drag-over' : ''}`}
            onDrop={handleDrop}
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onClick={() => document.getElementById('csv-file-input').click()}
          >
            <div className="drop-icon">📄</div>
            <p className="drop-title">Drop your CSV here</p>
            <p className="drop-sub">or click to browse</p>
            <p className="drop-hint">AWS Cost & Usage · Azure Cost Analysis · GCP Billing Export</p>
            <input
              id="csv-file-input" type="file" accept=".csv"
              style={{ display: 'none' }}
              onChange={e => handleFile(e.target.files[0])}
            />
          </div>

          {parseError && <div className="error" style={{ marginTop: 16, whiteSpace: 'pre-wrap' }}>{parseError}</div>}

          <div className="csv-hint-box">
            <strong>Expected CSV columns (names are flexible):</strong>
            <div className="hint-cols">
              <span><code>date</code> / <code>month</code> — billing period</span>
              <span><code>service</code> / <code>product</code> — service name</span>
              <span><code>cost</code> / <code>amount</code> — USD amount <em>(required)</em></span>
              <span><code>provider</code> — AWS / Azure / GCP (optional)</span>
              <span><code>region</code> / <code>location</code> — region (optional)</span>
            </div>
          </div>
        </div>

        <SavedBillsPanel />
      </div>
    );
  }

  // ── Analysis dashboard ─────────────────────────────────────────
  return (
    <div className="analyzer-dashboard">
      {/* Header */}
      <div className="analysis-header card">
        <div>
          <div className="analysis-title">{fileName}</div>
          <div className="analysis-sub">
            {data.rowCount.toLocaleString()} line items · {data.serviceCount} services
            {data.byMonth.length > 0 && ` · ${data.byMonth.length} billing period${data.byMonth.length > 1 ? 's' : ''}`}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {saveStatus === 'idle' && (
            <button className="btn" style={{ padding: '8px 20px', marginTop: 0 }} onClick={saveBill}>
              Save to Database
            </button>
          )}
          {saveStatus === 'saving' && <button className="btn" style={{ padding: '8px 20px', marginTop: 0 }} disabled>Saving…</button>}
          {saveStatus === 'saved' && <span className="save-badge save-ok">Saved</span>}
          {saveStatus === 'error' && <span className="save-badge save-err">Save failed — backend running?</span>}
          <button className="btn-outline" onClick={reset}>Upload New File</button>
        </div>
      </div>

      {/* Stats */}
      <div className="stats-grid">
        <div className="stat-card stat-total">
          <div className="stat-label">Total Cost</div>
          <div className="stat-value">{fmt(data.totalCost)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Line Items</div>
          <div className="stat-value">{data.rowCount.toLocaleString()}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Services</div>
          <div className="stat-value">{data.serviceCount}</div>
        </div>
        {data.byMonth.length > 0 && (
          <div className="stat-card">
            <div className="stat-label">Periods</div>
            <div className="stat-value">{data.byMonth.length}</div>
          </div>
        )}
        {data.byProvider.length > 0 && (
          <div className="stat-card">
            <div className="stat-label">Providers</div>
            <div className="stat-value">{data.byProvider.length}</div>
          </div>
        )}
      </div>

      {/* Row 1: Service bar + Timeline */}
      <div className="charts-row">
        <div className="card chart-card">
          <h3>Top Services by Cost</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data.byService.slice(0, 10)} margin={{ top: 5, right: 16, left: 10, bottom: 70 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="name" angle={-35} textAnchor="end" tick={{ fontSize: 10 }} interval={0} />
              <YAxis tickFormatter={v => `$${v}`} tick={{ fontSize: 11 }} width={70} />
              <Tooltip content={<ChartTooltip />} />
              <Bar dataKey="cost" radius={[4, 4, 0, 0]}>
                {data.byService.slice(0, 10).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {data.hasTimeline && (
          <div className="card chart-card">
            <h3>Cost Over Time</h3>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={data.byMonth} margin={{ top: 5, right: 16, left: 10, bottom: 5 }}>
                <defs>
                  <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4a6cf7" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#4a6cf7" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={v => `$${v}`} tick={{ fontSize: 11 }} width={70} />
                <Tooltip content={<ChartTooltip />} />
                <Area type="monotone" dataKey="cost" stroke="#4a6cf7" fill="url(#areaGrad)"
                  strokeWidth={2} dot={{ r: 4, fill: '#4a6cf7' }} activeDot={{ r: 6 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Row 2: Provider pie + Region bar */}
      {(data.hasProvider || data.hasRegion) && (
        <div className="charts-row">
          {data.hasProvider && (
            <div className="card chart-card">
              <h3>Cost by Provider</h3>
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie data={data.byProvider} cx="50%" cy="50%" outerRadius={95} dataKey="value"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`} labelLine>
                    {data.byProvider.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={v => fmt(v)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          {data.hasRegion && (
            <div className="card chart-card">
              <h3>Cost by Region (Top 8)</h3>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={data.byRegion} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis type="number" tickFormatter={v => `$${v}`} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={90} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="cost" radius={[0, 4, 4, 0]}>
                    {data.byRegion.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* Full service breakdown */}
      <div className="card">
        <h3 style={{ marginBottom: 16, fontSize: '1rem' }}>
          Full Service Breakdown
          <span style={{ fontWeight: 400, color: '#888', marginLeft: 8, fontSize: '0.85rem' }}>({data.serviceCount} services)</span>
        </h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="history-table">
            <thead>
              <tr>
                <th>#</th><th>Service</th><th>Cost</th><th>% of Total</th><th style={{ width: 180 }}>Share</th>
              </tr>
            </thead>
            <tbody>
              {data.byService.map((s, i) => (
                <tr key={i}>
                  <td style={{ color: '#888' }}>{i + 1}</td>
                  <td>{s.name}</td>
                  <td><strong>{fmt(s.cost)}</strong></td>
                  <td>{((s.cost / data.totalCost) * 100).toFixed(1)}%</td>
                  <td>
                    <div className="cost-bar-track">
                      <div className="cost-bar-fill"
                        style={{ width: `${(s.cost / data.byService[0].cost) * 100}%`, background: COLORS[i % COLORS.length] }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SavedBillsPanel />
    </div>
  );
}

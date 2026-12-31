import { formatDateTime } from '../../utils/dateTime';
import React, { useEffect, useState } from 'react';
import { Zap, Play, Loader2 } from 'lucide-react';
import aiApi from '../../services/aiApi';

/**
 * Stella autopilot switches. Each job only reminds or summarises; approvals stay with people.
 */
export default function AutopilotPanel() {
  const [jobs, setJobs] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  const load = () => aiApi.getAutopilot().then(r => setJobs(r.data || [])).catch(() => setJobs([]));
  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => setMessage(''), 4000);
    return () => clearTimeout(t);
  }, [message]);

  const toggle = async (job) => {
    setBusy(job.key);
    try {
      const r = await aiApi.updateAutopilot({ [job.key]: !job.enabled });
      setJobs(r.data || jobs);
    } catch (err) {
      setMessage(err.response?.data?.message || 'Could not save');
    } finally {
      setBusy('');
    }
  };

  const runNow = async (job) => {
    setBusy(`run:${job.key}`);
    try {
      const r = await aiApi.runAutopilotJob(job.key);
      setMessage(`${job.label}: ${r.message}`);
      load();
    } catch (err) {
      setMessage(err.response?.data?.message || 'Could not run it');
    } finally {
      setBusy('');
    }
  };

  if (!jobs || jobs.length === 0) return null;

  return (
    <section style={wrap}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <Zap size={18} color="#d97706" />
        <h3 style={{ margin: 0, fontSize: 16 }}>Autopilot</h3>
      </div>
      <p style={{ margin: '0 0 12px', color: 'var(--ink-64748b)', fontSize: 13 }}>
        Stella sends these reminders on its own every day. It never approves or rejects anything by itself.
      </p>
      {message && <div style={note}>{message}</div>}
      <div style={{ display: 'grid', gap: 8 }}>
        {jobs.map(job => (
          <div key={job.key} style={row}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 14 }}>{job.label}</strong>
              <div style={{ fontSize: 12.5, color: 'var(--ink-64748b)', marginTop: 2 }}>{job.description}</div>
              {job.last_run && (
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
                  Last run {formatDateTime(job.last_run)}
                  {job.last_result ? ` · ${job.last_result}` : ''}
                </div>
              )}
            </div>
            {job.key !== 'whatsapp_acknowledge' && (
              <button type="button" onClick={() => runNow(job)} disabled={Boolean(busy)} style={runBtn} title="Run now">
                {busy === `run:${job.key}` ? <Loader2 size={14} /> : <Play size={14} />} Run now
              </button>
            )}
            <label style={{ position: 'relative', width: 40, height: 22, flexShrink: 0, cursor: 'pointer' }} title={job.enabled ? 'On' : 'Off'}>
              <input type="checkbox" checked={job.enabled} disabled={busy === job.key} onChange={() => toggle(job)} style={{ opacity: 0, width: 0, height: 0 }} aria-label={job.label} />
              <span style={{ position: 'absolute', inset: 0, borderRadius: 999, background: job.enabled ? '#16a34a' : '#cbd5e1', transition: 'background .15s' }} />
              <span style={{ position: 'absolute', top: 3, left: job.enabled ? 21 : 3, width: 16, height: 16, borderRadius: '50%', background: 'var(--bg-ffffff)', transition: 'left .15s' }} />
            </label>
          </div>
        ))}
      </div>
    </section>
  );
}

const wrap = { margin: '16px 0', padding: 18, border: '1px solid var(--line-e2e8f0)', borderRadius: 14, background: 'var(--bg-ffffff)' };
const row = { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid var(--line-f1f5f9)', borderRadius: 10 };
const runBtn = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', border: '1px solid var(--line-cbd5e1)', borderRadius: 8, background: 'var(--bg-ffffff)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' };
const note = { padding: '8px 12px', marginBottom: 10, borderRadius: 8, background: 'var(--bg-f0fdf4)', border: '1px solid var(--line-bbf7d0)', color: 'var(--ink-166534)', fontSize: 13 };

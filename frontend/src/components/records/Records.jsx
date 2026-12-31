import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { formatDateTime } from '../../utils/dateTime';
import './Records.css';

/** Small shared pieces for list-and-detail screens (lifecycle, payroll adjustments, requests, platform). */
export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const errorText = (e, fallback = 'Something went wrong. Please try again.') => e?.response?.data?.message || fallback;

const GOOD = ['approved', 'completed', 'closed', 'paid', 'processed', 'active', 'working', 'ran', 'on', 'live', 'succeeded'];
const BAD = ['rejected', 'warning issued', 'issued', 'failed', 'suspended', 'cancelled'];
const WAIT = ['pending', 'pending approval', 'under review', 'in progress', 'in process', 'payment pending', 'trial'];

export function Badge({ children }) {
  const key = String(children || '').toLowerCase();
  const tone = GOOD.includes(key) ? 'good' : BAD.includes(key) ? 'bad' : WAIT.includes(key) ? 'wait' : '';
  return <span className={`rec-badge ${tone}`}>{children}</span>;
}

/** Loads a list and keeps the latest message; `save` runs a change, reloads and reports what happened. */
export function useRecords(load) {
  const [rows, setRows] = useState(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => load()
    .then(r => setRows(r.data.data || []))
    .catch(e => { setRows(prev => prev || []); setMessage({ error: true, text: errorText(e, 'Could not load this page. Please try again.') }); }), [load]);
  useEffect(() => { reload(); }, [reload]);
  const save = async (change, done) => {
    setBusy(true);
    try {
      const r = await change();
      setMessage({ text: done });
      await reload();
      return r.data?.data ?? true;
    } catch (e) {
      setMessage({ error: true, text: errorText(e) });
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { rows, message, setMessage, busy, reload, save };
}

export const Message = ({ value }) => (value ? <div role="status" className={`rec-msg ${value.error ? 'error' : ''}`}>{value.text}</div> : null);

export const Kpis = ({ items }) => (
  <div className="rec-kpis">{items.map(([label, value]) => <div key={label} className="rec-kpi"><span>{label}</span><b>{value}</b></div>)}</div>
);

export function Panel({ title, sub, side, onClose, onSubmit, foot, children }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const Box = onSubmit ? 'form' : 'div';
  return (
    <div className={`rec-layer ${side ? 'side' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <Box className="rec-panel" role="dialog" aria-modal="true" aria-label={title} onSubmit={onSubmit ? e => { e.preventDefault(); onSubmit(); } : undefined}>
        <div className="rec-panel-head">
          <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
          <button type="button" className="rec-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="rec-panel-body">{children}</div>
        {foot && <div className="rec-panel-foot">{foot}</div>}
      </Box>
    </div>
  );
}

export const Field = ({ label, hint, wide, children }) => (
  <label className={`rec-field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

export const Facts = ({ items }) => (
  <dl className="rec-facts">{items.filter(Boolean).map(([label, value, wide]) => <div key={label} className={wide ? 'wide' : ''}><dt>{label}</dt><dd>{value || 'Not recorded'}</dd></div>)}</dl>
);

export const History = ({ entries = [] }) => (
  <>
    <h3>History</h3>
    <ul className="rec-lines">{[...entries].reverse().map((h, i) => (
      <li key={i}><span>{h.action}<small>{h.note ? `${h.note} · ` : ''}by {h.by}</small></span><small>{formatDateTime(h.at)}</small></li>
    ))}</ul>
  </>
);

export const matches = (search, ...fields) => !search.trim() || fields.some(f => String(f || '').toLowerCase().includes(search.trim().toLowerCase()));

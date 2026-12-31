import { formatDateTime } from '../../utils/dateTime';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Inbox, Flame, CalendarDays, Trophy, Building2, Home, Search, Mail, Phone, Copy,
  Sparkles, RefreshCw, X, Check, ArrowRight, Lock
} from 'lucide-react';
import leadApi from '../../services/leadApi';
import './LeadsCrm.css';

const STATUSES = [
  { id: 'new', label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'demo_scheduled', label: 'Demo scheduled' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' }
];
const STATUS_LABEL = Object.fromEntries(STATUSES.map(s => [s.id, s.label]));
const INTEREST_LABEL = {
  attendance: 'Attendance', payroll: 'Payroll', leave: 'Leave', roster: 'Shifts', ai: 'Stella AI',
  mobile: 'Mobile app', recruitment: 'Hiring', household: 'Home staff'
};

export default function LeadsCrm({ title = 'Demo requests' }) {
  const [leads, setLeads] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [filters, setFilters] = useState({ status: '', segment: '', priority: '', search: '' });
  const [selectedId, setSelectedId] = useState(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const res = await leadApi.getLeads(params);
      setLeads(res.data || []);
      setStats(res.stats || null);
    } catch (err) {
      if (err?.response?.status === 403) setForbidden(true);
      else setError(err?.response?.data?.message || 'Could not load demo requests.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const t = setTimeout(load, filters.search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, filters.search]);

  const selected = useMemo(() => leads.find(l => l.id === selectedId) || null, [leads, selectedId]);

  useEffect(() => {
    setNotes(selected?.notes || '');
    setCopied(false);
  }, [selected]);

  const patchLead = async (id, data) => {
    setSaving(true);
    try {
      const res = await leadApi.updateLead(id, data);
      setLeads(list => list.map(l => (l.id === id ? res.data : l)));
      load();
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not update the request.');
    } finally {
      setSaving(false);
    }
  };

  const copyReply = async () => {
    if (!selected?.ai_reply_draft) return;
    try {
      await navigator.clipboard.writeText(selected.ai_reply_draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const mailtoHref = selected
    ? `mailto:${selected.email}?subject=${encodeURIComponent('Your JMK HRMS demo')}&body=${encodeURIComponent(selected.ai_reply_draft || '')}`
    : '#';

  if (forbidden) {
    return (
      <div className="page-container lc-page">
        <div className="lc-locked">
          <Lock size={26} />
          <h2>Sales team only</h2>
          <p>Website demo requests are visible to the JMK sales team. Ask a platform admin if you need access.</p>
        </div>
      </div>
    );
  }

  const kpis = [
    { icon: Inbox, label: 'New requests', value: stats?.new_count ?? 0, hint: `${stats?.last_7_days ?? 0} in the last 7 days`, tone: 'blue', filter: { status: 'new' } },
    { icon: Flame, label: 'Hot & open', value: stats?.hot_open ?? 0, hint: 'Scored 60+ by Stella', tone: 'red', filter: { priority: 'hot' } },
    { icon: CalendarDays, label: 'Demos scheduled', value: stats?.scheduled ?? 0, hint: 'Confirmed with the prospect', tone: 'amber', filter: { status: 'demo_scheduled' } },
    { icon: Trophy, label: 'Won', value: stats?.won ?? 0, hint: `${stats?.business ?? 0} business · ${stats?.individual ?? 0} individual`, tone: 'green', filter: { status: 'won' } }
  ];

  return (
    <div className="page-container lc-page">
      <header className="lc-header">
        <div>
          <h1>{title}</h1>
          <p>Every “Book a demo” from the website, scored and summarised by Stella AI. Work the top of the list first.</p>
        </div>
        <button type="button" className="lc-btn" onClick={load} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'lc-spin' : ''} /> Refresh
        </button>
      </header>

      <section className="lc-kpis">
        {kpis.map(k => {
          const Icon = k.icon;
          return (
            <button
              type="button"
              key={k.label}
              className={`lc-kpi lc-tone-${k.tone}`}
              onClick={() => setFilters(f => ({ ...f, status: '', priority: '', ...k.filter }))}
            >
              <span className="lc-kpi-icon"><Icon size={18} /></span>
              <strong>{loading && !stats ? '…' : k.value}</strong>
              <span className="lc-kpi-label">{k.label}</span>
              <span className="lc-kpi-hint">{k.hint}</span>
            </button>
          );
        })}
      </section>

      <section className="lc-toolbar">
        <div className="lc-search">
          <Search size={16} />
          <input
            placeholder="Search name, email or company"
            value={filters.search}
            onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
          />
        </div>
        <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))} aria-label="Status">
          <option value="">All statuses</option>
          {STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select value={filters.segment} onChange={e => setFilters(f => ({ ...f, segment: e.target.value }))} aria-label="Segment">
          <option value="">Business & individual</option>
          <option value="business">Business (B2B)</option>
          <option value="individual">Individual (B2C)</option>
        </select>
        <select value={filters.priority} onChange={e => setFilters(f => ({ ...f, priority: e.target.value }))} aria-label="Priority">
          <option value="">Any priority</option>
          <option value="hot">Hot</option>
          <option value="warm">Warm</option>
          <option value="cold">Cold</option>
        </select>
        {(filters.status || filters.segment || filters.priority || filters.search) && (
          <button type="button" className="lc-clear" onClick={() => setFilters({ status: '', segment: '', priority: '', search: '' })}>
            Clear
          </button>
        )}
      </section>

      {error && <div className="lc-error">{error}</div>}

      <div className={`lc-body ${selected ? 'has-detail' : ''}`}>
        <div className="lc-list">
          {loading && leads.length === 0 ? (
            [0, 1, 2, 3].map(i => <div key={i} className="lc-skeleton" />)
          ) : leads.length === 0 ? (
            <div className="lc-empty">
              <Inbox size={26} />
              <strong>No demo requests {filters.status || filters.segment || filters.priority || filters.search ? 'match these filters' : 'yet'}</strong>
              <span>When someone clicks “Book a demo” on the website, it lands here already scored, with a reply drafted.</span>
              <a href="/" target="_blank" rel="noreferrer" className="lc-btn">Open the website <ArrowRight size={14} /></a>
            </div>
          ) : (
            leads.map(l => (
              <button
                type="button"
                key={l.id}
                className={`lc-row ${selectedId === l.id ? 'is-selected' : ''}`}
                onClick={() => setSelectedId(l.id)}
              >
                <span className={`lc-score lc-${l.ai_priority}`}>{l.ai_score}</span>
                <span className="lc-row-main">
                  <strong>{l.company_name && l.segment === 'business' ? l.company_name : l.full_name}</strong>
                  <span>
                    {l.segment === 'business' ? <Building2 size={12} /> : <Home size={12} />}
                    {l.segment === 'business' ? `${l.full_name}${l.team_size ? ` · ${l.team_size}` : ''}` : `Individual${l.company_name ? ` · ${l.company_name}` : ''}`}
                  </span>
                  <em>{l.ai_next_action}</em>
                </span>
                <span className="lc-row-side">
                  <span className={`lc-status lc-status-${l.status}`}>{STATUS_LABEL[l.status]}</span>
                  <small>{formatDateTime(l.created_at)}</small>
                </span>
              </button>
            ))
          )}
        </div>

        {selected && (
          <aside className="lc-detail" aria-label="Demo request details">
            <div className="lc-detail-head">
              <div>
                <span className={`lc-pill lc-${selected.ai_priority}`}>
                  {selected.ai_priority === 'hot' ? <Flame size={12} /> : null}
                  {selected.ai_priority} · {selected.ai_score}/100
                </span>
                <h2>{selected.full_name}</h2>
                <p>{selected.segment === 'business' ? `${selected.company_name || ''}${selected.industry ? ` · ${selected.industry}` : ''}` : 'Individual / household'}</p>
              </div>
              <button type="button" className="lc-icon-btn" onClick={() => setSelectedId(null)} aria-label="Close details"><X size={18} /></button>
            </div>

            <div className="lc-contact">
              <a href={`mailto:${selected.email}`}><Mail size={14} /> {selected.email}</a>
              {selected.phone && <a href={`tel:${selected.phone.replace(/\s/g, '')}`}><Phone size={14} /> {selected.phone}</a>}
            </div>

            <div className="lc-ai">
              <span className="lc-ai-label"><Sparkles size={14} /> Stella’s take</span>
              <p>{selected.ai_summary}</p>
              <div className="lc-next"><strong>Next step:</strong> {selected.ai_next_action}</div>
            </div>

            <dl className="lc-facts">
              {selected.team_size && <><dt>Team size</dt><dd>{selected.team_size}</dd></>}
              {selected.interests && <><dt>Interested in</dt><dd>{selected.interests.split(',').map(i => INTEREST_LABEL[i] || i).join(', ')}</dd></>}
              {(selected.preferred_date || selected.preferred_slot) && (
                <><dt>Preferred slot</dt><dd>{[selected.preferred_date && new Date(selected.preferred_date).toDateString(), selected.preferred_slot].filter(Boolean).join(' · ')}</dd></>
              )}
              <dt>Received</dt><dd>{formatDateTime(selected.created_at)}</dd>
              <dt>Source</dt><dd>{selected.source}</dd>
            </dl>

            {selected.message && (
              <blockquote className="lc-message">“{selected.message}”</blockquote>
            )}

            <div className="lc-field">
              <span>Status</span>
              <div className="lc-status-picker">
                {STATUSES.map(s => (
                  <button
                    type="button"
                    key={s.id}
                    className={selected.status === s.id ? 'is-active' : ''}
                    onClick={() => patchLead(selected.id, { status: s.id })}
                    disabled={saving}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="lc-field">
              <span>Drafted reply</span>
              <pre className="lc-draft">{selected.ai_reply_draft}</pre>
              <div className="lc-draft-actions">
                <a className="lc-btn lc-btn-dark" href={mailtoHref} onClick={() => selected.status === 'new' && patchLead(selected.id, { status: 'contacted' })}>
                  <Mail size={14} /> Open in email
                </a>
                <button type="button" className="lc-btn" onClick={copyReply}>
                  {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
            </div>

            <label className="lc-field">
              <span>Notes</span>
              <textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Call outcome, objections, follow-up date…" />
              <button
                type="button"
                className="lc-btn"
                disabled={saving || notes === (selected.notes || '')}
                onClick={() => patchLead(selected.id, { notes })}
              >
                {saving ? 'Saving…' : 'Save notes'}
              </button>
            </label>
          </aside>
        )}
      </div>
    </div>
  );
}

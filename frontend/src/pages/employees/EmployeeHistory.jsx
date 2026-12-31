import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Briefcase, CalendarDays, Camera, Clock, KeyRound, MapPin, Pencil, RefreshCw, X } from 'lucide-react';
import api from '../../services/api';
import { fieldTeamApi } from '../../services/fieldTeamApi';
import { colourFor, initialsOf } from '../../utils/actorIdentity';
import { formatDateTime, formatDay, formatTime } from '../../utils/dateTime';
import '../platform/TeamActivity.css';
import './EmployeeHistory.css';

const TYPES = {
  punch: { label: 'Punches', icon: Clock },
  login: { label: 'Sign-ins', icon: KeyRound },
  leave: { label: 'Leave & requests', icon: CalendarDays },
  change: { label: 'Changes', icon: Pencil },
  work: { label: 'Onboarding & work', icon: Briefcase }
};
const STATUS = { present: 'Present', late: 'Late', half_day: 'Half day', leave: 'On leave', absent: 'Absent', holiday: 'Holiday', weekend: 'Weekend', wfh: 'Work from home' };
const hours = (min) => `${Math.floor(min / 60)}h ${min % 60}m`;
const problem = (e) => e.response?.data?.message || 'Could not load the history. Please try again.';

function DayAttendance({ day, today }) {
  const a = day.attendance;
  if (!a) return null;
  const open = a.in && !a.out;
  return (
    <span className="eh-att">
      <b className={`eh-tag eh-${a.status}`}>{STATUS[a.status] || a.status}{a.late_minutes > 0 ? ` by ${a.late_minutes} min` : ''}</b>
      {a.in && <span>{formatTime(a.in)} to {a.out ? formatTime(a.out) : day.date === today ? 'now' : '—'}</span>}
      {a.minutes > 0 && <span>{hours(a.minutes)} worked</span>}
      {open && day.date !== today && <b className="eh-tag eh-absent">No punch-out</b>}
    </span>
  );
}

function Event({ e, onPhoto }) {
  const Icon = TYPES[e.type].icon;
  return (
    <li className={e.warn ? 'eh-warn' : ''}>
      <time>{e.all_day ? 'All day' : formatTime(e.at)}</time>
      <span className="eh-icon"><Icon size={15} /></span>
      <div>
        <b>{e.title}</b>{e.by && <span className="eh-soft"> by {e.by}</span>}{e.status && <span className="eh-tag">{e.status}</span>}
        {e.dates && <span className="eh-line">{formatDay(e.dates[0])}{e.dates[1] && e.dates[1] !== e.dates[0] ? ` to ${formatDay(e.dates[1])}` : ''}</span>}
        {(e.detail || e.device || e.ip) && <span className="eh-line">{[e.detail, e.device, e.ip && `IP ${e.ip}`].filter(Boolean).join(' · ')}</span>}
        {(e.punch_id || e.lat != null) && (
          <span className="eh-links">
            {e.punch_id && <button type="button" onClick={() => onPhoto(e.punch_id)}><Camera size={14} /> Selfie</button>}
            {e.lat != null && <a href={`https://www.google.com/maps?q=${e.lat},${e.lng}`} target="_blank" rel="noreferrer"><MapPin size={14} /> Location{e.accuracy ? ` (±${e.accuracy} m)` : ''}</a>}
          </span>
        )}
      </div>
    </li>
  );
}

/** HR and admins: everything the HRMS knows about one employee, day by day, since they joined. */
export default function EmployeeHistory() {
  const [params, setParams] = useSearchParams();
  const [people, setPeople] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [photo, setPhoto] = useState('');
  const latest = useRef(0);
  const id = Number(params.get('id')) || people?.[0]?.id || 0;

  const loadPeople = useCallback(() => api.get('/employee-history').then(r => setPeople(r.data.data)).catch(e => setError(problem(e))), []);
  useEffect(() => { loadPeople(); }, [loadPeople]);

  const load = useCallback(() => {
    if (!id || (from && to && from > to)) return;
    const mine = ++latest.current; // ignore a slower answer for the person looked at before
    setBusy(true);
    api.get(`/employee-history/${id}`, { params: { ...(from && { from }), ...(to && { to }) } })
      .then(r => { if (mine === latest.current) { setData(r.data.data); setError(''); } })
      .catch(e => { if (mine === latest.current) { setData(null); setError(problem(e)); } })
      .finally(() => { if (mine === latest.current) setBusy(false); });
  }, [id, from, to]);
  useEffect(() => { load(); }, [load]);

  const loadOlder = () => {
    const mine = ++latest.current;
    setBusy(true);
    api.get(`/employee-history/${id}`, { params: { to: data.older } })
      .then(r => {
        if (mine !== latest.current) return;
        const next = r.data.data;
        setData(d => ({ ...d, from: next.from, older: next.older, days: [...d.days, ...next.days] }));
      })
      .catch(e => { if (mine === latest.current) setError(problem(e)); })
      .finally(() => { if (mine === latest.current) setBusy(false); });
  };

  const openPhoto = (punchId) => fieldTeamApi.getSelfie(punchId)
    .then(res => setPhoto(URL.createObjectURL(res.data)))
    .catch(() => setError('The selfie could not be opened.'));
  const closePhoto = () => { URL.revokeObjectURL(photo); setPhoto(''); };

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const shown = data?.person.id === id ? data : null;
  const p = shown?.person;
  const days = (shown?.days || [])
    .map(d => ({ ...d, events: type ? d.events.filter(e => e.type === type) : d.events }))
    .filter(d => d.events.length || (d.attendance && (!type || type === 'punch')));

  return (
    <div className="ta eh">
      <div className="ta-head">
        <div><h1>Employee History</h1><p>Sign-ins, punches, leave and every change, since each person joined.</p></div>
        <button type="button" className="ta-btn" onClick={() => { loadPeople(); load(); }} disabled={busy}><RefreshCw size={15} /> Refresh</button>
      </div>
      {error && <div className="ta-error" role="alert">{error}</div>}
      {people && !people.length && <section className="ta-card"><p className="ta-muted">No employees in this company yet. Add someone on the Employees page and their history starts here.</p></section>}

      <div className="eh-people">
        {people?.map(x => (
          <button key={x.id} type="button" className={x.id === id ? 'on' : ''} aria-pressed={x.id === id} onClick={() => setParams({ id: x.id })}>
            <span className="eh-face" style={{ background: colourFor(x.name) }}>{initialsOf(x.name)}</span>
            <span className="eh-who"><b>{x.name}</b><small>{x.employee_code}{x.designation ? ` · ${x.designation}` : ''}</small>
              <small>{x.last_sign_in ? `Last sign-in: ${formatDateTime(x.last_sign_in)}` : 'Has not signed in yet'}</small></span>
          </button>
        ))}
      </div>

      {p && (
        <section className="ta-card">
          <h2>{p.name}</h2>
          <p className="ta-muted">{[p.employee_code, p.department, p.designation, p.email].filter(Boolean).join(' · ')}</p>
          <dl className="eh-facts">
            <div><dt>Joined the company</dt><dd>{formatDay(p.joining_date, 'Not set')}</dd></div>
            <div><dt>Added to the HRMS</dt><dd>{formatDateTime(p.created_at)}</dd></div>
            <div><dt>Days worked</dt><dd>{p.days_worked}</dd></div>
            <div><dt>Hours worked</dt><dd>{hours(p.minutes_worked)}</dd></div>
            <div><dt>Days late</dt><dd>{p.days_late}</dd></div>
            <div><dt>Missing punch-outs</dt><dd>{p.missing_punch_outs}</dd></div>
            <div><dt>Leave taken</dt><dd>{p.leave_days} day{p.leave_days === 1 ? '' : 's'}</dd></div>
            <div><dt>Sign-ins</dt><dd>{p.sign_ins}</dd></div>
          </dl>
          {p.missing_punch_outs > 0 && <p className="ta-muted">Hours are counted only for days with a punch-out.</p>}
        </section>
      )}

      {id > 0 && (
        <section className="ta-card">
          <div className="eh-filters">
            <div className="eh-chips" role="group" aria-label="Show">
              <button type="button" className={type ? '' : 'on'} aria-pressed={!type} onClick={() => setType('')}>Everything</button>
              {Object.entries(TYPES).map(([key, t]) => <button key={key} type="button" className={type === key ? 'on' : ''} aria-pressed={type === key} onClick={() => setType(key)}>{t.label}</button>)}
            </div>
            <label>From <input type="date" value={from} max={to || today} onChange={e => setFrom(e.target.value)} /></label>
            <label>To <input type="date" value={to} min={from} max={today} onChange={e => setTo(e.target.value)} /></label>
            {(from || to) && <button type="button" className="ta-btn" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button>}
          </div>
          {shown?.missing.length > 0 && <p className="ta-error">Some records could not be read: {shown.missing.join(', ')}.</p>}
          {!shown && !error && <p className="ta-muted">Loading…</p>}
          {shown && !days.length && <p className="ta-muted">Nothing recorded for this choice.</p>}
          {days.map(d => (
            <article key={d.date} className="eh-day">
              <header><h3>{formatDay(d.date)}</h3><DayAttendance day={d} today={today} /></header>
              {d.events.length > 0 && <ol>{d.events.map((e, i) => <Event key={`${e.at}-${i}`} e={e} onPhoto={openPhoto} />)}</ol>}
            </article>
          ))}
          {shown?.older && <button type="button" className="ta-btn" onClick={loadOlder} disabled={busy}>Show older</button>}
        </section>
      )}

      {photo && (
        <div className="eh-photo" role="dialog" aria-label="Punch selfie" onClick={closePhoto}>
          <button type="button" aria-label="Close" onClick={closePhoto}><X size={20} /></button>
          <img src={photo} alt="Punch selfie" />
        </div>
      )}
    </div>
  );
}

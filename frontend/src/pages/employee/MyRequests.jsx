import React, { useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Field, Message, Panel, rupees, useRecords } from '../../components/records/Records';
import { employeePortalApi } from '../../services/employeePortalApi';
import { formatDateTime, formatDay, formatTime } from '../../utils/dateTime';

const KIND = { leave: 'Leave', correction: 'Attendance correction', expense: 'Expense claim' };
const WHAT = [['missed_punch', 'I missed a punch'], ['correction', 'My punch time is wrong'], ['other', 'Something else']];
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const nice = (s) => { const t = String(s || 'pending'); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); };
const span = (l) => (String(l.start_date).slice(0, 10) === String(l.end_date).slice(0, 10) ? formatDay(l.start_date) : `${formatDay(l.start_date)} to ${formatDay(l.end_date)}`);

const fromLeave = (l) => ({ kind: 'leave', id: l.id, at: l.created_at, status: nice(l.status), title: `${l.leave_type_name} · ${span(l)}`, note: l.reason, reply: l.review_comments || l.rejection_reason });
const fromCorrection = (c) => ({
  kind: 'correction', id: c.id, at: c.created_at, status: nice(c.status), title: formatDay(c.attendance_date),
  detail: [c.check_in_time && `In ${formatTime(c.check_in_time)}`, c.check_out_time && `Out ${formatTime(c.check_out_time)}`].filter(Boolean).join(' · '), note: c.reason, reply: c.rejection_reason
});
const fromExpense = (x) => ({ kind: 'expense', id: x.id, at: x.created_at, status: nice(x.status), title: `${rupees(x.amount)} · ${formatDay(x.expense_date)}`, note: x.description, reply: x.rejection_reason, fixed: true });

/** Everything the employee has asked HR for, with its status, and the form to correct attendance. */
export default function MyRequests() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const load = useCallback(async () => {
    const parts = await Promise.allSettled([employeePortalApi.getMyLeaves(), employeePortalApi.getMyCorrections(), employeePortalApi.getMyExpenses()]);
    if (parts.every(p => p.status === 'rejected')) throw parts[0].reason;
    const rows = parts.flatMap((p, i) => (p.status === 'fulfilled' ? (p.value.data.data || []).map([fromLeave, fromCorrection, fromExpense][i]) : []));
    return { data: { data: rows.sort((a, b) => new Date(b.at) - new Date(a.at)) } };
  }, []);
  const { rows, message, busy, save } = useRecords(load);
  const [tab, setTab] = useState('');
  const blank = { attendanceDate: params.get('date') || today(), requestType: 'missed_punch', checkIn: '', checkOut: '', reason: '' };
  const [form, setForm] = useState(params.get('new') === 'correction' ? blank : null);
  const tabs = useMemo(() => ['', ...Object.keys(KIND).filter(k => k !== 'expense' || rows?.some(r => r.kind === 'expense'))], [rows]);
  const shown = (rows || []).filter(r => !tab || r.kind === tab);
  const close = () => { setForm(null); if (params.has('new')) setParams({}, { replace: true }); };

  const submit = async () => {
    const at = (time) => (time ? `${form.attendanceDate} ${time}:00` : null);
    if (await save(() => employeePortalApi.requestCorrection({ attendanceDate: form.attendanceDate, requestType: form.requestType, reason: form.reason, checkInTime: at(form.checkIn), checkOutTime: at(form.checkOut) }),
      'Your request has been sent to HR.')) close();
  };
  const cancel = (r) => {
    if (!window.confirm('Cancel this request?')) return;
    save(() => (r.kind === 'leave' ? employeePortalApi.cancelLeave(r.id) : employeePortalApi.cancelCorrection(r.id)), 'Request cancelled.');
  };

  return (
    <div className="rec" style={{ maxWidth: 860 }}>
      <div className="rec-head">
        <h1 className="desktop-only">My Requests</h1>
        <div className="rec-actions">
          <button type="button" className="rec-btn" onClick={() => setForm(blank)}>Correct my attendance</button>
          <button type="button" className="rec-btn primary" onClick={() => navigate('/app/employee/leave/apply')}>Apply for leave</button>
        </div>
      </div>
      {!form && <Message value={message} />}
      <div className="rec-tabs">{tabs.map(t => <button type="button" key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{KIND[t] || 'All'}</button>)}</div>
      <div className="rec-card">
        {!shown.length && <p className="rec-empty">{rows === null ? 'Loading…' : 'No requests yet.'}</p>}
        {shown.map(r => (
          <div className="rec-item" key={`${r.kind}-${r.id}`}>
            <div className="rec-item-main">
              <b>{r.title}</b>
              <small>{KIND[r.kind]} · sent {formatDateTime(r.at)}</small>
              {r.detail && <small>{r.detail}</small>}
              {r.note && <small>{r.note}</small>}
              {r.reply && <small>HR: {r.reply}</small>}
            </div>
            <div className="rec-item-side"><Badge>{r.status}</Badge>{r.status === 'Pending' && !r.fixed && <button type="button" className="rec-btn small" disabled={busy} onClick={() => cancel(r)}>Cancel</button>}</div>
          </div>
        ))}
      </div>
      {form && (
        <Panel title="Correct my attendance" sub="HR checks the request before your attendance changes." onClose={close} onSubmit={submit}
          foot={<><button type="button" className="rec-btn" onClick={close}>Cancel</button><button type="submit" className="rec-btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send to HR'}</button></>}>
          {message?.error && <Message value={message} />}
          <div className="rec-form">
            <Field label="Date" hint={formatDay(form.attendanceDate)}><input type="date" className="rec-input" required max={today()} value={form.attendanceDate} onChange={e => setForm({ ...form, attendanceDate: e.target.value })} /></Field>
            <Field label="What is wrong"><select className="rec-input" value={form.requestType} onChange={e => setForm({ ...form, requestType: e.target.value })}>{WHAT.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
            <Field label="Correct punch-in time"><input type="time" className="rec-input" required={form.requestType !== 'other' && !form.checkOut} value={form.checkIn} onChange={e => setForm({ ...form, checkIn: e.target.value })} /></Field>
            <Field label="Correct punch-out time"><input type="time" className="rec-input" value={form.checkOut} onChange={e => setForm({ ...form, checkOut: e.target.value })} /></Field>
            <Field label="Reason" wide><textarea className="rec-input" rows="3" required maxLength={1000} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></Field>
          </div>
        </Panel>
      )}
    </div>
  );
}

import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RefreshCw, UserPlus, Briefcase, ArrowRight, CalendarDays, Cake, Award, Plane, Clock, CheckCircle2
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import api from '../../services/api';
import { leaveApi } from '../../services/leaveApi';
import { attendanceApi } from '../../services/attendanceApi';
import { performanceApi } from '../../services/performanceApi';
import { documentApi } from '../../services/documentApi';
import { confirmProbation, extendProbation } from '../../services/employeeApi';
import aiApi from '../../services/aiApi';
import './HrDashboard.css';

const dayMonth = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const initials = (name) => String(name || '?').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
const hhmm = (t) => {
  if (!t) return '';
  const s = String(t);
  const m = /T(\d{2}):(\d{2})/.exec(s) || /^(\d{2}):(\d{2})/.exec(s);
  if (!m) return s;
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
};
const ago = (at) => {
  const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
};
const ACTION_TEXT = {
  LEAVE_REQUEST_SUBMITTED: 'applied for leave',
  LEAVE_APPROVED: 'approved a leave request',
  LEAVE_REJECTED: 'declined a leave request',
  EMPLOYEE_CREATED: 'onboarded a new employee',
  EMPLOYEE_UPDATED: 'updated an employee record',
  PROFILE_UPDATED: 'updated a profile',
  CREATED_LEAVE_HOLIDAY: 'added a holiday',
  ADDED_INDIAN_HOLIDAYS_TO_LEAVE_HOLIDAY: 'added the national holiday list',
  CREATED_PERFORMANCE_REVIEW: 'sent a performance review',
  SUBMITTED_PERFORMANCE_REVIEW: 'sent a performance review',
  CREATED_PERFORMANCE_MY: 'acknowledged a performance review',
  CREATED_PERFORMANCE_PIP: 'started an improvement plan',
  CLOSED_PERFORMANCE_PIP: 'closed an improvement plan',
  CREATED_EMPLOYEE_DOCUMENT: 'uploaded a document',
  CREATED_DOCUMENT_REMIND: 'sent a document reminder',
  CREATED_EMPLOYEE_PROBATION: 'updated a probation',
  CONFIRMED_EMPLOYEE_PROBATION: 'confirmed a probation',
  EXTENDED_EMPLOYEE_PROBATION: 'extended a probation',
  CHECKED_IN_EMPLOYEE_ATTENDANCE: 'punched in',
  CHECKED_OUT_EMPLOYEE_ATTENDANCE: 'punched out',
};
const humanAction = (a) => ACTION_TEXT[a] || String(a || '').toLowerCase().replace(/_/g, ' ');
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

/* ── Charts (plain SVG, no library) ───────────────────────────────────────── */

function AttendanceTrend({ trend, headcount }) {
  const [hover, setHover] = useState(null);
  const W = 640, H = 200, padL = 28, padB = 22, padT = 8;
  const totals = trend.map(d => d.on_time + d.late + d.on_leave);
  const max = Math.max(4, headcount || 0, ...totals);
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const plotH = H - padB - padT;
  const slot = (W - padL) / trend.length;
  const bw = Math.min(24, slot - 6);
  const y = v => padT + plotH - (v / top) * plotH;
  const series = [['on_time', 'var(--hrd-series-1)', 'On time'], ['late', 'var(--hrd-series-2)', 'Late'], ['on_leave', 'var(--hrd-series-3)', 'On leave']];
  const sum = k => trend.reduce((n, d) => n + d[k], 0);

  return (
    <>
      <div className="hrd-legend">
        {series.map(([k, c, label]) => <span key={k}><i style={{ background: c }} />{label} · {sum(k)}</span>)}
      </div>
      <div className="hrd-chart" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Attendance over the last 14 days">
          <g className="hrd-axis">
            {[0, 1, 2, 3, 4].map(i => (
              <g key={i}>
                <line className="hrd-grid-line" x1={padL} x2={W} y1={y(i * step)} y2={y(i * step)} />
                <text x={padL - 6} y={y(i * step) + 4} textAnchor="end">{i * step}</text>
              </g>
            ))}
          </g>
          {trend.map((d, i) => {
            const x = padL + i * slot + (slot - bw) / 2;
            let acc = 0;
            const segs = series.map(([k, c]) => {
              const v = d[k];
              if (!v) return null;
              const y0 = y(acc), y1 = y(acc + v);
              acc += v;
              const h = Math.max(0, y0 - y1 - (acc > v ? 2 : 0));
              return { k, c, y: y1, h };
            }).filter(Boolean);
            const weekday = new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
            return (
              <g key={d.date} onMouseEnter={() => setHover({ i, d, x: x + bw / 2 })}>
                <rect x={padL + i * slot} y={padT} width={slot} height={plotH} fill="transparent" />
                {segs.map((s, n) => (
                  <rect key={s.k} x={x} y={s.y} width={bw} height={s.h} fill={s.c}
                    rx={n === segs.length - 1 ? 4 : 0} opacity={hover && hover.i !== i ? 0.45 : 1} />
                ))}
                {(i % 2 === 1 || trend.length <= 7) && (
                  <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="hrd-axis" style={{ fontSize: 11, fill: 'var(--hrd-ink-3)' }}>
                    {i === trend.length - 1 ? 'Today' : weekday}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover && (
          <div className="hrd-tip" style={{ left: `${(hover.x / W) * 100}%`, top: 0 }}>
            <b>{new Date(`${hover.d.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</b><br />
            On time {hover.d.on_time} · Late {hover.d.late} · On leave {hover.d.on_leave}
          </div>
        )}
      </div>
    </>
  );
}

function HBars({ rows, labelKey, valueKey, onRow, empty }) {
  const max = Math.max(1, ...rows.map(r => r[valueKey]));
  if (!rows.length || rows.every(r => !r[valueKey])) return <div className="hrd-empty">{empty}</div>;
  return (
    <div className="hrd-bars">
      {rows.map(r => (
        <div key={r[labelKey]} className="hrd-bar-row" title={`${r[labelKey]}: ${r[valueKey]}`} onClick={onRow ? () => onRow(r) : undefined} style={{ cursor: onRow ? 'pointer' : 'default' }}>
          <span className="label">{r[labelKey]}</span>
          <div className="hrd-bar-track"><div className="hrd-bar-fill" style={{ width: `${(r[valueKey] / max) * 100}%` }} /></div>
          <span className="value">{r[valueKey]}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Dashboard ─────────────────────────────────────────────────────────────── */

export default function Dashboard() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState(null);
  const [showAll, setShowAll] = useState({});

  const say = (text, ok = true) => { setToast({ text, ok }); setTimeout(() => setToast(null), 3500); };

  const load = useCallback(async () => {
    try {
      const res = await api.get('/dashboard/hr');
      setData(res.data?.data || null);
    } catch {
      say('Could not load the dashboard', false);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);

  const act = async (key, fn, okText) => {
    setBusy(key);
    try {
      const res = await fn();
      say(res?.data?.message || res?.message || okText);
      await load();
    } catch (err) {
      say(err.response?.data?.message || 'That did not work. Please try again.', false);
    } finally { setBusy(''); }
  };

  const a = data?.actions;
  const totalActions = useMemo(() => !a ? 0 : (
    a.leaves.length + a.corrections.length + a.probation.length + a.pips.length +
    (a.not_punched ? 1 : 0) + (a.documents.employees ? 1 : 0) + (a.no_salary ? 1 : 0) + a.applicants.length + a.offboarding.length
  ), [a]);

  if (loading && !data) return <div className="hrd"><div className="hrd-empty">Loading your dashboard…</div></div>;
  if (!data) return <div className="hrd"><div className="hrd-empty">Dashboard unavailable. <button className="hrd-link" onClick={load}>Try again</button></div></div>;

  const w = data.workforce, t = data.attendance_today;
  const firstName = user?.first_name || (user?.name ? user.name.split(' ')[0] : '');
  const presentPct = w.headcount ? Math.round((t.present / w.headcount) * 100) : 0;
  const todayLong = new Date(`${data.today}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const limited = (key, list, n = 4) => (showAll[key] ? list : list.slice(0, n));
  const More = ({ k, list, n = 4 }) => list.length > n ? (
    <div className="hrd-more"><button className="hrd-link" onClick={() => setShowAll(s => ({ ...s, [k]: !s[k] }))}>{showAll[k] ? 'Show less' : `Show all ${list.length}`}</button></div>
  ) : null;

  const kpis = [
    { label: 'Headcount', value: w.headcount, sub: <>{w.managers} managers · {w.employees} employees</>, to: '/app/employees' },
    { label: 'Present today', value: t.present, unit: `/ ${w.headcount}`, sub: <>{presentPct}% in · {t.late ? <span className="bad">{t.late} late</span> : '0 late'}</>, to: '/app/attendance' },
    { label: 'On leave today', value: t.on_leave, sub: a.leaves.length ? <span className="bad">{a.leaves.length} request{a.leaves.length > 1 ? 's' : ''} waiting</span> : 'No requests waiting', to: '/app/leave' },
    { label: 'Not punched in', value: data.working_day ? t.not_punched : '—', sub: data.working_day ? 'Not on approved leave' : 'Holiday or weekly off', to: '/app/attendance' },
    { label: 'Open positions', value: w.open_seats, sub: `${w.open_jobs} job opening${w.open_jobs === 1 ? '' : 's'}`, to: '/app/recruitment' },
    { label: 'Joined this month', value: w.joined_this_month, sub: a.documents.employees ? <span className="bad">{a.documents.employees} with documents pending</span> : <span className="good">All documents in</span>, to: '/app/documents' },
    { label: 'On probation', value: w.on_probation, sub: a.probation.length ? <span className="bad">{a.probation.length} ending within 14 days</span> : 'None ending soon', to: '/app/employees' },
    { label: 'Exits in progress', value: w.exits_in_progress, sub: `${w.notice_period} on notice period`, to: '/app/offboarding' }
  ];

  const weekIcon = { holiday: CalendarDays, birthday: Cake, anniversary: Award, leave: Plane, probation: Clock };

  return (
    <div className="hrd">
      {toast && <div className={`hrd-toast ${toast.ok ? 'ok' : 'err'}`}>{toast.text}</div>}

      <div className="hrd-head">
        <div>
          <div className="hrd-eyebrow">{todayLong}</div>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
        </div>
        <div className="hrd-head-actions">
          <button className="hrd-btn icon" onClick={() => { setLoading(true); load(); }} title="Refresh" aria-label="Refresh"><RefreshCw size={15} /></button>
          <button className="hrd-btn" onClick={() => navigate('/app/recruitment')}><Briefcase size={15} /> Post a job</button>
          <button className="hrd-btn primary" onClick={() => navigate('/app/employees/new')}><UserPlus size={15} /> Onboard employee</button>
        </div>
      </div>

      {/* Workforce at a glance */}
      <section className="hrd-card hrd-kpis" aria-label="Workforce at a glance">
        {kpis.map(k => (
          <div key={k.label} className="hrd-kpi" onClick={() => navigate(k.to)}>
            <div className="hrd-kpi-label">{k.label}</div>
            <div className="hrd-kpi-value">{k.value}{k.unit && <small>{k.unit}</small>}</div>
            <div className="hrd-kpi-sub">{k.sub}</div>
          </div>
        ))}
      </section>

      <div className="hrd-grid main">
        {/* Action centre */}
        <section className="hrd-card">
          <div className="hrd-card-head">
            <div>
              <h2 className="hrd-card-title">Needs your action {totalActions > 0 && <span className="hrd-chip bad">{totalActions}</span>}</h2>
              <div className="hrd-card-sub">Everything waiting on HR, with the action right here.</div>
            </div>
          </div>

          {totalActions === 0 && (
            <div className="hrd-empty"><CheckCircle2 size={22} color="var(--hrd-good)" style={{ marginBottom: 6 }} /><br />You are all caught up.</div>
          )}

          {a.leaves.length > 0 && (
            <div className="hrd-group">
              <div className="hrd-group-head">Leave requests <span className="hrd-chip warn">{a.leaves.length}</span></div>
              {limited('leaves', a.leaves).map(l => (
                <div key={l.id} className="hrd-row">
                  <span className="hrd-dot warn" />
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{l.name} · {l.leave_type || 'Leave'}</div>
                    <div className="hrd-row-meta">{dayMonth(l.start)}{l.end !== l.start ? ` – ${dayMonth(l.end)}` : ''} · {l.days} day{l.days === 1 ? '' : 's'}{l.reason ? ` · ${l.reason}` : ''}</div>
                  </div>
                  <div className="hrd-row-actions">
                    <button className="hrd-act ok" disabled={!!busy} onClick={() => act(`l${l.id}`, () => leaveApi.reviewRequest(l.id, { action: 'approved' }), 'Leave approved')}>Approve</button>
                    <button className="hrd-act no" disabled={!!busy} onClick={() => act(`l${l.id}`, () => leaveApi.reviewRequest(l.id, { action: 'rejected' }), 'Leave rejected')}>Reject</button>
                  </div>
                </div>
              ))}
              <More k="leaves" list={a.leaves} />
            </div>
          )}

          {a.corrections.length > 0 && (
            <div className="hrd-group">
              <div className="hrd-group-head">Attendance corrections <span className="hrd-chip warn">{a.corrections.length}</span></div>
              {limited('corr', a.corrections).map(c => (
                <div key={c.id} className="hrd-row">
                  <span className="hrd-dot warn" />
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{c.name} · {dayMonth(c.date)}</div>
                    <div className="hrd-row-meta">{[c.in && `In ${hhmm(c.in)}`, c.out && `Out ${hhmm(c.out)}`, c.reason].filter(Boolean).join(' · ') || 'Correction requested'}</div>
                  </div>
                  <div className="hrd-row-actions">
                    <button className="hrd-act ok" disabled={!!busy} onClick={() => act(`c${c.id}`, () => attendanceApi.updateRegularizationRequest(c.id, { status: 'approved' }), 'Correction approved')}>Approve</button>
                    <button className="hrd-act no" disabled={!!busy} onClick={() => act(`c${c.id}`, () => attendanceApi.updateRegularizationRequest(c.id, { status: 'rejected' }), 'Correction rejected')}>Reject</button>
                  </div>
                </div>
              ))}
              <More k="corr" list={a.corrections} />
            </div>
          )}

          {a.probation.length > 0 && (
            <div className="hrd-group">
              <div className="hrd-group-head">Probation ending <span className="hrd-chip warn">{a.probation.length}</span></div>
              {limited('prob', a.probation).map(p => {
                const ended = p.ends <= data.today;
                return (
                  <div key={p.employee_id} className="hrd-row">
                    <span className={`hrd-dot ${ended ? 'bad' : 'warn'}`} />
                    <div className="hrd-row-main">
                      <div className="hrd-row-title" style={{ cursor: 'pointer' }} onClick={() => navigate(`/app/employees/${p.employee_id}`)}>{p.name}</div>
                      <div className="hrd-row-meta">{ended ? `Probation ended ${dayMonth(p.ends)}` : `Ends ${dayMonth(p.ends)}`} · {p.code}</div>
                    </div>
                    <div className="hrd-row-actions">
                      <button className="hrd-act ok" disabled={!!busy} onClick={() => act(`p${p.employee_id}`, () => confirmProbation(p.employee_id), 'Employment confirmed')}>Confirm</button>
                      <button className="hrd-act" disabled={!!busy} onClick={() => act(`p${p.employee_id}`, () => extendProbation(p.employee_id, 1), 'Probation extended')}>Extend 1 month</button>
                    </div>
                  </div>
                );
              })}
              <More k="prob" list={a.probation} />
            </div>
          )}

          {a.pips.length > 0 && (
            <div className="hrd-group">
              <div className="hrd-group-head">Improvement plan reviews <span className="hrd-chip warn">{a.pips.length}</span></div>
              {a.pips.map(p => (
                <div key={p.id} className="hrd-row">
                  <span className={`hrd-dot ${p.review_date <= data.today ? 'bad' : 'warn'}`} />
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{p.name}</div>
                    <div className="hrd-row-meta">PIP review {p.review_date <= data.today ? 'due since' : 'on'} {dayMonth(p.review_date)}</div>
                  </div>
                  <div className="hrd-row-actions">
                    <button className="hrd-act ok" disabled={!!busy} onClick={() => act(`pip${p.id}`, () => performanceApi.closePip(p.id, { outcome: 'improved' }), 'Plan closed as improved')}>Improved</button>
                    <button className="hrd-act no" onClick={() => navigate('/app/performance?tab=pip')}>Start separation</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(a.not_punched > 0 || a.documents.employees > 0 || a.no_salary > 0) && (
            <div className="hrd-group">
              <div className="hrd-group-head">Follow-ups</div>
              {a.not_punched > 0 && (
                <div className="hrd-row">
                  <span className="hrd-dot info" />
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{a.not_punched} employee{a.not_punched > 1 ? 's have' : ' has'} not punched in today</div>
                    <div className="hrd-row-meta">Not on approved leave</div>
                  </div>
                  <div className="hrd-row-actions">
                    <button className="hrd-act go" disabled={!!busy} onClick={() => act('punch', () => aiApi.runBriefingAction('remind_missing_punch'), 'Reminders sent')}>Send reminders</button>
                  </div>
                </div>
              )}
              {a.documents.employees > 0 && (
                <div className="hrd-row">
                  <span className="hrd-dot bad" />
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{a.documents.items} onboarding document{a.documents.items > 1 ? 's' : ''} pending from {a.documents.employees} employee{a.documents.employees > 1 ? 's' : ''}</div>
                    <div className="hrd-row-meta">{a.documents.top.slice(0, 3).map(d => `${d.name} (${d.pending})`).join(', ')}{a.documents.employees > 3 ? '…' : ''}</div>
                  </div>
                  <div className="hrd-row-actions">
                    <button className="hrd-act" onClick={() => navigate('/app/documents')}>Open documents</button>
                  </div>
                </div>
              )}
              {a.no_salary > 0 && (
                <div className="hrd-row">
                  <span className="hrd-dot bad" />
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{a.no_salary} employee{a.no_salary > 1 ? 's have' : ' has'} no salary set</div>
                    <div className="hrd-row-meta">They cannot be included in payroll until a salary is added</div>
                  </div>
                  <div className="hrd-row-actions">
                    <button className="hrd-act" onClick={() => navigate('/app/payroll')}>Set salaries</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {a.applicants.length > 0 && (
            <div className="hrd-group">
              <div className="hrd-group-head">New applicants <span className="hrd-chip">{a.applicants.length}</span></div>
              {limited('app', a.applicants, 3).map(c => (
                <div key={c.id} className="hrd-row">
                  <span className="hrd-avatar">{initials(c.name)}</span>
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{c.name}</div>
                    <div className="hrd-row-meta">{[c.role, c.source, ago(c.at)].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="hrd-row-actions"><button className="hrd-act" onClick={() => navigate('/app/recruitment')}>Review</button></div>
                </div>
              ))}
              <More k="app" list={a.applicants} n={3} />
            </div>
          )}

          {a.offboarding.length > 0 && (
            <div className="hrd-group">
              <div className="hrd-group-head">Exits in progress <span className="hrd-chip">{a.offboarding.length}</span></div>
              {a.offboarding.map(o => (
                <div key={o.id} className="hrd-row">
                  <div className="hrd-row-main">
                    <div className="hrd-row-title">{o.name}</div>
                    <div className="hrd-row-meta">Last day {dayMonth(o.last_day)} · {o.done}/{o.total} formalities done</div>
                  </div>
                  <div className="hrd-progress" aria-label={`${o.done} of ${o.total} done`}><span style={{ width: `${o.total ? (o.done / o.total) * 100 : 0}%` }} /></div>
                  <div className="hrd-row-actions"><button className="hrd-act" onClick={() => navigate('/app/offboarding')}>Open</button></div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Today and the week ahead */}
        <div style={{ display: 'grid', gap: 20 }}>
          <section className="hrd-card">
            <div className="hrd-card-head">
              <h2 className="hrd-card-title">Today</h2>
              <button className="hrd-link" onClick={() => navigate('/app/attendance')}>Attendance <ArrowRight size={12} /></button>
            </div>
            <div className="hrd-split">
              <div><div className="hrd-mini-label">Present</div><div className="hrd-mini-value">{t.present}</div></div>
              <div><div className="hrd-mini-label">On leave</div><div className="hrd-mini-value">{t.on_leave}</div></div>
            </div>
            <div className="hrd-list" style={{ paddingTop: 6 }}>
              {t.punches.length === 0 && t.on_leave_list.length === 0 && (
                <div className="hrd-li" style={{ color: 'var(--hrd-ink-3)' }}>No punches yet today.</div>
              )}
              {t.punches.map(p => (
                <div key={p.id} className="hrd-li">
                  <span className="hrd-avatar">{initials(p.name)}</span>
                  <span>{p.name}</span>
                  {p.late && <span className="hrd-chip warn">Late</span>}
                  <span className="hrd-li-time">In {hhmm(p.in)}{p.out ? ` · Out ${hhmm(p.out)}` : ''}</span>
                </div>
              ))}
              {t.on_leave_list.map(l => (
                <div key={l.name} className="hrd-li">
                  <span className="hrd-avatar" style={{ background: 'var(--hrd-line-soft)', color: 'var(--hrd-ink-2)' }}>{initials(l.name)}</span>
                  <span>{l.name}</span>
                  <span className="hrd-li-time">{l.leave_type || 'Leave'} until {dayMonth(l.until)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="hrd-card">
            <div className="hrd-card-head">
              <h2 className="hrd-card-title">Coming up this week</h2>
            </div>
            <div className="hrd-list">
              {data.week.length === 0 && <div className="hrd-li" style={{ color: 'var(--hrd-ink-3)' }}>Nothing scheduled in the next 7 days.</div>}
              {data.week.map((e, i) => {
                const Icon = weekIcon[e.kind] || CalendarDays;
                const d = new Date(`${e.date}T00:00:00`);
                return (
                  <div key={i} className="hrd-li">
                    <div className="hrd-date"><b>{d.getDate()}</b><span>{d.toLocaleDateString('en-IN', { month: 'short' })}</span></div>
                    <Icon size={15} color="var(--hrd-ink-3)" />
                    <span>{e.title}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      <div className="hrd-grid two">
        <section className="hrd-card">
          <div className="hrd-card-head">
            <div>
              <h2 className="hrd-card-title">Attendance, last 14 days</h2>
              <div className="hrd-card-sub">Employees in each day; hover a day for details.</div>
            </div>
          </div>
          <AttendanceTrend trend={data.trend} headcount={w.headcount} />
        </section>
        <section className="hrd-card">
          <div className="hrd-card-head">
            <div>
              <h2 className="hrd-card-title">Headcount by department</h2>
              <div className="hrd-card-sub">{w.headcount} active employees</div>
            </div>
          </div>
          <HBars rows={data.departments} labelKey="name" valueKey="count" empty="No departments yet." onRow={() => navigate('/app/employees')} />
        </section>
      </div>

      <div className="hrd-grid half">
        <section className="hrd-card">
          <div className="hrd-card-head">
            <div>
              <h2 className="hrd-card-title">Hiring funnel</h2>
              <div className="hrd-card-sub">Candidates at each stage</div>
            </div>
            <button className="hrd-link" onClick={() => navigate('/app/recruitment')}>Recruitment <ArrowRight size={12} /></button>
          </div>
          <HBars rows={data.funnel.map(f => ({ ...f, stage: f.stage.charAt(0).toUpperCase() + f.stage.slice(1) }))} labelKey="stage" valueKey="count"
            empty="No candidates yet. Applications from the careers page appear here." />
        </section>
        <section className="hrd-card hrd-activity">
          <div className="hrd-card-head">
            <h2 className="hrd-card-title">Recent activity</h2>
          </div>
          <div className="hrd-list">
            {data.activity.length === 0 && <div className="hrd-li" style={{ color: 'var(--hrd-ink-3)' }}>No activity yet.</div>}
            {data.activity.map(e => (
              <div key={e.id} className="hrd-li">
                <span className="hrd-avatar">{initials(e.actor)}</span>
                <span><span className="who">{e.actor || 'System'}</span> {humanAction(e.action)}</span>
                <span className="hrd-li-time">{ago(e.at)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

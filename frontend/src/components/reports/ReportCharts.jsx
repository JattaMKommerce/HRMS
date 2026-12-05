import React, { useState } from 'react';
import './ReportCharts.css';

/* Plain HTML/SVG charts for the Reports page. Colours come from CSS variables
   (--rc-s1..4) so light and dark mode each get their own validated steps. */

const SERIES = ['var(--rc-s1)', 'var(--rc-s2)', 'var(--rc-s3)', 'var(--rc-s4)'];
const num = (v) => Number(v) || 0;
export const inr = (n) => `₹${Math.round(num(n)).toLocaleString('en-IN')}`;
const short = (n) => {
  const v = num(n);
  if (v >= 1e7) return `${(v / 1e7).toFixed(1)} Cr`;
  if (v >= 1e5) return `${(v / 1e5).toFixed(1)} L`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v * 10) / 10);
};

function useTip() {
  const [tip, setTip] = useState(null);
  const show = (e, lines) => {
    const box = e.currentTarget.closest('.rc-card').getBoundingClientRect();
    setTip({ x: e.clientX - box.left + 12, y: e.clientY - box.top + 12, lines });
  };
  const node = tip && (
    <div className="rc-tip" style={{ left: tip.x, top: tip.y }}>
      {tip.lines.map((l, i) => <div key={i} className={i === 0 ? 'rc-tip-h' : ''}>{l}</div>)}
    </div>
  );
  return { show, hide: () => setTip(null), node };
}

export function StatRow({ items }) {
  return (
    <div className="rc-stats">
      {items.map(s => (
        <div key={s.label} className="rc-stat">
          <div className="rc-stat-l">{s.label}</div>
          <div className="rc-stat-v">{s.value}</div>
          {s.sub && <div className="rc-stat-s">{s.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export function Card({ title, sub, children, legend }) {
  return (
    <section className="rc-card">
      <div className="rc-card-h">
        <div>
          <h3>{title}</h3>
          {sub && <div className="rc-card-sub">{sub}</div>}
        </div>
      </div>
      {legend && (
        <div className="rc-legend">
          {legend.map((l, i) => <span key={l.name}><i style={{ background: SERIES[i] }} />{l.name}{l.total != null ? ` · ${l.total}` : ''}</span>)}
        </div>
      )}
      {children}
    </section>
  );
}

/** One measure per row, sorted by the caller. */
export function HBars({ rows: all, format = short, empty = 'No data for these filters.', max: forcedMax }) {
  const { show, hide, node } = useTip();
  const rows = all.filter(r => num(r.value) > 0);
  if (!rows.length) return <div className="rc-empty">{empty}</div>;
  const max = forcedMax || Math.max(1, ...rows.map(r => num(r.value)));
  return (
    <div className="rc-bars">
      {rows.map(r => (
        <div key={r.label} className="rc-bar-row"
          onMouseMove={e => show(e, [r.label, `${format(r.value)}${r.note ? ` · ${r.note}` : ''}`])} onMouseLeave={hide}>
          <span className="rc-bar-l" title={r.label}>{r.label}</span>
          <span className="rc-bar-track">
            <span className="rc-bar-fill" style={{ width: `${Math.max(num(r.value) ? 2 : 0, (num(r.value) / max) * 100)}%`, background: SERIES[0] }} />
          </span>
          <span className="rc-bar-v">{format(r.value)}</span>
        </div>
      ))}
      {node}
    </div>
  );
}

/** Several measures per row, stacked; series = [{ name }], row.parts aligned to series. */
export function StackedBars({ rows: all, series, format = short, empty = 'No data for these filters.' }) {
  const { show, hide, node } = useTip();
  const rows = all.filter(r => r.parts.some(p => num(p) > 0));
  if (!rows.length) return <div className="rc-empty">{empty}</div>;
  const max = Math.max(1, ...rows.map(r => r.parts.reduce((a, b) => a + num(b), 0)));
  return (
    <div className="rc-bars">
      {rows.map(r => {
        const total = r.parts.reduce((a, b) => a + num(b), 0);
        return (
          <div key={r.label} className="rc-bar-row"
            onMouseMove={e => show(e, [r.label, ...series.map((s, i) => `${s.name}: ${format(r.parts[i])}`), `Total: ${format(total)}`])}
            onMouseLeave={hide}>
            <span className="rc-bar-l" title={r.label}>{r.label}</span>
            <span className="rc-bar-track stacked" style={{ '--w': `${(total / max) * 100}%` }}>
              <span className="rc-stack">
                {r.parts.map((p, i) => num(p) > 0 && (
                  <span key={i} className="rc-seg" style={{ flexGrow: num(p), background: SERIES[i] }} />
                ))}
              </span>
            </span>
            <span className="rc-bar-v">{format(total)}</span>
          </div>
        );
      })}
      {node}
    </div>
  );
}

/** Vertical columns over time (e.g. joinings per month). */
export function Columns({ rows, format = short }) {
  const { show, hide, node } = useTip();
  const W = 640, H = 180, padL = 26, padB = 22, padT = 8;
  const max = Math.max(1, ...rows.map(r => num(r.value)));
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * 4;
  const plotH = H - padB - padT;
  const slot = (W - padL) / Math.max(1, rows.length);
  const bw = Math.min(28, slot - 8);
  return (
    <div className="rc-cols">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Column chart">
        {[0, 1, 2, 3, 4].map(i => {
          const y = padT + plotH - (i * step / top) * plotH;
          return (
            <g key={i}>
              <line x1={padL} x2={W} y1={y} y2={y} className="rc-grid" />
              <text x={padL - 6} y={y + 3} textAnchor="end" className="rc-axis">{i * step}</text>
            </g>
          );
        })}
        {rows.map((r, i) => {
          const h = (num(r.value) / top) * plotH;
          const x = padL + i * slot + (slot - bw) / 2;
          return (
            <g key={r.label} onMouseMove={e => show(e, [r.label, format(r.value)])} onMouseLeave={hide}>
              <rect x={padL + i * slot} y={padT} width={slot} height={plotH} fill="transparent" />
              {h > 0 && <path d={`M${x},${padT + plotH} v${-(h - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${h - 4} z`} fill={SERIES[0]} />}
              <text x={padL + i * slot + slot / 2} y={H - 6} textAnchor="middle" className="rc-axis">{r.short || r.label}</text>
            </g>
          );
        })}
      </svg>
      {node}
    </div>
  );
}

/* ── What each report shows above its table ─────────────────────────────── */

const groupBy = (rows, key, fn) => {
  const m = new Map();
  rows.forEach(r => {
    const k = r[key] || 'No department';
    m.set(k, fn(m.get(k), r));
  });
  return [...m.entries()];
};
const pretty = (s) => String(s || 'Not set').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

function AttendanceInsights({ rows }) {
  const sum = (k) => rows.reduce((a, r) => a + num(r[k]), 0);
  const marked = sum('working_days');
  const present = sum('present_days'), late = sum('late_days'), half = sum('half_days'), absent = sum('absent_days');
  const hours = rows.map(r => r.avg_hours).filter(v => v != null).map(Number);
  const series = [{ name: 'On time', total: present }, { name: 'Late', total: late }, { name: 'Half day', total: half }, { name: 'Absent', total: absent }];
  const byDept = groupBy(rows, 'department', (acc = [0, 0, 0, 0], r) => [acc[0] + num(r.present_days), acc[1] + num(r.late_days), acc[2] + num(r.half_days), acc[3] + num(r.absent_days)])
    .map(([label, parts]) => ({ label, parts })).sort((a, b) => b.parts.reduce((x, y) => x + y, 0) - a.parts.reduce((x, y) => x + y, 0));
  const watch = rows.map(r => ({ label: `${r.first_name || ''} ${r.last_name || ''}`.trim(), value: num(r.absent_days) + num(r.late_days), note: `${num(r.absent_days)} absent, ${num(r.late_days)} late` }))
    .filter(r => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
  return (
    <>
      <StatRow items={[
        { label: 'Attendance rate', value: marked ? `${Math.round(((present + late + half * 0.5) / marked) * 100)}%` : '—', sub: `${marked} marked days` },
        { label: 'Late arrivals', value: late, sub: marked ? `${Math.round((late / marked) * 100)}% of marked days` : '' },
        { label: 'Absent days', value: absent },
        { label: 'Avg hours / day', value: hours.length ? (hours.reduce((a, b) => a + b, 0) / hours.length).toFixed(1) : '—', sub: 'Where check-out was recorded' },
      ]} />
      <div className="rc-grid2">
        <Card title="Days by department" sub="Hover a bar for the breakdown" legend={series}>
          <StackedBars rows={byDept} series={series} />
        </Card>
        <Card title="Needs attention" sub="Most absent + late days in this period">
          <HBars rows={watch} empty="No absences or late arrivals in this period." />
        </Card>
      </div>
    </>
  );
}

function LeaveInsights({ rows }) {
  const st = (r) => String(r.status || '').toLowerCase();
  const series = [{ name: 'Approved' }, { name: 'Pending' }, { name: 'Rejected' }];
  const idx = { approved: 0, pending: 1, rejected: 2 };
  const build = (key) => groupBy(rows, key, (acc = [0, 0, 0], r) => { const a = [...acc]; if (idx[st(r)] != null) a[idx[st(r)]] += num(r.total_days); return a; })
    .map(([label, parts]) => ({ label, parts })).sort((a, b) => b.parts[0] + b.parts[1] - (a.parts[0] + a.parts[1]));
  const days = (s) => rows.filter(r => st(r) === s).reduce((a, r) => a + num(r.total_days), 0);
  series.forEach((s, i) => { s.total = days(['approved', 'pending', 'rejected'][i]); });
  return (
    <>
      <StatRow items={[
        { label: 'Requests', value: rows.length },
        { label: 'Days approved', value: days('approved') },
        { label: 'Waiting approval', value: rows.filter(r => st(r) === 'pending').length, sub: `${days('pending')} days` },
        { label: 'Declined', value: rows.filter(r => st(r) === 'rejected').length },
      ]} />
      <div className="rc-grid2">
        <Card title="Days by leave type" legend={series}><StackedBars rows={build('leave_type')} series={series} /></Card>
        <Card title="Days by department" legend={series}><StackedBars rows={build('department')} series={series} /></Card>
      </div>
    </>
  );
}

function PayrollInsights({ rows }) {
  const sum = (k) => rows.reduce((a, r) => a + num(r[k]), 0);
  const series = [{ name: 'Net pay' }, { name: 'Deductions' }];
  const byDept = groupBy(rows, 'department', (acc = [0, 0], r) => [acc[0] + num(r.net_pay), acc[1] + num(r.deductions)])
    .map(([label, parts]) => ({ label, parts })).sort((a, b) => b.parts[0] + b.parts[1] - (a.parts[0] + a.parts[1]));
  return (
    <>
      <StatRow items={[
        { label: 'Employees paid', value: rows.length },
        { label: 'Gross pay', value: inr(sum('gross_pay')) },
        { label: 'Deductions', value: inr(sum('deductions')) },
        { label: 'Net pay', value: inr(sum('net_pay')), sub: rows.length ? `Avg ${inr(sum('net_pay') / rows.length)}` : '' },
      ]} />
      <Card title="Payroll cost by department" sub="Gross pay split into net pay and deductions" legend={series}>
        <StackedBars rows={byDept} series={series} format={inr} empty="No payslips for this month." />
      </Card>
    </>
  );
}

function HeadcountInsights({ raw }) {
  const depts = (raw?.byDepartment || []).map(d => ({ label: d.department, parts: [num(d.active_count), num(d.inactive_count)] }))
    .filter(d => d.parts[0] + d.parts[1] > 0).sort((a, b) => b.parts[0] - a.parts[0]);
  const types = (raw?.byEmploymentType || []).map(t => ({ label: pretty(t.employment_type), value: num(t.count) })).sort((a, b) => b.value - a.value);
  const joinMap = new Map((raw?.monthlyJoinings || []).map(j => [j.month, num(j.count)]));
  const months = [];
  const d = new Date(); d.setDate(1);
  for (let i = 11; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    months.push({ label: m.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }), short: m.toLocaleDateString('en-IN', { month: 'short' }), value: joinMap.get(key) || 0 });
  }
  const joined12 = months.reduce((a, m) => a + m.value, 0);
  const series = [{ name: 'Active' }, { name: 'Left / inactive' }];
  return (
    <>
      <StatRow items={[
        { label: 'Active headcount', value: num(raw?.total) },
        { label: 'Departments', value: (raw?.byDepartment || []).filter(x => x.department !== 'No department').length },
        { label: 'Joined, last 12 months', value: joined12 },
        { label: 'Joined this month', value: months[months.length - 1]?.value || 0 },
      ]} />
      <Card title="Joinings per month" sub="Last 12 months"><Columns rows={months} /></Card>
      <div className="rc-grid2">
        <Card title="Headcount by department" legend={series}><StackedBars rows={depts} series={series} /></Card>
        <Card title="By employment type"><HBars rows={types} /></Card>
      </div>
    </>
  );
}

function EmployeeInsights({ rows }) {
  const byDept = groupBy(rows, 'department', (n = 0) => n + 1).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const byType = groupBy(rows, 'employment_type', (n = 0) => n + 1).map(([label, value]) => ({ label: pretty(label === 'No department' ? '' : label), value })).sort((a, b) => b.value - a.value);
  const ctc = rows.reduce((a, r) => a + num(r.ctc), 0);
  return (
    <>
      <StatRow items={[
        { label: 'Employees', value: rows.length },
        { label: 'Active', value: rows.filter(r => ['active', 'probation', 'notice_period', 'on_leave'].includes(r.status)).length },
        { label: 'Annual CTC', value: inr(ctc) },
        { label: 'Average CTC', value: rows.length ? inr(ctc / rows.length) : '—' },
      ]} />
      <div className="rc-grid2">
        <Card title="By department"><HBars rows={byDept} /></Card>
        <Card title="By employment type"><HBars rows={byType} /></Card>
      </div>
    </>
  );
}

function PerformanceInsights({ rows, raw }) {
  const rated = rows.filter(d => d.avg_rating != null).map(d => ({ label: d.department || 'No department', value: Number(d.avg_rating), note: `${num(d.completed_reviews)} completed reviews` }))
    .sort((a, b) => b.value - a.value);
  const completion = rows.filter(d => num(d.review_count) > 0).map(d => ({ label: d.department || 'No department', value: Math.round((num(d.completed_reviews) / num(d.review_count)) * 100), note: `${num(d.completed_reviews)} of ${num(d.review_count)}` }))
    .sort((a, b) => b.value - a.value);
  return (
    <>
      <StatRow items={[
        { label: 'Reviews completed', value: num(raw?.reviews?.completed), sub: `of ${num(raw?.reviews?.total)}` },
        { label: 'Reviews pending', value: num(raw?.reviews?.pending) },
        { label: 'Goals completed', value: num(raw?.goals?.completed), sub: `of ${num(raw?.goals?.total)}` },
        { label: 'Active review cycles', value: num(raw?.cycles) },
      ]} />
      <div className="rc-grid2">
        <Card title="Average rating by department" sub="Out of 5"><HBars rows={rated} format={(v) => num(v).toFixed(1)} max={5} empty="No completed reviews yet." /></Card>
        <Card title="Review completion by department"><HBars rows={completion} format={(v) => `${v}%`} max={100} empty="No reviews yet." /></Card>
      </div>
    </>
  );
}

export default function ReportInsights({ type, rows, raw }) {
  return (
    <div className="rc">
      {type === 'attendance' && <AttendanceInsights rows={rows} />}
      {type === 'leave' && <LeaveInsights rows={rows} />}
      {type === 'payroll' && <PayrollInsights rows={rows} />}
      {type === 'headcount' && <HeadcountInsights raw={raw} />}
      {type === 'employees' && <EmployeeInsights rows={rows} />}
      {type === 'performance' && <PerformanceInsights rows={rows} raw={raw} />}
    </div>
  );
}

import React, { useCallback, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ExportMenu from '../../components/common/ExportMenu';
import OfficialPayslipModal from '../../components/payroll/OfficialPayslipModal';
import { Badge, Kpis, Message, matches, rupees, useRecords } from '../../components/records/Records';
import { payrollApi } from '../../services/payrollApi';
import { formatDateTime } from '../../utils/dateTime';
import PayrollCalculator from './PayrollCalculator';
import { MONTHS, payrollYears, thisMonth } from './payrollMonths';
import './PayrollOverview.css';

const STATUSES = ['Not processed', 'Payment pending', 'Paid', 'No salary set'];
const COLUMNS = [
  { key: 'code', label: 'Employee ID' }, { key: 'name', label: 'Employee' }, { key: 'position', label: 'Position' },
  { key: 'salary', label: 'Salary', numeric: true }, { key: 'bonus', label: 'Bonus and other', numeric: true }, { key: 'incentives', label: 'Incentives', numeric: true },
  { key: 'deductions', label: 'Deductions', numeric: true }, { key: 'net', label: 'Net pay', numeric: true }, { key: 'status', label: 'Status' }
];

/** One payroll month: the saved payslips once it has been run, the live calculation before that. */
export default function PayrollOverview() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const now = thisMonth();
  const month = MONTHS.includes(params.get('month')) ? params.get('month') : now.month;
  const year = Number(params.get('year')) || now.year;
  const pick = (next) => setParams({ month, year: String(year), ...next }, { replace: true });
  const load = useCallback(() => payrollApi.getOverview(month, year), [month, year]);
  const { rows: data, message, setMessage, busy, save } = useRecords(load);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [payslip, setPayslip] = useState(null);

  const people = data?.employees || [];
  const run = data?.run;
  const runs = data?.runs || [];
  const shown = people.filter(p => (!status || p.status === status) && matches(search, p.name, p.code, p.email));
  const total = (key) => people.reduce((t, p) => t + p[key], 0);
  const unpaid = people.filter(p => p.status === 'Payment pending');
  const top = Math.max(1, ...runs.map(r => Number(r.total_gross)));

  const setPaid = (p, paid) => save(() => payrollApi.setPayslipStatus(p.payslip_id, paid ? 'Paid' : 'Pending'), paid ? `${p.name} marked as paid and told.` : `${p.name} marked as payment pending.`);
  const payAll = () => {
    if (window.confirm(`Mark ${unpaid.length} salaries for ${month} ${year} as paid? Each employee will be told.`)) save(() => payrollApi.markRunPaid(run.id), `All ${month} ${year} salaries are marked as paid.`);
  };

  return (
    <>
      <div className="rec-head">
        <div>
          <h1>Payroll · {month} {year}</h1>
          <p>{run && run.status !== 'Draft' ? `Processed on ${formatDateTime(run.created_at)} · ${run.status}` : 'Not processed yet. These figures are calculated live from salaries, attendance and leave.'}</p>
        </div>
        <div className="rec-actions">
          <select aria-label="Month" className="rec-btn" value={month} onChange={e => pick({ month: e.target.value })}>{MONTHS.map(m => <option key={m}>{m}</option>)}</select>
          <select aria-label="Year" className="rec-btn" value={year} onChange={e => pick({ year: e.target.value })}>{payrollYears().map(y => <option key={y}>{y}</option>)}</select>
          <PayrollCalculator />
          <ExportMenu title={`Payroll ${month} ${year}`} fileName={`Payroll_${month}_${year}`} columns={COLUMNS} rows={shown} onDone={text => setMessage({ text })} onError={text => setMessage({ error: true, text })} />
          {unpaid.length > 0 ? <button type="button" className="rec-btn primary" disabled={busy} onClick={payAll}>Mark all as paid</button>
            : !run && <button type="button" className="rec-btn primary" onClick={() => navigate('/app/payroll/runs')}>Run payroll</button>}
        </div>
      </div>
      <Message value={message} />
      <Kpis items={[['Salaries', rupees(total('salary'))], ['Bonus and other', rupees(total('bonus'))], ['Incentives', rupees(total('incentives'))], ['Deductions', rupees(total('deductions'))], ['Net pay', rupees(total('net'))],
        ['Paid', `${people.filter(p => p.status === 'Paid').length} of ${people.length}`]]} />

      {runs.length > 0 && (
        <div className="rec-card pay-history">
          <h2>Payroll by month</h2>
          <div className="pay-bars">
            {runs.map(r => (
              <button type="button" key={r.id} onClick={() => pick({ month: r.run_month, year: String(r.run_year) })} title={`${r.run_month} ${r.run_year}: gross ${rupees(r.total_gross)}, net ${rupees(r.total_net)}`}>
                <b>{rupees(Math.round(r.total_net))}</b>
                <i style={{ height: `${Math.max(4, Number(r.total_gross) / top * 110)}px` }}><em style={{ height: `${Number(r.total_gross) ? Number(r.total_net) / Number(r.total_gross) * 100 : 0}%` }} /></i>
                <span>{String(r.run_month).slice(0, 3)} {r.run_year}</span>
              </button>
            ))}
          </div>
          <p className="pay-legend"><i className="net" /> Net pay <i /> Deductions</p>
        </div>
      )}

      <div className="rec-card">
        <div className="rec-filters">
          <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map(s => <option key={s}>{s}</option>)}</select>
          <input aria-label="Search" placeholder="Search by name or employee ID" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr><th>Employee</th><th className="num">Salary</th><th className="num">Bonus and incentives</th><th className="num">Deductions</th><th className="num">Net pay</th><th>Status</th><th /></tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan="7" className="rec-empty">{data === null ? 'Loading…' : people.length ? 'Nobody matches these filters.' : 'No employees to pay yet.'}</td></tr>}
              {shown.map(p => (
                <tr key={p.user_id}>
                  <td><b>{p.name}</b><small>{p.code}{p.position ? ` · ${p.position}` : ''}</small></td>
                  <td className="num">{rupees(p.salary)}</td>
                  <td className="num">{rupees(p.bonus + p.incentives)}</td>
                  <td className="num">{rupees(p.deductions)}</td>
                  <td className="num"><b>{rupees(p.net)}</b></td>
                  <td><Badge>{p.status}</Badge></td>
                  <td><div className="rec-row-actions">
                    {p.payslip_id && <button type="button" className="rec-btn small" onClick={() => setPayslip(p)}>Payslip</button>}
                    {p.status === 'Payment pending' && <button type="button" className="rec-btn small" disabled={busy} onClick={() => setPaid(p, true)}>Mark paid</button>}
                    {p.status === 'Paid' && <button type="button" className="rec-btn small" disabled={busy} onClick={() => setPaid(p, false)}>Undo paid</button>}
                    {p.status === 'No salary set' && <button type="button" className="rec-btn small" onClick={() => navigate(`/app/payroll/structures?q=${encodeURIComponent(p.code || p.name)}`)}>Set salary</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {payslip && <OfficialPayslipModal employeeId={payslip.employee_id} payslipId={payslip.payslip_id} onClose={() => setPayslip(null)} />}
    </>
  );
}

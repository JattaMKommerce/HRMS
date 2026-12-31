import React, { useState, useEffect, useCallback, useContext, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { formatDateTime } from '../../utils/dateTime';
import { payrollYears, thisMonth } from './payrollMonths';
import { payrollApi } from '../../services/payrollApi';
import { RefreshCw, CheckCircle, Download, ChevronUp, ChevronDown, Filter } from 'lucide-react';

function Toast({ msg, type = 'success', onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position:'fixed', top:'20px', right:'24px', zIndex:9999, padding:'12px 20px',
      borderRadius:'8px', fontSize:'14px', fontWeight:500,
      backgroundColor: type === 'success' ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)',
      color: type === 'success' ? 'var(--ink-059669)' : 'var(--ink-ef4444)',
      border:`1px solid ${type === 'success' ? '#6ee7b7' : 'var(--line-fca5a5)'}`,
      boxShadow:'0 4px 12px rgba(0,0,0,0.1)', display:'flex', alignItems:'center', gap:'8px' }}>
      <CheckCircle size={16} /> {msg}
    </div>
  );
}

const STATUS_COLORS = {
  Draft: 'gray', Validated: 'blue', 'Pending Approval': 'yellow',
  Approved: 'green', Processing: 'yellow', Processed: 'blue', Paid: 'green', Closed: 'gray',
};

const BADGE_STYLES = {
  gray:   { background:'var(--bg-f1f5f9)', color:'var(--ink-64748b)' },
  blue:   { background:'var(--bg-dbeafe)', color:'var(--ink-2563eb)' },
  yellow: { background:'var(--bg-fef3c7)', color:'var(--ink-d97706)' },
  green:  { background:'var(--bg-dcfce7)', color:'var(--ink-059669)' },
};

// Months are stored by name; sort them in calendar order.
const periodOrder = (r) => Number(r.run_year) * 100 + (new Date(`${r.run_month} 1, 2000`).getMonth() || 0);

export default function PayrollRuns() {
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const canRun = user?.roles?.some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'PAYROLL_MANAGER'].includes(r));
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);

  // New run form state
  const today = thisMonth();
  const [newMonth, setNewMonth] = useState(today.month);
  const [newYear, setNewYear] = useState(String(today.year));

  // Filters & sorting
  const [filterMonth, setFilterMonth] = useState('ALL');
  const [filterYear, setFilterYear] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [sortCol, setSortCol] = useState('created_at');
  const [sortDir, setSortDir] = useState('desc');

  const showToast = (msg, type = 'success') => setToast({ msg, type });

  const fetchRuns = useCallback(async () => {
    try {
      const res = await payrollApi.getRuns();
      if (res.data.success) setRuns(res.data.data || []);
    } catch (err) {
      console.error('Failed to fetch payroll runs:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSort = (col) => {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const filteredAndSortedRuns = useMemo(() => {
    let list = [...runs];
    if (filterMonth !== 'ALL') {
      list = list.filter(r => r.run_month === filterMonth);
    }
    if (filterYear !== 'ALL') {
      list = list.filter(r => String(r.run_year) === String(filterYear));
    }
    if (filterStatus !== 'ALL') {
      list = list.filter(r => (r.status || 'Processed').toUpperCase() === filterStatus.toUpperCase());
    }
    list.sort((a, b) => {
      let vA = a[sortCol];
      let vB = b[sortCol];
      if (sortCol === 'pay_period') {
        vA = periodOrder(a);
        vB = periodOrder(b);
      }
      if (sortCol === 'total_gross' || sortCol === 'total_net') {
        vA = parseFloat(vA) || 0;
        vB = parseFloat(vB) || 0;
      }
      if (vA < vB) return sortDir === 'asc' ? -1 : 1;
      if (vA > vB) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [runs, filterMonth, filterYear, filterStatus, sortCol, sortDir]);

  const exportPayrollCsv = () => {
    if (!filteredAndSortedRuns.length) return;
    const headers = ['Pay Period', 'Processed On', 'Total Gross (INR)', 'Total Net (INR)', 'Processed By', 'Status'];
    const rows = filteredAndSortedRuns.map(r => [
      `"${r.run_month} ${r.run_year}"`,
      `"${r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : ''}"`,
      `"${r.total_gross || 0}"`,
      `"${r.total_net || 0}"`,
      `"${r.processed_by_first ? `${r.processed_by_first} ${r.processed_by_last}` : 'HR Administration'}"`,
      `"${r.status || 'Processed'}"`
    ]);
    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `payroll_runs_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  useEffect(() => { fetchRuns(); }, [fetchRuns]);

  const handleCreateRun = async () => {
    if (!newMonth || !newYear) { showToast('Select month and year', 'error'); return; }
    setCreating(true);
    try {
      // Preview to get employees
      const previewRes = await payrollApi.previewRun(newMonth, newYear);
      if (!previewRes.data.success) { showToast(previewRes.data.message || 'Preview failed', 'error'); return; }
      const employees = previewRes.data.data.employees || [];
      if (!employees.length) { showToast('No active employees found', 'error'); return; }
      
      // Process run
      const done = await payrollApi.processRun({ month: newMonth, year: newYear, employees: employees.map(e => ({ user_id: e.user_id })) });
      setShowCreateModal(false);
      showToast(`${newMonth} ${newYear}: ${done.data.message}`);
      fetchRuns();
    } catch (err) {
      showToast(err.response?.data?.message || 'Error processing payroll', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handlePaid = async (run) => {
    if (!window.confirm(`Mark every ${run.run_month} ${run.run_year} salary as paid? Each employee will be told.`)) return;
    try {
      const r = await payrollApi.markRunPaid(run.id);
      showToast(r.data.message);
      fetchRuns();
    } catch (err) { showToast(err.response?.data?.message || 'Could not mark as paid', 'error'); }
  };

  const fmtCurrency = (n) => n != null ? `₹${Number(n).toLocaleString('en-IN')}` : '—';
  const fmtDate = (d) => formatDateTime(d, '—');

  const getBadge = (status) => {
    const colorKey = STATUS_COLORS[status] || 'gray';
    const style = BADGE_STYLES[colorKey] || BADGE_STYLES.gray;
    return <span style={{ padding:'4px 10px', borderRadius:'20px', fontSize:'12px', fontWeight:600, ...style }}>{status}</span>;
  };

  return (
    <div>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      {/* Create Payroll Run Modal */}
      {showCreateModal && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:'16px' }} onClick={() => setShowCreateModal(false)}>
          <div style={{ background:'var(--bg-ffffff)', borderRadius:'12px', width:'100%', maxWidth:'420px', boxShadow:'0 20px 60px rgba(0,0,0,0.2)', padding:'24px' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ margin:'0 0 20px', fontSize:'18px', fontWeight:700 }}>Create Payroll Run</h3>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'16px', marginBottom:'20px' }}>
              <div>
                <label style={{ display:'block', marginBottom:'6px', fontWeight:600, fontSize:'13px' }}>Month</label>
                <select value={newMonth} onChange={e => setNewMonth(e.target.value)}
                  style={{ width:'100%', padding:'10px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'13px' }}>
                  {['January','February','March','April','May','June','July','August','September','October','November','December'].map(m => <option key={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display:'block', marginBottom:'6px', fontWeight:600, fontSize:'13px' }}>Year</label>
                <select value={newYear} onChange={e => setNewYear(e.target.value)}
                  style={{ width:'100%', padding:'10px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', fontSize:'13px' }}>
                  {payrollYears().map(y => <option key={y}>{y}</option>)}
                </select>
              </div>
            </div>
            <div style={{ background:'var(--bg-eff6ff)', borderRadius:'8px', padding:'12px', fontSize:'13px', color:'var(--ink-2563eb)', marginBottom:'20px' }}>
              ℹ️ This will calculate salaries, deductions (PF, loss of pay, and ESI or professional tax if enabled), and generate payslips for all active employees for <strong>{newMonth} {newYear}</strong>. Payslip notifications will be sent automatically.
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:'12px' }}>
              <button onClick={() => setShowCreateModal(false)} style={{ padding:'10px 20px', border:'1px solid var(--line-d1d5db)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer' }}>Cancel</button>
              <button onClick={handleCreateRun} disabled={creating}
                style={{ padding:'10px 20px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor: creating ? 'not-allowed' : 'pointer', fontWeight:600, opacity: creating ? 0.7 : 1 }}>
                {creating ? 'Processing…' : 'Process Payroll'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:'16px', alignItems:'center', flexWrap:'wrap', gap:'12px' }}>
        {/* Filters */}
        <div style={{ display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap' }}>
          <div style={{ display:'flex', alignItems:'center', gap:'6px', background:'var(--bg-ffffff)', padding:'6px 12px', borderRadius:'8px', border:'1px solid var(--line-e2e8f0)', fontSize:'13px' }}>
            <Filter size={14} color="#64748b" />
            <select value={filterMonth} onChange={e => setFilterMonth(e.target.value)} style={{ border:'none', outline:'none', background:'transparent', fontSize:'13px', cursor:'pointer' }}>
              <option value="ALL">All Months</option>
              {['January','February','March','April','May','June','July','August','September','October','November','December'].map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          <div style={{ display:'flex', alignItems:'center', gap:'6px', background:'var(--bg-ffffff)', padding:'6px 12px', borderRadius:'8px', border:'1px solid var(--line-e2e8f0)', fontSize:'13px' }}>
            <select value={filterYear} onChange={e => setFilterYear(e.target.value)} style={{ border:'none', outline:'none', background:'transparent', fontSize:'13px', cursor:'pointer' }}>
              <option value="ALL">All Years</option>
              {payrollYears().map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          <div style={{ display:'flex', alignItems:'center', gap:'6px', background:'var(--bg-ffffff)', padding:'6px 12px', borderRadius:'8px', border:'1px solid var(--line-e2e8f0)', fontSize:'13px' }}>
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{ border:'none', outline:'none', background:'transparent', fontSize:'13px', cursor:'pointer' }}>
              <option value="ALL">All Statuses</option>
              <option value="PROCESSED">Processed</option>
              <option value="DRAFT">Draft</option>
              <option value="PAID">Paid</option>
            </select>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display:'flex', gap:'8px' }}>
          <button 
            type="button"
            onClick={exportPayrollCsv}
            disabled={filteredAndSortedRuns.length === 0}
            style={{ 
              padding:'9px 14px', 
              border:'1px solid var(--line-cbd5e1)', 
              borderRadius:'8px', 
              background:'var(--bg-ffffff)', 
              color:'var(--ink-334155)', 
              cursor: filteredAndSortedRuns.length === 0 ? 'not-allowed' : 'pointer', 
              display:'flex', 
              alignItems:'center', 
              gap:'6px', 
              fontSize:'13px',
              fontWeight: 600
            }}
          >
            <Download size={14} /> Export Payroll CSV
          </button>
          <button onClick={fetchRuns} style={{ padding:'9px 14px', border:'1px solid var(--line-e2e8f0)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          {canRun && <button onClick={() => setShowCreateModal(true)} style={{ padding:'9px 16px', border:'none', borderRadius:'8px', background:'#2563eb', color:'#fff', cursor:'pointer', fontSize:'13px', fontWeight:600 }}>
            + Create Payroll Run
          </button>}
        </div>
      </div>

      <div className="v2-card">
        <table className="v2-table">
          <thead>
            <tr>
              <th onClick={() => handleSort('pay_period')} style={{ cursor:'pointer', userSelect:'none' }}>
                Pay Period {sortCol === 'pay_period' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th onClick={() => handleSort('created_at')} style={{ cursor:'pointer', userSelect:'none' }}>
                Processed On {sortCol === 'created_at' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th onClick={() => handleSort('total_gross')} style={{ cursor:'pointer', userSelect:'none' }}>
                Total Gross {sortCol === 'total_gross' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th onClick={() => handleSort('total_net')} style={{ cursor:'pointer', userSelect:'none' }}>
                Total Net {sortCol === 'total_net' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th>Processed By</th>
              <th onClick={() => handleSort('status')} style={{ cursor:'pointer', userSelect:'none' }}>
                Status {sortCol === 'status' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th style={{ textAlign:'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" style={{ textAlign:'center', padding:'40px', color:'#94a3b8' }}>Loading payroll runs…</td></tr>
            ) : filteredAndSortedRuns.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign:'center', padding:'48px', color:'#94a3b8' }}>
                <div>No matching payroll runs found.</div>
                <div style={{ fontSize:'13px', marginTop:'8px', color:'var(--ink-64748b)' }}>Try adjusting your filters or click "Create Payroll Run".</div>
              </td></tr>
            ) : filteredAndSortedRuns.map(run => (
              <tr key={run.id}>
                <td style={{ fontWeight:600, color:'var(--ink-0f172a)' }}>{run.run_month} {run.run_year}</td>
                <td style={{ color:'var(--ink-64748b)' }}>{fmtDate(run.created_at)}</td>
                <td style={{ fontWeight:600 }}>{fmtCurrency(run.total_gross)}</td>
                <td style={{ fontWeight:700, color:'var(--ink-059669)' }}>{fmtCurrency(run.total_net)}</td>
                <td style={{ color:'var(--ink-64748b)' }}>{run.processed_by_first ? `${run.processed_by_first} ${run.processed_by_last}` : '—'}</td>
                <td>{getBadge(run.status || 'Processed')}</td>
                <td style={{ textAlign:'right' }}>
                  <button className="btn-v2 secondary" onClick={() => navigate(`/app/payroll/employees?run=${run.id}`)}>
                    View Payslips
                  </button>
                  {run.status === 'Processed' && <button className="btn-v2 primary" style={{ marginLeft: 8 }} onClick={() => handlePaid(run)}>Mark as paid</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

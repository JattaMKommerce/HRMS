import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDay, toYmd } from '../../utils/dateTime';
import {
  BarChart3, Calendar, Filter, RefreshCw, ArrowLeft,
  Users, Clock, Umbrella, IndianRupee, ChevronDown, CheckCircle, X, Star
} from 'lucide-react';
import { reportsApi } from '../../services/reportsApi';
import { getEmployees } from '../../services/employeeApi';
import { performanceApi } from '../../services/performanceApi';
import ReportInsights from '../../components/reports/ReportCharts';
import ExportMenu from '../../components/common/ExportMenu';

function Toast({ msg, type = 'success', onClose }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div style={{ position:'fixed', top:'20px', right:'24px', zIndex:9999, padding:'12px 20px',
      borderRadius:'8px', fontSize:'14px', fontWeight:500, backgroundColor: type === 'success' ? 'var(--bg-dcfce7)' : 'var(--bg-fee2e2)',
      color: type === 'success' ? 'var(--ink-059669)' : 'var(--ink-ef4444)', boxShadow:'0 4px 12px rgba(0,0,0,0.1)',
      display:'flex', alignItems:'center', gap:'8px', border:`1px solid ${type === 'success' ? '#6ee7b7' : 'var(--line-fca5a5)'}` }}>
      <CheckCircle size={16} /> {msg}
    </div>
  );
}

const REPORT_TYPES = [
  { id: 'attendance', label: 'Attendance Report', icon: Clock, color: '#2563eb', bg: 'var(--bg-eff6ff)', description: 'Daily attendance, absences, late arrivals & working hours' },
  { id: 'leave', label: 'Leave Report', icon: Umbrella, color: '#059669', bg: 'var(--bg-dcfce7)', description: 'Leave requests, approvals, types & balances' },
  { id: 'payroll', label: 'Payroll Report', icon: IndianRupee, color: '#7c3aed', bg: 'var(--bg-ede9fe)', description: 'Monthly payslips, gross, deductions & net pay' },
  { id: 'headcount', label: 'Headcount Report', icon: Users, color: '#d97706', bg: 'var(--bg-fef3c7)', description: 'Department-wise headcount, joinings & attrition' },
  { id: 'performance', label: 'Performance Report', icon: Star, color: '#f59e0b', bg: 'var(--bg-fef3c7)', description: 'Ratings & review completion by department' },
  { id: 'employees', label: 'Employee Directory', icon: Users, color: '#ef4444', bg: 'var(--bg-fee2e2)', description: 'Complete employee list with CTC, department & status' },
];

export default function Reports() {
  const navigate = useNavigate();
  const [activeReport, setActiveReport] = useState('attendance');
  const [data, setData] = useState([]);
  const [raw, setRaw] = useState(null); // full response for reports whose charts need more than the rows
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);

  // Filters
  const today = new Date();
  const firstOfMonth = toYmd(new Date(today.getFullYear(), today.getMonth(), 1));
  const todayStr = toYmd(today);

  const [filters, setFilters] = useState({
    from_date: firstOfMonth,
    to_date: todayStr,
    month: today.toLocaleString('default', { month: 'long' }),
    year: String(today.getFullYear()),
    department_id: '',
    employee_id: '',
    status: '',
    leave_type_id: '',
    employment_type: '',
  });

  const [departments, setDepartments] = useState([]);

  useEffect(() => {
    getEmployees().then(res => {
      if (res.success) {
        const depts = [...new Map((res.data?.employees || []).filter(e => e.department_id).map(e => [e.department_id, { id: e.department_id, name: e.department_name }])).values()];
        setDepartments(depts);
      }
    }).catch(() => {});
  }, []);

  const setF = (k, v) => setFilters(f => ({ ...f, [k]: v }));

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setData([]);
    setRaw(null);
    try {
      let res;
      if (activeReport === 'attendance') res = await reportsApi.getAttendanceReport({ from_date: filters.from_date, to_date: filters.to_date, department_id: filters.department_id || undefined, employee_id: filters.employee_id || undefined });
      else if (activeReport === 'leave') res = await reportsApi.getLeaveReport({ from_date: filters.from_date, to_date: filters.to_date, department_id: filters.department_id || undefined, status: filters.status || undefined });
      else if (activeReport === 'payroll') res = await reportsApi.getPayrollReport({ month: filters.month, year: filters.year, department_id: filters.department_id || undefined });
      else if (activeReport === 'headcount') {
        const r = await reportsApi.getHeadcountReport();
        setRaw(r.data?.data || null);
        setData(r.data?.data?.byDepartment || []);
        return;
      }
      else if (activeReport === 'performance') {
        const r = await performanceApi.getStats();
        setRaw(r.data?.data || null);
        setData(r.data?.data?.deptStats || []);
        return;
      }
      else if (activeReport === 'employees') res = await reportsApi.getEmployeeReport({ department_id: filters.department_id || undefined, status: filters.status || undefined, employment_type: filters.employment_type || undefined });

      if (res?.data?.success) setData(res.data.data || []);
    } catch (err) {
      setToast({ msg: err.response?.data?.message || 'Failed to load report', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [activeReport, filters]);

  useEffect(() => { fetchReport(); }, [fetchReport]);

  const fmtCurrency = (n) => n != null ? `₹${Number(n).toLocaleString('en-IN')}` : '—';
  const fmtDate = (d) => { try { return d ? formatDay(d) : '—'; } catch { return d || '—'; } };

  // Column definitions per report type
  const columnDefs = {
    attendance: [
      { key: 'first_name', label: 'First Name' }, { key: 'last_name', label: 'Last Name' },
      { key: 'employee_code', label: 'Emp ID' }, { key: 'department', label: 'Department' },
      { key: 'designation', label: 'Designation' }, { key: 'working_days', label: 'Working Days' },
      { key: 'present_days', label: 'Present' }, { key: 'absent_days', label: 'Absent' },
      { key: 'late_days', label: 'Late' }, { key: 'half_days', label: 'Half Day' },
      { key: 'avg_hours', label: 'Avg Hours/Day' },
    ],
    leave: [
      { key: 'first_name', label: 'First Name' }, { key: 'last_name', label: 'Last Name' },
      { key: 'employee_code', label: 'Emp ID' }, { key: 'department', label: 'Department' },
      { key: 'leave_type', label: 'Leave Type' }, { key: 'start_date', label: 'From' },
      { key: 'end_date', label: 'To' }, { key: 'total_days', label: 'Days' },
      { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' },
    ],
    payroll: [
      { key: 'first_name', label: 'First Name' }, { key: 'last_name', label: 'Last Name' },
      { key: 'employee_code', label: 'Emp ID' }, { key: 'department', label: 'Department' },
      { key: 'designation', label: 'Designation' }, { key: 'run_month', label: 'Month' },
      { key: 'run_year', label: 'Year' }, { key: 'payable_days', label: 'Payable Days' },
      { key: 'gross_pay', label: 'Gross Pay' }, { key: 'deductions', label: 'Deductions' },
      { key: 'net_pay', label: 'Net Pay' }, { key: 'status', label: 'Status' },
    ],
    employees: [
      { key: 'first_name', label: 'First Name' }, { key: 'last_name', label: 'Last Name' },
      { key: 'email', label: 'Email' }, { key: 'employee_code', label: 'Emp ID' },
      { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' },
      { key: 'employment_type', label: 'Type' }, { key: 'date_of_joining', label: 'Date of Joining' },
      { key: 'ctc', label: 'CTC' }, { key: 'status', label: 'Status' },
    ],
    headcount: [
      { key: 'department', label: 'Department' }, { key: 'employee_count', label: 'Employees' },
      { key: 'active_count', label: 'Active' }, { key: 'inactive_count', label: 'Left / Inactive' },
    ],
    performance: [
      { key: 'department', label: 'Department' }, { key: 'employees', label: 'Employees' },
      { key: 'review_count', label: 'Reviews' }, { key: 'completed_reviews', label: 'Completed' },
      { key: 'avg_rating', label: 'Avg Rating' },
    ],
  };

  const columns = columnDefs[activeReport] || [];

  // Same values as the table shows, for Excel / CSV / PDF / JPG downloads.
  const exportColumns = (columns.length ? columns : Object.keys(data[0] || {}).map(k => ({ key: k, label: k.replace(/_/g, ' ') })))
    .map(col => {
      if (['gross_pay', 'deductions', 'net_pay', 'ctc'].includes(col.key)) return { ...col, numeric: true };
      if (['start_date', 'end_date', 'date_of_joining', 'date'].includes(col.key)) return { ...col, format: (v) => (v ? fmtDate(v) : '') };
      return col;
    });
  const reportPeriod = filters.from_date ? `${fmtDate(filters.from_date)} – ${fmtDate(filters.to_date)}` : `${filters.month || ''}/${filters.year || ''}`;

  const renderCell = (col, row) => {
    const val = row[col.key];
    if (['gross_pay','deductions','net_pay','ctc'].includes(col.key)) return fmtCurrency(val);
    if (['start_date','end_date','date_of_joining'].includes(col.key)) return fmtDate(val);
    if (col.key === 'avg_rating') return val != null ? `${Number(val).toFixed(1)} / 5` : '—';
    if (col.key === 'status') {
      const color = val === 'active' || val === 'approved' || val === 'Paid' ? '#059669' : val === 'Pending' ? '#d97706' : '#ef4444';
      return <span style={{ padding:'2px 8px', background: color + '20', color, borderRadius:'4px', fontSize:'12px', fontWeight:600 }}>{val || '—'}</span>;
    }
    return val ?? '—';
  };

  const currentReport = REPORT_TYPES.find(r => r.id === activeReport);

  return (
    <div style={{ padding:'24px', fontFamily:'"Inter",sans-serif', minHeight:'100vh' }}>
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'24px', flexWrap:'wrap', gap:'16px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'12px' }}>
          <button onClick={() => navigate(-1)} style={{ display:'inline-flex', alignItems:'center', gap:'6px', padding:'7px 14px', border:'1px solid var(--line-e2e8f0)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer', fontSize:'13px' }}>
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h1 style={{ margin:'0 0 4px', fontSize:'24px', fontWeight:800, color:'var(--text-primary, var(--ink-0f172a))', display:'flex', alignItems:'center', gap:'10px' }}>
              <BarChart3 size={24} color="#2563eb" /> Reports
            </h1>
            <p style={{ margin:0, color:'var(--ink-64748b)', fontSize:'14px' }}>Generate and export reports across all HR modules.</p>
          </div>
        </div>
        <div style={{ display:'flex', gap:'8px' }}>
          <button onClick={fetchReport} style={{ padding:'9px 14px', border:'1px solid var(--line-e2e8f0)', borderRadius:'8px', background:'var(--bg-ffffff)', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          <ExportMenu
            title={currentReport?.label || 'Report'}
            subtitle={reportPeriod}
            fileName={`${currentReport?.label || activeReport} ${filters.from_date || filters.month || ''} ${filters.year || ''}`}
            columns={exportColumns}
            rows={data}
            onDone={(msg) => setToast({ msg })}
            onError={(msg) => setToast({ msg, type: 'error' })}
          />
        </div>
      </div>

      <div className="reports-layout" style={{ display:'grid', gridTemplateColumns:'240px minmax(0, 1fr)', gap:'20px' }}>
        {/* Left: Report type selector */}
        <div style={{ display:'flex', flexDirection:'column', gap:'8px' }}>
          <div style={{ fontSize:'11px', fontWeight:700, color:'#94a3b8', textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:'4px' }}>Report Type</div>
          {REPORT_TYPES.map(r => (
            <button key={r.id} onClick={() => setActiveReport(r.id)}
              style={{ display:'flex', alignItems:'center', gap:'12px', padding:'12px', border:`1px solid ${activeReport === r.id ? r.color : 'var(--border, var(--line-e5e7eb))'}`,
                borderRadius:'10px', background: activeReport === r.id ? r.color + '1a' : 'var(--bg-surface, var(--bg-ffffff))', cursor:'pointer', textAlign:'left', transition:'all 0.15s' }}>
              <div style={{ width:'36px', height:'36px', borderRadius:'8px', background: activeReport === r.id ? r.color + '1a' : 'var(--bg-surface-hover, var(--bg-f8fafc))', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <r.icon size={18} color={activeReport === r.id ? r.color : '#94a3b8'} />
              </div>
              <div>
                <div style={{ fontSize:'13px', fontWeight:600, color: activeReport === r.id ? r.color : 'var(--text-primary, var(--ink-374151))' }}>{r.label}</div>
                <div style={{ fontSize:'11px', color:'#94a3b8', marginTop:'2px' }}>{r.description}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Right: Filters + Table */}
        <div>
          {/* Filters */}
          {!['headcount', 'performance'].includes(activeReport) && (
          <div style={{ background:'var(--bg-surface, var(--bg-ffffff))', border:'1px solid var(--border, var(--line-e5e7eb))', borderRadius:'12px', padding:'16px', marginBottom:'16px', display:'flex', gap:'12px', flexWrap:'wrap', alignItems:'flex-end' }}>
            {['attendance', 'leave', 'employees'].includes(activeReport) && (
              <>
                <div>
                  <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>From Date</label>
                  <input type="date" value={filters.from_date} onChange={e => setF('from_date', e.target.value)}
                    style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }} />
                </div>
                <div>
                  <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>To Date</label>
                  <input type="date" value={filters.to_date} onChange={e => setF('to_date', e.target.value)}
                    style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }} />
                </div>
              </>
            )}
            {activeReport === 'payroll' && (
              <>
                <div>
                  <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>Month</label>
                  <select value={filters.month} onChange={e => setF('month', e.target.value)}
                    style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }}>
                    {['January','February','March','April','May','June','July','August','September','October','November','December'].map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>Year</label>
                  <select value={filters.year} onChange={e => setF('year', e.target.value)}
                    style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }}>
                    {[2024,2025,2026,2027].map(y => <option key={y}>{y}</option>)}
                  </select>
                </div>
              </>
            )}
            {departments.length > 0 && !['headcount', 'performance'].includes(activeReport) && (
              <div>
                <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>Department</label>
                <select value={filters.department_id} onChange={e => setF('department_id', e.target.value)}
                  style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }}>
                  <option value="">All Departments</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}
            {activeReport === 'leave' && (
              <div>
                <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>Status</label>
                <select value={filters.status} onChange={e => setF('status', e.target.value)}
                  style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }}>
                  <option value="">All</option>
                  <option>pending</option><option>approved</option><option>rejected</option>
                </select>
              </div>
            )}
            {activeReport === 'employees' && (
              <>
                <div>
                  <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>Status</label>
                  <select value={filters.status} onChange={e => setF('status', e.target.value)}
                    style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }}>
                    <option value="">All</option><option value="active">Active</option><option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize:'12px', fontWeight:600, color:'var(--ink-374151)', display:'block', marginBottom:'4px' }}>Type</label>
                  <select value={filters.employment_type} onChange={e => setF('employment_type', e.target.value)}
                    style={{ padding:'8px 12px', border:'1px solid var(--line-d1d5db)', borderRadius:'6px', fontSize:'13px' }}>
                    <option value="">All</option><option>full_time</option><option>part_time</option><option>contract</option><option>intern</option>
                  </select>
                </div>
              </>
            )}
          </div>
          )}

          {/* Charts built from the same filtered data as the table below */}
          {!loading && <ReportInsights type={activeReport} rows={data} raw={raw} />}

          {/* Results */}
          <div style={{ background:'var(--bg-surface, var(--bg-ffffff))', border:'1px solid var(--border, var(--line-e5e7eb))', borderRadius:'12px', overflow:'hidden' }}>
            <div style={{ padding:'14px 16px', borderBottom:'1px solid var(--line-e5e7eb)', display:'flex', justifyContent:'space-between', alignItems:'center', background:'var(--bg-surface-hover, var(--bg-f9fafb))' }}>
              <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                <currentReport.icon size={16} color={currentReport.color} />
                <strong style={{ fontSize:'14px', color:'var(--text-primary, var(--ink-0f172a))' }}>{currentReport.label}</strong>
              </div>
              <span style={{ fontSize:'13px', color:'var(--ink-64748b)' }}>{data.length} record{data.length !== 1 ? 's' : ''}</span>
            </div>

            {/* Standard table */}
            {(
              <div style={{ overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'13px' }}>
                  {columns.length > 0 && (
                    <thead>
                      <tr style={{ background:'var(--bg-f9fafb)', borderBottom:'1px solid var(--line-e5e7eb)' }}>
                        {columns.map(c => <th key={c.key} style={{ padding:'11px 14px', textAlign:'left', color:'var(--ink-6b7280)', fontWeight:600, whiteSpace:'nowrap' }}>{c.label}</th>)}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={columns.length} style={{ textAlign:'center', padding:'48px', color:'#94a3b8' }}>Loading report…</td></tr>
                    ) : data.length === 0 ? (
                      <tr><td colSpan={columns.length} style={{ textAlign:'center', padding:'48px', color:'#94a3b8' }}>No data for the selected filters.</td></tr>
                    ) : data.map((row, i) => (
                      <tr key={i} style={{ borderBottom:'1px solid var(--line-f3f4f6)' }}
                        onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-f9fafb)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                        {columns.map(c => <td key={c.key} style={{ padding:'11px 14px', color:'var(--ink-374151)', whiteSpace: c.key === 'employee_code' ? 'nowrap' : undefined }}>{renderCell(c, row)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

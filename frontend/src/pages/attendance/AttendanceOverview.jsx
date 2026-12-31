import { formatDateTime, formatTime } from '../../utils/dateTime';
import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Eye, QrCode, ArrowLeft } from 'lucide-react';
import { attendanceApi } from '../../services/attendanceApi';
import { leaveApi } from '../../services/leaveApi';
import LeaveBalanceModal from '../../components/attendance/LeaveBalanceModal';
import api from '../../services/api';
import AttendanceEmployeeDashboard from './AttendanceEmployeeDashboard';
import AttendanceIssuesView from './AttendanceIssuesView';
import OfficeQrModal from '../../components/attendance/OfficeQrModal';
import LeaveHolidays from '../leave/LeaveHolidays';
import './AttendanceDashboard.css';
import './Attendance.css';

import ExportMenu from '../../components/common/ExportMenu';
const AttendanceOverview = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [date, setDate] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewEmployeeId, setViewEmployeeId] = useState(null);
  const [showHolidaysView, setShowHolidaysView] = useState(false);

  // Sync query parameters when redirected from specific notification
  useEffect(() => {
    const urlStatus = searchParams.get('status');
    const urlSearch = searchParams.get('search');
    const urlDate = searchParams.get('date');
    const urlEmpId = searchParams.get('employeeId');
    const urlTab = searchParams.get('tab');

    if (urlStatus) setStatusFilter(urlStatus);
    if (urlSearch) setSearch(urlSearch);
    if (urlDate) setDate(urlDate);
    if (urlEmpId) setViewEmployeeId(Number(urlEmpId));
    if (urlTab === 'holidays') setShowHolidaysView(true);
  }, [searchParams]);
  
  const [metrics, setMetrics] = useState({
    totalEmployees: 0,
    present: 0,
    absent: 0,
    late: 0,
    onLeave: 0,
    missingPunches: 0,
    pendingRequests: 0
  });

  const [tableData, setTableData] = useState([]);
  const [leaveSummary, setLeaveSummary] = useState({});
  const [balanceFor, setBalanceFor] = useState(null);

  const loadLeaveSummary = () => leaveApi.getBalanceSummary()
    .then(res => setLeaveSummary(res.data?.data?.employees || {}))
    .catch(() => setLeaveSummary({}));
  const [loading, setLoading] = useState(true);

  // Modals state
  const [activeModal, setActiveModal] = useState(null); // 'missing_checkout', 'correction', 'unapproved_absence'
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [showQrModal, setShowQrModal] = useState(false);

  const exportColumns = [
    { key: 'employee_code', label: 'Employee ID' },
    { key: 'name', label: 'Name', value: (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim() },
    { key: 'department_name', label: 'Department' },
    { key: 'shift_name', label: 'Shift', format: (v) => (v ? v.replace(/\s*\(.*?\)/, '') : '') },
    { key: 'check_in_time', label: 'Check In', format: (v) => formatDateTime(v) },
    { key: 'check_out_time', label: 'Check Out', format: (v) => formatDateTime(v) },
    { key: 'hours', label: 'Hours', value: (r) => (r.work_duration_minutes ? `${Math.floor(r.work_duration_minutes / 60)}h ${r.work_duration_minutes % 60}m` : '') },
    { key: 'status', label: 'Status', format: (v) => (v === 'not_marked' ? 'No Record' : v || '') },
    { key: 'leave_taken', label: 'Leave taken (year)', value: (r) => leaveSummary[r.employee_id]?.taken ?? '' },
    { key: 'leave_left', label: 'Leave left (year)', value: (r) => leaveSummary[r.employee_id]?.left ?? '' }
  ];


  // Lookups for filters
  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [selectedShift, setSelectedShift] = useState(''); // Not currently used by backend query, but UI ready

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      const overviewRes = await attendanceApi.getOverview(date, { department: selectedDepartment, shift: selectedShift });
      if (overviewRes.data && overviewRes.data.data) {
        setMetrics(overviewRes.data.data);
      } else if (overviewRes.data) {
        setMetrics(overviewRes.data);
      }

      const recordsRes = await attendanceApi.getRecords({ date, status: statusFilter, search, department: selectedDepartment, shift: selectedShift });
      if (recordsRes.data && recordsRes.data.data) {
        setTableData(recordsRes.data.data);
      } else if (Array.isArray(recordsRes.data)) {
        setTableData(recordsRes.data);
      } else {
        setTableData([]);
      }
    } catch (error) {
      console.error('Error fetching attendance data:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadLookups = async () => {
    try {
      const [shiftsRes, lookupsRes] = await Promise.all([
        attendanceApi.getShifts().catch(() => ({ data: { data: [] } })),
        api.get('/employees/lookups').then(res => res.data).catch(() => ({ data: { departments: [] } }))
      ]);
      
      if (shiftsRes.data && shiftsRes.data.data) {
        setShifts(shiftsRes.data.data);
      }
      if (lookupsRes.data && lookupsRes.data.departments) {
        setDepartments(lookupsRes.data.departments);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadLookups();
    loadLeaveSummary();
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [date, statusFilter, search, selectedDepartment]);

  const statusTabs = [
    { id: 'all', label: 'All', count: metrics.totalEmployees },
    { id: 'present', label: 'Present', count: metrics.present },
    { id: 'late', label: 'Late', count: metrics.late },
    { id: 'absent', label: 'Absent', count: metrics.absent },
    { id: 'leave', label: 'On leave', count: metrics.onLeave }
  ];

  const issues = [
    { id: 'missing_checkout', title: 'Missing check-out', count: metrics.missingPunches, type: 'danger' },
    { id: 'correction', title: 'Correction requests', count: metrics.pendingRequests, type: 'primary' },
    { id: 'unapproved_absence', title: 'Unapproved absence', count: metrics.absent, type: 'orange' }
  ];

  const handleIssueClick = (issue) => {
    setSelectedIssue(issue);
    setActiveModal(issue.id);
  };

  const closeModal = () => {
    setActiveModal(null);
    setSelectedIssue(null);
  };


  if (viewEmployeeId) {
    return (
      <div className="attendance-dashboard">
        <AttendanceEmployeeDashboard 
          employeeId={viewEmployeeId} 
          onBack={() => setViewEmployeeId(null)} 
        />
      </div>
    );
  }

  // If Holiday Calendar view is opened
  if (showHolidaysView) {
    return (
      <div className="attendance-dashboard">
        <LeaveHolidays onBack={() => setShowHolidaysView(false)} />
      </div>
    );
  }

  // If an issue is selected for review, show the full page AttendanceIssuesView
  if (activeModal) {
    return (
      <AttendanceIssuesView 
        activeTab={activeModal} 
        onBack={closeModal} 
      />
    );
  }

  return (
    <div className="attendance-dashboard">
      
      {/* Top Header */}
      <div className="att-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button 
            type="button" 
            onClick={() => navigate(-1)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 12px', fontSize: '13px', borderRadius: '6px', border: '1px solid var(--line-cbd5e1)', background: 'var(--bg-ffffff)', cursor: 'pointer', color: 'var(--ink-334155)', fontWeight: 500 }}
            title="Go Back"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <h1 className="att-title" style={{ margin: 0 }}>Attendance</h1>
        </div>
        <div className="att-header-actions">
          <div className="att-date-picker">
            <input 
              type="date" 
              value={date} 
              onChange={(e) => setDate(e.target.value)} 
              className="att-date-input"
            />
          </div>
          <button 
            type="button"
            className="att-qr-btn"
            onClick={() => setShowQrModal(true)}
            title="Generate and Print Official Office Attendance QR Standee"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'var(--bg-ffffff)',
              border: '1px solid var(--line-cbd5e1)',
              color: 'var(--ink-0f172a)',
              borderRadius: '8px',
              padding: '8px 14px',
              fontSize: '13.5px',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            <QrCode size={16} color="#2563eb" />
            <span>Office QR Standee</span>
          </button>
          <ExportMenu
            title="Attendance"
            subtitle={date}
            fileName={`Attendance_${date}`}
            columns={exportColumns}
            rows={tableData}
          />
        </div>
      </div>

      {/* Filter by status (counts for the chosen date) and open the review queues */}
      <div className="att-filterbar">
        <div className="att-seg" role="tablist" aria-label="Filter by status">
          {statusTabs.map(t => (
            <button key={t.id} type="button" role="tab" aria-selected={statusFilter === t.id}
              className={statusFilter === t.id ? 'on' : ''} onClick={() => setStatusFilter(t.id)}>
              {t.label} <span className="n">{t.count}</span>
            </button>
          ))}
        </div>
        <div className="att-review">
          {issues.filter(i => i.count > 0).map(issue => (
            <button key={issue.id} type="button" className={`att-review-btn ${issue.type}`} onClick={() => handleIssueClick(issue)}>
              {issue.title} <span className="n">{issue.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Table Section */}
      <div className="att-table-panel">
        <div className="att-table-toolbar">
          <h3>Employee Attendance</h3>
          <div className="att-table-filters">
            <div className="att-search">
              <Search size={16} />
              <input type="text" placeholder="Search employee..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="att-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>
                  <select 
                    value={selectedDepartment} 
                    onChange={e => setSelectedDepartment(e.target.value)}
                    style={{ border: 'none', background: 'transparent', fontWeight: '600', color: 'var(--ink-64748b)', outline: 'none', cursor: 'pointer', padding: 0, width: '110px', textOverflow: 'ellipsis' }}
                  >
                    <option value="">Department</option>
                    {departments.map(dept => (
                      <option key={dept.id} value={dept.id}>{dept.name}</option>
                    ))}
                  </select>
                </th>
                <th>
                  <select 
                    value={selectedShift} 
                    onChange={e => setSelectedShift(e.target.value)}
                    style={{ border: 'none', background: 'transparent', fontWeight: '600', color: 'var(--ink-64748b)', outline: 'none', cursor: 'pointer', padding: 0, width: '75px', textOverflow: 'ellipsis' }}
                  >
                    <option value="">Shift</option>
                    {shifts.map(shift => (
                      <option key={shift.id} value={shift.id}>{shift.name}</option>
                    ))}
                  </select>
                </th>
                <th>In – Out</th>
                <th>Hours</th>
                <th>
                  <select 
                    value={statusFilter} 
                    onChange={e => setStatusFilter(e.target.value)}
                    style={{ border: 'none', background: 'transparent', fontWeight: '600', color: 'var(--ink-64748b)', outline: 'none', cursor: 'pointer', padding: 0, width: '85px' }}
                  >
                    <option value="all">Status</option>
                    <option value="present">Present</option>
                    <option value="absent">Absent</option>
                    <option value="late">Late</option>
                    <option value="leave">On Leave</option>
                  </select>
                </th>
                <th title="This year: days taken / everyday paid leave left. Click a number for the full balance.">Leave taken / left</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="8" style={{textAlign: 'center'}}>Loading data...</td></tr>
              ) : tableData.length === 0 ? (
                <tr><td colSpan="8" style={{textAlign: 'center'}}>No records found.</td></tr>
              ) : (
                tableData.map((row, idx) => {
                  let badgeBg = '#f1f5f9';
                  let badgeColor = '#64748b';
                  
                  if (row.status === 'present') { badgeBg = '#d1fae5'; badgeColor = '#10b981'; }
                  else if (row.status === 'late') { badgeBg = '#fef3c7'; badgeColor = '#d97706'; }
                  else if (row.status === 'absent') { badgeBg = '#fee2e2'; badgeColor = '#ef4444'; }
                  else if (row.status === 'not_marked') { badgeBg = '#f1f5f9'; badgeColor = '#64748b'; }
                  else if (row.status === 'leave') { badgeBg = '#ede9fe'; badgeColor = '#8b5cf6'; }

                  // Clean shift name by removing anything in parentheses (e.g. "(9 AM - 6 PM)")
                  const cleanShiftName = row.shift_name ? row.shift_name.replace(/\s*\(.*?\)/, '') : '—';

                  return (
                    <tr key={idx}>
                      <td>
                        <div className="att-emp-cell">
                          <div className="att-avatar bg-gray">
                            {row.first_name ? row.first_name.charAt(0) : 'U'}
                            {row.last_name ? row.last_name.charAt(0) : ''}
                          </div>
                          <div>
                            <div className="att-emp-name">{row.first_name} {row.last_name}</div>
                            <div className="att-emp-email">{row.employee_code}</div>
                          </div>
                        </div>
                      </td>
                      <td>{row.department_name || '-'}</td>
                      <td>{cleanShiftName}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {row.check_in_time ? <>{formatTime(row.check_in_time)} – {formatTime(row.check_out_time) || <span style={{ color: 'var(--ink-b45309)' }}>no check-out</span>}</> : '—'}
                      </td>
                      <td>{row.work_duration_minutes ? `${Math.floor(row.work_duration_minutes/60)}h ${row.work_duration_minutes%60}m` : '—'}</td>
                      <td>
                        <span className="att-badge" style={{ backgroundColor: badgeBg, color: badgeColor }}>
                          {row.status === 'not_marked' ? 'No Record' : row.status.charAt(0).toUpperCase() + row.status.slice(1)}
                        </span>
                      </td>
                      {(() => {
                        const lv = leaveSummary[row.employee_id];
                        if (!lv) return <td>—</td>;
                        const tip = lv.types.map(t => `${t.name}: ${t.used} taken, ${t.left} left${t.pending ? `, ${t.pending} waiting` : ''}`).join('\n');
                        return (
                          <td>
                            <button type="button" className="att-leave-cell" title={tip} onClick={() => setBalanceFor(row)}>
                              <span>{lv.taken} taken · <strong>{lv.left} left</strong></span>
                              {lv.pending > 0 && <span className="att-leave-wait">{lv.pending} day(s) waiting approval</span>}
                            </button>
                          </td>
                        );
                      })()}
                      <td>
                        <button className="att-action-btn" onClick={() => setViewEmployeeId(row.employee_id)}>
                          <Eye size={16} />
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {balanceFor && (
        <LeaveBalanceModal
          employee={balanceFor}
          balance={leaveSummary[balanceFor.employee_id]}
          onClose={() => setBalanceFor(null)}
          onChanged={loadLeaveSummary}
        />
      )}

      {/* Office Static Attendance QR Code Standee Modal */}
      <OfficeQrModal 
        isOpen={showQrModal} 
        onClose={() => setShowQrModal(false)} 
      />
    </div>
  );
};

export default AttendanceOverview;

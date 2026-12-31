import { formatDateTime, formatDay, formatTime } from '../../utils/dateTime';
import React, { useState, useEffect, useMemo } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { attendanceApi } from '../../services/attendanceApi';
import * as employeeApi from '../../services/employeeApi';

import ExportMenu from '../../components/common/ExportMenu';
const AttendanceRecords = () => {
  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  
  // Filters
  const [date, setDate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [shift, setShift] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const limit = 50;

  // Sorting
  const [sortColumn, setSortColumn] = useState('date');
  const [sortDirection, setSortDirection] = useState('desc'); // asc | desc

  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);

  useEffect(() => {
    const fetchLookups = async () => {
      try {
        const [deptRes, shiftRes] = await Promise.all([
          employeeApi.getLookups(),
          attendanceApi.getShifts()
        ]);
        if (deptRes.success) setDepartments(deptRes.data.departments || []);
        if (shiftRes.data.success) setShifts(shiftRes.data.data || []);
      } catch (e) {
        console.error(e);
      }
    };
    fetchLookups();
  }, []);

  const fetchRecords = async () => {
    setLoading(true);
    try {
      const filters = {
        date,
        search,
        departmentId: department,
        shiftId: shift,
        status,
        limit,
        offset: (page - 1) * limit
      };
      
      const res = await attendanceApi.getRecords(filters);
      if (res.data.success) {
        setRecords(res.data.data);
        setTotal(res.data.total);
      }
    } catch (error) {
      console.error('Failed to fetch records', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecords();
  }, [page]);

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    fetchRecords();
  };

  const handleReset = () => {
    setDate('');
    setStartDate('');
    setEndDate('');
    setSearch('');
    setDepartment('');
    setShift('');
    setStatus('');
    setPage(1);
    setTimeout(fetchRecords, 0);
  };

  const handleSort = (column) => {
    if (sortColumn === column) {
      setSortDirection(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  const sortedRecords = useMemo(() => {
    let list = [...records];
    if (startDate) {
      list = list.filter(r => !r.date || r.date >= startDate);
    }
    if (endDate) {
      list = list.filter(r => !r.date || r.date <= endDate);
    }
    list.sort((a, b) => {
      let valA = a[sortColumn];
      let valB = b[sortColumn];
      if (sortColumn === 'first_name') {
        valA = `${a.first_name || ''} ${a.last_name || ''}`;
        valB = `${b.first_name || ''} ${b.last_name || ''}`;
      }
      if (valA == null) valA = '';
      if (valB == null) valB = '';
      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [records, startDate, endDate, sortColumn, sortDirection]);

  const exportColumns = [
    { key: 'date', label: 'Date', format: (v) => (v ? String(v).slice(0, 10) : '') },
    { key: 'employee_code', label: 'Employee Code' },
    { key: 'name', label: 'Name', value: (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim() },
    { key: 'department_name', label: 'Department' },
    { key: 'shift_name', label: 'Shift' },
    { key: 'check_in_time', label: 'Check In', format: (v) => (v ? formatTime(v) : '') },
    { key: 'check_out_time', label: 'Check Out', format: (v) => (v ? formatTime(v) : '') },
    { key: 'hours', label: 'Hours Worked', value: (r) => (r.work_duration_minutes > 0 ? Number((r.work_duration_minutes / 60).toFixed(1)) : 0) },
    { key: 'late_minutes', label: 'Late (min)', value: (r) => Number(r.late_minutes) || 0 },
    { key: 'status', label: 'Status' }
  ];


  const [editModal, setEditModal] = useState(null);
  const [editForm, setEditForm] = useState({ status: 'present', checkInTime: '09:00', checkOutTime: '18:00' });

  const handleEditClick = (record) => {
    setEditModal(record);
    const getLocalTime = (iso) => {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      } catch {
        return '';
      }
    };
    setEditForm({
      status: record.status || 'present',
      checkInTime: getLocalTime(record.check_in_time) || '09:00',
      checkOutTime: getLocalTime(record.check_out_time) || '18:00'
    });
  };

  const handleSaveEdit = async () => {
    if (!editModal) return;
    try {
      const recDate = editModal.date ? new Date(editModal.date).toISOString().split('T')[0] : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      // Only a worked day has punch times; an absence or leave must not carry the form's default 9 to 6.
      const worked = ['present', 'late', 'half_day', 'wfh'].includes(editForm.status);
      let duration = 0;
      if (worked && editForm.checkInTime && editForm.checkOutTime) {
        const [inH, inM] = editForm.checkInTime.split(':').map(Number);
        const [outH, outM] = editForm.checkOutTime.split(':').map(Number);
        duration = (outH * 60 + outM) - (inH * 60 + inM);
      }

      await attendanceApi.addManualRecord({
        employeeId: editModal.employee_id,
        date: recDate,
        status: editForm.status,
        checkInTime: worked && editForm.checkInTime ? `${recDate} ${editForm.checkInTime}:00` : null,
        checkOutTime: worked && editForm.checkOutTime ? `${recDate} ${editForm.checkOutTime}:00` : null,
        workDurationMinutes: duration > 0 ? duration : 0
      });

      setEditModal(null);
      fetchRecords();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update attendance record');
    }
  };

  return (
    <div className="attendance-records">
      <div className="section-header">
        <h2>Attendance Records</h2>
        <p style={{ color: 'var(--ink-6b7280)', fontSize: '14px', marginTop: '5px' }}>
          This section provides a detailed daily log of all employee check-ins, check-outs, and total hours worked. Use this to audit daily attendance, verify late arrivals, and review detailed timelines for payroll or compliance.
        </p>
      </div>

      <form className="filter-bar" onSubmit={handleSearch} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        <input 
          type="text" 
          className="form-input" 
          value={search} 
          onChange={(e) => setSearch(e.target.value)} 
          placeholder="Search Employee..."
          style={{ minWidth: '160px' }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--ink-475569)' }}>
          <span>Range:</span>
          <input
            type="date"
            className="form-input"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="Start Date"
          />
          <span>to</span>
          <input
            type="date"
            className="form-input"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="End Date"
          />
        </div>
        <select 
          className="form-input" 
          value={department} 
          onChange={(e) => setDepartment(e.target.value)}
        >
          <option value="">All Departments</option>
          {departments.map(d => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <select 
          className="form-input" 
          value={shift} 
          onChange={(e) => setShift(e.target.value)}
        >
          <option value="">All Shifts</option>
          {shifts.map(s => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select 
          className="form-input" 
          value={status} 
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All Status</option>
          <option value="present">Present</option>
          <option value="absent">Absent</option>
          <option value="late">Late</option>
          <option value="half_day">Half Day</option>
          <option value="leave">On Leave</option>
        </select>
        <button type="submit" className="btn btn-primary" style={{ padding: '8px 16px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Search</button>
        <button type="button" onClick={handleReset} style={{ padding: '8px 16px', background: 'var(--bg-e5e7eb)', color: 'var(--ink-374151)', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Clear Filters</button>
        <ExportMenu
          title="Attendance records"
          fileName={`attendance_records_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}`}
          columns={exportColumns}
          rows={sortedRecords}
          style={{ marginLeft: 'auto' }}
        />
      </form>

      {loading ? (
        <p>Loading records...</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--line-e5e7eb)', background: 'var(--bg-f8fafc)' }}>
                <th onClick={() => handleSort('first_name')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  Employee {sortColumn === 'first_name' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('department_name')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  Department {sortColumn === 'department_name' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('shift_name')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  Shift {sortColumn === 'shift_name' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('check_in_time')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  In {sortColumn === 'check_in_time' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('check_out_time')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  Out {sortColumn === 'check_out_time' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('work_duration_minutes')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  Hours {sortColumn === 'work_duration_minutes' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th onClick={() => handleSort('status')} style={{ padding: '12px 8px', cursor: 'pointer', userSelect: 'none' }}>
                  Status {sortColumn === 'status' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th style={{ padding: '12px 8px' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {sortedRecords.length > 0 ? sortedRecords.map(record => (
                <tr key={record.id} style={{ borderBottom: '1px solid var(--line-e5e7eb)' }}>
                  <td style={{ padding: '12px 8px' }}>
                    <strong>{record.first_name} {record.last_name}</strong>
                    <div style={{ fontSize: '12px', color: 'var(--ink-6b7280)' }}>{record.employee_code}</div>
                  </td>
                  <td style={{ padding: '12px 8px' }}>{record.department_name || 'N/A'}</td>
                  <td style={{ padding: '12px 8px' }}>{record.shift_name || 'N/A'}</td>
                  <td style={{ padding: '12px 8px' }}>{formatDateTime(record.check_in_time, '-')}</td>
                  <td style={{ padding: '12px 8px' }}>{formatDateTime(record.check_out_time, '-')}</td>
                  <td style={{ padding: '12px 8px' }}>
                    <div>{record.work_duration_minutes > 0 ? (record.work_duration_minutes / 60).toFixed(1) + 'h' : '-'}</div>
                    {(record.total_punches > 1 || (record.sessions && (typeof record.sessions === 'string' ? record.sessions.includes('},{') : record.sessions.length > 1))) && (
                      <div style={{ fontSize: '10.5px', color: 'var(--ink-16a34a)', fontWeight: 600 }}>
                        {record.total_punches || 2} punches
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '12px 8px' }}>
                    <span style={{ 
                      padding: '4px 8px', 
                      borderRadius: '4px', 
                      fontSize: '12px',
                      background: record.status === 'present' ? 'var(--bg-d1fae5)' : record.status === 'absent' ? 'var(--bg-fee2e2)' : 'var(--bg-fef3c7)',
                      color: record.status === 'present' ? 'var(--ink-065f46)' : record.status === 'absent' ? 'var(--ink-991b1b)' : 'var(--ink-92400e)'
                    }}>
                      {record.status.toUpperCase()}
                    </span>
                  </td>
                  <td style={{ padding: '12px 8px' }}>
                    <button 
                      onClick={() => handleEditClick(record)}
                      style={{ padding: '4px 8px', background: 'var(--bg-e5e7eb)', color: 'var(--ink-374151)', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan="8" style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-6b7280)' }}>No records found.</td>
                </tr>
              )}
            </tbody>
          </table>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px', alignItems: 'center' }}>
            <span style={{ fontSize: '14px', color: 'var(--ink-6b7280)' }}>
              Showing {sortedRecords.length} of {total}
            </span>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button 
                disabled={page === 1} 
                onClick={() => setPage(p => p - 1)}
                style={{ padding: '6px 12px', borderRadius: '4px', border: '1px solid var(--line-d1d5db)', background: 'var(--bg-ffffff)', cursor: page === 1 ? 'not-allowed' : 'pointer' }}
              >
                Previous
              </button>
              <button 
                disabled={page * limit >= total} 
                onClick={() => setPage(p => p + 1)}
                style={{ padding: '6px 12px', borderRadius: '4px', border: '1px solid var(--line-d1d5db)', background: 'var(--bg-ffffff)', cursor: page * limit >= total ? 'not-allowed' : 'pointer' }}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Record Modal */}
      {editModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--bg-ffffff)', borderRadius: '8px', padding: '24px', width: '400px', maxWidth: '90%' }}>
            <h3 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700 }}>Adjust Attendance Record</h3>
            <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--ink-64748b)' }}>
              Employee: <strong>{editModal.first_name} {editModal.last_name}</strong> ({editModal.employee_code})<br />
              Date: <strong>{formatDay(editModal.date, '—')}</strong>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--ink-374151)', marginBottom: '4px' }}>Status</label>
                <select 
                  value={editForm.status} 
                  onChange={e => setEditForm(f => ({ ...f, status: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--line-d1d5db)', borderRadius: '6px', fontSize: '13px' }}
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="half_day">Half Day</option>
                  <option value="absent">Absent</option>
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--ink-374151)', marginBottom: '4px' }}>Check In</label>
                  <input 
                    type="time" 
                    value={editForm.checkInTime} 
                    onChange={e => setEditForm(f => ({ ...f, checkInTime: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--line-d1d5db)', borderRadius: '6px', fontSize: '13px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--ink-374151)', marginBottom: '4px' }}>Check Out</label>
                  <input 
                    type="time" 
                    value={editForm.checkOutTime} 
                    onChange={e => setEditForm(f => ({ ...f, checkOutTime: e.target.value }))}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--line-d1d5db)', borderRadius: '6px', fontSize: '13px' }}
                  />
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
              <button 
                type="button" 
                onClick={() => setEditModal(null)}
                style={{ padding: '8px 14px', border: '1px solid var(--line-d1d5db)', background: 'var(--bg-ffffff)', borderRadius: '6px', cursor: 'pointer', fontSize: '13px' }}
              >
                Cancel
              </button>
              <button 
                type="button" 
                onClick={handleSaveEdit}
                style={{ padding: '8px 16px', border: 'none', background: '#2563eb', color: '#fff', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}
              >
                Save &amp; Notify
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AttendanceRecords;

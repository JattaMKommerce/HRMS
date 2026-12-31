import { formatDay, formatTime } from '../../utils/dateTime';
import React, { useState, useEffect } from 'react';
import { 
  Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, 
  CheckCircle, AlertCircle, Award, Sun, Coffee, Filter, Info, MapPin
} from 'lucide-react';
import { employeePortalApi } from '../../services/employeePortalApi';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function EmployeeCalendar() {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth()); // 0-indexed
  const [selectedDate, setSelectedDate] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  );

  const [loading, setLoading] = useState(true);
  const [shiftData, setShiftData] = useState(null);
  const [holidays, setHolidays] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [leaves, setLeaves] = useState([]);

  // Visibility filters
  const [filters, setFilters] = useState({
    holidays: true,
    attendance: true,
    leaves: true,
    shifts: true
  });

  const fetchData = async () => {
    setLoading(true);
    try {
      const [shiftRes, holidayRes, attRes, leaveRes] = await Promise.allSettled([
        employeePortalApi.getMyShift(),
        employeePortalApi.getHolidays({ year: currentYear }),
        employeePortalApi.getMyAttendance({ month: currentMonth + 1, year: currentYear }),
        employeePortalApi.getMyLeaves()
      ]);

      if (shiftRes.status === 'fulfilled' && shiftRes.value?.data?.success) {
        setShiftData(shiftRes.value.data.data);
      }
      if (holidayRes.status === 'fulfilled' && holidayRes.value?.data?.success) {
        setHolidays(holidayRes.value.data.data || []);
      }
      if (attRes.status === 'fulfilled' && attRes.value?.data?.success) {
        const attData = attRes.value.data.data;
        const list = Array.isArray(attData) ? attData : (attData?.records || []);
        setAttendanceRecords(list);
      }
      if (leaveRes.status === 'fulfilled' && leaveRes.value?.data?.success) {
        const leavesData = leaveRes.value.data.data;
        const list = Array.isArray(leavesData) ? leavesData : (leavesData?.leaves || []);
        setLeaves(list);
      }
    } catch (err) {
      console.error('Error fetching calendar data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [currentYear, currentMonth]);

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(y => y - 1);
    } else {
      setCurrentMonth(m => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(y => y + 1);
    } else {
      setCurrentMonth(m => m + 1);
    }
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
    setSelectedDate(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    );
  };

  // Helper to format ISO date to YYYY-MM-DD
  const formatYMD = (d) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Calendar cells computation
  const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(currentYear, currentMonth, 0).getDate();

  const calendarDays = [];
  // Previous month trailing days
  for (let i = firstDayOfMonth - 1; i >= 0; i--) {
    const dateStr = formatYMD(new Date(currentYear, currentMonth - 1, daysInPrevMonth - i));
    calendarDays.push({ dayNum: daysInPrevMonth - i, dateStr, isCurrentMonth: false });
  }
  // Current month days
  for (let i = 1; i <= daysInMonth; i++) {
    const dateStr = formatYMD(new Date(currentYear, currentMonth, i));
    calendarDays.push({ dayNum: i, dateStr, isCurrentMonth: true });
  }
  // Next month leading days to complete 35 or 42 grid cells
  const remaining = (7 - (calendarDays.length % 7)) % 7;
  for (let i = 1; i <= remaining; i++) {
    const dateStr = formatYMD(new Date(currentYear, currentMonth + 1, i));
    calendarDays.push({ dayNum: i, dateStr, isCurrentMonth: false });
  }

  // Lookups for dateStr
  const holidayMap = {};
  holidays.forEach(h => {
    const d = h.holiday_date ? h.holiday_date.split('T')[0] : '';
    if (d) holidayMap[d] = h;
  });

  const attendanceMap = {};
  attendanceRecords.forEach(a => {
    const d = a.date ? a.date.split('T')[0] : '';
    if (d) attendanceMap[d] = a;
  });

  const leaveMap = {};
  leaves.forEach(l => {
    if (!l.start_date) return;
    const s = new Date(l.start_date);
    const e = new Date(l.end_date || l.start_date);
    let cur = new Date(s);
    while (cur <= e) {
      const dStr = formatYMD(cur);
      leaveMap[dStr] = l;
      cur.setDate(cur.getDate() + 1);
    }
  });

  const selectedHoliday = holidayMap[selectedDate];
  const selectedAttendance = attendanceMap[selectedDate];
  const selectedLeave = leaveMap[selectedDate];

  const todayStr = formatYMD(new Date());

  // Stats calculation
  const presentDaysCount = attendanceRecords.filter(a => a.status === 'present' || a.status === 'checked_in').length;
  const holidaysInMonthCount = holidays.filter(h => {
    if (!h.holiday_date) return false;
    const hd = new Date(h.holiday_date);
    return hd.getFullYear() === currentYear && hd.getMonth() === currentMonth;
  }).length;

  return (
    <div className="employee-page-container" style={{ padding: '20px', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', marginBottom: '20px' }}>
        <div>
          <h2 style={{ margin: '0 0 4px 0', fontSize: '22px', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <CalendarIcon size={24} color="#2563eb" />
            Company & Work Calendar
          </h2>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            View your shift schedule, office holidays, attendance history, and approved leaves.
          </p>
        </div>

        {/* Month Navigation Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#fff', padding: '4px', borderRadius: '10px', border: '1px solid #e2e8f0', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
          <button 
            type="button" 
            onClick={handlePrevMonth} 
            style={{ border: 'none', background: 'transparent', padding: '8px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            title="Previous Month"
          >
            <ChevronLeft size={18} color="#334155" />
          </button>
          
          <div style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a', minWidth: '160px', textAlign: 'center' }}>
            {MONTH_NAMES[currentMonth]} {currentYear}
          </div>

          <button 
            type="button" 
            onClick={handleNextMonth} 
            style={{ border: 'none', background: 'transparent', padding: '8px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            title="Next Month"
          >
            <ChevronRight size={18} color="#334155" />
          </button>

          <button 
            type="button" 
            onClick={handleToday}
            style={{ border: '1px solid #cbd5e1', background: '#f8fafc', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: '#334155', cursor: 'pointer', marginLeft: '4px' }}
          >
            Today
          </button>
        </div>
      </div>

      {/* Top Shift & Summary Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '20px' }}>
        {/* Assigned Shift Card */}
        <div style={{ background: '#ffffff', borderRadius: '12px', padding: '16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Assigned Shift</div>
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
              {shiftData?.name || shiftData?.shift_name || 'General Day Shift'}
            </div>
            <div style={{ fontSize: '12px', color: '#2563eb', fontWeight: 600 }}>
              {shiftData?.start_time ? String(shiftData.start_time).slice(0, 5) : '09:30'} — {shiftData?.end_time ? String(shiftData.end_time).slice(0, 5) : '18:30'}
            </div>
          </div>
        </div>

        {/* Present Days Card */}
        <div style={{ background: '#ffffff', borderRadius: '12px', padding: '16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', background: '#f0fdf4', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#16a34a' }}>
            <CheckCircle size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Attendance Logged</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              {presentDaysCount} Days
            </div>
            <div style={{ fontSize: '11px', color: '#16a34a' }}>Recorded in {MONTH_NAMES[currentMonth]}</div>
          </div>
        </div>

        {/* Holidays Card */}
        <div style={{ background: '#ffffff', borderRadius: '12px', padding: '16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', background: '#fffbeb', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706' }}>
            <Sun size={22} />
          </div>
          <div>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Holidays</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              {holidaysInMonthCount} Days
            </div>
            <div style={{ fontSize: '11px', color: '#d97706' }}>Official Gazetted / Company</div>
          </div>
        </div>

        {/* Filter Controls */}
        <div style={{ background: '#ffffff', borderRadius: '12px', padding: '14px 16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Filter size={12} /> Display Layers
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#334155' }}>
              <input 
                type="checkbox" 
                checked={filters.holidays} 
                onChange={(e) => setFilters({ ...filters, holidays: e.target.checked })} 
              />
              Holidays
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#334155' }}>
              <input 
                type="checkbox" 
                checked={filters.attendance} 
                onChange={(e) => setFilters({ ...filters, attendance: e.target.checked })} 
              />
              Attendance
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#334155' }}>
              <input 
                type="checkbox" 
                checked={filters.leaves} 
                onChange={(e) => setFilters({ ...filters, leaves: e.target.checked })} 
              />
              Leaves
            </label>
          </div>
        </div>
      </div>

      {/* Main Grid + Day Detail Sidebar */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: '20px' }}>
        
        {/* Calendar Grid Container */}
        <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
          {/* Day of Week Headers */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
            {DAYS_OF_WEEK.map((day, idx) => (
              <div 
                key={day} 
                style={{ 
                  padding: '12px 8px', 
                  textAlign: 'center', 
                  fontSize: '12px', 
                  fontWeight: 700, 
                  color: idx === 0 || idx === 6 ? '#ef4444' : '#475569' 
                }}
              >
                {day}
              </div>
            ))}
          </div>

          {/* Date Grid Cells */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '1px', background: '#e2e8f0' }}>
            {calendarDays.map((cell) => {
              const isToday = cell.dateStr === todayStr;
              const isSelected = cell.dateStr === selectedDate;
              const holiday = holidayMap[cell.dateStr];
              const attendance = attendanceMap[cell.dateStr];
              const leave = leaveMap[cell.dateStr];
              const dayOfWeek = new Date(cell.dateStr).getDay();
              const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

              return (
                <div
                  key={cell.dateStr}
                  onClick={() => setSelectedDate(cell.dateStr)}
                  style={{
                    background: isSelected 
                      ? '#eff6ff' 
                      : (cell.isCurrentMonth ? '#ffffff' : '#f8fafc'),
                    minHeight: '105px',
                    padding: '8px',
                    cursor: 'pointer',
                    position: 'relative',
                    transition: 'all 0.15s ease',
                    border: isSelected ? '2px solid #2563eb' : (isToday ? '2px solid #93c5fd' : 'none'),
                    boxSizing: 'border-box'
                  }}
                >
                  {/* Date number header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span style={{
                      fontSize: '13px',
                      fontWeight: isToday || isSelected ? 800 : (cell.isCurrentMonth ? 600 : 400),
                      color: isToday ? '#2563eb' : (cell.isCurrentMonth ? (isWeekend ? '#ef4444' : '#0f172a') : '#94a3b8'),
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: isToday ? '#dbeafe' : 'transparent'
                    }}>
                      {cell.dayNum}
                    </span>
                    {isToday && (
                      <span style={{ fontSize: '9px', fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Today</span>
                    )}
                  </div>

                  {/* Day Content Badges */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    {/* Holiday Badge */}
                    {filters.holidays && holiday && (
                      <div 
                        title={`${holiday.name} (${holiday.type || 'Holiday'})`}
                        style={{
                          fontSize: '10px',
                          fontWeight: 600,
                          backgroundColor: '#fef3c7',
                          color: '#92400e',
                          padding: '2px 5px',
                          borderRadius: '4px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          borderLeft: '3px solid #d97706'
                        }}
                      >
                        🌴 {holiday.name}
                      </div>
                    )}

                    {/* Leave Badge */}
                    {filters.leaves && leave && (
                      <div 
                        title={`${leave.leave_type || 'Leave'}: ${leave.status}`}
                        style={{
                          fontSize: '10px',
                          fontWeight: 600,
                          backgroundColor: leave.status === 'approved' ? '#f3e8ff' : '#fef3c7',
                          color: leave.status === 'approved' ? '#7e22ce' : '#b45309',
                          padding: '2px 5px',
                          borderRadius: '4px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          borderLeft: `3px solid ${leave.status === 'approved' ? '#9333ea' : '#d97706'}`
                        }}
                      >
                        🏖️ {leave.leave_type || 'Leave'} ({leave.status})
                      </div>
                    )}

                    {/* Attendance Badge */}
                    {filters.attendance && attendance && (
                      <div 
                        title={`Status: ${attendance.status} | Duration: ${attendance.work_duration_minutes || 0}m`}
                        style={{
                          fontSize: '10px',
                          fontWeight: 600,
                          backgroundColor: attendance.status === 'present' ? '#dcfce7' : (attendance.status === 'absent' ? '#fee2e2' : '#fef9c3'),
                          color: attendance.status === 'present' ? '#15803d' : (attendance.status === 'absent' ? '#b91c1c' : '#854d0e'),
                          padding: '2px 5px',
                          borderRadius: '4px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          borderLeft: `3px solid ${attendance.status === 'present' ? '#16a34a' : '#ef4444'}`
                        }}
                      >
                        ✓ {attendance.status.toUpperCase()} 
                        {attendance.work_duration_minutes > 0 ? ` (${Math.floor(attendance.work_duration_minutes / 60)}h)` : ''}
                      </div>
                    )}

                    {/* Shift Timing hint for normal working weekdays */}
                    {filters.shifts && !holiday && !leave && !isWeekend && cell.isCurrentMonth && (
                      <div style={{ fontSize: '9px', color: '#94a3b8' }}>
                        {shiftData?.start_time ? String(shiftData.start_time).slice(0, 5) : '09:30'} - {shiftData?.end_time ? String(shiftData.end_time).slice(0, 5) : '18:30'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Date Detail Drawer */}
        <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Day Overview
            </div>
            <h3 style={{ margin: '4px 0 0', fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              {formatDay(selectedDate)}
            </h3>
          </div>

          {/* Holiday Card if applicable */}
          {selectedHoliday ? (
            <div style={{ background: '#fffbeb', border: '1px solid #fef08a', borderRadius: '10px', padding: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#b45309', fontWeight: 700, fontSize: '14px', marginBottom: '4px' }}>
                <Sun size={16} /> Official Holiday
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#78350f' }}>{selectedHoliday.name}</div>
              <div style={{ fontSize: '12px', color: '#92400e', marginTop: '2px' }}>
                Type: {selectedHoliday.type ? selectedHoliday.type.replace(/_/g, ' ') : 'Public Holiday'}
              </div>
              {selectedHoliday.description && (
                <div style={{ fontSize: '12px', color: '#78350f', marginTop: '6px' }}>{selectedHoliday.description}</div>
              )}
            </div>
          ) : null}

          {/* Leave Card if applicable */}
          {selectedLeave ? (
            <div style={{ background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: '10px', padding: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#7e22ce', fontWeight: 700, fontSize: '14px', marginBottom: '4px' }}>
                <Coffee size={16} /> Leave Record
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#581c87' }}>{selectedLeave.leave_type || 'Leave'}</div>
              <div style={{ fontSize: '12px', color: '#6b21a8', marginTop: '2px' }}>
                Status: <strong style={{ textTransform: 'capitalize' }}>{selectedLeave.status}</strong>
              </div>
              {selectedLeave.reason && (
                <div style={{ fontSize: '12px', color: '#6b21a8', marginTop: '4px', fontStyle: 'italic' }}>
                  "{selectedLeave.reason}"
                </div>
              )}
            </div>
          ) : null}

          {/* Attendance Punch Session Details */}
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle size={15} color="#16a34a" /> Attendance Punches
              </span>
              {selectedAttendance ? (
                <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '4px', backgroundColor: selectedAttendance.status === 'present' ? '#dcfce7' : '#fee2e2', color: selectedAttendance.status === 'present' ? '#15803d' : '#b91c1c' }}>
                  {selectedAttendance.status.toUpperCase()}
                </span>
              ) : (
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>No Record</span>
              )}
            </div>

            {selectedAttendance ? (
              <div style={{ fontSize: '12px', color: '#475569', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>First Check-In:</span>
                  <strong>{selectedAttendance.check_in_time ? formatTime(selectedAttendance.check_in_time) : '--:--'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Last Check-Out:</span>
                  <strong>{selectedAttendance.check_out_time ? formatTime(selectedAttendance.check_out_time) : '--:--'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Total Worked:</span>
                  <strong style={{ color: '#2563eb' }}>
                    {selectedAttendance.work_duration_minutes > 0 ? `${Math.floor(selectedAttendance.work_duration_minutes / 60)}h ${selectedAttendance.work_duration_minutes % 60}m` : 'In Progress'}
                  </strong>
                </div>

                {/* Render Multiple Sessions if present */}
                {(() => {
                  let parsedSessions = [];
                  if (selectedAttendance.sessions) {
                    try {
                      parsedSessions = typeof selectedAttendance.sessions === 'string'
                        ? JSON.parse(selectedAttendance.sessions)
                        : selectedAttendance.sessions;
                    } catch (e) {}
                  }
                  if (!Array.isArray(parsedSessions) || parsedSessions.length === 0) return null;
                  return (
                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #cbd5e1' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                        Multiple Punch Sessions ({parsedSessions.length}):
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {parsedSessions.map((sess, idx) => (
                          <div key={idx} style={{ fontSize: '11px', background: '#ffffff', padding: '4px 6px', borderRadius: '4px', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between' }}>
                            <span>S#{idx + 1}: {sess.in ? formatTime(sess.in) : '--:--'} - {sess.out ? formatTime(sess.out) : 'Active'}</span>
                            <span style={{ fontWeight: 600 }}>{sess.duration_minutes ? `${Math.floor(sess.duration_minutes / 60)}h ${sess.duration_minutes % 60}m` : 'Running'}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: '#94a3b8', fontStyle: 'italic' }}>
                No attendance punch recorded on this day.
              </div>
            )}
          </div>

          {/* Shift Schedule Info */}
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={15} color="#2563eb" /> Scheduled Shift Timings
            </div>
            <div style={{ fontSize: '12px', color: '#475569', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Shift Name:</span>
                <strong>{shiftData?.name || shiftData?.shift_name || 'General Day Shift'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Working Hours:</span>
                <strong>
                  {shiftData?.start_time ? String(shiftData.start_time).slice(0, 5) : '09:30'} to {shiftData?.end_time ? String(shiftData.end_time).slice(0, 5) : '18:30'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Standard Break:</span>
                <strong>60 Mins (Lunch & Tea)</strong>
              </div>
            </div>
          </div>

        </div>

      </div>
    </div>
  );
}


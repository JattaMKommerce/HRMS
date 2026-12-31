import { formatDay, formatTime } from '../../utils/dateTime';
import React, { useState, useEffect } from 'react';
import { isPunchedIn, punchError, savePunch } from '../../services/punch';
import { 
  Calendar, 
  Clock, 
  CheckCircle, 
  LogIn,
  LogOut,
  AlertCircle,
  TrendingUp,
  Filter,
  RefreshCw,
  QrCode
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { employeePortalApi } from '../../services/employeePortalApi';
import QrAttendanceScannerModal from '../../components/attendance/QrAttendanceScannerModal';
import { usePunchProof } from '../../components/attendance/PunchProof';

const MyAttendance = () => {
  const { capturePunchProof, punchProofModal } = usePunchProof();
  const [activeTab, setActiveTab] = useState('today');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [showQrScanner, setShowQrScanner] = useState(false);
  
  const [todayData, setTodayData] = useState(null);
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState(null);

  const [filters, setFilters] = useState({
    month: new Date().getMonth() + 1,
    year: new Date().getFullYear()
  });

  const fetchAttendanceData = async () => {
    try {
      setLoading(true);
      setErrorMsg(null);

      const [historyRes, todayRes] = await Promise.all([
        employeePortalApi.getMyAttendance({ month: filters.month, year: filters.year }),
        employeePortalApi.getTodayAttendance()
      ]);

      if (historyRes.data?.success) {
        const rawRecords = historyRes.data.data?.records || [];
        const rawHolidays = historyRes.data.data?.holidays || [];
        
        // Merge holidays into records list for visible history display
        const recordsMap = new Map();
        rawRecords.forEach(r => {
          const dStr = typeof r.date === 'string' ? r.date.split('T')[0] : r.date;
          recordsMap.set(dStr, r);
        });

        rawHolidays.forEach(h => {
          const dStr = typeof h.holiday_date === 'string' ? h.holiday_date.split('T')[0] : h.holiday_date;
          if (!recordsMap.has(dStr)) {
            recordsMap.set(dStr, {
              id: `holiday-${h.id}`,
              date: dStr,
              status: 'holiday',
              notes: `${h.name} (${h.type ? h.type.replace('_', ' ') : 'Holiday'})`,
              check_in_time: null,
              check_out_time: null,
              work_duration_minutes: 0
            });
          }
        });

        const mergedRecords = Array.from(recordsMap.values()).sort((a, b) => new Date(b.date) - new Date(a.date));
        setRecords(mergedRecords);
        setSummary(historyRes.data.data?.summary || null);
      }

      if (todayRes.data?.success) {
        setTodayData(todayRes.data.data);
      }
    } catch (error) {
      console.error('Error fetching attendance:', error);
      setErrorMsg('Failed to load attendance records. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAttendanceData();
  }, [filters]);

  // An app left open overnight, or a punch on another device: show the current state on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      employeePortalApi.getTodayAttendance().then(res => { if (res.data?.success) setTodayData(res.data.data); }).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const handlePunch = async (type) => {
    if (actionLoading) return;
    try {
      setActionLoading(true);
      setErrorMsg(null);
      const proof = await capturePunchProof(type);
      const result = await savePunch(type, { source: 'web', ...proof });
      if (result?.data) setTodayData(result.data);
      await fetchAttendanceData();
      setSuccessMsg(result?.message || `Punched ${type}.`);
      setTimeout(() => setSuccessMsg(null), 6000);
    } catch (error) {
      if (error.cancelled) return;
      console.error(`Punch ${type} failed:`, error);
      await fetchAttendanceData();
      setErrorMsg(punchError(error));
    } finally {
      setActionLoading(false);
    }
  };
  const handleCheckIn = () => handlePunch('in');
  const handleCheckOut = () => handlePunch('out');

  const correctionLink = (
    <Link to="/app/employee/requests?new=correction" style={{ fontSize: '13px', fontWeight: 600, color: '#1f4fd8' }}>Something wrong? Ask for a correction</Link>
  );

  const calculateWorkingHours = (checkIn, checkOut) => {
    if (!checkIn || !checkOut) return 'N/A';
    const diff = new Date(checkOut) - new Date(checkIn);
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m`;
  };

  const formatShortTime = (dStr) => {
    if (!dStr) return '--:--';
    return formatTime(dStr, '--:--');
  };

  return (
    <div className="page-container" style={{ maxWidth: '1000px', margin: '0 auto', padding: '16px' }}>
      {punchProofModal}
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <div className="desktop-only">
          <h1 style={{ fontSize: '22px', fontWeight: '700', color: '#0f172a', margin: '0 0 4px 0' }}>
            My Attendance
          </h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            Track your daily clock-ins, history, and working hours
          </p>
        </div>
        <button
          onClick={fetchAttendanceData}
          style={{
            background: 'none',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '8px 14px',
            fontSize: '13px',
            fontWeight: 500,
            color: '#334155',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Notifications / Feedback */}
      {successMsg && (
        <div style={{ padding: '12px 16px', backgroundColor: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: '8px', marginBottom: '16px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle size={16} />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div style={{ padding: '12px 16px', backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '8px', marginBottom: '16px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabs */}
      <div style={{
        display: 'flex',
        gap: '4px',
        marginBottom: '20px',
        borderBottom: '1px solid #e2e8f0',
        overflowX: 'auto'
      }}>
        <TabButton 
          active={activeTab === 'today'} 
          onClick={() => setActiveTab('today')}
          icon={Clock}
        >
          Today
        </TabButton>
        <TabButton 
          active={activeTab === 'history'} 
          onClick={() => setActiveTab('history')}
          icon={Calendar}
        >
          History
        </TabButton>
        <TabButton 
          active={activeTab === 'summary'} 
          onClick={() => setActiveTab('summary')}
          icon={TrendingUp}
        >
          Monthly Summary
        </TabButton>
      </div>

      {activeTab !== 'summary' && <p style={{ margin: '0 0 14px' }}>{correctionLink}</p>}

      {/* Tab Content */}
      {activeTab === 'today' && (
        <TodayTab 
          data={todayData}
          actionLoading={actionLoading}
          onCheckIn={handleCheckIn}
          onCheckOut={handleCheckOut}
          onOpenQrScanner={() => setShowQrScanner(true)}
          calculateWorkingHours={calculateWorkingHours}
          formatShortTime={formatShortTime}
        />
      )}

      {activeTab === 'history' && (
        <HistoryTab 
          records={records}
          filters={filters}
          setFilters={setFilters}
          loading={loading}
          formatShortTime={formatShortTime}
        />
      )}

      {activeTab === 'summary' && (
        <SummaryTab 
          summary={summary}
          filters={filters}
          setFilters={setFilters}
        />
      )}

      {/* Office QR Camera Scanner Modal */}
      <QrAttendanceScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        isCheckedIn={isPunchedIn(todayData)}
        onSuccess={async () => {
          await fetchAttendanceData();
          setSuccessMsg('Attendance successfully recorded via Office QR!');
        }}
      />
    </div>
  );
};

// Tab 1: Today
const TodayTab = ({ data, actionLoading, onCheckIn, onCheckOut, onOpenQrScanner, calculateWorkingHours, formatShortTime }) => {
  let sessions = [];
  if (data?.sessions) {
    try {
      sessions = typeof data.sessions === 'string' ? JSON.parse(data.sessions) : data.sessions;
    } catch (e) {}
  }
  const lastSession = sessions.length > 0 ? sessions[sessions.length - 1] : null;
  const isActivelyClockedIn = isPunchedIn(data);
  const hasCheckedOutAtLeastOnce = Boolean(data?.check_out_time || (lastSession && lastSession.out));

  return (
    <div>
      <div style={{
        backgroundColor: '#ffffff',
        borderRadius: '16px',
        padding: '24px',
        border: '1px solid #e2e8f0',
        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
        marginBottom: '20px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
          <div>
            <h3 style={{ margin: '0 0 4px 0', fontSize: '18px', fontWeight: '700', color: '#0f172a' }}>
              {formatDay(new Date())}
            </h3>
            <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
              {isActivelyClockedIn 
                ? `You are actively clocked in (Session #${sessions.length || 1})` 
                : hasCheckedOutAtLeastOnce 
                  ? `Completed ${sessions.length || 1} punch session(s) today — you can clock in again anytime.` 
                  : 'You have not checked in yet today'}
            </p>
          </div>
          
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button 
              type="button"
              onClick={onOpenQrScanner}
              disabled={actionLoading}
              style={{
                padding: '11px 18px',
                backgroundColor: '#eff6ff',
                color: '#2563eb',
                border: '1px solid #93c5fd',
                borderRadius: '8px',
                fontWeight: 600,
                fontSize: '14px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 1px 3px rgba(37,99,235,0.1)'
              }}
            >
              <QrCode size={18} />
              <span>Scan Office QR</span>
            </button>

            {!isActivelyClockedIn && (
              <button 
                onClick={onCheckIn}
                disabled={actionLoading}
                style={{
                  padding: '11px 20px',
                  backgroundColor: '#2563eb',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 2px 4px rgba(37,99,235,0.2)'
                }}
              >
                <LogIn size={18} />
                {actionLoading 
                  ? 'Recording...' 
                  : (hasCheckedOutAtLeastOnce ? `Clock In Again (Session #${sessions.length + 1})` : 'Clock In Now')}
              </button>
            )}
            
            {isActivelyClockedIn && (
              <button 
                onClick={onCheckOut}
                disabled={actionLoading}
                style={{
                  padding: '11px 20px',
                  backgroundColor: '#ef4444',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  fontWeight: 600,
                  fontSize: '14px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 2px 4px rgba(239,68,68,0.2)'
                }}
              >
                <LogOut size={18} />
                {actionLoading ? 'Recording...' : `Clock Out (Session #${sessions.length || 1})`}
              </button>
            )}
          </div>
        </div>

        {/* Time Cards */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '14px',
          marginBottom: sessions.length > 0 ? '20px' : '0'
        }}>
          <TimeCard 
            icon={LogIn}
            label="First Check In"
            time={formatShortTime(data?.check_in_time)}
            color="#2563eb"
          />
          <TimeCard 
            icon={LogOut}
            label="Latest Check Out"
            time={formatShortTime(data?.check_out_time)}
            color="#0891b2"
          />
          <TimeCard 
            icon={Clock}
            label="Cumulative Duration"
            time={data?.work_duration_minutes ? `${Math.floor(data.work_duration_minutes / 60)}h ${data.work_duration_minutes % 60}m` : calculateWorkingHours(data?.check_in_time, data?.check_out_time)}
            color="#7c3aed"
          />
        </div>

        {/* Multiple Punch Sessions Table / Log */}
        {sessions.length > 0 && (
          <div style={{
            marginTop: '16px',
            padding: '16px',
            backgroundColor: '#f8fafc',
            borderRadius: '12px',
            border: '1px solid #e2e8f0'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Clock size={15} color="#2563eb" />
                Today's Punch Sessions ({sessions.length})
              </div>
              <span style={{ fontSize: '11px', color: '#64748b' }}>
                Total Worked: <strong style={{ color: '#16a34a' }}>{data?.work_duration_minutes ? `${Math.floor(data.work_duration_minutes / 60)}h ${data.work_duration_minutes % 60}m` : '--'}</strong>
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {sessions.map((sess, idx) => (
                <div 
                  key={idx} 
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    backgroundColor: '#ffffff',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12.5px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 700, color: '#2563eb', background: '#eff6ff', padding: '2px 8px', borderRadius: '4px', fontSize: '11px' }}>
                      Session #{idx + 1}
                    </span>
                    <span style={{ color: '#334155' }}>
                      In: <strong>{sess.in ? formatTime(sess.in) : '--:--'}</strong>
                    </span>
                    <span style={{ color: '#94a3b8' }}>•</span>
                    <span style={{ color: '#334155' }}>
                      Out: <strong>{sess.out ? formatTime(sess.out) : 'Actively Running'}</strong>
                    </span>
                  </div>
                  <div>
                    <span style={{ 
                      fontWeight: 600, 
                      color: sess.out ? '#15803d' : '#2563eb',
                      background: sess.out ? '#f0fdf4' : '#eff6ff',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontSize: '11.5px'
                    }}>
                      {sess.duration_minutes ? `${Math.floor(sess.duration_minutes / 60)}h ${sess.duration_minutes % 60}m` : 'Active'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Tab 2: History
const HistoryTab = ({ records, filters, setFilters, loading, formatShortTime }) => {
  return (
    <div>
      {/* Month Filter */}
      <div style={{
        backgroundColor: '#ffffff',
        padding: '14px 16px',
        borderRadius: '12px',
        border: '1px solid #e2e8f0',
        marginBottom: '16px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        flexWrap: 'wrap'
      }}>
        <Filter size={18} color="#64748b" />
        <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>Filter Period:</span>
        <select 
          value={filters.month}
          onChange={(e) => setFilters({ ...filters, month: parseInt(e.target.value) })}
          style={{
            padding: '7px 12px',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            fontSize: '13px',
            backgroundColor: '#f8fafc',
            color: '#1e293b'
          }}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {new Date(2000, i).toLocaleString('default', { month: 'long' })}
            </option>
          ))}
        </select>
        <select 
          value={filters.year}
          onChange={(e) => setFilters({ ...filters, year: parseInt(e.target.value) })}
          style={{
            padding: '7px 12px',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            fontSize: '13px',
            backgroundColor: '#f8fafc',
            color: '#1e293b'
          }}
        >
          {[2024, 2025, 2026, 2027].map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
          Loading records...
        </div>
      ) : records.length === 0 ? (
        <div style={{
          textAlign: 'center',
          padding: '40px 20px',
          backgroundColor: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0'
        }}>
          <Calendar size={40} color="#94a3b8" style={{ marginBottom: '10px' }} />
          <h3 style={{ margin: '0 0 6px 0', fontSize: '16px', color: '#1e293b' }}>No Attendance Records</h3>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            No recorded attendance found for the selected period.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile Card View (shown on smaller screens) */}
          <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {records.map((r) => (
              <div
                key={r.id || r.date}
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '12px',
                  padding: '14px',
                  border: '1px solid #e2e8f0'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>
                    {formatDay(r.date)}
                  </span>
                  <StatusBadge status={r.status} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', fontSize: '12px', color: '#64748b', marginTop: '6px' }}>
                  <div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>Check In</div>
                    <div style={{ fontWeight: 500, color: '#1e293b' }}>{formatShortTime(r.check_in_time)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>Check Out</div>
                    <div style={{ fontWeight: 500, color: '#1e293b' }}>{formatShortTime(r.check_out_time)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '11px', color: '#94a3b8' }}>Hours</div>
                    <div style={{ fontWeight: 600, color: '#2563eb' }}>
                      {r.work_duration_minutes ? `${(r.work_duration_minutes / 60).toFixed(1)}h` : '-'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table View (hidden on mobile) */}
          <div className="desktop-only" style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            overflow: 'hidden'
          }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '12px 16px', fontWeight: 600 }}>Date</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600 }}>Status</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600 }}>Check In</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600 }}>Check Out</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600 }}>Working Hours</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600 }}>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id || r.date} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px 16px', fontWeight: 600, color: '#0f172a' }}>
                      {formatDay(r.date)}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <StatusBadge status={r.status} />
                    </td>
                    <td style={{ padding: '12px 16px', color: '#475569' }}>
                      {formatShortTime(r.check_in_time)}
                    </td>
                    <td style={{ padding: '12px 16px', color: '#475569' }}>
                      {formatShortTime(r.check_out_time)}
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 600, color: '#2563eb' }}>
                      {r.work_duration_minutes ? `${(r.work_duration_minutes / 60).toFixed(1)} hrs` : '-'}
                      {(r.total_punches > 1 || (r.sessions && (typeof r.sessions === 'string' ? r.sessions.includes('},{') : r.sessions.length > 1))) && (
                        <div style={{ fontSize: '11px', color: '#16a34a', fontWeight: 500 }}>
                          Multi-session ({r.total_punches || 2})
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '12px 16px', color: '#94a3b8' }}>
                      {r.late_minutes > 0 ? `Late by ${r.late_minutes}m` : (r.notes || '-')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

// Tab 3: Summary
const SummaryTab = ({ summary, filters, setFilters }) => {
  if (!summary) {
    return (
      <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
        No summary data available for this month.
      </div>
    );
  }

  return (
    <div>
      {/* Month Filter */}
      <div style={{
        backgroundColor: '#ffffff',
        padding: '14px 16px',
        borderRadius: '12px',
        border: '1px solid #e2e8f0',
        marginBottom: '16px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        flexWrap: 'wrap'
      }}>
        <Filter size={18} color="#64748b" />
        <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>Filter Period:</span>
        <select 
          value={filters.month}
          onChange={(e) => setFilters({ ...filters, month: parseInt(e.target.value) })}
          style={{
            padding: '7px 12px',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            fontSize: '13px',
            backgroundColor: '#f8fafc',
            color: '#1e293b'
          }}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {new Date(2000, i).toLocaleString('default', { month: 'long' })}
            </option>
          ))}
        </select>
        <select 
          value={filters.year}
          onChange={(e) => setFilters({ ...filters, year: parseInt(e.target.value) })}
          style={{
            padding: '7px 12px',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            fontSize: '13px',
            backgroundColor: '#f8fafc',
            color: '#1e293b'
          }}
        >
          {[2024, 2025, 2026, 2027].map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '16px',
        marginBottom: '20px'
      }}>
        <StatCard label="Present Days" value={summary.present} color="#16a34a" />
        <StatCard label="Absent Days" value={summary.absent} color="#dc2626" />
        <StatCard label="Half Days" value={summary.halfDay} color="#d97706" />
        <StatCard label="Late Arrivals" value={summary.late} color="#ea580c" />
        <StatCard label="Public Holidays" value={summary.holidays || 0} color="#0d9488" />
        <StatCard label="Total Working Hours" value={`${summary.workingHours} hrs`} color="#2563eb" />
        <StatCard label="Daily Average" value={`${summary.averageHours} hrs`} color="#7c3aed" />
      </div>
    </div>
  );
};

// Sub-components
const TabButton = ({ active, onClick, icon: Icon, children }) => (
  <button
    onClick={onClick}
    style={{
      padding: '10px 16px',
      border: 'none',
      background: 'none',
      cursor: 'pointer',
      borderBottom: active ? '2px solid #2563eb' : '2px solid transparent',
      color: active ? '#2563eb' : '#64748b',
      fontWeight: active ? 600 : 500,
      fontSize: '14px',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      transition: 'all 0.15s'
    }}
  >
    <Icon size={16} />
    {children}
  </button>
);

const TimeCard = ({ icon: Icon, label, time, color }) => (
  <div style={{
    padding: '16px',
    backgroundColor: '#f8fafc',
    borderRadius: '10px',
    border: '1px solid #e2e8f0'
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
      <Icon size={16} color={color} />
      <span style={{ fontSize: '13px', color: '#64748b' }}>{label}</span>
    </div>
    <div style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a' }}>{time}</div>
  </div>
);

const StatCard = ({ label, value, color }) => (
  <div style={{
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    padding: '16px',
    border: '1px solid #e2e8f0',
    borderLeft: `4px solid ${color}`
  }}>
    <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>{label}</div>
    <div style={{ fontSize: '22px', fontWeight: 700, color: '#0f172a' }}>{value}</div>
  </div>
);

const StatusBadge = ({ status }) => {
  const s = (status || '').toLowerCase();
  const config = {
    present: { bg: '#dcfce7', color: '#16a34a', label: 'Present' },
    checked_in: { bg: '#dcfce7', color: '#16a34a', label: 'Checked In' },
    wfh: { bg: '#e0e7ff', color: '#4f46e5', label: 'WFH' },
    half_day: { bg: '#fef3c7', color: '#d97706', label: 'Half Day' },
    absent: { bg: '#fee2e2', color: '#dc2626', label: 'Absent' },
    leave: { bg: '#f1f5f9', color: '#64748b', label: 'On Leave' },
    holiday: { bg: '#ccfbf1', color: '#0f766e', label: 'Holiday' }
  };

  const style = config[s] || { bg: '#f1f5f9', color: '#64748b', label: s || 'Unknown' };

  return (
    <span style={{
      padding: '3px 8px',
      borderRadius: '6px',
      fontSize: '11px',
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: '0.03em',
      backgroundColor: style.bg,
      color: style.color
    }}>
      {style.label}
    </span>
  );
};

export default MyAttendance;

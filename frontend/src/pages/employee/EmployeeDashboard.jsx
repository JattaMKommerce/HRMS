import React, { useContext, useState, useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { Calendar, Clock, FileText, Folder, Users, CheckCircle, AlertCircle, LogIn, LogOut, User, QrCode, Activity, TrendingUp, CalendarPlus } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { EmployeeContext } from '../../context/EmployeeContext';
import { getActivityLogs } from '../../services/activityLogApi';
import QrAttendanceScannerModal from '../../components/attendance/QrAttendanceScannerModal';
import AiBriefingPanel from '../../components/ai/AiBriefingPanel';
import { usePunchProof } from '../../components/attendance/PunchProof';

export default function EmployeeDashboard() {
  const { user } = useContext(AuthContext);
  const { capturePunchProof, punchProofModal } = usePunchProof();
  const { 
    todayAttendance, 
    shift, 
    checkIn, 
    checkOut, 
    loading, 
    refreshAttendance 
  } = useContext(EmployeeContext);

  const [currentTime, setCurrentTime] = useState(new Date());
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [recentActivities, setRecentActivities] = useState([]);

  // Fetch recent activity logs
  useEffect(() => {
    getActivityLogs()
      .then(res => {
        const logs = res?.data || (Array.isArray(res) ? res : []);
        setRecentActivities(Array.isArray(logs) ? logs : []);
      })
      .catch(() => setRecentActivities([]));
  }, []);

  // Live timer tick
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const formatTime = (date) => {
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const formatShortTime = (dStr) => {
    if (!dStr) return '--:--';
    const d = new Date(dStr);
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  const sessions = Array.isArray(todayAttendance?.sessions) 
    ? todayAttendance.sessions 
    : (typeof todayAttendance?.sessions === 'string' 
        ? (() => { try { return JSON.parse(todayAttendance.sessions); } catch (e) { return []; } })()
        : []);

  const hasOpenSession = sessions.length > 0 && !sessions[sessions.length - 1].out;
  const isCheckedIn = (todayAttendance?.status === 'checked_in') || hasOpenSession || (Boolean(todayAttendance?.check_in_time) && !todayAttendance?.check_out_time);
  const isCheckedOut = !isCheckedIn && (sessions.length > 0 || Boolean(todayAttendance?.check_out_time));

  // Elapsed time calculation across all sessions
  const getElapsedDuration = () => {
    let completedMinutes = sessions.reduce((acc, s) => s.out ? acc + (s.duration_minutes || 0) : acc, 0);
    const activeSession = sessions.find(s => !s.out);
    let activeSecs = 0;
    if (activeSession) {
      const start = new Date(activeSession.in);
      activeSecs = Math.max(0, Math.floor((currentTime - start) / 1000));
    } else if (todayAttendance?.check_in_time && !todayAttendance?.check_out_time) {
      const start = new Date(todayAttendance.check_in_time);
      activeSecs = Math.max(0, Math.floor((currentTime - start) / 1000));
    }
    const totalSecs = (completedMinutes * 60) + activeSecs;
    const diffHrs = Math.floor(totalSecs / 3600);
    const diffMins = Math.floor((totalSecs % 3600) / 60);
    const diffSecs = totalSecs % 60;
    return `${diffHrs.toString().padStart(2, '0')}h ${diffMins.toString().padStart(2, '0')}m ${diffSecs.toString().padStart(2, '0')}s`;
  };

  const shiftTimeString = shift?.start_time && shift?.end_time 
    ? `${shift.start_time.slice(0, 5)} - ${shift.end_time.slice(0, 5)}`
    : '09:00 - 18:00';

  const handleAttendanceAction = async () => {
    if (actionLoading) return;
    setActionLoading(true);
    setFeedback(null);

    try {
      const proof = await capturePunchProof(isCheckedIn ? 'out' : 'in');
      const result = isCheckedIn ? await checkOut('mobile', proof) : await checkIn('mobile', proof);
      setFeedback({ type: 'success', message: result?.message || (isCheckedIn ? 'Punched out.' : 'Punched in.') });
      await refreshAttendance();
    } catch (err) {
      if (err.cancelled) return;
      setFeedback({ 
        type: 'error', 
        message: err.response?.data?.message || 'Attendance action failed. Please try again.' 
      });
    } finally {
      setActionLoading(false);
      setTimeout(() => setFeedback(null), 5000);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center', color: '#64748b' }}>
        <div className="spinner" style={{ width: 32, height: 32, margin: '0 auto 12px' }} />
        <span>Loading employee portal...</span>
      </div>
    );
  }

  return (
    <div style={{ padding: '0 0 24px 0' }}>
      {punchProofModal}
      
      {/* Clean Date Header (No duplicate greeting overwriting) */}
      <div style={{ padding: '12px 20px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontSize: '13px', fontWeight: '600', color: '#64748b' }}>
          {currentTime.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
        </div>
      </div>

      {/* Feedback Toast */}
      {feedback && (
        <div style={{
          margin: '0 20px 14px',
          padding: '12px 14px',
          borderRadius: '8px',
          fontSize: '13px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: feedback.type === 'success' ? '#f0fdf4' : '#fef2f2',
          color: feedback.type === 'success' ? '#16a34a' : '#dc2626',
          border: `1px solid ${feedback.type === 'success' ? '#bbf7d0' : '#fecaca'}`
        }}>
          {feedback.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Hero Attendance Card (Workable Clock In / Clock Out with Condensed Shift Timing) */}
      <div style={{ padding: '0 20px', marginBottom: '24px' }}>
        <div style={{
          backgroundColor: isCheckedIn ? '#0f172a' : '#ffffff',
          color: isCheckedIn ? '#ffffff' : '#0f172a',
          borderRadius: '16px',
          padding: '20px',
          border: '1px solid',
          borderColor: isCheckedIn ? '#1e293b' : '#e2e8f0',
          boxShadow: isCheckedIn ? '0 10px 25px -5px rgba(15, 23, 42, 0.3)' : '0 4px 6px -1px rgba(0,0,0,0.05)',
          transition: 'all 0.3s ease'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <span style={{
                display: 'inline-block',
                fontSize: '11px',
                fontWeight: '700',
                textTransform: 'uppercase',
                padding: '3px 8px',
                borderRadius: '6px',
                letterSpacing: '0.05em',
                backgroundColor: isCheckedIn ? 'rgba(34, 197, 94, 0.2)' : isCheckedOut ? '#e0e7ff' : '#f1f5f9',
                color: isCheckedIn ? '#4ade80' : isCheckedOut ? '#4338ca' : '#64748b'
              }}>
                {isCheckedIn ? '● Active Shift' : isCheckedOut ? '✓ Shift Complete' : '○ Not Checked In'}
              </span>
            </div>
            <div style={{ fontSize: '13px', fontFamily: 'monospace', color: isCheckedIn ? '#94a3b8' : '#64748b' }}>
              {formatTime(currentTime)}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <div>
              <div style={{ fontSize: '13px', color: isCheckedIn ? '#94a3b8' : '#64748b', marginBottom: '4px' }}>
                {isCheckedIn 
                  ? 'Time Elapsed Today' 
                  : isCheckedOut 
                    ? 'Total Working Hours' 
                    : `Shift: ${shift?.name || 'General'}`}
              </div>
              <div style={{ fontSize: '22px', fontWeight: '700', letterSpacing: '-0.02em', color: isCheckedIn ? '#f8fafc' : '#0f172a' }}>
                {isCheckedIn 
                  ? getElapsedDuration() 
                  : isCheckedOut 
                    ? (todayAttendance?.work_duration_minutes ? `${(todayAttendance.work_duration_minutes / 60).toFixed(1)} hrs` : 'Completed') 
                    : shiftTimeString}
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              {todayAttendance?.check_in_time ? (
                <div style={{ fontSize: '12px', color: isCheckedIn ? '#94a3b8' : '#64748b' }}>
                  Check-in: <strong style={{ color: isCheckedIn ? '#f1f5f9' : '#1e293b' }}>{formatShortTime(todayAttendance.check_in_time)}</strong>
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  Target: <strong>9h</strong>
                </div>
              )}
              {todayAttendance?.check_out_time && (
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Check-out: <strong style={{ color: '#1e293b' }}>{formatShortTime(todayAttendance.check_out_time)}</strong>
                </div>
              )}
            </div>
          </div>

          {/* Action Button - Supports Multiple Punch-Ins */}
          <button
            onClick={handleAttendanceAction}
            disabled={actionLoading}
            style={{
              width: '100%',
              padding: '13px',
              borderRadius: '10px',
              border: 'none',
              fontWeight: '600',
              fontSize: '15px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              backgroundColor: isCheckedIn ? '#ef4444' : isCheckedOut ? '#0d9488' : '#2563eb',
              color: '#ffffff',
              boxShadow: isCheckedIn ? '0 4px 12px rgba(239, 68, 68, 0.3)' : '0 4px 12px rgba(37, 99, 235, 0.3)',
              transition: 'all 0.2s'
            }}
          >
            {actionLoading ? (
              <span>Recording...</span>
            ) : isCheckedIn ? (
              <>
                <LogOut size={18} />
                <span>Clock Out (Session #{sessions.length || 1})</span>
              </>
            ) : isCheckedOut ? (
              <>
                <LogIn size={18} />
                <span>Clock In Again (Session #{sessions.length + 1})</span>
              </>
            ) : (
              <>
                <LogIn size={18} />
                <span>Clock In Now</span>
              </>
            )}
          </button>

          {/* Multiple Punch Sessions List */}
          {sessions.length > 0 && (
            <div style={{
              marginTop: '14px',
              paddingTop: '12px',
              borderTop: isCheckedIn ? '1px solid rgba(255,255,255,0.1)' : '1px solid #e2e8f0'
            }}>
              <div style={{
                fontSize: '11px',
                fontWeight: '700',
                textTransform: 'uppercase',
                color: isCheckedIn ? '#94a3b8' : '#64748b',
                marginBottom: '6px',
                letterSpacing: '0.05em'
              }}>
                Today's Punch Sessions ({sessions.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {sessions.map((sess, idx) => (
                  <div key={idx} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                    padding: '4px 8px',
                    borderRadius: '6px',
                    backgroundColor: isCheckedIn ? 'rgba(255,255,255,0.05)' : '#f8fafc',
                    color: isCheckedIn ? '#e2e8f0' : '#334155'
                  }}>
                    <span>Session #{idx + 1}: {formatShortTime(sess.in)} → {sess.out ? formatShortTime(sess.out) : 'In Progress'}</span>
                    <span style={{ fontWeight: '600', color: sess.out ? (isCheckedIn ? '#38bdf8' : '#0284c7') : '#22c55e' }}>
                      {sess.duration_minutes !== undefined && sess.out
                        ? `${Math.floor(sess.duration_minutes / 60)}h ${sess.duration_minutes % 60}m`
                        : 'Active Now'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Contactless Office QR Scanner Action */}
          {!isCheckedOut && (
            <button
              type="button"
              onClick={() => setShowQrScanner(true)}
              disabled={actionLoading}
              style={{
                width: '100%',
                marginTop: '10px',
                padding: '11px',
                borderRadius: '10px',
                border: isCheckedIn ? '1px solid #475569' : '1px solid #93c5fd',
                fontWeight: '600',
                fontSize: '13.5px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                backgroundColor: isCheckedIn ? '#1e293b' : '#eff6ff',
                color: isCheckedIn ? '#f8fafc' : '#2563eb',
                transition: 'all 0.2s',
                boxShadow: '0 2px 6px rgba(0,0,0,0.04)'
              }}
            >
              <QrCode size={17} color={isCheckedIn ? '#60a5fa' : '#2563eb'} />
              <span>{isCheckedIn ? 'Scan Office QR to Clock Out' : 'Scan Office QR to Clock In'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Services (things not already in the bottom bar) */}
      <div style={{ padding: '0 20px', marginBottom: '24px' }}>
        <h3 style={{ fontSize: '15px', fontWeight: '600', color: '#1e293b', margin: '0 0 12px 0' }}>
          Quick Services
        </h3>
        <div className="grid-container">
          <NavLink to="/app/employee/leave/apply" className="grid-item">
            <div className="grid-icon-wrapper" style={{ backgroundColor: '#dcfce7', color: '#16a34a' }}>
              <CalendarPlus size={22} />
            </div>
            <span className="grid-item-text">Apply Leave</span>
          </NavLink>

          <NavLink to="/app/employee/payslips" className="grid-item">
            <div className="grid-icon-wrapper" style={{ backgroundColor: '#f3e8ff', color: '#9333ea' }}>
              <FileText size={22} />
            </div>
            <span className="grid-item-text">Payslips</span>
          </NavLink>

          <NavLink to="/app/employee/leave" className="grid-item">
            <div className="grid-icon-wrapper" style={{ backgroundColor: '#e0e7ff', color: '#4f46e5' }}>
              <Calendar size={22} />
            </div>
            <span className="grid-item-text">My Leave</span>
          </NavLink>

          <NavLink to="/app/employee/documents" className="grid-item">
            <div className="grid-icon-wrapper" style={{ backgroundColor: '#fef3c7', color: '#d97706' }}>
              <Folder size={22} />
            </div>
            <span className="grid-item-text">Documents</span>
          </NavLink>

          <NavLink to="/app/employee/directory" className="grid-item">
            <div className="grid-icon-wrapper" style={{ backgroundColor: '#fee2e2', color: '#dc2626' }}>
              <Users size={22} />
            </div>
            <span className="grid-item-text">Directory</span>
          </NavLink>

          <NavLink to="/app/employee/performance" className="grid-item">
            <div className="grid-icon-wrapper" style={{ backgroundColor: '#ffedd5', color: '#ea580c' }}>
              <TrendingUp size={22} />
            </div>
            <span className="grid-item-text">Performance</span>
          </NavLink>

        </div>
      </div>

      {/* Stella AI: what needs doing today */}
      <div style={{ padding: '0 20px' }}>
        <AiBriefingPanel compact />
      </div>

      {/* Recent Activity Feed */}
      <div style={{ padding: '0 20px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: '600', color: '#1e293b', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Activity size={17} color="#2563eb" />
            <span>Recent Activity</span>
          </h3>
          <span style={{ fontSize: '12px', color: '#64748b' }}>Live Feed</span>
        </div>

        <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '8px 16px' }}>
          {recentActivities.length > 0 ? (
            recentActivities.slice(0, 5).map((act, idx) => {
              const actTime = act.created_at ? new Date(act.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Recently';
              return (
                <div 
                  key={act.id || idx} 
                  style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'space-between',
                    padding: '12px 0',
                    borderBottom: idx === Math.min(4, recentActivities.length - 1) ? 'none' : '1px solid #f1f5f9'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ 
                      width: '32px', height: '32px', borderRadius: '8px', 
                      backgroundColor: '#eff6ff', color: '#2563eb', 
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' 
                    }}>
                      ⚡
                    </div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                        {act.action?.replace(/_/g, ' ')}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                        {act.actor_name || 'System'} • {actTime}
                      </div>
                    </div>
                  </div>
                  <span style={{ 
                    padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600,
                    backgroundColor: '#dcfce7', color: '#16a34a'
                  }}>
                    Logged
                  </span>
                </div>
              );
            })
          ) : (
            <div style={{ padding: '24px 0', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
              No recent activity recorded yet.
            </div>
          )}
        </div>
      </div>

      {/* Office QR Camera Scanner Modal */}
      <QrAttendanceScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        isCheckedIn={isCheckedIn}
        onSuccess={async () => {
          await refreshAttendance();
          setFeedback({
            type: 'success',
            message: isCheckedIn ? 'Clocked out successfully via Office QR!' : 'Clocked in successfully via Office QR!'
          });
        }}
      />

      {/* Quick CSS */}
      <style>{`
        .spinner {
          border: 3px solid #e2e8f0;
          border-top-color: #2563eb;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }
        @keyframes spin { 100% { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

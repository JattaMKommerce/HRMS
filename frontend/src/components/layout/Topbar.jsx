import React, { useContext, useState, useEffect, useMemo, useRef } from 'react';
import { 
  Menu, Bell, Search, LogOut, User, Sparkles, 
  Calendar, Clock, IndianRupee, UserPlus, CheckCircle2, 
  X, ChevronRight, AlertCircle, ShieldAlert, ArrowLeft,
  Moon, Sun, Volume2, VolumeX
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import AiCommandModal from '../ai/AiCommandModal';
import PresenceBar from '../presence/PresenceBar';
import { leaveApi } from '../../services/leaveApi';
import { attendanceApi } from '../../services/attendanceApi';
import api from '../../services/api';
import { playNotificationSound, isSoundEnabled, toggleSoundEnabled, testChime } from '../../utils/soundUtils';
import { showDeviceNotification, primeDeviceNotifications } from '../../utils/deviceNotify';

const Topbar = ({ toggleMobileSidebar }) => {
  const { user, logout } = useContext(AuthContext);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAllNotifications, setShowAllNotifications] = useState(false);
  const [rawNotifications, setRawNotifications] = useState([]);
  const [soundActive, setSoundActive] = useState(isSoundEnabled);
  const [newToast, setNewToast] = useState(null);
  const knownNotifIdsRef = useRef(null);
  const [dismissedIds, setDismissedIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('jmk_dismissed_notifs') || '[]');
    } catch {
      return [];
    }
  });
  const notifRef = useRef(null);
  const navigate = useNavigate();

  // Dark / Light Theme state with local persistence
  const [isDark, setIsDark] = useState(() => {
    try {
      return localStorage.getItem('jmk_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (isDark) {
        document.documentElement.setAttribute('data-theme', 'dark');
        localStorage.setItem('jmk_theme', 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem('jmk_theme', 'light');
      }
    } catch (e) {
      console.warn('Failed to update theme storage', e);
    }
  }, [isDark]);

  const toggleTheme = () => {
    setIsDark(prev => !prev);
  };

  // Helper to format live India Time and Date (IST, UTC+5:30)
  const getIndiaDateTime = () => {
    const now = new Date();
    const dOpts = { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' };
    const rawDate = now.toLocaleDateString('en-GB', dOpts).replace(/Sept/g, 'Sep');
    const rawTime = now.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
    return { dateFormatted: rawDate, timeFormatted: rawTime };
  };

  const [indiaDateTime, setIndiaDateTime] = useState(getIndiaDateTime);

  // Auto-update India Time & Date every second
  useEffect(() => {
    const timer = setInterval(() => {
      setIndiaDateTime(getIndiaDateTime());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Reset expansion when closing notifications
  useEffect(() => {
    if (!showNotifications) {
      setShowAllNotifications(false);
    }
  }, [showNotifications]);

  // Keyboard shortcut ⌘K for Stella AI
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowAiModal(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close notifications on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
    };
    if (showNotifications) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showNotifications]);

  // Fetch actionable notifications from backend (Leaves, Late punches, In-App DB notifications)
  useEffect(() => {
    let isMounted = true;
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const loadActionItems = async () => {
      try {
        const [leavesRes, attRes, notifsRes] = await Promise.allSettled([
          leaveApi.getRequests({ status: 'pending' }),
          attendanceApi.getRecords({ date: todayStr }),
          api.get('/notifications')
        ]);

        const items = [];
        const seenKeys = new Set();

        // 1. Dedicated In-App Notifications from DB (Late check-ins, Leave requests, System alerts)
        if (notifsRes.status === 'fulfilled') {
          const dbNotifs = notifsRes.value?.data?.data || notifsRes.value?.data || [];
          if (Array.isArray(dbNotifs)) {
            dbNotifs.filter(n => !n.is_read).forEach(n => {
              const notifId = `db-${n.id}`;
              seenKeys.add(notifId);
              // A leave-request alert already links to its request; don't list that request twice.
              const leaveMatch = /requestId=(\d+)/.exec(n.action_url || '');
              if (leaveMatch) seenKeys.add(`leave-${leaveMatch[1]}`);
              items.push({
                id: notifId,
                app: n.type === 'attendance_late' ? 'JMK Attendance' : n.type === 'leave_request' ? 'JMK Leave' : 'JMK HQ',
                icon: n.type === 'attendance_late' ? Clock : n.type === 'leave_request' ? Calendar : Bell,
                iconBg: n.type === 'attendance_late' ? '#ea580c' : n.type === 'leave_request' ? '#d97706' : '#2563eb',
                title: n.title,
                desc: n.message,
                time: n.created_at ? new Date(n.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : 'Recent',
                actionLabel: 'View',
                actionPath: n.action_url || '/app/dashboard'
              });
            });
          }
        }

        // 2. Specific Pending Leave Requests with Direct Deep Linking
        if (leavesRes.status === 'fulfilled') {
          const reqs = leavesRes.value?.data?.data || leavesRes.value?.data || [];
          if (Array.isArray(reqs)) {
            reqs.forEach((r) => {
              const empName = `${r.first_name || 'Employee'} ${r.last_name || ''}`.trim();
              const leaveType = r.leave_type_name || r.leave_type || 'Leave';
              const reqKey = `leave-${r.id}`;
              if (!seenKeys.has(reqKey)) {
                seenKeys.add(reqKey);
                items.push({
                  id: reqKey,
                  app: 'JMK Leave',
                  icon: Calendar,
                  iconBg: '#d97706',
                  title: `Leave Request: ${empName}`,
                  desc: `${leaveType} requested (${r.start_date ? new Date(r.start_date).toLocaleDateString() : 'Upcoming'}). Reason: "${r.reason || 'Personal'}"`,
                  time: 'Pending Review',
                  actionLabel: 'Review',
                  actionPath: `/app/leave?tab=requests&requestId=${r.id}&employee=${encodeURIComponent(empName)}`
                });
              }
            });
          }
        }

        // 3. Specific Late Attendance Punch-ins with Filtered View
        if (attRes.status === 'fulfilled') {
          const records = attRes.value?.data?.data || attRes.value?.data || [];
          if (Array.isArray(records)) {
            const lateRecs = records.filter(rec => (rec.status === 'late' || (rec.late_minutes && Number(rec.late_minutes) > 0)));
            lateRecs.slice(0, 10).forEach((rec) => {
              const formatTime = (dt) => {
                if (!dt) return 'Late check-in';
                try {
                  return new Date(dt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
                } catch {
                  return 'Late check-in';
                }
              };
              const empName = `${rec.first_name || 'Employee'} ${rec.last_name || ''}`.trim();
              const recKey = `late-${todayStr}-${rec.employee_id || rec.id}`;

              if (!seenKeys.has(recKey)) {
                seenKeys.add(recKey);
                items.push({
                  id: recKey,
                  app: 'JMK Attendance',
                  icon: Clock,
                  iconBg: '#ea580c',
                  title: `Late Punch: ${empName}`,
                  desc: `Checked in at ${formatTime(rec.check_in_time)} (${rec.late_minutes ? `${rec.late_minutes}m late` : 'After cutoff'}). Action may be required.`,
                  time: 'Today',
                  actionLabel: 'View Log',
                  actionPath: `/app/attendance?date=${todayStr}&status=late&search=${encodeURIComponent(empName)}&employeeId=${rec.employee_id}`
                });
              }
            });
          }
        }

        if (isMounted) {
          // Play notification sound when new notification items arrive
          const currentIds = new Set(items.map(i => i.id));
          if (knownNotifIdsRef.current !== null) {
            const newItems = items.filter(i => !knownNotifIdsRef.current.has(i.id));
            if (newItems.length > 0) {
              playNotificationSound('admin');
              const newest = newItems[0];
              setNewToast({
                title: newest.title,
                desc: newest.desc,
                path: newest.actionPath
              });
              setTimeout(() => setNewToast(null), 7000);
              newItems.slice(0, 3).forEach(i => showDeviceNotification({ title: i.title, body: i.desc, url: i.actionPath }));
            }
          }
          knownNotifIdsRef.current = currentIds;
          setRawNotifications(items);
        }
      } catch (err) {
        console.warn('Notification fetch warning:', err);
      }
    };

    loadActionItems();
    primeDeviceNotifications();

    // Auto-poll every 15 seconds so admin sees live punch-ins and leave requests
    const pollInterval = setInterval(loadActionItems, 15000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadActionItems();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Filter active notifications
  const activeNotifications = useMemo(() => {
    return rawNotifications.filter(n => !dismissedIds.includes(n.id));
  }, [rawNotifications, dismissedIds]);

  const unreadCount = activeNotifications.length;

  // Stored notifications are marked read on the server so they stay cleared on every device.
  const markServerRead = (ids) => {
    ids.filter(id => String(id).startsWith('db-'))
      .forEach(id => api.patch(`/notifications/${String(id).slice(3)}/read`).catch(() => {}));
  };

  const handleDismiss = (id, e) => {
    if (e) e.stopPropagation();
    markServerRead([id]);
    const updated = [...dismissedIds, id].slice(-300);
    setDismissedIds(updated);
    try {
      localStorage.setItem('jmk_dismissed_notifs', JSON.stringify(updated));
    } catch (err) {
      console.error(err);
    }
  };

  const handleClearAll = () => {
    const allIds = rawNotifications.map(n => n.id);
    if (allIds.some(id => String(id).startsWith('db-'))) api.patch('/notifications/read-all').catch(() => {});
    setDismissedIds(allIds);
    try {
      localStorage.setItem('jmk_dismissed_notifs', JSON.stringify(allIds));
    } catch (err) {
      console.error(err);
    }
  };

  const handleAction = (item, e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    // Dismiss item from notification list
    handleDismiss(item.id);
    // Close notification dropdown
    setShowNotifications(false);
    // Redirect user to the corresponding operational view
    if (item.actionPath) {
      navigate(item.actionPath);
    }
  };  const handleToggleSound = () => {
    const next = toggleSoundEnabled();
    setSoundActive(next);
    if (next) {
      testChime('admin');
    }
  };

  if (!user) return null;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button 
          className="icon-btn topbar-mobile-menu-btn" 
          onClick={toggleMobileSidebar}
          aria-label="Toggle navigation menu"
        >
          <Menu size={20} />
        </button>

        <button 
          type="button" 
          className="topbar-back-btn" 
          onClick={() => navigate(-1)}
          title="Go back to previous page"
          aria-label="Go back"
        >
          <ArrowLeft size={14} />
          <span>Back</span>
        </button>
        
        {/* Live Auto-Updating India Time & Date Widget */}
        <div className="topbar-india-time" title="Current Live Indian Standard Time (IST, UTC+5:30)">
          <span className="india-time-indicator"></span>
          <Calendar size={14} className="india-time-icon" />
          <span className="india-date-text">{indiaDateTime.dateFormatted}</span>
          <span className="india-time-divider">|</span>
          <Clock size={14} className="india-time-icon" />
          <span className="india-time-text">{indiaDateTime.timeFormatted}</span>
          <span className="india-tz-pill">IST</span>
        </div>
      </div>

      <div className="topbar-right" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '8px' }} ref={notifRef}>
        <PresenceBar />

        {/* Dark / Light Mode Toggle Button */}
        <button 
          type="button"
          className="icon-btn topbar-theme-btn" 
          title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          onClick={toggleTheme}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: '8px',
            borderRadius: '8px',
            border: '1px solid var(--border, #e2e8f0)',
            background: 'var(--bg-surface, #ffffff)',
            color: isDark ? '#fbbf24' : '#64748b',
            transition: 'all 0.2s ease'
          }}
          aria-label="Toggle theme"
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        {/* Notification Sound Chime Toggle & Test Button */}
        <button 
          type="button"
          className="icon-btn topbar-sound-btn" 
          title={soundActive ? "Notification Sound: ON (Click to test chime or mute)" : "Notification Sound: MUTED (Click to unmute)"}
          onClick={handleToggleSound}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: '8px',
            borderRadius: '8px',
            border: '1px solid var(--border, #e2e8f0)',
            background: soundActive ? 'rgba(37, 99, 235, 0.08)' : 'var(--bg-surface, #ffffff)',
            color: soundActive ? '#2563eb' : '#94a3b8',
            transition: 'all 0.2s ease'
          }}
          aria-label="Toggle notification sound"
        >
          {soundActive ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>

        {/* Actionable Notification Center Trigger with Gmail-style Badge */}
        <button 
          className="icon-btn topbar-notif-btn" 
          title="Actionable Notifications" 
          onClick={() => setShowNotifications(prev => !prev)}
          style={{ 
            position: 'relative',
            backgroundColor: showNotifications ? 'rgba(255, 255, 255, 0.95)' : undefined,
            borderColor: showNotifications ? 'rgba(37, 99, 235, 0.4)' : undefined
          }}
        >
          <Bell size={18} />
          {unreadCount > 0 && (
            <span className="gmail-notif-badge">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        {/* iPhone-style Frosted Glass Notification Bar / Center */}
        {showNotifications && (
          <div className="ios-notif-bar">
            {/* iOS Bar Header */}
            <div className="ios-notif-header">
              <div className="ios-notif-title-group">
                <span className="ios-notif-title">Notifications</span>
                {unreadCount > 0 && (
                  <span className="ios-notif-count-pill">{unreadCount} pending</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button 
                  type="button" 
                  onClick={() => testChime('admin')} 
                  style={{
                    background: 'rgba(37,99,235,0.08)',
                    border: '1px solid rgba(37,99,235,0.2)',
                    color: '#2563eb',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '6px'
                  }}
                  title="Test notification sound chime"
                >
                  <Volume2 size={12} /> Test Chime
                </button>
                {unreadCount > 0 && (
                  <button className="ios-notif-clear-btn" onClick={handleClearAll}>
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* iOS Stacked Notification Cards */}
            <div className="ios-notif-body">
              {activeNotifications.length > 0 ? (
                <>
                  {(showAllNotifications ? activeNotifications : activeNotifications.slice(0, 6)).map((item) => {
                    const IconComp = item.icon || AlertCircle;
                    return (
                      <div 
                        key={item.id} 
                        className="ios-notif-card"
                        role="button"
                        tabIndex={0}
                        onClick={(e) => handleAction(item, e)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            handleAction(item, e);
                          }
                        }}
                      >
                        <div className="ios-card-top">
                          <div className="ios-card-app">
                            <div 
                              className="ios-card-app-icon" 
                              style={{ backgroundColor: item.iconBg || '#2563eb' }}
                            >
                              <IconComp size={11} color="#ffffff" />
                            </div>
                            <span className="ios-card-app-name">{item.app}</span>
                          </div>
                          <span className="ios-card-time">{item.time}</span>
                        </div>

                        <div className="ios-card-content">
                          <div className="ios-card-title">{item.title}</div>
                          <div className="ios-card-desc">{item.desc}</div>
                        </div>

                        <div className="ios-card-actions">
                          <button 
                            type="button"
                            className="ios-action-primary"
                            onClick={(e) => handleAction(item, e)}
                          >
                            <span>{item.actionLabel}</span>
                            <ChevronRight size={13} />
                          </button>
                          <button 
                            type="button"
                            className="ios-action-dismiss" 
                            title="Dismiss notification"
                            onClick={(e) => handleDismiss(item.id, e)}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {activeNotifications.length > 6 && (
                    <button 
                      type="button"
                      className="ios-notif-footer-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        setShowAllNotifications(prev => !prev);
                      }}
                    >
                      {showAllNotifications ? 'Show Less' : 'More'}
                    </button>
                  )}
                </>
              ) : (
                <div className="ios-notif-empty">
                  <CheckCircle2 size={38} color="#10b981" />
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
                    All Caught Up!
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>
                    No pending employee requests or attendance alerts right now.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Profile Initial Avatar & Logout Button */}
        <div style={styles.profileMenu}>
          <div 
            style={styles.avatar} 
            title={`${user?.name || user?.email || 'User'}`}
            onClick={() => navigate(user?.roles?.includes('EMPLOYEE') && !user?.roles?.includes('ORG_ADMIN') ? '/app/employee/profile' : '/app/dashboard')}
          >
            {(user?.first_name?.charAt(0) || user?.name?.charAt(0) || user?.email?.charAt(0) || 'U').toUpperCase()}
          </div>
          <button className="icon-btn" onClick={logout} title="Logout">
            <LogOut size={18} />
          </button>
        </div>
      </div>

      {/* Floating Notification Toast on New Live Event */}
      {newToast && (
        <div 
          onClick={() => { if (newToast.path) navigate(newToast.path); setNewToast(null); }}
          style={{
            position: 'fixed',
            top: '72px',
            right: '24px',
            backgroundColor: '#0f172a',
            color: '#ffffff',
            padding: '12px 16px',
            borderRadius: '12px',
            boxShadow: '0 12px 30px rgba(0,0,0,0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            zIndex: 9999,
            maxWidth: '380px',
            border: '1px solid rgba(255,255,255,0.18)',
            animation: 'fadeIn 0.25s ease'
          }}
          title="Click to view notification details"
        >
          <div style={{ background: '#2563eb', padding: '8px', borderRadius: '8px', display: 'flex' }}>
            <Bell size={18} color="#fff" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {newToast.title}
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {newToast.desc}
            </div>
          </div>
          <button 
            type="button"
            onClick={(e) => { e.stopPropagation(); setNewToast(null); }}
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Global AI Command Palette Modal */}
      <AiCommandModal isOpen={showAiModal} onClose={() => setShowAiModal(false)} />
    </header>
  );
};

const styles = {
  profileMenu: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px'
  },
  avatar: {
    width: '34px',
    height: '34px',
    borderRadius: '50%',
    backgroundColor: '#0f172a',
    color: '#ffffff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '13px',
    fontWeight: '700',
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(15, 23, 42, 0.22)'
  },
  profileDropdown: {
    display: 'flex'
  }
};

export default Topbar;

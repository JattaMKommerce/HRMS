/**
 * EmployeeContext
 *
 * Provides a single live shared data layer for all Employee Portal pages.
 * Directly backed by database APIs via /api/employee endpoints.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AuthContext } from './AuthContext';
import { employeePortalApi } from '../services/employeePortalApi';
import { Outlet } from 'react-router-dom';
import { playNotificationSound, isSoundEnabled, toggleSoundEnabled, testChime } from '../utils/soundUtils';
import { showDeviceNotification, primeDeviceNotifications } from '../utils/deviceNotify';

export const EmployeeContext = createContext(null);

export const EmployeeProvider = ({ children }) => {
  const { user } = useContext(AuthContext);

  const [employeeRecord, setEmployeeRecord] = useState(null);
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [leaveBalance, setLeaveBalance] = useState([]);
  const [shift, setShift] = useState(null);
  const [nextHoliday, setNextHoliday] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [latestPayslip, setLatestPayslip] = useState(null);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [soundActive, setSoundActive] = useState(isSoundEnabled);
  const [newToast, setNewToast] = useState(null);
  const knownEmployeeNotifIdsRef = useRef(null);

  // Derived unread count
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  // Load aggregated dashboard
  const loadDashboardData = useCallback(async () => {
    try {
      const res = await employeePortalApi.getDashboard();
      if (res.data?.success) {
        const d = res.data.data;
        setTodayAttendance(d.todayAttendance);
        setLeaveBalance(d.leaveBalances || []);
        setShift(d.shift);
        setNextHoliday(d.nextHoliday);
        setAnnouncements(d.announcements || []);
        setLatestPayslip(d.latestPayslip);
        setPendingRequestsCount(d.pendingLeavesCount || 0);
      }
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    }
  }, []);

  // Load employee profile
  const loadEmployeeProfile = useCallback(async () => {
    try {
      const res = await employeePortalApi.getMyProfile();
      if (res.data?.success) {
        setEmployeeRecord(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load employee profile:', err);
    }
  }, []);

  // Load notifications (with chime detection when polling)
  const loadNotifications = useCallback(async (isPolling = false) => {
    try {
      const res = await employeePortalApi.getMyNotifications();
      if (res.data?.success) {
        const items = res.data.data || [];
        if (isPolling && knownEmployeeNotifIdsRef.current !== null) {
          const unreadNew = items.filter(n => !n.is_read && !knownEmployeeNotifIdsRef.current.has(n.id));
          if (unreadNew.length > 0) {
            playNotificationSound('employee');
            const newest = unreadNew[0];
            setNewToast({
              title: newest.title || 'New Notification',
              desc: newest.message || 'You have received an update.',
              path: `/app/employee/inbox?id=${newest.id}`
            });
            setTimeout(() => setNewToast(null), 7000);
            // Also surface it in the phone's notification tray (or the desktop browser when hidden).
            unreadNew.slice(0, 3).forEach(n => showDeviceNotification({
              title: n.title || 'New notification',
              body: n.message || '',
              url: `/app/employee/inbox?id=${n.id}`
            }));
          }
        }
        knownEmployeeNotifIdsRef.current = new Set(items.map(n => n.id));
        setNotifications(items);
      }
    } catch (err) {
      console.error('Failed to load notifications:', err);
    }
  }, []);

  // Today's attendance refresh
  const loadTodayAttendance = useCallback(async () => {
    try {
      const res = await employeePortalApi.getTodayAttendance();
      if (res.data?.success) {
        setTodayAttendance(res.data.data);
        window.dispatchEvent(new Event('jmk:attendance-changed'));
      }
    } catch (err) {
      console.error('Failed to load today attendance:', err);
    }
  }, []);

  // Leave balance refresh
  const loadLeaveBalance = useCallback(async () => {
    try {
      const res = await employeePortalApi.getMyLeaveBalance();
      if (res.data?.success) {
        setLeaveBalance(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load leave balance:', err);
    }
  }, []);

  // Check-in action
  const checkIn = useCallback(async (source = 'mobile', proof = {}) => {
    try {
      const res = await employeePortalApi.checkIn({ source, ...proof });
      if (res.data?.success) {
        setTodayAttendance(res.data.data);
        window.dispatchEvent(new Event('jmk:attendance-changed'));
      }
      return res.data;
    } catch (err) {
      console.error('Check-in failed:', err);
      throw err;
    }
  }, []);

  // Check-out action
  const checkOut = useCallback(async (source = 'mobile', proof = {}) => {
    try {
      const res = await employeePortalApi.checkOut({ source, ...proof });
      if (res.data?.success) {
        setTodayAttendance(res.data.data);
        window.dispatchEvent(new Event('jmk:attendance-changed'));
      }
      return res.data;
    } catch (err) {
      console.error('Check-out failed:', err);
      throw err;
    }
  }, []);

  // Mark notification read
  const markRead = useCallback(async (id) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
    try {
      await employeePortalApi.markNotificationRead(id);
    } catch (_) {}
  }, []);

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await employeePortalApi.markAllNotificationsRead();
    } catch (_) {}
  }, []);

  // Initial load
  useEffect(() => {
    if (!user) return;
    const isEmployee = user.roles && user.roles.includes('EMPLOYEE');
    if (!isEmployee) {
      setLoading(false);
      return;
    }

    (async () => {
      setLoading(true);
      await Promise.allSettled([
        loadDashboardData(),
        loadEmployeeProfile(),
        loadNotifications()
      ]);
      setLoading(false);
    })();
  }, [user, loadDashboardData, loadEmployeeProfile, loadNotifications]);

  // Auto-poll notifications every 8 seconds in employee portal
  useEffect(() => {
    if (!user) return;
    const userRoles = Array.isArray(user.roles) ? user.roles : (user.role ? [user.role] : []);
    const isEmployee = userRoles.includes('EMPLOYEE') || window.location.pathname.startsWith('/app/employee');
    if (!isEmployee) return;
    primeDeviceNotifications();

    const timer = setInterval(() => {
      loadNotifications(true);
    }, 8000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadNotifications(true);
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user, loadNotifications]);

  const value = {
    employeeRecord,
    todayAttendance,
    leaveBalance,
    shift,
    nextHoliday,
    announcements,
    notifications,
    unreadCount,
    latestPayslip,
    pendingRequestsCount,
    loading,
    soundActive,
    toggleSound: () => {
      const next = toggleSoundEnabled();
      setSoundActive(next);
      if (next) testChime('employee');
      return next;
    },
    testChime: () => testChime('employee'),
    newToast,
    clearToast: () => setNewToast(null),
    checkIn,
    checkOut,
    markRead,
    markAllRead,
    refreshDashboard: loadDashboardData,
    refreshAttendance: loadTodayAttendance,
    refreshLeaveBalance: loadLeaveBalance,
    refreshProfile: loadEmployeeProfile,
    refreshNotifications: loadNotifications,
  };

  return (
    <EmployeeContext.Provider value={value}>
      {children || <Outlet />}
    </EmployeeContext.Provider>
  );
};

export const useEmployee = () => {
  const ctx = useContext(EmployeeContext);
  if (!ctx) throw new Error('useEmployee must be used inside <EmployeeProvider>');
  return ctx;
};

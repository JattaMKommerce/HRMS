import React, { useState, useContext, useEffect } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { 
  Home, Bell, Clock, Calendar, IndianRupee, MoreHorizontal,
  ArrowLeft, User, Megaphone, Folder, Users, Settings, Bot, MessageSquare,
  Volume2, VolumeX, X, LogOut, TrendingUp, Inbox
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { EmployeeProvider, EmployeeContext } from '../../context/EmployeeContext';
import EmployeeNotificationDrawer from '../employee/EmployeeNotificationDrawer';
import '../../styles/employee-mobile.css';
import { onDeviceNotificationTap } from '../../utils/deviceNotify';
import LocationConsent from '../field/LocationConsent';

// Map of routes to their display titles and whether they need a back-arrow
const PAGE_CONFIG = {
  '/app/employee/dashboard':    { title: null,               back: false },
  '/app/employee/attendance':   { title: 'My Attendance',    back: false },
  '/app/employee/social':       { title: 'JMK Social',       back: false },
  '/app/employee/leave':        { title: 'My Leave',         back: true  },
  '/app/employee/leave/apply':  { title: 'Apply Leave',      back: true  },
  '/app/employee/payslips':     { title: 'Payslips',         back: true  },
  '/app/employee/more':         { title: 'More Options',     back: false },
  '/app/employee/profile':      { title: 'My Profile',       back: true  },
  '/app/employee/documents':    { title: 'My Documents',     back: true  },
  '/app/employee/directory':    { title: 'Team Directory',   back: true  },
  '/app/employee/settings':     { title: 'Settings',         back: true  },
  '/app/employee/calendar':     { title: 'Company Calendar', back: true  },
  '/app/employee/messages':     { title: 'Messages',         back: false },
  '/app/employee/inbox':        { title: 'Inbox',            back: true  },
  '/app/employee/performance':  { title: 'My Performance',   back: true  },
};

const MobileEmployeeLayoutInner = () => {
  const { user } = useContext(AuthContext);
  const empCtx = useContext(EmployeeContext);
  const location = useLocation();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);

  // Tapping a tray notification in the app opens the screen it points to.
  useEffect(() => onDeviceNotificationTap(navigate), [navigate]);

  const unreadCount = empCtx?.unreadCount || 0;

  const isDashboard = location.pathname === '/app/employee/dashboard' || 
                      location.pathname === '/app/employee/dashboard/';
  const pageConf = PAGE_CONFIG[location.pathname] || { title: 'HRMS', back: true };

  // Greeting based on time
  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good Morning';
    if (h < 17) return 'Good Afternoon';
    return 'Good Evening';
  };

  const employeeFirstName = user?.first_name || (user?.name ? user.name.split(' ')[0] : '') || empCtx?.employeeRecord?.first_name || 'Team Member';
  const initial = (user?.first_name?.charAt(0) || user?.name?.charAt(0) || user?.email?.charAt(0) || 'E').toUpperCase();

  return (
    <div className="mobile-app-container">
      <LocationConsent />
      {/* Interactive Employee Notification Drawer / Center */}
      <EmployeeNotificationDrawer
        isOpen={showNotifications}
        onClose={() => setShowNotifications(false)}
        notifications={empCtx?.notifications || []}
        unreadCount={unreadCount}
        onMarkRead={empCtx?.markRead}
        onMarkAllRead={empCtx?.markAllRead}
        soundActive={empCtx?.soundActive}
        onToggleSound={empCtx?.toggleSound}
        onTestChime={empCtx?.testChime}
      />

      {/* Floating Notification Toast */}
      {empCtx?.newToast && (
        <div 
          onClick={() => { if (empCtx.newToast.path) navigate(empCtx.newToast.path); empCtx.clearToast(); }}
          style={{
            position: 'fixed',
            top: '76px',
            left: '16px',
            right: '16px',
            maxWidth: '460px',
            margin: '0 auto',
            backgroundColor: '#0f172a',
            color: '#ffffff',
            padding: '12px 16px',
            borderRadius: '12px',
            boxShadow: '0 12px 28px rgba(0,0,0,0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            cursor: 'pointer',
            zIndex: 9999,
            border: '1px solid rgba(255,255,255,0.18)',
            animation: 'fadeIn 0.25s ease'
          }}
          title="Click to view details"
        >
          <div style={{ background: '#2563eb', padding: '8px', borderRadius: '8px', display: 'flex' }}>
            <Bell size={18} color="#fff" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {empCtx.newToast.title}
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {empCtx.newToast.desc}
            </div>
          </div>
          <button 
            type="button"
            onClick={(e) => { e.stopPropagation(); empCtx.clearToast(); }}
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* ─── DESKTOP HEADER (Visible on desktop / laptop screens >= 769px) ─── */}
      <header className="desktop-emp-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
          {/* Brand Logo & Portal Tag */}
          <NavLink to="/app/employee/dashboard" style={{ display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }}>
            <div style={{
              width: '38px', height: '38px', borderRadius: '10px',
              background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
              color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontWeight: '800', fontSize: '15px', boxShadow: '0 4px 10px rgba(37,99,235,0.25)'
            }}>
              JMK
            </div>
            <div>
              <div style={{ fontSize: '15px', fontWeight: '800', color: '#0f172a', lineHeight: 1.1 }}>
                Attendance HQ
              </div>
              <div style={{ fontSize: '11px', color: '#2563eb', fontWeight: '700' }}>
                Employee Portal
              </div>
            </div>
          </NavLink>

          {/* Center Navigation Tabs */}
          <nav style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '12px' }}>
            <NavLink to="/app/employee/dashboard" end className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Home size={16} />
              <span>Dashboard</span>
            </NavLink>
            <NavLink to="/app/employee/attendance" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Clock size={16} />
              <span>Attendance</span>
            </NavLink>
            <NavLink to="/app/employee/calendar" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Calendar size={16} />
              <span>Calendar</span>
            </NavLink>
            <NavLink to="/app/employee/messages" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <MessageSquare size={16} />
              <span>Messages</span>
            </NavLink>
            <NavLink to="/app/employee/social" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Users size={16} />
              <span>Social</span>
            </NavLink>
            <NavLink to="/app/employee/leave" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Calendar size={16} />
              <span>My Leave</span>
            </NavLink>
            <NavLink to="/app/employee/payslips" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <IndianRupee size={16} />
              <span>Payslips</span>
            </NavLink>
            <NavLink to="/app/employee/performance" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <TrendingUp size={16} />
              <span>Performance</span>
            </NavLink>
            <NavLink to="/app/employee/inbox" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Inbox size={16} />
              <span>Inbox</span>
            </NavLink>
            <NavLink to="/app/employee/directory" className={({ isActive }) => `desktop-emp-nav-link ${isActive ? 'active' : ''}`}>
              <Users size={16} />
              <span>Directory</span>
            </NavLink>
          </nav>
        </div>

        {/* Right Actions: Sound Toggle + Notification Button + Profile */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {/* Notification Audio Chime Toggle */}
          <button 
            type="button" 
            onClick={empCtx?.toggleSound}
            title={empCtx?.soundActive ? "Notification Chime: ACTIVE (Click to test/mute)" : "Notification Chime: MUTED (Click to enable)"}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              padding: '7px 12px', borderRadius: '8px',
              border: '1px solid', borderColor: empCtx?.soundActive ? '#bfdbfe' : '#e2e8f0',
              backgroundColor: empCtx?.soundActive ? '#eff6ff' : '#ffffff',
              color: empCtx?.soundActive ? '#2563eb' : '#94a3b8',
              fontSize: '12px', fontWeight: '600', cursor: 'pointer', transition: 'all 0.15s ease'
            }}
            aria-label="Toggle notification sound"
          >
            {empCtx?.soundActive ? <Volume2 size={16} /> : <VolumeX size={16} />}
            <span>{empCtx?.soundActive ? 'Sound On' : 'Muted'}</span>
          </button>

          {/* DEDICATED NOTIFICATION BUTTON */}
          <button 
            type="button"
            onClick={() => setShowNotifications(true)}
            title={`Notifications (${unreadCount} unread) — Click to view`}
            style={{
              position: 'relative',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: '40px', height: '40px', borderRadius: '10px',
              border: unreadCount > 0 ? '1px solid #bfdbfe' : '1px solid #e2e8f0',
              backgroundColor: unreadCount > 0 ? '#eff6ff' : '#ffffff',
              color: unreadCount > 0 ? '#2563eb' : '#334155',
              cursor: 'pointer',
              boxShadow: unreadCount > 0 ? '0 2px 10px rgba(37,99,235,0.2)' : '0 1px 2px rgba(0,0,0,0.04)',
              transition: 'all 0.15s ease'
            }}
            aria-label="Open notifications"
          >
            <Bell size={20} strokeWidth={2.2} />
            {unreadCount > 0 && (
              <span style={{
                position: 'absolute', top: '-4px', right: '-4px',
                backgroundColor: '#ef4444', color: '#ffffff',
                fontSize: '10px', fontWeight: '800',
                minWidth: '18px', height: '18px',
                padding: '0 4px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                borderRadius: '10px', border: '2px solid #ffffff',
                boxShadow: '0 2px 5px rgba(239,68,68,0.4)'
              }}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {/* User Profile Pill */}
          <NavLink 
            to="/app/employee/profile" 
            title="My Profile"
            style={{
              display: 'flex', alignItems: 'center', gap: '9px',
              padding: '4px 12px 4px 5px', borderRadius: '24px',
              backgroundColor: '#f8fafc', border: '1px solid #e2e8f0',
              textDecoration: 'none', color: '#0f172a',
              transition: 'all 0.15s ease'
            }}
          >
            <div style={{
              width: '32px', height: '32px',
              background: '#2563eb',
              color: '#ffffff',
              borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontWeight: '700', fontSize: '13px',
              boxShadow: '0 2px 6px rgba(37,99,235,0.25)'
            }}>
              {initial}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'left' }}>
              <span style={{ fontSize: '12px', fontWeight: '700', lineHeight: 1.1 }}>{employeeFirstName}</span>
              <span style={{ fontSize: '10px', color: '#64748b' }}>Profile</span>
            </div>
          </NavLink>
        </div>
      </header>

      {/* ─── MOBILE HEADER (Visible on phones / screens <= 768px) ─── */}
      {isDashboard ? (
        <header className="mobile-header">
          <div>
            <div className="mobile-greeting">
              {getGreeting()}, {employeeFirstName} 👋
            </div>
            <div className="mobile-subtitle">Welcome to JMK</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            {/* Notification Chime Sound Toggle */}
            <button 
              type="button" 
              onClick={empCtx?.toggleSound}
              title={empCtx?.soundActive ? "Notification Chime: ON (Click to test/mute)" : "Notification Chime: MUTED (Click to unmute)"}
              style={{ background: 'none', border: 'none', color: empCtx?.soundActive ? '#2563eb' : '#94a3b8', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              aria-label="Toggle notification sound"
            >
              {empCtx?.soundActive ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>

            {/* Notification Button */}
            <button 
              type="button"
              onClick={() => setShowNotifications(true)}
              style={{ position: 'relative', background: 'none', border: 'none', color: '#1e293b', display: 'flex', cursor: 'pointer', padding: 0 }}
              title="Notifications"
            >
              <Bell size={22} />
              {unreadCount > 0 && (
                <span style={{
                  position: 'absolute', top: -3, right: -3,
                  backgroundColor: '#ef4444', color: '#fff',
                  fontSize: '9px', fontWeight: '800',
                  width: '15px', height: '15px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: '50%', border: '2px solid #fff'
                }}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {/* Profile Avatar */}
            <NavLink to="/app/employee/profile" title="My Profile">
              <div style={{
                width: '36px', height: '36px',
                background: '#2563eb',
                color: '#ffffff',
                borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontWeight: '700', fontSize: '15px',
                boxShadow: '0 2px 6px rgba(37,99,235,0.25)'
              }}>
                {initial}
              </div>
            </NavLink>
          </div>
        </header>
      ) : pageConf.title ? (
        <header className="mobile-page-header">
          {pageConf.back ? (
            <button className="mobile-back-btn" onClick={() => navigate(-1)} aria-label="Go back">
              <ArrowLeft size={20} />
            </button>
          ) : (
            <div style={{ width: '36px' }} />
          )}
          <h1 className="mobile-page-title">{pageConf.title}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button 
              type="button" 
              onClick={empCtx?.toggleSound}
              title={empCtx?.soundActive ? "Notification Chime: ON" : "Notification Chime: MUTED"}
              style={{ background: 'none', border: 'none', color: empCtx?.soundActive ? '#2563eb' : '#94a3b8', cursor: 'pointer', display: 'flex' }}
            >
              {empCtx?.soundActive ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
            <button 
              type="button"
              onClick={() => setShowNotifications(true)}
              style={{ position: 'relative', background: 'none', border: 'none', color: '#1e293b', display: 'flex', cursor: 'pointer', padding: 0 }}
              title="Notifications"
            >
              <Bell size={20} />
              {unreadCount > 0 && (
                <span style={{
                  position: 'absolute', top: -3, right: -3,
                  backgroundColor: '#ef4444', color: '#fff',
                  fontSize: '9px', fontWeight: '800',
                  width: '14px', height: '14px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: '50%', border: '2px solid #fff'
                }}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>
      ) : null}

      {/* Main Content Area */}
      <main className="mobile-main-content">
        <Outlet />
      </main>

      {/* Bottom Navigation: Home, Attendance, Social, Messages, More (Apply Leave is on Home) */}
      <nav className="bottom-nav">
        <BottomNavItem to="/app/employee/dashboard" icon={Home} label="Home" />
        <BottomNavItem to="/app/employee/attendance" icon={Clock} label="Attendance" />
        <BottomNavItem to="/app/employee/social" icon={Users} label="Social" />
        <BottomNavItem to="/app/employee/messages" icon={MessageSquare} label="Messages" />
        <BottomNavItem to="/app/employee/more" icon={MoreHorizontal} label="More" />
      </nav>
    </div>
  );
};

const BottomNavItem = ({ to, icon: Icon, label }) => {
  return (
    <NavLink
      to={to}
      end={to === '/app/employee/dashboard'}
      className={({ isActive }) => `bottom-nav-item ${isActive ? 'active' : ''}`}
    >
      <div className="bottom-nav-icon-wrap">
        <Icon size={22} strokeWidth={2.2} />
      </div>
      <span>{label}</span>
    </NavLink>
  );
};

const MobileEmployeeLayout = () => {
  return (
    <EmployeeProvider>
      <MobileEmployeeLayoutInner />
    </EmployeeProvider>
  );
};

export default MobileEmployeeLayout;

/**
 * Shared helpers for the employee notification drawer and Inbox: category look, time labels and
 * the screen a notification opens.
 */
import {
  Bell, Clock, Calendar, MessageSquare, UserCheck, FileText, Megaphone,
  TrendingUp, Award, AlertTriangle, LogOut, CreditCard, Laptop, Package
} from 'lucide-react';

export const formatTimeAgo = (dateStr) => {
  if (!dateStr) return 'Recent';
  try {
    const date = new Date(dateStr);
    const now = new Date();
    const diffSecs = Math.floor((now - date) / 1000);
    
    if (diffSecs < 60) return 'Just now';
    const diffMins = Math.floor(diffSecs / 60);
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return 'Recent';
  }
};

export const getNotificationMeta = (item) => {
  const type = (item.type || '').toLowerCase();
  const title = (item.title || '').toLowerCase();

  // Direct / group messages from colleagues
  if (type === 'message' || title.startsWith('new message from')) {
    return {
      icon: MessageSquare,
      bgColor: '#eff6ff',
      textColor: '#2563eb',
      borderColor: '#bfdbfe',
      tag: 'Message',
      defaultPath: '/app/employee/messages'
    };
  }

  // Onboarding
  if (type.includes('onboard') || title.includes('welcome')) {
    return {
      icon: UserCheck,
      bgColor: '#ecfdf5',
      textColor: '#059669',
      borderColor: '#a7f3d0',
      tag: 'Onboarding',
      defaultPath: '/app/employee/profile'
    };
  }

  // Probation
  if (type.includes('probation') || title.includes('probation')) {
    return {
      icon: UserCheck,
      bgColor: '#f3e8ff',
      textColor: '#7e22ce',
      borderColor: '#e9d5ff',
      tag: 'Probation',
      defaultPath: '/app/employee/profile'
    };
  }

  // Performance & PIP
  if (type.includes('performance') || type.includes('pip') || title.includes('pip') || title.includes('performance review')) {
    return {
      icon: TrendingUp,
      bgColor: '#e0e7ff',
      textColor: '#4338ca',
      borderColor: '#c7d2fe',
      tag: 'Performance',
      defaultPath: '/app/employee/performance'
    };
  }

  // Employee Actions (Promotion, Transfer, Salary Revision)
  if (type.includes('employee_action') || title.includes('action:') || title.includes('promotion') || title.includes('transfer')) {
    return {
      icon: Award,
      bgColor: '#fef3c7',
      textColor: '#b45309',
      borderColor: '#fde68a',
      tag: 'Employee Action',
      defaultPath: '/app/employee/profile'
    };
  }

  // Employee Relations
  if (type.includes('employee_relations') || title.includes('relations') || title.includes('warning') || title.includes('case')) {
    return {
      icon: AlertTriangle,
      bgColor: '#ffe4e6',
      textColor: '#e11d48',
      borderColor: '#fecdd3',
      tag: 'Employee Relations',
      defaultPath: '/app/employee/profile'
    };
  }

  // Separation
  if (type.includes('separation') || title.includes('separation') || title.includes('resignation')) {
    return {
      icon: LogOut,
      bgColor: '#ffedd5',
      textColor: '#c2410c',
      borderColor: '#fed7aa',
      tag: 'Separation',
      defaultPath: '/app/employee/profile'
    };
  }

  // Full & Final Settlement
  if (type.includes('settlement') || title.includes('settlement')) {
    return {
      icon: CreditCard,
      bgColor: '#ccfbf1',
      textColor: '#0f766e',
      borderColor: '#99f6e4',
      tag: 'Settlement',
      defaultPath: '/app/employee/payslips'
    };
  }

  // Asset Management
  if (type.includes('asset') || title.includes('asset')) {
    return {
      icon: Laptop,
      bgColor: '#e0f2fe',
      textColor: '#0369a1',
      borderColor: '#bae6fd',
      tag: 'Asset Assigned',
      defaultPath: '/app/employee/profile'
    };
  }

  // Offboarding
  if (type.includes('offboard') || title.includes('offboarding')) {
    return {
      icon: Package,
      bgColor: '#f1f5f9',
      textColor: '#334155',
      borderColor: '#cbd5e1',
      tag: 'Offboarding',
      defaultPath: '/app/employee/profile'
    };
  }

  // Leave
  if (type.includes('leave') || title.includes('leave')) {
    const isApproved = title.includes('approved') || (item.message && item.message.toLowerCase().includes('approved'));
    return {
      icon: Calendar,
      bgColor: isApproved ? '#ecfdf5' : '#fef2f2',
      textColor: isApproved ? '#059669' : '#dc2626',
      borderColor: isApproved ? '#a7f3d0' : '#fecaca',
      tag: 'Leave',
      defaultPath: '/app/employee/leave'
    };
  }

  // JMK Social
  if (type.includes('social') || title.includes('post') || title.includes('feed')) {
    return {
      icon: MessageSquare,
      bgColor: '#eff6ff',
      textColor: '#2563eb',
      borderColor: '#bfdbfe',
      tag: 'Social Feed',
      defaultPath: '/app/employee/social'
    };
  }

  // Payroll / Payslip
  if (type.includes('payslip') || title.includes('payslip') || title.includes('salary')) {
    return {
      icon: FileText,
      bgColor: '#ecfdf5',
      textColor: '#047857',
      borderColor: '#a7f3d0',
      tag: 'Payslip',
      defaultPath: '/app/employee/payslips'
    };
  }

  // Attendance
  if (type.includes('attendance') || title.includes('clock') || title.includes('punch')) {
    return {
      icon: Clock,
      bgColor: '#fffbeb',
      textColor: '#b45309',
      borderColor: '#fde68a',
      tag: 'Attendance',
      defaultPath: '/app/employee/attendance'
    };
  }

  // Notices / Announcements
  if (type.includes('announcement') || title.includes('announcement') || title.includes('notice')) {
    return {
      icon: Megaphone,
      bgColor: '#fff7ed',
      textColor: '#c2410c',
      borderColor: '#ffedd5',
      tag: 'Notice',
      defaultPath: '/app/employee/dashboard'
    };
  }

  return {
    icon: Bell,
    bgColor: '#f1f5f9',
    textColor: '#475569',
    borderColor: '#e2e8f0',
    tag: 'Notification',
    defaultPath: '/app/employee/dashboard'
  };
};

/** "Fri, 5 Dec 2026, 3:05 pm" */
export const formatFullDate = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

/** Employee-portal screen a notification points to, or null when it has none worth opening. */
export const notificationTarget = (item) => {
  let url = item.action_url || getNotificationMeta(item).defaultPath || '';
  if (url === '/app/social') url = '/app/employee/social';
  if (url === '/app/leave') url = '/app/employee/leave';
  if (url.startsWith('/app/employees/')) url = '/app/employee/profile';
  if (!url.startsWith('/app/employee/') || url === '/app/employee/dashboard') return null;
  return url;
};

const SECTION_NAMES = {
  '/app/employee/profile': 'My Profile', '/app/employee/leave': 'My Leave', '/app/employee/attendance': 'My Attendance',
  '/app/employee/payslips': 'Payslips', '/app/employee/documents': 'My Documents', '/app/employee/social': 'JMK Social',
  '/app/employee/performance': 'My Performance', '/app/employee/roster': 'Roster',
  '/app/employee/calendar': 'Calendar', '/app/employee/messages': 'Messages'
};
export const sectionName = (url) => SECTION_NAMES[String(url || '').split('?')[0]] || 'related page';

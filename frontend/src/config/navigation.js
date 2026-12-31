import { 
  MapPinned, MessageCircle,
  LayoutDashboard, 
  Users, 
  Calendar, 
  Umbrella,
  IndianRupee,
  UserPlus,
  Briefcase,
  Target,
  Gift,
  Monitor,
  Receipt,
  FileText,
  Bot,
  Zap,
  BarChart3,
  Settings,
  Building,
  CreditCard,
  Package,
  Activity,
  Shield,
  History,
  User,
  Clock,
  Bell,
  ClipboardList,
  CalendarDays,
  MessageSquare,
  Layers,
  TrendingDown,
  AlertTriangle,
  UserCheck,
  HeartHandshake,
  LogOut,
  Banknote,
  Megaphone,
  Search,
  BookOpen,
  DollarSign,
  ChevronRight,
  Wallet,
  FolderOpen,
  Inbox,
  Video, KeyRound
} from 'lucide-react';

// ── Employee Portal Navigation (Mobile Bottom Nav) ─────────────────────────
export const employeeNavigation = [
  {
    group: 'Employee Portal',
    items: [
      { label: 'Attendance',    path: '/app/employee/attendance',   icon: Clock,         roles: ['EMPLOYEE'] },
      { label: 'Stella AI',     path: '/app/employee/ai',           icon: Bot,           roles: ['EMPLOYEE'] },
      { label: 'Social Page',   path: '/app/social',                icon: MessageSquare, roles: ['EMPLOYEE'] },
      { label: 'Calendar',      path: '/app/employee/calendar',     icon: Calendar,      roles: ['EMPLOYEE'] },
      { label: 'My Leave',      path: '/app/employee/leave',        icon: Umbrella,      roles: ['EMPLOYEE'] },
      { label: 'Apply Leave',   path: '/app/employee/leave/apply',  icon: FileText,      roles: ['EMPLOYEE'] },
      { label: 'My Requests',   path: '/app/employee/requests',     icon: ClipboardList, roles: ['EMPLOYEE'] },
    ],
  },
];

export const organizationNavigation = [
  {
    group: 'Overview',
    items: [
      { label: 'Dashboard',    path: '/app/dashboard',   icon: LayoutDashboard, roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Stella AI',    path: '/app/ai',          icon: Bot,             roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER', 'PAYROLL_MANAGER', 'FINANCE'] },
    ]
  },
  {
    group: 'Hire & Join',
    items: [
      { label: 'Recruitment',  path: '/app/recruitment', icon: Search,          roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'AI Interviews', path: '/app/ai-interviews', icon: Video,         roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Onboarding',   path: '/app/onboarding',  icon: UserPlus,        roles: ['ORG_ADMIN', 'HR_ADMIN'] },
      { label: 'Employees',    path: '/app/employees',   icon: Users,           roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Employee History', path: '/app/employee-history', icon: History,  roles: ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'] },
      { label: 'Documents',    path: '/app/documents',   icon: FolderOpen,      roles: ['ORG_ADMIN', 'HR_ADMIN'] },
    ]
  },
  {
    group: 'Daily Work',
    items: [
      { label: 'Attendance',   path: '/app/attendance',  icon: Calendar,        roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Leave',        path: '/app/leave',       icon: Umbrella,        roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Field Team',   path: '/app/field-team',  icon: MapPinned,       roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
    ]
  },
  {
    group: 'Pay',
    items: [
      { label: 'Payroll',      path: '/app/payroll',     icon: IndianRupee,     roles: ['ORG_ADMIN', 'PAYROLL_MANAGER', 'FINANCE'] },
      { label: 'Incentives',   path: '/app/incentives',  icon: Gift,            roles: ['ORG_ADMIN', 'PAYROLL_MANAGER', 'FINANCE'] },
    ]
  },
  {
    group: 'Grow & Exit',
    items: [
      { label: 'Performance',              path: '/app/performance',          icon: Target,        roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Employee Actions',         path: '/app/lifecycle/actions',    icon: Layers,        roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER'] },
      { label: 'Employee Relations',       path: '/app/lifecycle/relations',  icon: AlertTriangle, roles: ['ORG_ADMIN', 'HR_ADMIN'] },
      { label: 'Separation & Offboarding', path: '/app/offboarding',          icon: Briefcase,     roles: ['ORG_ADMIN', 'HR_ADMIN'] },
      { label: 'Full & Final Settlement',  path: '/app/lifecycle/settlement', icon: Banknote,      roles: ['ORG_ADMIN', 'HR_ADMIN', 'FINANCE'] },
    ]
  },
  {
    group: 'Communicate',
    items: [
      { label: 'JMK Social',   path: '/app/social',      icon: MessageSquare,   roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER', 'EMPLOYEE', 'PAYROLL_MANAGER', 'FINANCE'] },
      { label: 'Messages',     path: '/app/messages',    icon: MessageCircle,   roles: ['ORG_ADMIN', 'HR_ADMIN', 'MANAGER', 'PAYROLL_MANAGER', 'FINANCE'] },
      { label: 'Leads',        path: '/app/leads',       icon: Inbox,           roles: ['ORG_ADMIN', 'HR_ADMIN'], requiresLeadAccess: true },
    ]
  },
  {
    group: 'Company',
    items: [
      { label: 'Asset Management', path: '/app/assets',   icon: Monitor,     roles: ['ORG_ADMIN', 'HR_ADMIN'] },
      { label: 'Reports',          path: '/app/reports',  icon: BarChart3,   roles: ['ORG_ADMIN', 'HR_ADMIN', 'PAYROLL_MANAGER', 'FINANCE'] },
      { label: 'Settings',         path: '/app/settings', icon: Settings,    roles: ['ORG_ADMIN'] },
      { label: 'Team Activity',    path: '/app/team-activity', icon: Activity, roles: ['SUPER_ADMIN'] },
      { label: 'Logins & Passwords', path: '/app/logins', icon: KeyRound, roles: ['SUPER_ADMIN'] },
    ]
  }
];

export const platformNavigation = [
  {
    group: 'Platform',
    items: [
      { label: 'Overview',       path: '/platform/dashboard',      icon: LayoutDashboard, roles: ['SUPER_ADMIN'] },
      { label: 'Demo Requests',  path: '/platform/leads',          icon: Inbox,           roles: ['SUPER_ADMIN'] },
      { label: 'Organizations',  path: '/platform/organizations',  icon: Building,        roles: ['SUPER_ADMIN'] },
      { label: 'Subscriptions',  path: '/platform/subscriptions',  icon: CreditCard,      roles: ['SUPER_ADMIN'] },
      { label: 'Payments',       path: '/platform/payments',       icon: IndianRupee,     roles: ['SUPER_ADMIN'] },
      { label: 'Plans',          path: '/platform/plans',          icon: Package,         roles: ['SUPER_ADMIN'] },
    ]
  },
  {
    group: 'Operations',
    items: [
      { label: 'Feature Management', path: '/platform/features',  icon: Shield,    roles: ['SUPER_ADMIN'] },
      { label: 'AI Usage',           path: '/platform/ai-usage',  icon: Bot,       roles: ['SUPER_ADMIN'] },
      { label: 'System Health',      path: '/platform/health',    icon: Activity,  roles: ['SUPER_ADMIN'] },
      { label: 'Audit Logs',         path: '/platform/audit',     icon: History,   roles: ['SUPER_ADMIN'] },
    ]
  },
  {
    group: 'System',
    items: [
      { label: 'Settings', path: '/platform/settings', icon: Settings, roles: ['SUPER_ADMIN'] },
    ]
  }
];

export const filterNavigationByRole = (navigationMap, userRoles) => {
  return navigationMap.map(group => {
    const filteredItems = group.items.filter(item => 
      item.roles.some(role => userRoles.includes(role))
    );
    return { ...group, items: filteredItems };
  }).filter(group => group.items.length > 0);
};

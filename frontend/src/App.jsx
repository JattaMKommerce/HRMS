import React, { useContext } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { AuthProvider, AuthContext } from './context/AuthContext';
import { EmployeeProvider } from './context/EmployeeContext';
import ProtectedRoute from './components/common/ProtectedRoute';
import Login from './pages/auth/Login';
import ActivateAccount from './pages/auth/ActivateAccount';
import Website from './pages/website/Website';
import AppDownload from './pages/download/AppDownload';
import JobApply from './pages/careers/JobApply';
import AppShell from './components/layout/AppShell';
import MobileEmployeeLayout from './components/layout/MobileEmployeeLayout';

// Dashboards
import Dashboard from './pages/dashboard/Dashboard';
import TeamActivity from './pages/platform/TeamActivity';
import Logins from './pages/platform/Logins';
import EmployeeHistory from './pages/employees/EmployeeHistory';
import PlatformDashboard from './pages/platform/PlatformDashboard';
import LeadsCrm from './pages/leads/LeadsCrm';
import Messages from './components/messages/Messages';
const FieldTeam = React.lazy(() => import('./pages/field/FieldTeam'));
import SocialFeed from './pages/social/SocialFeed';

// Employees
import EmployeeList from './pages/employees/EmployeeList';
import AddEmployee from './pages/employees/AddEmployee';
import EmployeeProfile from './pages/employees/EmployeeProfile';
import IdCardStandaloneView from './pages/employees/IdCardStandaloneView';

import Attendance from './pages/attendance/Attendance';
import Leave from './pages/leave/Leave';
import QrPunchLandingPage from './pages/attendance/QrPunchLandingPage';

// Employee Portal
import { 
  EmployeeDashboard, 
  MyProfile, 
  MyAttendance, 
  MyLeave, 
  ApplyLeave,
  MyPayslips,
  MyDocuments,
  EmployeeDirectory,
  MySettings,
  More,
  EmployeeCalendar,
  Inbox, MyPerformance
} from './pages/employee';

// Management Modules
import Recruitment from './pages/management/recruitment/Recruitment';
// AI Interviews (admin portal) and the public page candidates open from their invite
const AiInterviews = React.lazy(() => import('./pages/aiInterviews/AiInterviews'));
const CandidateInterviewPage = React.lazy(() => import('./pages/aiInterviews/CandidateInterviewPage'));
const lazyPage = (el) => <React.Suspense fallback={<div style={{ padding: 24 }}>Loading…</div>}>{el}</React.Suspense>;
import Onboarding from './pages/management/onboarding/Onboarding';
import Performance from './pages/management/performance/Performance';

// Payroll V2
import Incentives from './pages/management/Incentives';
import MyRequests from './pages/employee/MyRequests';
import PlatformTable, { PLATFORM_PAGES } from './pages/platform/PlatformTable';
import PayrollLayout from './pages/payroll/PayrollLayout';
import PayrollOverview from './pages/payroll/PayrollOverview';
import PayrollRuns from './pages/payroll/PayrollRuns';
import EmployeePayroll from './pages/payroll/EmployeePayroll';
import SalaryStructures from './pages/payroll/SalaryStructures';
import Adjustments from './pages/payroll/Adjustments';
import PayrollSettings from './pages/payroll/PayrollSettings';

// Operations
import Assets from './pages/operations/Assets';
import Offboarding from './pages/operations/Offboarding';

// Employee Lifecycle
import EmployeeActions from './pages/lifecycle/EmployeeActions';
import EmployeeRelations from './pages/lifecycle/EmployeeRelations';
import FinalSettlement from './pages/lifecycle/FinalSettlement';

import AiAssistantPage from './pages/ai/AiAssistantPage';
import Reports from './pages/reports/Reports';
import Settings from './pages/settings/Settings';
import Documents from './pages/documents/Documents';

const Unauthorized = () => (
  <div style={{ padding: '40px', textAlign: 'center' }}>
    <h1>403 - Unauthorized</h1>
    <p>You do not have permission to view this page.</p>
  </div>
);

// The HR dashboard is for HR and managers; finance and payroll logins start on Payroll.
const DashboardRoute = () => {
  const { user } = useContext(AuthContext);
  const isHr = user?.roles?.some(r => ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'MANAGER'].includes(r));
  return isHr ? <Dashboard /> : <Navigate to="/app/payroll" replace />;
};

const RootRedirect = () => {
  const { user, loading } = useContext(AuthContext);
  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--bg-f8fafc)' }}>
        <div style={{ width: '32px', height: '32px', border: '3px solid var(--line-e2e8f0)', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  
  const userRoles = Array.isArray(user.roles) ? user.roles : (user.role ? [user.role] : []);

  if (userRoles.includes('SUPER_ADMIN') && !userRoles.includes('ORG_ADMIN')) {
    return <Navigate to="/platform/dashboard" replace />;
  }
  
  // If user is ONLY an employee (not admin/manager), redirect to employee portal
  const isOnlyEmployee = userRoles.includes('EMPLOYEE') && 
    !userRoles.includes('ORG_ADMIN') && 
    !userRoles.includes('HR_ADMIN') && 
    !userRoles.includes('MANAGER') &&
    !userRoles.includes('PAYROLL_MANAGER') &&
    !userRoles.includes('FINANCE');
  
  if (isOnlyEmployee) {
    return <Navigate to="/app/employee/dashboard" replace />;
  }
  
  return <Navigate to="/app/dashboard" replace />;
};

const RootHomeRoute = () => {
  const { user, loading } = useContext(AuthContext);

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--bg-f8fafc)' }}>
        <div style={{ width: '32px', height: '32px', border: '3px solid var(--line-e2e8f0)', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
      </div>
    );
  }

  // Check if running inside installed Mobile App (Capacitor Android/iOS, standalone PWA, mobile container, or app mode flag)
  const isCapacitorNative = Boolean(
    (typeof Capacitor !== 'undefined' && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform()) ||
    (typeof window !== 'undefined' && typeof window.Capacitor !== 'undefined' && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform())
  );

  const isStandalonePwa = typeof window !== 'undefined' && Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
    window.navigator?.standalone === true
  );

  const isAppContainer = typeof window !== 'undefined' && Boolean(
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:' ||
    (window.location.hostname === 'localhost' && !window.location.port) ||
    window.location.search.includes('platform=app') ||
    window.location.search.includes('app=true') ||
    localStorage.getItem('jmk_app_mode') === 'true' ||
    sessionStorage.getItem('jmk_app_mode') === 'true'
  );

  const isApp = isCapacitorNative || isStandalonePwa || isAppContainer;

  // Inside the mobile app: NEVER show the marketing website, show direct authentication page or dashboard
  if (isApp) {
    if (user) {
      return <RootRedirect />;
    }
    return <Navigate to="/login" replace />;
  }

  // On standard web browser: if logged in, go to dashboard; else show public website
  if (user) {
    return <RootRedirect />;
  }
  return <Website />;
};

const AppRoutes = () => {
  return (
    <Routes>
      {/* Public Product & Company Website (only in browser; mobile app redirects directly to login) */}
      <Route path="/" element={<RootHomeRoute />} />
      <Route path="/website" element={<Website />} />

      {/* Authentication & Onboarding Routes */}
      <Route path="/login" element={<Login defaultMode="signin" />} />
      <Route path="/signin" element={<Login defaultMode="signin" />} />
      <Route path="/signup" element={<Login defaultMode="signup" />} />
      <Route path="/register" element={<Login defaultMode="signup" />} />
      <Route path="/auth" element={<Login />} />
      <Route path="/activate" element={<ActivateAccount />} />
      <Route path="/download" element={<AppDownload />} />
      <Route path="/jobs/:id" element={<JobApply />} />
      <Route path="/interview/:token" element={lazyPage(<CandidateInterviewPage />)} />
      <Route path="/install" element={<AppDownload />} />
      <Route path="/qr/attendance" element={<QrPunchLandingPage />} />
      <Route path="/qr" element={<QrPunchLandingPage />} />
      <Route path="/attendance/punch" element={<QrPunchLandingPage />} />
      <Route path="/unauthorized" element={<Unauthorized />} />
      
      {/* Direct Portal Root Redirect */}
      <Route path="/portal" element={<RootRedirect />} />

      {/* Organization Routes */}
      <Route element={<ProtectedRoute allowedRoles={['ORG_ADMIN', 'HR_ADMIN', 'MANAGER', 'EMPLOYEE', 'PAYROLL_MANAGER', 'FINANCE']} />}>
        {/* Standalone ID Card View (outside AppShell) */}
        <Route path="/app/employees/:id/id-card" element={<IdCardStandaloneView />} />
        
        <Route path="/app" element={<AppShell />}>
          <Route path="dashboard" element={<DashboardRoute />} />
          <Route path="social" element={<SocialFeed />} />
          <Route path="employees" element={<EmployeeList />} />
          <Route path="employees/new" element={<AddEmployee />} />
          <Route path="employees/:id" element={<EmployeeProfile />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="leave" element={<Leave />} />
          {/* Payroll V2 */}
          <Route path="payroll" element={<PayrollLayout />}>
            <Route index element={<PayrollOverview />} />
            <Route path="overview" element={<PayrollOverview />} />
            <Route path="runs" element={<PayrollRuns />} />
            <Route path="employees" element={<EmployeePayroll />} />
            <Route path="structures" element={<SalaryStructures />} />
            <Route path="adjustments" element={<Adjustments />} />
            <Route path="settings" element={<PayrollSettings />} />
          </Route>
          <Route path="recruitment" element={<Recruitment />} />
          <Route path="ai-interviews/*" element={lazyPage(<AiInterviews />)} />
          <Route path="onboarding" element={<Onboarding />} />
          <Route path="performance" element={<Performance />} />
          <Route path="assets" element={<Assets />} />
          <Route path="offboarding" element={<Offboarding />} />
          <Route path="ai" element={<AiAssistantPage />} />
          <Route path="leads" element={<LeadsCrm />} />
          <Route path="messages" element={<Messages />} />
          <Route path="field-team" element={<React.Suspense fallback={<div style={{ padding: 24 }}>Loading…</div>}><FieldTeam /></React.Suspense>} />
          
          {/* New fully-built modules */}
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<Settings />} />
          <Route path="documents" element={<Documents />} />
          
          {/* Employee Lifecycle */}
          <Route path="lifecycle/actions" element={<EmployeeActions />} />
          <Route path="lifecycle/relations" element={<EmployeeRelations />} />
          <Route path="lifecycle/settlement" element={<FinalSettlement />} />
          
          {/* Employee Portal Routes */}
          <Route element={<MobileEmployeeLayout />}>
            <Route path="employee/dashboard" element={<EmployeeDashboard />} />
            <Route path="employee/social" element={<SocialFeed />} />
            <Route path="employee/profile" element={<MyProfile />} />
            <Route path="employee/attendance" element={<MyAttendance />} />
            <Route path="employee/roster" element={<Navigate to="/app/employee/attendance" replace />} />
            <Route path="employee/leave" element={<MyLeave />} />
            <Route path="employee/leave/apply" element={<ApplyLeave />} />
            <Route path="employee/calendar" element={<EmployeeCalendar />} />
            <Route path="employee/messages" element={<Messages />} />
            <Route path="employee/chat" element={<Navigate to="/app/employee/messages?g=1" replace />} />
            <Route path="employee/payslips" element={<MyPayslips />} />
            <Route path="employee/documents" element={<MyDocuments />} />
            <Route path="employee/requests" element={<MyRequests />} />
            <Route path="employee/directory" element={<EmployeeDirectory />} />
            <Route path="employee/ai" element={<AiAssistantPage />} />
            <Route path="employee/settings" element={<MySettings />} />
            <Route path="employee/more" element={<More />} />
            <Route path="employee/inbox" element={<Inbox />} />
            <Route path="employee/performance" element={<MyPerformance />} />
          </Route>
          
          <Route path="incentives" element={<Incentives />} />
        </Route>
      </Route>

      {/* HR and admins: one employee's full history */}
      <Route element={<ProtectedRoute allowedRoles={['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN']} />}>
        <Route path="/app/employee-history" element={<AppShell />}>
          <Route index element={<EmployeeHistory />} />
        </Route>
      </Route>

      {/* Developer only */}
      <Route element={<ProtectedRoute allowedRoles={['SUPER_ADMIN']} />}>
        <Route path="/app/team-activity" element={<AppShell />}>
          <Route index element={<TeamActivity />} />
        </Route>
        <Route path="/app/logins" element={<AppShell />}>
          <Route index element={<Logins />} />
        </Route>
      </Route>

      {/* Platform Routes */}
      <Route element={<ProtectedRoute allowedRoles={['SUPER_ADMIN']} />}>
        <Route path="/platform" element={<AppShell />}>
          <Route path="dashboard" element={<PlatformDashboard />} />
          <Route path="leads" element={<LeadsCrm />} />
          {Object.keys(PLATFORM_PAGES).map(page => <Route key={page} path={page} element={<PlatformTable key={page} page={page} />} />)}
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

import WhoAreYouCard from './components/presence/WhoAreYouCard';
import CreatePasswordGate from './components/auth/CreatePasswordGate';
import AppUpdatePrompt from './components/app/AppUpdatePrompt';

const App = () => {
  return (
    <AuthProvider>
      <Router>
        <CreatePasswordGate />
        <WhoAreYouCard />
        <AppUpdatePrompt />
        <AppRoutes />
      </Router>
    </AuthProvider>
  );
};

export default App;

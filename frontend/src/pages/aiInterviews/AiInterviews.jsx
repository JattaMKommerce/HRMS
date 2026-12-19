import { Navigate, Route, Routes } from 'react-router-dom';
import './aib.css';
import { AiInterviewAuthProvider, useAuth } from './lib/auth';
import { Loading, Notice, ToastProvider } from './components/ui';
import Layout from './components/Layout';
import Dashboard from './pages/admin/Dashboard';
import Candidates from './pages/admin/Candidates';
import Completed from './pages/admin/Completed';
import ImportCandidates from './pages/admin/ImportCandidates';
import Roles from './pages/admin/Roles';
import RolePage from './pages/admin/RolePage';
import InterviewReport from './pages/admin/InterviewReport';
import AuditLog from './pages/admin/AuditLog';
import Settings from './pages/admin/Settings';

function Gate({ children, perm }) {
  const { user, ready, error, can } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Notice tone="error">{error?.status === 403 ? 'Your role does not have access to AI interviews.' : error?.message || 'Could not load AI interviews.'}</Notice>;
  if (perm && !can(perm)) return <Navigate to="/app/ai-interviews" replace />;
  return <Layout>{children}</Layout>;
}

/** AI Interviews in the HRMS admin portal, at /app/ai-interviews/*. */
export default function AiInterviews() {
  return (
    <div className="aib">
      <ToastProvider>
        <AiInterviewAuthProvider>
          <Routes>
            <Route index element={<Gate><Dashboard /></Gate>} />
            <Route path="candidates" element={<Gate><Candidates /></Gate>} />
            <Route path="completed" element={<Gate><Completed /></Gate>} />
            <Route path="candidates/import" element={<Gate perm="invite"><ImportCandidates /></Gate>} />
            <Route path="interviews/:id" element={<Gate><InterviewReport /></Gate>} />
            <Route path="roles" element={<Gate><Roles /></Gate>} />
            <Route path="roles/:id" element={<Gate><RolePage /></Gate>} />
            <Route path="question-sets" element={<Navigate to="/app/ai-interviews/roles" replace />} />
            <Route path="question-sets/:id" element={<Gate><RolePage /></Gate>} />
            <Route path="audit" element={<Gate perm="view_audit"><AuditLog /></Gate>} />
            <Route path="settings" element={<Gate><Settings /></Gate>} />
            <Route path="*" element={<Navigate to="/app/ai-interviews" replace />} />
          </Routes>
        </AiInterviewAuthProvider>
      </ToastProvider>
    </div>
  );
}

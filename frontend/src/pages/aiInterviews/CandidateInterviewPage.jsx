import './aib.css';
import { ToastProvider } from './components/ui';
import CandidateInterview from './pages/candidate/Interview';

/** The public page a candidate opens from their invite email: /interview/:token (no HRMS sign-in). */
export default function CandidateInterviewPage() {
  return (
    <div className="aib cand-root">
      <ToastProvider>
        <CandidateInterview />
      </ToastProvider>
    </div>
  );
}

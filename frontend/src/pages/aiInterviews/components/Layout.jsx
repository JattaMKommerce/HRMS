import { NavLink } from 'react-router-dom';
import { Briefcase, CheckCircle2, Home, ScrollText, Settings, Users, Video } from 'lucide-react';
import { useAuth } from '../lib/auth';

export const BASE = '/app/ai-interviews';

/** Section tabs for AI Interviews; the HRMS shell around it keeps its own sidebar and header. */
export default function Layout({ children }) {
  const { can } = useAuth();
  const main = [
    { to: BASE, label: 'Home', icon: Home, end: true },
    { to: `${BASE}/roles`, label: 'Roles', icon: Briefcase },
    { to: `${BASE}/candidates`, label: 'Candidates', icon: Users },
    { to: `${BASE}/completed`, label: 'Completed interviews', icon: CheckCircle2 },
  ];
  const side = [can('view_audit') && { to: `${BASE}/audit`, label: 'Activity log', icon: ScrollText }, { to: `${BASE}/settings`, label: 'Settings', icon: Settings }].filter(Boolean);
  const link = ({ to, label, icon: Icon, end }) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => (isActive ? 'active' : '')}>
      <Icon size={15} />
      {label}
    </NavLink>
  );
  return (
    <div className="aib-main">
      <nav className="aib-tabs" aria-label="AI Interviews">
        <span className="aib-title">
          <Video size={18} /> AI Interviews
        </span>
        {main.map(link)}
        <span className="spacer" />
        {side.map(link)}
      </nav>
      {children}
    </div>
  );
}

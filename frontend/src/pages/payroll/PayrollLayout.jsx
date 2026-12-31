import React, { useContext } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import '../../components/records/Records.css';
import './PayrollLayout.css';

const PAYROLL = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN', 'PAYROLL_MANAGER'];
const TABS = [
  ['/app/payroll', 'Overview'],
  ['/app/payroll/runs', 'Payroll runs'],
  ['/app/payroll/adjustments', 'Bonuses & adjustments'],
  ['/app/payroll/employees', 'Payslips'],
  ['/app/payroll/structures', 'Salary structures', PAYROLL],
  ['/app/payroll/settings', 'Settings', ['SUPER_ADMIN', 'ORG_ADMIN']]
];

export default function PayrollLayout() {
  const { user } = useContext(AuthContext);
  return (
    <div className="rec payroll-v2-container">
      <nav className="rec-tabs hide-on-print" aria-label="Payroll">
        {TABS.filter(([, , roles]) => !roles || user?.roles?.some(r => roles.includes(r))).map(([to, label]) => <NavLink key={to} to={to} end>{label}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}

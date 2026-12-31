import React, { useCallback, useState } from 'react';
import api from '../../services/api';
import { Badge, Message, matches, useRecords } from '../../components/records/Records';
import { formatDateTime, formatDay } from '../../utils/dateTime';

const text = (key, label) => ({ key, label });
const num = (key, label) => ({ key, label, show: v => Number(v || 0).toLocaleString('en-IN'), num: true });
const when = (key, label) => ({ key, label, show: v => formatDateTime(v) });
const badge = (key, label) => ({ key, label, show: v => <Badge>{String(v ?? '')}</Badge> });
const active = { key: 'is_active', label: 'Status', show: v => <Badge>{v ? 'Active' : 'Off'}</Badge> };
const words = (key, label) => ({ key, label, show: v => { const s = String(v || '').replace(/_/g, ' ').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); } });
const checks = [text('check', 'Check'), badge('status', 'Status'), text('detail', 'Detail')];

export const PLATFORM_PAGES = {
  organizations: ['Organizations', [text('name', 'Company'), badge('status', 'Status'), num('employees', 'Employees'), num('logins', 'Logins'), text('email', 'Email'), when('created_at', 'Added')]],
  subscriptions: ['Subscriptions', [text('company', 'Company'), text('plan', 'Plan'), badge('status', 'Status'), text('billing_cycle', 'Billing'), { key: 'current_period_end', label: 'Renews', show: v => formatDay(v) }]],
  payments: ['Payments', [text('company', 'Company'), num('amount', 'Amount'), text('currency', 'Currency'), badge('status', 'Status'), text('payment_method', 'Method'), when('created_at', 'Date')]],
  plans: ['Plans', [text('name', 'Plan'), num('price_monthly', 'Per month'), num('price_annual', 'Per year'), num('max_employees', 'Employees allowed'), num('max_admins', 'Admins allowed'), active]],
  features: ['Feature Management', [text('name', 'Feature'), text('description', 'Description'), active]],
  'ai-usage': ['AI Usage', [text('name', 'Person'), text('company', 'Company'), num('requests', 'Requests'), when('last_used', 'Last used')]],
  health: ['System Health', [...checks, when('at', 'Last ran')]],
  audit: ['Audit Logs', [when('created_at', 'When'), text('name', 'Who'), words('action', 'What'), words('entity_type', 'Record'), text('entity_id', 'Record no.'), text('company', 'Company')]],
  settings: ['Platform Settings', checks]
};

/** Developer pages: one table per topic, read straight from the database. */
export default function PlatformTable({ page }) {
  const [title, columns] = PLATFORM_PAGES[page];
  const load = useCallback(() => api.get(`/platform-admin/${page}`), [page]);
  const { rows, message, reload } = useRecords(load);
  const [search, setSearch] = useState('');
  const shown = (rows || []).filter(r => matches(search, ...Object.values(r)));
  return (
    <div className="rec">
      <div className="rec-head"><h1>{title}</h1><button type="button" className="rec-btn" onClick={reload}>Refresh</button></div>
      <Message value={message} />
      <div className="rec-card">
        <div className="rec-filters"><input aria-label="Search" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div className="rec-scroll">
          <table className="rec-table">
            <thead><tr>{columns.map(c => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
            <tbody>
              {!shown.length && <tr><td colSpan={columns.length} className="rec-empty">{rows === null ? 'Loading…' : rows.length ? 'Nothing matches your search.' : 'Nothing recorded yet.'}</td></tr>}
              {shown.map((r, i) => <tr key={i}>{columns.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{c.show ? c.show(r[c.key]) : r[c.key]}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

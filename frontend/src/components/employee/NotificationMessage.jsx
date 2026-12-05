import React, { useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { getNotificationMeta, formatFullDate, notificationTarget, sectionName } from './notificationMeta';

/**
 * One notification opened like a message in an inbox: subject, date, full text, and a button to
 * the screen it is about. Messages from HR read as a short letter (greeting and sign-off).
 */
export default function NotificationMessage({ item, onBack, onNavigate, compact = false }) {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  if (!item) return null;

  const meta = getNotificationMeta(item);
  const Icon = meta.icon;
  const target = notificationTarget(item);
  const fromHr = meta.tag !== 'Social Feed';
  const firstName = user?.first_name || (user?.name ? user.name.split(' ')[0] : '');

  const open = () => {
    onNavigate?.();
    navigate(target);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {onBack && (
        <div style={{ padding: compact ? '10px 14px' : '12px 20px', borderBottom: '1px solid #f1f5f9' }}>
          <button type="button" onClick={onBack}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none', background: 'none',
              color: '#2563eb', fontSize: '13px', fontWeight: 600, cursor: 'pointer', padding: '4px 0' }}>
            <ArrowLeft size={16} /> All notifications
          </button>
        </div>
      )}

      <div style={{ flex: 1, overflowY: 'auto', padding: compact ? '18px 18px 24px' : '24px 28px 32px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: meta.bgColor, color: meta.textColor,
            border: `1px solid ${meta.borderColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Icon size={19} strokeWidth={2.2} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: meta.textColor }}>
              {meta.tag}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              {fromHr ? 'From HR' : 'JMK Social'} · {formatFullDate(item.created_at)}
            </div>
          </div>
        </div>

        <h2 style={{ margin: '0 0 18px', fontSize: compact ? '17px' : '20px', lineHeight: 1.35, fontWeight: 700, color: '#0f172a' }}>
          {item.title}
        </h2>

        <div style={{ fontSize: '14px', lineHeight: 1.7, color: '#334155', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {fromHr && <p style={{ margin: '0 0 12px' }}>Dear {firstName || 'colleague'},</p>}
          <p style={{ margin: 0 }}>{item.message}</p>
          {fromHr && <p style={{ margin: '18px 0 0' }}>Regards,<br />HR Team</p>}
        </div>

        {target && (
          <button type="button" onClick={open}
            style={{ marginTop: '24px', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 16px',
              border: 'none', borderRadius: '8px', background: '#2563eb', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
            Open {sectionName(target)} <ChevronRight size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { MapPin, Battery, ShieldCheck, Clock } from 'lucide-react';
import { startFieldTracking, answerConsent } from '../../utils/fieldTracker';

/**
 * Runs location sharing for employees HR has asked to share (field / sales staff),
 * and asks for their agreement first. Shows nothing for everyone else.
 */
export default function LocationConsent() {
  const [status, setStatus] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => startFieldTracking(setStatus), []);

  const needsAnswer = status?.tracking_enabled && !status?.consent_given && !dismissed;

  const answer = async (accepted) => {
    setSaving(true);
    try {
      const s = await answerConsent(accepted);
      if (s) setStatus(s);
    } finally {
      setSaving(false);
      setDismissed(true);
    }
  };

  if (status?.permissionDenied && status?.tracking_enabled && status?.consent_given) {
    return (
      <div style={banner}>
        <MapPin size={16} /> Location permission is off. Open phone Settings › Apps › JMK HRMS › Location and choose “Allow all the time”.
      </div>
    );
  }
  if (!needsAnswer) return null;

  return (
    <div style={backdrop} role="dialog" aria-modal="true" aria-labelledby="loc-consent-title">
      <div style={sheet}>
        <div style={iconWrap}><MapPin size={26} color="#16a34a" /></div>
        <h3 id="loc-consent-title" style={{ margin: '0 0 6px', fontSize: 19 }}>Share your location while on duty?</h3>
        <p style={{ margin: '0 0 14px', color: 'var(--ink-475569)', fontSize: 14, lineHeight: 1.5 }}>
          HR has asked field team members to share location so visits and travel can be planned and you can be reached in an emergency.
        </p>
        <ul style={list}>
          <li><Clock size={16} /> Only between punch in and punch out. It stops when you punch out.</li>
          <li><Battery size={16} /> Battery level is shared too, so HR knows if your phone is about to die.</li>
          <li><ShieldCheck size={16} /> Seen only by HR and your manager. History is deleted automatically after 90 days.</li>
        </ul>
        <button type="button" disabled={saving} onClick={() => answer(true)} style={primary}>Agree and share</button>
        <button type="button" disabled={saving} onClick={() => answer(false)} style={secondary}>Not now</button>
        <p style={{ margin: '10px 0 0', color: '#94a3b8', fontSize: 12, textAlign: 'center' }}>
          Android will ask for location permission. Choose “Allow all the time” so it works with the screen off.
        </p>
      </div>
    </div>
  );
}

const backdrop = { position: 'fixed', inset: 0, zIndex: 2500, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' };
const sheet = { width: '100%', maxWidth: 440, background: 'var(--bg-ffffff)', borderRadius: '22px 22px 0 0', padding: '22px 20px calc(20px + env(safe-area-inset-bottom))', color: 'var(--ink-0f172a)' };
const iconWrap = { width: 52, height: 52, borderRadius: 16, background: 'var(--bg-dcfce7)', display: 'grid', placeItems: 'center', marginBottom: 12 };
const list = { listStyle: 'none', padding: 0, margin: '0 0 18px', display: 'grid', gap: 10, fontSize: 13.5, color: 'var(--ink-334155)' };
const primary = { width: '100%', padding: 14, border: 0, borderRadius: 12, background: '#16a34a', color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer', marginBottom: 8 };
const secondary = { width: '100%', padding: 12, border: '1px solid var(--line-cbd5e1)', borderRadius: 12, background: 'var(--bg-ffffff)', color: 'var(--ink-0f172a)', fontSize: 14, fontWeight: 600, cursor: 'pointer' };
const banner = { position: 'fixed', left: 12, right: 12, top: 'calc(env(safe-area-inset-top) + 8px)', zIndex: 2400, display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 12, background: 'var(--bg-fef3c7)', color: 'var(--ink-92400e)', fontSize: 13, boxShadow: '0 6px 18px rgba(15,23,42,0.15)' };

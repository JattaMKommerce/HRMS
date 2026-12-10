import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Download, Sparkles, X } from 'lucide-react';
import { getApiBaseUrl } from '../../services/api';
import './AppUpdatePrompt.css';

const SNOOZE_KEY = 'jmk_update_snooze';
const SNOOZE_MS = 12 * 60 * 60 * 1000;

/**
 * Android app only: compares the installed versionCode with the latest release on the server and,
 * when newer, offers a one-tap update. The APK is signed with the same key, so Android installs it
 * over the old app and every login and setting stays as it was.
 */
export default function AppUpdatePrompt() {
  const [release, setRelease] = useState(null);
  const [installed, setInstalled] = useState('');

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return undefined;
    let cancelled = false;

    const check = async () => {
      try {
        const info = await CapApp.getInfo();
        const current = Number(info.build) || 0;
        const res = await fetch(`${getApiBaseUrl()}/app-version?t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        const latest = Number(data.latestVersionCode) || 0;
        if (cancelled || !current || latest <= current) { setRelease(null); return; }
        const snooze = JSON.parse(localStorage.getItem(SNOOZE_KEY) || 'null');
        if (!data.forceUpdate && snooze && snooze.code === latest && Date.now() - snooze.at < SNOOZE_MS) return;
        setInstalled(info.version);
        setRelease(data);
      } catch { /* offline: try again next time the app opens */ }
    };

    check();
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => { if (isActive) check(); });
    return () => { cancelled = true; sub.then(h => h.remove()).catch(() => {}); };
  }, []);

  if (!release) return null;

  const later = () => {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify({ code: release.latestVersionCode, at: Date.now() }));
    setRelease(null);
  };
  // Leaving the app's own pages hands the link to the phone's browser, which downloads the APK;
  // tapping the finished download installs it over this version.
  const update = () => { window.location.href = release.apkUrl; };
  const notes = Array.isArray(release.notes) && release.notes.length ? release.notes : [release.releaseNotes].filter(Boolean);

  return (
    <div className="upd-backdrop" role="dialog" aria-modal="true" aria-labelledby="upd-title">
      <div className="upd-sheet">
        {!release.forceUpdate && <button className="upd-close" onClick={later} aria-label="Later"><X size={18} /></button>}
        <div className="upd-icon"><Sparkles size={22} /></div>
        <h2 id="upd-title">Update available</h2>
        <p className="upd-sub">Version {release.latestVersion} is ready{installed ? ` (you have ${installed})` : ''}.</p>
        {notes.length > 0 && (
          <ul className="upd-notes">{notes.map(n => <li key={n}>{n}</li>)}</ul>
        )}
        <p className="upd-hint">Tap update, then open the download and tap <b>Update</b>. You stay signed in; nothing needs uninstalling.</p>
        <button className="upd-go" onClick={update}><Download size={18} /> Update now</button>
        {!release.forceUpdate && <button className="upd-later" onClick={later}>Later</button>}
      </div>
    </div>
  );
}

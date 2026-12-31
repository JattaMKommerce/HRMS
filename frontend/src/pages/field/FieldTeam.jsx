import { formatTime } from '../../utils/dateTime';
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, CircleMarker, Polyline, Tooltip, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin, Battery, BatteryLow, BatteryCharging, RefreshCw, Camera, Clock, AlertTriangle,
  Navigation, X, ShieldCheck, Users
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { fieldTeamApi } from '../../services/fieldTeamApi';
import ExportMenu from '../../components/common/ExportMenu';
import './FieldTeam.css';

// Where a person's location on the map comes from, in words.
const sourceLabel = (e) => (e.location_source === 'punch_in' ? 'punch-in location' : e.location_source === 'punch_out' ? 'punch-out location' : 'seen');
const sharingText = (e) => {
  if (!e.tracking_enabled) return e.location_source ? `${sourceLabel(e)} ${ago(e.minutes_since_update)}` : 'Not sharing';
  if (!e.consent_given) return 'Waiting for them to agree in the app';
  if (!e.on_duty) return 'Agreed · shares when punched in';
  if (e.location_source === 'live') return `Live · seen ${ago(e.minutes_since_update)}`;
  return e.location_source ? `${sourceLabel(e)} · live location not received yet` : 'No location received yet';
};
const sharingHelp = (e) => {
  if (e.tracking_enabled && !e.consent_given) return 'Ask them to open the JMK HRMS app and tap "Agree and share".';
  if (e.tracking_enabled && e.on_duty && e.location_source !== 'live') return 'If this lasts more than 10 minutes, ask them to allow location for JMK HRMS (Allow all the time) in phone Settings.';
  return '';
};

const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '&copy; OpenStreetMap contributors';
const INDIA_CENTER = [20.5937, 78.9629];
const ADMIN_ROLES = ['SUPER_ADMIN', 'ORG_ADMIN', 'HR_ADMIN'];

const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const fmtTime = (v) => (v ? formatTime(v) : '');
const ago = (mins) => {
  if (mins === null || mins === undefined) return 'never';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`;
  return `${Math.floor(mins / 1440)} d ago`;
};
const mapsLink = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

function FitTo({ points }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView(points[0], 15);
    else map.fitBounds(points, { padding: [40, 40], maxZoom: 16 });
  }, [map, points]);
  return null;
}

function BatteryBadge({ level, charging }) {
  if (level === null || level === undefined) return <span className="ft-muted">–</span>;
  const low = level <= 15;
  const Icon = charging ? BatteryCharging : low ? BatteryLow : Battery;
  return (
    <span className={`ft-battery ${low && !charging ? 'low' : ''}`}>
      <Icon size={15} /> {level}%
    </span>
  );
}

/** Selfie loaded with the signed-in user's token (photos are never public). */
function SelfieThumb({ logId, onOpen }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let alive = true;
    fieldTeamApi.getSelfie(logId)
      .then(res => { url = URL.createObjectURL(res.data); if (alive) setSrc(url); })
      .catch(() => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [logId]);
  if (!src) return <div className="ft-thumb ft-thumb-empty"><Camera size={16} /></div>;
  return <img className="ft-thumb" src={src} alt="Punch selfie" onClick={() => onOpen(src)} />;
}

export default function FieldTeam() {
  const { user } = useContext(AuthContext);
  const isAdmin = (user?.roles || []).some(r => ADMIN_ROLES.includes(r));
  const [tab, setTab] = useState('live');
  const [date, setDate] = useState(todayIst());
  const [live, setLive] = useState([]);
  const [punches, setPunches] = useState([]);
  const [policy, setPolicy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [selected, setSelected] = useState(null);
  const [trail, setTrail] = useState([]);
  const [photo, setPhoto] = useState('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    setError('');
    try {
      const [l, p, pol] = await Promise.all([
        fieldTeamApi.getLive(),
        fieldTeamApi.getPunches(date),
        fieldTeamApi.getPunchPolicy()
      ]);
      setLive(l.data?.data || []);
      setPunches(p.data?.data || []);
      setPolicy(pol.data?.data || null);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the field team.');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!selected) { setTrail([]); return; }
    fieldTeamApi.getTrail(selected.employee_id, date)
      .then(res => setTrail((res.data?.data?.points || []).map(p => [Number(p.latitude), Number(p.longitude)])))
      .catch(() => setTrail([]));
  }, [selected, date]);

  const located = useMemo(() => live.filter(e => e.latitude !== null && e.latitude !== undefined), [live]);
  const visible = useMemo(() => live.filter(e => {
    if (filter === 'duty') return e.on_duty;
    if (filter === 'tracked') return e.tracking_enabled;
    if (filter === 'issues') return e.stale || (e.battery_level !== null && e.battery_level <= 15);
    return true;
  }), [live, filter]);
  const mapPoints = useMemo(() => {
    if (trail.length) return trail;
    return located.map(e => [Number(e.latitude), Number(e.longitude)]);
  }, [located, trail]);

  const stats = useMemo(() => ({
    onDuty: live.filter(e => e.on_duty).length,
    tracked: live.filter(e => e.tracking_enabled).length,
    lowBattery: live.filter(e => e.on_duty && e.battery_level !== null && e.battery_level <= 15).length,
    stale: live.filter(e => e.stale).length,
    late: new Set(punches.filter(p => p.day_status === 'late').map(p => p.employee_id)).size
  }), [live, punches]);

  const toggleTracking = async (emp) => {
    try {
      await fieldTeamApi.setTracking(emp.employee_id, !emp.tracking_enabled);
      setLive(list => list.map(e => (e.employee_id === emp.employee_id ? { ...e, tracking_enabled: !e.tracking_enabled } : e)));
      setToast(!emp.tracking_enabled ? `Location sharing requested from ${emp.name}. They will be asked to agree in the app.` : `Location sharing turned off for ${emp.name}.`);
    } catch (err) {
      setToast(err.response?.data?.message || 'Could not change location sharing.');
    }
  };

  const savePolicy = async (change) => {
    try {
      const res = await fieldTeamApi.savePunchPolicy(change);
      setPolicy(res.data?.data);
      setToast('Punch rules saved');
    } catch (err) {
      setToast(err.response?.data?.message || 'Could not save punch rules.');
    }
  };

  const liveColumns = [
    { key: 'name', label: 'Employee' },
    { key: 'employee_code', label: 'Code' },
    { key: 'department', label: 'Department' },
    { key: 'on_duty', label: 'On duty', format: (v) => (v ? 'Yes' : 'No') },
    { key: 'battery_level', label: 'Battery %', numeric: true },
    { key: 'minutes_since_update', label: 'Last seen', format: (v) => ago(v) },
    { key: 'latitude', label: 'Latitude', numeric: true },
    { key: 'longitude', label: 'Longitude', numeric: true },
    { key: 'tracking_enabled', label: 'Sharing location', format: (v) => (v ? 'Yes' : 'No') }
  ];
  const punchColumns = [
    { key: 'name', label: 'Employee', value: (p) => `${p.first_name || ''} ${p.last_name || ''}`.trim() },
    { key: 'employee_code', label: 'Code' },
    { key: 'log_type', label: 'Punch', format: (v) => (v === 'check_out' ? 'Out' : 'In') },
    { key: 'log_time', label: 'Time', format: fmtTime },
    { key: 'day_status', label: 'Day status' },
    { key: 'late_minutes', label: 'Late (min)', numeric: true },
    { key: 'source', label: 'Source' },
    { key: 'location', label: 'Location', value: (p) => (p.location_lat ? `${Number(p.location_lat).toFixed(5)}, ${Number(p.location_lng).toFixed(5)}` : '') },
    { key: 'has_selfie', label: 'Selfie', format: (v) => (v ? 'Yes' : 'No') }
  ];

  return (
    <div className="ft-page">
      {toast && <div className="ft-toast" role="status">{toast}</div>}
      {photo && (
        <div className="ft-photo-backdrop" onClick={() => setPhoto('')}>
          <img src={photo} alt="Punch selfie" />
          <button type="button" aria-label="Close"><X size={20} /></button>
        </div>
      )}

      <header className="ft-header">
        <div>
          <h1>Field team</h1>
          <p>Live location, battery and punch photos of employees on duty. Locations are only recorded while someone is punched in and has agreed to share.</p>
        </div>
        <div className="ft-header-actions">
          <input type="date" value={date} max={todayIst()} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
          <button type="button" className="ft-btn" onClick={load}><RefreshCw size={14} /> Refresh</button>
          <ExportMenu
            title={tab === 'live' ? 'Field team — live' : `Punches ${date}`}
            fileName={tab === 'live' ? `field_team_${todayIst()}` : `punches_${date}`}
            columns={tab === 'live' ? liveColumns : punchColumns}
            rows={tab === 'live' ? visible : punches}
            onDone={setToast}
            onError={setToast}
          />
        </div>
      </header>

      <section className="ft-stats">
        <div><Users size={18} /><strong>{stats.onDuty}</strong><span>on duty now</span></div>
        <div><Navigation size={18} /><strong>{stats.tracked}</strong><span>sharing location</span></div>
        <div className={stats.late ? 'warn' : ''}><Clock size={18} /><strong>{stats.late}</strong><span>late on {date === todayIst() ? 'today' : date}</span></div>
        <div className={stats.lowBattery ? 'warn' : ''}><BatteryLow size={18} /><strong>{stats.lowBattery}</strong><span>low battery</span></div>
        <div className={stats.stale ? 'warn' : ''}><AlertTriangle size={18} /><strong>{stats.stale}</strong><span>no update 30+ min</span></div>
      </section>

      {isAdmin && policy && (
        <section className="ft-policy">
          <ShieldCheck size={18} />
          <span>Every punch needs:</span>
          <label><input type="checkbox" checked={policy.selfie_required} onChange={(e) => savePolicy({ selfie_required: e.target.checked })} /> Selfie</label>
          <label><input type="checkbox" checked={policy.location_required} onChange={(e) => savePolicy({ location_required: e.target.checked })} /> GPS location</label>
        </section>
      )}

      <div className="ft-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'live'} className={tab === 'live' ? 'active' : ''} onClick={() => setTab('live')}>
          <MapPin size={15} /> Live map
        </button>
        <button type="button" role="tab" aria-selected={tab === 'punches'} className={tab === 'punches' ? 'active' : ''} onClick={() => setTab('punches')}>
          <Camera size={15} /> Punches &amp; selfies ({punches.length})
        </button>
      </div>

      {error && <div className="ft-error">{error}</div>}

      {tab === 'live' ? (
        <div className="ft-live">
          <div className="ft-map">
            <MapContainer center={INDIA_CENTER} zoom={5} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
              <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
              <FitTo points={mapPoints} />
              {trail.length > 1 && <Polyline positions={trail} pathOptions={{ color: 'var(--ink-2563eb)', weight: 4, opacity: 0.8 }} />}
              {located.map(e => (
                <CircleMarker
                  key={e.employee_id}
                  center={[Number(e.latitude), Number(e.longitude)]}
                  radius={selected?.employee_id === e.employee_id ? 11 : 8}
                  pathOptions={{
                    color: '#fff', weight: 2, fillOpacity: 0.95,
                    fillColor: !e.on_duty ? '#94a3b8' : e.stale ? '#f59e0b' : '#16a34a'
                  }}
                  eventHandlers={{ click: () => setSelected(e) }}
                >
                  <Tooltip direction="top" offset={[0, -6]}>
                    <strong>{e.name}</strong><br />
                    {e.on_duty ? 'On duty' : 'Off duty'} · {sourceLabel(e)} {ago(e.minutes_since_update)}
                    {e.battery_level !== null && e.battery_level !== undefined ? ` · ${e.battery_level}%` : ''}
                  </Tooltip>
                </CircleMarker>
              ))}
            </MapContainer>
            {selected && (
              <div className="ft-trail-chip">
                Trail of <strong>{selected.name}</strong> on {date}: {trail.length} point{trail.length === 1 ? '' : 's'}
                <button type="button" onClick={() => setSelected(null)} aria-label="Clear"><X size={14} /></button>
              </div>
            )}
          </div>

          <div className="ft-list">
            <div className="ft-filters">
              {[['all', 'All'], ['duty', 'On duty'], ['tracked', 'Sharing'], ['issues', 'Needs attention']].map(([k, l]) => (
                <button key={k} type="button" className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{l}</button>
              ))}
            </div>
            {loading && <div className="ft-empty">Loading…</div>}
            {!loading && visible.length === 0 && <div className="ft-empty">Nobody matches this filter.</div>}
            {visible.map(e => (
              <div
                key={e.employee_id}
                className={`ft-person ${selected?.employee_id === e.employee_id ? 'selected' : ''}`}
                onClick={() => e.latitude !== null && setSelected(e)}
              >
                <div className="ft-person-main">
                  <div className="ft-person-name">
                    <span className={`ft-dot ${e.on_duty ? (e.stale ? 'amber' : 'green') : 'grey'}`} />
                    <strong>{e.name}</strong>
                    <span className="ft-muted">{e.employee_code}</span>
                  </div>
                  <div className="ft-person-meta">
                    <span>{e.on_duty ? 'On duty' : 'Off duty'}</span>
                    <span>·</span>
                    <span title={sharingHelp(e)}>{sharingText(e)}</span>
                    {e.latitude !== null && e.latitude !== undefined && (
                      <a href={mapsLink(e.latitude, e.longitude)} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()}>Open map</a>
                    )}
                  </div>
                </div>
                <BatteryBadge level={e.battery_level} charging={Boolean(e.is_charging)} />
                <label className="ft-switch" title="Ask this employee to share location while on duty" onClick={(ev) => ev.stopPropagation()}>
                  <input type="checkbox" checked={e.tracking_enabled} onChange={() => toggleTracking(e)} />
                  <span />
                </label>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="ft-punches">
          {punches.length === 0 && !loading && <div className="ft-empty">No punches on {date}.</div>}
          {punches.map(p => (
            <div key={p.id} className="ft-punch">
              {p.has_selfie ? <SelfieThumb logId={p.id} onOpen={setPhoto} /> : <div className="ft-thumb ft-thumb-empty" title="No selfie"><Camera size={16} /></div>}
              <div className="ft-punch-main">
                <strong>{p.first_name} {p.last_name}</strong> <span className="ft-muted">{p.employee_code}</span>
                <div className="ft-person-meta">
                  <span className={`ft-tag ${p.log_type === 'check_out' ? 'out' : 'in'}`}>{p.log_type === 'check_out' ? 'Out' : 'In'}</span>
                  <span>{fmtTime(p.log_time)}</span>
                  {p.log_type === 'check_in' && p.day_status === 'late' && p.late_minutes > 0 && <span className="ft-tag late">{p.late_minutes} min late</span>}
                  <span className="ft-muted">{p.source}</span>
                </div>
              </div>
              {p.location_lat ? (
                <a className="ft-btn" href={mapsLink(p.location_lat, p.location_lng)} target="_blank" rel="noreferrer">
                  <MapPin size={14} /> {p.location_accuracy_m ? `±${Math.round(p.location_accuracy_m)} m` : 'Map'}
                </a>
              ) : <span className="ft-muted">No GPS</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

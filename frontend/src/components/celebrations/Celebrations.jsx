import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, Cake, Heart, Star } from 'lucide-react';
import api, { getFileUrl } from '../../services/api';
import { formatDateTime, formatDay, formatTime, yearsText } from '../../utils/dateTime';
import './Celebrations.css';

const ICON = { birthday: Cake, work_anniversary: Award, wedding_anniversary: Heart };
const LABEL = { birthday: 'Birthday', work_anniversary: 'Work anniversary', wedding_anniversary: 'Wedding anniversary' };

const wishFor = (e) => {
  if (e.kind === 'birthday') return { title: `Happy Birthday, ${e.name}!`, text: 'The whole Jatta Family wishes you a wonderful day and a great year ahead.' };
  if (e.kind === 'wedding_anniversary') return { title: `Happy Wedding Anniversary, ${e.name}!`, text: 'The whole Jatta Family wishes you both many more happy years together.' };
  return { title: `Congratulations, ${e.name}!`, text: `${yearsText(e.years)} successfully completed with the Jatta Family. Thank you for your contribution.` };
};

function Face({ name, photo }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken) return <img className="cel-face" src={getFileUrl(photo)} alt="" onError={() => setBroken(true)} />;
  return <span className="cel-face">{(name || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()}</span>;
}

function List({ rows, render, empty }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="cel-empty">{empty}</p>;
  return (
    <>
      <ul className="cel-list">{(all ? rows : rows.slice(0, 4)).map(render)}</ul>
      {rows.length > 4 && <button type="button" className="cel-link" onClick={() => setAll(v => !v)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>}
    </>
  );
}

/** Today's date, day and time in India, kept current. */
function Now() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  return <time dateTime={now.toISOString()}>{now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, {formatTime(now)}</time>;
}

/** Today's wishes, what is coming up, years completed and achievements. Shown to everyone in the company. */
export default function Celebrations({ feedPath, employeeId }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);

  useEffect(() => {
    let live = true;
    api.get('/celebrations').then(res => { if (live) setData(res.data?.data || null); }).catch(() => {});
    return () => { live = false; };
  }, []);

  if (!data) return null;

  return (
    <div className="cel">
      <div className="cel-head"><h2>Celebrations</h2><Now /></div>
      {data.today_events.map(e => {
        const Icon = ICON[e.kind];
        const wish = wishFor(e);
        const mine = employeeId && Number(employeeId) === Number(e.employee_id);
        return (
          <section key={`${e.kind}-${e.employee_id}`} className={`cel-wish ${e.kind}`}>
            <Face name={e.name} photo={e.photo} />
            <div className="cel-wish-main">
              <span className="cel-kind"><Icon size={14} /> {LABEL[e.kind]} · Today, {formatDay(e.date)}{e.wished_at ? ` · wish sent at ${formatTime(e.wished_at)}` : ''}</span>
              <h3>{wish.title}</h3>
              <p>{wish.text}</p>
            </div>
            {!mine && <button type="button" className="cel-btn" onClick={() => navigate(feedPath)}>Post a wish</button>}
          </section>
        );
      })}

      <section className="cel-card">
        <div>
          <h3 className="cel-title"><Cake size={16} /> Upcoming celebrations</h3>
          <List rows={data.upcoming} empty="No celebrations in the next 30 days." render={e => {
            const Icon = ICON[e.kind];
            return (
              <li key={`${e.kind}-${e.employee_id}`}>
                <Face name={e.name} photo={e.photo} />
                <span className="cel-row"><b>{e.name}</b><small><Icon size={12} /> {LABEL[e.kind]}{e.years ? `, ${yearsText(e.years)}` : ''}</small></span>
                <span className="cel-when">{formatDay(e.date)}</span>
              </li>
            );
          }} />
        </div>
        <div>
          <h3 className="cel-title"><Award size={16} /> Years with the Jatta Family</h3>
          <List rows={data.milestones} empty="Employees appear here after completing their first year." render={m => (
            <li key={m.employee_id}>
              <Face name={m.name} photo={m.photo} />
              <span className="cel-row"><b>{m.name}</b><small>Joined {formatDay(m.joined)}</small></span>
              <span className="cel-years">{yearsText(m.years)} completed</span>
            </li>
          )} />
        </div>
        <div>
          <h3 className="cel-title"><Star size={16} /> Achievements</h3>
          <List rows={data.achievements} empty="Achievement and Milestone posts from the feed appear here." render={a => (
            <li key={a.id}>
              <span className="cel-row"><span className="cel-text">{a.text}</span><small>{a.by ? `${a.by} · ` : ''}{formatDateTime(a.at)}</small></span>
            </li>
          )} />
          <button type="button" className="cel-link" onClick={() => navigate(feedPath)}>Share an achievement</button>
        </div>
      </section>
    </div>
  );
}

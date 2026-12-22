import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowRight, Bot, CalendarClock, Camera, Check, Clock, Coffee, HelpCircle, Keyboard, ListChecks, Lock, Mic, Monitor, Play, RotateCcw,
  ScanFace, ShieldAlert, Sun, Video, VolumeX, Volume2, Wifi, XCircle,
} from 'lucide-react';
import { candidateApi } from '../../lib/api';
import { LANG_LABEL, fmtDateTime, fmtSec } from '../../lib/format';
import { AnswerRecorder, micLevel, pickMime } from '../../lib/recorder';
import { Captions, speak, speechSupported, stopSpeaking } from '../../lib/speech';
import { FaceTracker, loadFaceModel } from '../../lib/faceTracker';
import { Notice, Spinner } from '../../components/ui';

const BLOCKED = {
  EXPIRED: ['The deadline has passed', 'This interview link has expired. If you still want to take the interview, please contact the hiring team.'],
  CANCELLED: ['This interview is no longer available', 'The hiring team has closed this interview. Please contact them if you think this is a mistake.'],
  WITHDRAWN: ['You withdrew from this interview', 'Contact the hiring team if you would like to take it after all.'],
  SUBMITTED: ['Interview submitted', 'Thank you! Your answers have been sent to the hiring team. They will contact you about the next steps.'],
  ENDED_LEFT_TAB: ['Your interview has ended', 'You left the interview page, so the interview was closed, as explained in the terms you accepted. Your answers until then have been sent to the hiring team. Thank you for your time.'],
  NEEDS_SUPPORT: ['Your interview is on hold', 'The hiring team has been told and will contact you so you can continue from where you stopped. Your answers so far are saved.'],
};
const TERMINAL = { expired: 'EXPIRED', cancelled: 'CANCELLED', withdrawn: 'WITHDRAWN', submitted: 'SUBMITTED', review_required: 'SUBMITTED', reviewed: 'SUBMITTED', closed: 'SUBMITTED' };

const ttsLang = (text, fallback) => (/[ऀ-ॿ]/.test(text) ? 'hi-IN' : fallback?.startsWith('en') ? fallback : 'en-IN');

function deviceInfo() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  return { browser, os, mobile: /Mobi|Android|iPhone/.test(ua), screen: `${window.screen.width}x${window.screen.height}`, speech: speechSupported() };
}

export default function CandidateInterview() {
  const { token } = useParams();
  const apiRef = useRef(null);
  if (!apiRef.current) apiRef.current = candidateApi(token);
  const capi = apiRef.current;

  const [info, setInfo] = useState(null);
  const [state, setState] = useState(null);
  const [step, setStep] = useState('loading');
  const [blocked, setBlocked] = useState(null);
  const [fatal, setFatal] = useState('');
  const streamRef = useRef(null);
  const trackerRef = useRef(null);
  const events = useRef([]);
  const attemptRef = useRef(null);
  const t0 = useRef(performance.now());

  const stopStream = () => {
    trackerRef.current?.stop();
    trackerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  // Face tracking: start loading the face model early, while the candidate reads the first pages.
  useEffect(() => {
    if (info?.face_tracking) loadFaceModel().catch(() => {});
  }, [info]);

  const handleError = useCallback(
    (err) => {
      const code = err?.code || err?.body?.code;
      if (code === 'SESSION_REPLACED' || code === 'VERIFY_REQUIRED') {
        capi.setSession(null);
        stopStream();
        setBlocked({ title: code === 'SESSION_REPLACED' ? 'Opened somewhere else' : 'Please verify again', text: err.message, retry: true });
        setStep('blocked');
        return true;
      }
      if (BLOCKED[code]) {
        stopStream();
        setBlocked({ title: BLOCKED[code][0], text: code === 'SUBMITTED' ? BLOCKED[code][1] : err.message || BLOCKED[code][1], done: code === 'SUBMITTED' });
        setStep('blocked');
        return true;
      }
      return false;
    },
    [capi],
  );

  const logEvent = useCallback((type, data) => {
    events.current.push({ type, attempt_id: attemptRef.current, offset_ms: Math.round(performance.now() - t0.current), data });
  }, []);

  // Send session activity every few seconds while the session is open.
  useEffect(() => {
    if (!['check', 'interview', 'between', 'break', 'submit'].includes(step)) return undefined;
    const flush = () => {
      if (!events.current.length || !capi.hasSession) return;
      const batch = events.current.splice(0, 50);
      capi.call('/events', { method: 'POST', body: { events: batch } }).catch(() => events.current.unshift(...batch));
    };
    const onVis = () => logEvent(document.hidden ? 'tab_hidden' : 'tab_visible');
    const onOff = () => logEvent('offline');
    const onOn = () => logEvent('online');
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('offline', onOff);
    window.addEventListener('online', onOn);
    window.addEventListener('pagehide', flush);
    const t = setInterval(flush, 4000);
    return () => {
      flush();
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('offline', onOff);
      window.removeEventListener('online', onOn);
      window.removeEventListener('pagehide', flush);
    };
  }, [step, capi, logEvent]);

  useEffect(() => () => stopStream(), []);

  // Leaving the interview page (another tab or app, minimising, closing) ends the interview: the
  // candidate accepted this in the terms. Only while questions are running, not before or after.
  const ending = useRef(false);
  const monitored = !!state?.end_on_tab_switch && ['interview', 'between', 'submit'].includes(step);
  useEffect(() => {
    if (!monitored) return undefined;
    const onHidden = () => {
      if (!document.hidden || ending.current) return;
      ending.current = true;
      stopSpeaking();
      stopStream();
      setStep('ended');
      capi
        .call('/end', { method: 'POST', body: { offset_ms: Math.round(performance.now() - t0.current) } })
        .catch(() => {})
        .finally(() => capi.setSession(null));
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [monitored, capi]);

  const route = useCallback((s) => {
    setState(s);
    if (!s.consented) setStep('consent');
    else if (s.current_position >= s.question_count && s.started) setStep('submit');
    else setStep('check');
  }, []);

  // First load: the public details, then the session if this tab already verified.
  useEffect(() => {
    (async () => {
      try {
        const i = await capi.call('/');
        setInfo(i);
        if (i.ended_reason === 'left_tab') return handleError({ code: 'ENDED_LEFT_TAB' });
        if (TERMINAL[i.status]) return handleError({ code: TERMINAL[i.status] });
        if (i.status === 'needs_support') return handleError({ code: 'NEEDS_SUPPORT' });
        if (capi.hasSession) {
          try {
            route(await capi.call('/state'));
            return undefined;
          } catch (err) {
            capi.setSession(null);
            if (err.code !== 'SESSION_REPLACED' && err.code !== 'VERIFY_REQUIRED') throw err;
          }
        }
        setStep('welcome');
      } catch (err) {
        if (!handleError(err)) setFatal(err.message);
      }
      return undefined;
    })();
  }, [capi, handleError, route]);

  const company = info?.company || '';
  const stage = { welcome: 0, consent: 1, check: 2, interview: 3, between: 3, break: 3, submit: 3, done: 4, ended: 4 }[step];
  const wide = ['check', 'interview'].includes(step);
  return (
    <div className="cand">
      <header className="cand-top">
        <div className="cand-brand">
          <div className="cand-logo" aria-hidden="true">{(company || 'A').trim().charAt(0).toUpperCase()}</div>
          <div style={{ minWidth: 0 }}>
            <b>{company || 'Online interview'}</b>
            {info && <span>Online interview · {info.role}</span>}
          </div>
        </div>
        {stage != null && (
          <>
            <ol className="journey" aria-label="Your progress">
              {JOURNEY.map((label, i) => (
                <li key={label} className={i < stage ? 'done' : i === stage ? 'now' : ''}>
                  <span className="d">{i < stage ? <Check size={12} /> : i + 1}</span>
                  {label}
                </li>
              ))}
            </ol>
            <span className="journey-mini">
              Step {stage + 1}/{JOURNEY.length} · {JOURNEY[stage]}
            </span>
          </>
        )}
      </header>
      {monitored && (
        <div className="stay-bar" role="note">
          <Lock size={14} />
          <span>
            <b>Stay on this page until you finish.</b> Opening another tab or app ends the interview.
          </span>
        </div>
      )}
      <main className={`cand-main ${wide ? 'wide' : ''}`}>
        {fatal ? (
          <div className="cand-card stack">
            <h1>Something went wrong</h1>
            <Notice tone="error">{fatal}</Notice>
            <button className="btn" onClick={() => window.location.reload()}>Try again</button>
          </div>
        ) : step === 'loading' ? (
          <div className="center" style={{ padding: '120px 0' }}><Spinner label="Loading your interview…" /></div>
        ) : step === 'blocked' ? (
          <Blocked blocked={blocked} onRetry={() => setStep('welcome')} />
        ) : step === 'welcome' ? (
          <Welcome info={info} capi={capi} onVerified={route} onError={handleError} />
        ) : step === 'consent' ? (
          <Consent info={info} capi={capi} onDone={(s) => { setState(s); setStep('check'); }} onError={handleError} />
        ) : step === 'check' ? (
          <DeviceCheck
            state={state}
            streamRef={streamRef}
            trackerRef={trackerRef}
            logEvent={logEvent}
            onReady={async () => {
              try {
                const s = await capi.call('/start', { method: 'POST' });
                setState(s);
                setStep(s.current_position >= s.question_count ? 'submit' : 'interview');
              } catch (err) {
                if (!handleError(err)) setFatal(err.message);
              }
            }}
          />
        ) : step === 'interview' ? (
          <QuestionRunner
            capi={capi}
            state={state}
            streamRef={streamRef}
            trackerRef={trackerRef}
            attemptRef={attemptRef}
            logEvent={logEvent}
            onError={(err) => handleError(err) || setFatal(err.message)}
            onSaved={({ done, next_position }) => {
              setState((s) => ({ ...s, current_position: next_position }));
              setStep(done ? 'submit' : 'between');
            }}
          />
        ) : step === 'between' ? (
          <Between
            state={state}
            onNext={() => setStep('interview')}
            canBreak={!state?.end_on_tab_switch}
            onBreak={async () => {
              try {
                await capi.call('/pause', { method: 'POST' });
                stopStream();
                setStep('break');
              } catch (err) {
                if (!handleError(err)) setFatal(err.message);
              }
            }}
          />
        ) : step === 'break' ? (
          <div className="cand-card result">
            <div className="badge-ic info"><Coffee size={34} /></div>
            <h1>Take your time</h1>
            <p className="lead" style={{ marginTop: 8 }}>Your answers so far are saved. You can close this page and come back with the same link before {fmtDateTime(info.expires_at)}.</p>
            <div style={{ marginTop: 20 }}><button className="btn primary lg" onClick={() => setStep('check')}>Continue the interview</button></div>
          </div>
        ) : step === 'submit' ? (
          <Submit
            capi={capi}
            onDone={() => {
              stopStream();
              setStep('done');
            }}
            onError={(err) => handleError(err) || setFatal(err.message)}
          />
        ) : step === 'ended' ? (
          <div className="cand-card result">
            <div className="badge-ic warn"><ShieldAlert size={36} /></div>
            <h1>Your interview has ended</h1>
            <p className="lead" style={{ marginTop: 8 }}>
              You left the interview page, so the interview was closed, as explained in the terms. Your answers until then have been sent to the hiring team at {company}. Thank you for your time.
            </p>
            <p className="small muted" style={{ marginTop: 14 }}>You can close this page now.</p>
          </div>
        ) : step === 'done' ? (
          <div className="cand-card result">
            <div className="badge-ic ok"><Check size={38} strokeWidth={3} /></div>
            <h1>Thank you, {info.candidate_first_name}!</h1>
            <p className="lead" style={{ marginTop: 8 }}>Your interview for <b>{info.role}</b> has been submitted successfully.</p>
            <ol className="next-steps">
              <li><span className="n">1</span> The hiring team at {company} reviews your answers.</li>
              <li><span className="n">2</span> They will contact you by email or phone about the next step.</li>
              <li><span className="n">3</span> You can close this page now.</li>
            </ol>
          </div>
        ) : null}
      </main>
      {info && (
        <footer className="cand-foot">
          <Lock size={12} style={{ verticalAlign: -1 }} /> Your answers are private and seen only by the hiring team at {company}.
          {info.hr_contact && (
            <>
              {' '}Questions? <a href={`mailto:${info.hr_contact}`}>{info.hr_contact}</a>
            </>
          )}
        </footer>
      )}
    </div>
  );
}

const JOURNEY = ['Welcome', 'Terms', 'Setup', 'Interview', 'Done'];

function Blocked({ blocked, onRetry }) {
  return (
    <div className="cand-card result">
      <div className={`badge-ic ${blocked.done ? 'ok' : 'warn'}`}>{blocked.done ? <Check size={36} strokeWidth={3} /> : <XCircle size={34} />}</div>
      <h1>{blocked.title}</h1>
      <p className="lead" style={{ marginTop: 8 }}>{blocked.text}</p>
      {blocked.retry && (
        <div style={{ marginTop: 20 }}>
          <button className="btn primary lg" onClick={onRetry}>Continue on this device</button>
        </div>
      )}
    </div>
  );
}

function Welcome({ info, capi, onVerified, onError }) {
  const [phase, setPhase] = useState('intro');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [masked, setMasked] = useState(info.email_masked);
  const recorderOk = !!pickMime(false);

  const act = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      if (!onError(err)) setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const verify = () =>
    act(async () => {
      const r = await capi.call('/verify', { method: 'POST', body: { code } });
      capi.setSession(r.session_key);
      onVerified(r.state);
    });
  const sendCode = () =>
    act(async () => {
      const r = await capi.call('/otp/send', { method: 'POST' });
      setMasked(r.email_masked);
      setPhase('code');
    });

  if (phase === 'code') {
    return (
      <div className="cand-card stack" style={{ maxWidth: 520, margin: '0 auto' }}>
        <div className="eyebrow">Verify it’s you</div>
        <h1>Check your email</h1>
        <p className="lead">We sent a 6-digit code to <b>{masked}</b>. It works for 10 minutes.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <input className="input otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
        <button className="btn primary lg" disabled={busy || code.length !== 6} onClick={verify}>Verify</button>
        <button className="btn ghost" disabled={busy} onClick={sendCode}>Send a new code</button>
      </div>
    );
  }

  return (
    <div className="cand-card stack" style={{ gap: 20 }}>
      <div>
        <div className="eyebrow">Online interview</div>
        <h1 style={{ marginTop: 6 }}>Hi {info.candidate_first_name}, welcome to your interview</h1>
        <p className="lead" style={{ marginTop: 8 }}>
          This is the first interview round for <b>{info.role}</b> at {info.company}. Answer in your own time, in one sitting.
        </p>
      </div>
      <div className="facts">
        <div className="fact"><ListChecks size={20} /><b>{info.question_count} question{info.question_count === 1 ? '' : 's'}</b><span>spoken{info.question_count > 1 ? ' or multiple choice' : ''}</span></div>
        <div className="fact"><Clock size={20} /><b>About {info.minutes} min</b><span>in one sitting</span></div>
        <div className="fact"><Video size={20} /><b>{info.face_tracking ? 'On video' : 'Video or voice'}</b><span>camera and microphone</span></div>
        <div className="fact"><CalendarClock size={20} /><b>{fmtDateTime(info.expires_at)}</b><span>please finish by</span></div>
      </div>
      <div className="stack tight">
        <h3>Before you start</h3>
        <ul className="prep">
          <li><span className="ic"><Monitor size={17} /></span><span><b>Chrome or Edge</b>On a laptop or phone, with the latest version.</span></li>
          <li><span className="ic"><VolumeX size={17} /></span><span><b>A quiet place</b>Alone, where you won’t be disturbed.</span></li>
          <li><span className="ic"><Sun size={17} /></span><span><b>Good light on your face</b>Sit facing a window or lamp.</span></li>
          <li><span className="ic"><Wifi size={17} /></span><span><b>Stable internet</b>Wi-Fi or good mobile data.</span></li>
        </ul>
      </div>
      <div className="stack tight">
        <h3>How it works</h3>
        <ol className="how">
          <li><span className="n">1</span><span><b>An AI interviewer asks</b>Each question is shown on screen and read aloud by an automated interviewer, not a person.</span></li>
          <li><span className="n">2</span><span><b>You answer, then check</b>Take a moment to think and answer. You see your recorded answer before you submit it.</span></li>
          <li><span className="n">3</span><span><b>People decide</b>The AI only suggests a rating from what you say. The hiring team reviews every interview and makes every decision.</span></li>
        </ol>
      </div>
      {info.instructions && (
        <div className="hr-note">
          <b>A note from the hiring team</b>
          {info.instructions}
        </div>
      )}
      {!recorderOk && <Notice tone="warn">This browser cannot record answers. Please open this link in the latest Chrome or Edge.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="small muted">You can try a practice question before the real ones.</span>
        <button className="btn primary lg" disabled={busy} onClick={info.otp_required ? sendCode : verify}>
          {info.otp_required ? 'Email me a code to start' : 'Get started'} <ArrowRight size={17} />
        </button>
      </div>
      {info.otp_required && <p className="small muted">To make sure it is you, we send a one-time code to {masked}.</p>}
    </div>
  );
}

function Consent({ info, capi, onDone, onError }) {
  const modes = [
    { id: 'video', icon: Video, title: 'Video and voice', text: 'Camera and microphone' },
    !info.face_tracking && info.allow_audio_only && { id: 'audio', icon: Mic, title: 'Voice only', text: 'Microphone, camera off' },
    !info.face_tracking && info.allow_text_mode && { id: 'text', icon: Keyboard, title: 'Type my answers', text: 'If speaking is difficult for you' },
  ].filter(Boolean);
  const [mode, setMode] = useState('video');
  const [lang, setLang] = useState(info.languages[0]);
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      onDone(await capi.call('/consent', { method: 'POST', body: { agree: true, terms: true, mode, language: lang, device: deviceInfo() } }));
    } catch (err) {
      if (!onError(err)) setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cand-card stack" style={{ gap: 18 }}>
      <div>
        <div className="eyebrow">Step 2 of 5</div>
        <h1 style={{ marginTop: 6 }}>Terms and conditions</h1>
        <p className="lead" style={{ marginTop: 6 }}>Please read these carefully. You can start the interview only after you accept them.</p>
      </div>
      <ol className="terms-list">
        <li>
          <span className="n">✓</span>
          <span>
          <b>Do the interview yourself.</b> Answer on your own, without help from another person, notes, other websites or AI tools.
          </span>
        </li>
        {info.end_on_tab_switch && (
          <li>
            <span className="n">✓</span>
            <span>
            <b>Stay on this page until you finish.</b> If you open another tab or app, minimise the browser, or close or reload this page while answering, the interview ends at once and cannot be restarted. Your answers until then are sent to the hiring team.
            </span>
          </li>
        )}
        {info.face_tracking && (
          <li>
            <span className="n">✓</span>
            <span>
            <b>Face and eye tracking.</b> Your camera stays on while you answer. Your browser checks that your face is visible, that you are alone, and whether you are looking at the screen. A short check at the start (looking at the screen for 3 seconds) sets this up for you. The results are shown to the hiring team with your video; looking away for a moment while thinking is normal and does not count against you.
            </span>
          </li>
        )}
        <li>
          <span className="n">✓</span>
          <span>
          <b>Your answers are recorded</b>: {mode === 'video' ? 'video and voice' : mode === 'audio' ? 'voice' : 'the text you type'}, and a written transcript of what you say. We also note when each answer starts and if you lose your connection.
          </span>
        </li>
        <li>
          <span className="n">✓</span>
          <span>
          <b>An AI suggests a rating</b> for each answer, based only on what you say, using the same guide for every candidate. It does not look at your face, expressions, voice tone or background. People from the hiring team check every interview and make all decisions.
          </span>
        </li>
        <li>
          <span className="n">✓</span>
          <span>
          <b>Your data is kept private.</b> Only the hiring team at {info.company} can see your answers. Recordings are deleted {info.media_retention_days} days after the hiring decision.
          </span>
        </li>
        <li>
          <span className="n">✓</span>
          <span>
          <b>You can take the interview once.</b> The link is only for you; please do not share it.
          </span>
        </li>
      </ol>
      <p className="small muted">
        If you need an adjustment (for example more time, or a human interview instead){info.hr_contact ? <>, write to <a href={`mailto:${info.hr_contact}`}>{info.hr_contact}</a></> : ', contact the hiring team'} before you start. Asking will not count against you.
      </p>

      <div className="stack tight" style={{ display: modes.length > 1 ? undefined : 'none' }}>
        <h3>How do you want to answer?</h3>
        <div className="choice-cards">
          {modes.map(({ id, icon: Icon, title, text }) => (
            <button key={id} type="button" className={`choice-card ${mode === id ? 'on' : ''}`} onClick={() => setMode(id)}>
              <b><Icon size={17} /> {title}</b>
              <span>{text}</span>
            </button>
          ))}
        </div>
      </div>

      {info.languages.length > 1 && (
        <div className="stack tight">
          <h3>Which language will you answer in?</h3>
          <div className="choice-cards">
            {info.languages.map((l) => (
              <button key={l} type="button" className={`choice-card ${lang === l ? 'on' : ''}`} onClick={() => setLang(l)}>
                <b>{LANG_LABEL[l] || l}</b>
              </button>
            ))}
          </div>
        </div>
      )}

      <label className={`accept ${agree ? 'on' : ''}`}>
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read and I accept the terms and conditions.
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row end">
        <button className="btn primary lg" disabled={!agree || busy} onClick={submit}>
          I accept, continue <ArrowRight size={17} />
        </button>
      </div>
    </div>
  );
}

function DeviceCheck({ state, streamRef, trackerRef, logEvent, onReady }) {
  const mode = state.answer_mode;
  const videoRef = useRef(null);
  const [status, setStatus] = useState(mode === 'text' ? 'ok' : 'asking');
  const [error, setError] = useState('');
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const [busy, setBusy] = useState(false);
  const resuming = state.started;

  useEffect(() => {
    if (mode === 'text') return undefined;
    let stopMeter = () => {};
    let cancelled = false;
    (async () => {
      try {
        let stream = streamRef.current;
        const live = stream && stream.getTracks().every((t) => t.readyState === 'live');
        if (!live) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: mode === 'video' ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 }, facingMode: 'user' } : false,
          });
          streamRef.current = stream;
        }
        if (cancelled) return;
        if (videoRef.current && mode === 'video') videoRef.current.srcObject = stream;
        stopMeter = micLevel(stream, (l) => {
          setLevel(l);
          if (l > 0.12) setHeard(true);
        });
        setStatus('ok');
      } catch (err) {
        logEvent('permission_denied', { name: err.name });
        setStatus('denied');
        setError(
          err.name === 'NotAllowedError'
            ? `Your browser blocked the ${mode === 'video' ? 'camera and microphone' : 'microphone'}. Click the camera icon in the address bar, choose Allow, then reload this page.`
            : err.name === 'NotFoundError'
              ? `No ${mode === 'video' ? 'camera or microphone' : 'microphone'} was found. Connect one and reload this page.`
              : `Could not start the ${mode === 'video' ? 'camera' : 'microphone'} (${err.message}). Close other apps that use it and reload.`,
        );
      }
    })();
    return () => {
      cancelled = true;
      stopMeter();
    };
  }, [mode, streamRef, logEvent]);

  const faceTracking = state.face_tracking && mode === 'video';
  const [face, setFace] = useState({ step: 'idle', progress: 0, problem: '' }); // idle | loading | checking | ok | failed | unavailable
  const runFaceCheck = async () => {
    setFace({ step: 'loading', progress: 0, problem: '' });
    try {
      trackerRef.current?.stop();
      const t = new FaceTracker(streamRef.current);
      await t.init();
      setFace({ step: 'checking', progress: 0, problem: '' });
      const r = await t.calibrate(3000, (p) => setFace((f) => ({ ...f, progress: p })));
      if (r.ok) {
        trackerRef.current = t;
        logEvent('calibration_done');
        setFace({ step: 'ok', progress: 1, problem: '' });
      } else {
        t.stop();
        logEvent('calibration_failed', { reason: r.reason });
        setFace({
          step: 'failed',
          progress: 0,
          problem:
            r.reason === 'multiple_faces'
              ? 'We can see more than one person. Please make sure you are alone in front of the camera.'
              : 'We could not see your face clearly. Sit facing the camera, in a well-lit place, and try again.',
        });
      }
    } catch (err) {
      logEvent('face_tracking_unavailable', { message: String(err?.message || err).slice(0, 200) });
      setFace({ step: 'unavailable', progress: 0, problem: '' });
    }
  };
  const faceDone = !faceTracking || face.step === 'ok' || face.step === 'unavailable';
  const ready = status === 'ok' && (mode === 'text' || heard) && faceDone;
  const bars = 10;
  const lit = Math.round(Math.min(1, level * 1.6) * bars);
  const start = async () => {
    setBusy(true);
    logEvent('device_check_passed');
    await onReady();
    setBusy(false);
  };

  if (mode === 'text') {
    return (
      <div className="cand-card stack">
        <div className="eyebrow">Step 3 of 5</div>
        <h1>{resuming ? 'Welcome back' : 'Ready to begin'}</h1>
        {resuming && <p className="lead">You are at question {Math.min(state.current_position + 1, state.question_count)} of {state.question_count}. Your earlier answers are saved.</p>}
        <p className="lead">You chose to type your answers. Each question has a time limit, shown on screen.</p>
        <div className="row end">
          <button className="btn primary lg" disabled={busy} onClick={start}>
            {resuming ? 'Continue' : 'Start the interview'} <ArrowRight size={17} />
          </button>
        </div>
      </div>
    );
  }

  const row = (ok, bad, icon, title, text, extra) => (
    <div className={`check-row ${ok ? 'ok' : bad ? 'bad' : ''}`}>
      <span className="st">{ok ? <Check size={16} strokeWidth={3} /> : icon}</span>
      <div className="tx">
        <b>{title}</b>
        <span>{text}</span>
        {extra}
      </div>
    </div>
  );

  return (
    <div className="cand-card stack" style={{ gap: 18 }}>
      <div>
        <div className="eyebrow">Step 3 of 5</div>
        <h1 style={{ marginTop: 6 }}>{resuming ? 'Welcome back' : 'Let’s check your setup'}</h1>
        <p className="lead" style={{ marginTop: 6 }}>
          {resuming
            ? `You are at question ${Math.min(state.current_position + 1, state.question_count)} of ${state.question_count}. Your earlier answers are saved.`
            : 'This takes less than a minute. Nothing is recorded yet.'}
        </p>
      </div>
      <div className="setup">
        <div>
          {mode === 'video' ? (
            <div className="cam">
              <video ref={videoRef} autoPlay muted playsInline />
              {faceTracking && <div className={`guide ${face.step === 'ok' ? 'ok' : ''}`} />}
              <span className="cam-label">{faceTracking ? 'Keep your face inside the oval' : 'Your camera'}</span>
            </div>
          ) : (
            <div className="cam audio-only"><Mic size={40} /></div>
          )}
        </div>
        <div className="checks">
          {status === 'asking' && <Notice tone="info">Please allow access to your {mode === 'video' ? 'camera and microphone' : 'microphone'} when your browser asks.</Notice>}
          {status === 'denied' && <Notice tone="error">{error}</Notice>}
          {mode === 'video' && row(status === 'ok', status === 'denied', <Camera size={16} />, 'Camera', status === 'ok' ? 'Working. Make sure your face is well lit.' : 'Waiting for your camera…')}
          {row(
            status === 'ok' && heard,
            status === 'denied',
            <Mic size={16} />,
            'Microphone',
            heard ? 'We can hear you clearly.' : 'Say a few words, for example your name.',
            status === 'ok' && (
              <div className="lvl" aria-hidden="true">
                {Array.from({ length: bars }, (_, i) => <i key={i} className={i < lit ? 'on' : ''} style={{ height: `${6 + i * 1.3}px` }} />)}
              </div>
            ),
          )}
          {faceTracking &&
            row(
              face.step === 'ok',
              face.step === 'failed',
              <ScanFace size={16} />,
              'Face and eye check',
              face.step === 'ok'
                ? 'Done. Keep looking at the screen while you answer.'
                : face.step === 'unavailable'
                  ? 'Not available in this browser. You can still continue.'
                  : face.step === 'loading'
                    ? 'Getting ready…'
                    : face.step === 'checking'
                      ? 'Look at the centre of the screen and keep still…'
                      : face.problem || 'Look at the centre of the screen for 3 seconds.',
              face.step === 'checking' || face.step === 'loading' ? (
                <div className="meter" style={{ marginTop: 8 }}><span style={{ width: `${Math.round(face.progress * 100)}%`, background: 'var(--c-brand)' }} /></div>
              ) : face.step === 'idle' || face.step === 'failed' ? (
                <div style={{ marginTop: 8 }}>
                  <button className="btn sm" disabled={status !== 'ok'} onClick={runFaceCheck}>{face.problem ? 'Try again' : 'Start the check'}</button>
                </div>
              ) : null,
            )}
          {!speechSupported() && <p className="small muted"><HelpCircle size={14} style={{ verticalAlign: -2 }} /> Live captions are not available in this browser; your recording is still saved.</p>}
        </div>
      </div>
      {ready && !resuming && <Practice streamRef={streamRef} lang={state.language} logEvent={logEvent} />}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="small muted">{ready ? 'All set.' : 'Finish the checks above to continue.'}</span>
        <button className="btn primary lg" disabled={!ready || busy} onClick={start}>
          {resuming ? 'Continue' : 'Start the interview'} <ArrowRight size={17} />
        </button>
      </div>
    </div>
  );
}

const PRACTICE_Q = 'This is a practice question. Please tell us your name, and one thing you enjoy about your work.';
const PRACTICE_SEC = 30;

/**
 * An optional practice question (blueprint §15: "allow device check and practice question"). It works
 * like a real question, with the voice, the timer and live captions, but nothing is recorded or sent.
 */
function Practice({ streamRef, lang, logEvent }) {
  const [phase, setPhase] = useState('idle'); // idle | asking | answer | done
  const [left, setLeft] = useState(PRACTICE_SEC);
  const [captions, setCaptions] = useState({ segments: [], interim: '' });
  const cap = useRef(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      stopSpeaking();
      cap.current?.stop();
    };
  }, []);

  const end = useCallback(() => {
    cap.current?.stop();
    cap.current = null;
    setPhase('done');
    logEvent('practice_done');
  }, [logEvent]);

  useEffect(() => {
    if (phase !== 'answer') return undefined;
    if (left <= 0) {
      end();
      return undefined;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, left, end]);

  const asking = useRef(false);
  const beginAnswer = () => {
    if (!live.current || !asking.current) return;
    asking.current = false;
    stopSpeaking();
    const t0 = performance.now();
    cap.current = new Captions({ lang, clock: () => performance.now() - t0, onChange: (segs, interim) => setCaptions({ segments: [...segs], interim }) });
    cap.current.start();
    setPhase('answer');
  };
  const start = async () => {
    setCaptions({ segments: [], interim: '' });
    setLeft(PRACTICE_SEC);
    setPhase('asking');
    asking.current = true;
    await speak(PRACTICE_Q, ttsLang(PRACTICE_Q, lang));
    beginAnswer();
  };

  return (
    <div className="practice">
      <div className="practice-head">
        <span className="av" aria-hidden="true"><Bot size={16} /></span>
        <div>
          <b>Practice question</b>
          <span>Optional. Not recorded and not scored. Try it to see how the interview works.</span>
        </div>
        {phase === 'idle' && <button className="btn sm" onClick={start}><Play size={14} /> Try it</button>}
        {phase === 'done' && <button className="btn sm" onClick={start}><RotateCcw size={14} /> Try again</button>}
      </div>
      {phase !== 'idle' && (
        <div className="practice-body">
          <div className="question-text" style={{ fontSize: 18 }}>{PRACTICE_Q}</div>
          {phase === 'asking' && (
            <div className="row" style={{ alignItems: 'center' }}>
              <span className="small muted"><Volume2 size={14} style={{ verticalAlign: -2 }} /> The interviewer is reading the question…</span>
              <button className="btn sm" onClick={beginAnswer}>Skip to answering</button>
            </div>
          )}
          {phase === 'answer' && (
            <>
              <div className="timer-row">
                <Ring value={left} max={PRACTICE_SEC} label={`${left}s`} low={left <= 5} />
                <div className="tx">
                  <b>Answer out loud now</b>
                  <span>In the real interview this is when recording happens.</span>
                </div>
              </div>
              {speechSupported() && (
                <div className="captions" aria-live="polite">
                  {captions.segments.map((x) => x.text).join(' ')} <span className="interim">{captions.interim}</span>
                  {!captions.segments.length && !captions.interim && <span className="muted">Start speaking. What you say appears here.</span>}
                </div>
              )}
              <div><button className="btn" onClick={end}><Check size={15} /> I’ve finished</button></div>
            </>
          )}
          {phase === 'done' && (
            <Notice tone="ok">
              Well done, that is how it works. In the real interview you then see your answer and choose to submit it{' '}
              or record it again (when allowed). Nothing from this practice was saved.
            </Notice>
          )}
        </div>
      )}
    </div>
  );
}

function Between({ state, onNext, onBreak, canBreak }) {
  return (
    <div className="cand-card result">
      <div className="badge-ic ok"><Check size={36} strokeWidth={3} /></div>
      <h1>Answer saved</h1>
      <p className="lead" style={{ marginTop: 8 }}>
        {state.current_position} of {state.question_count} done. Next is question {state.current_position + 1}.
      </p>
      <div className="q-progress" style={{ maxWidth: 360, margin: '18px auto 0' }}>
        {Array.from({ length: state.question_count }, (_, i) => <span key={i} className={i < state.current_position ? 'done' : ''} />)}
      </div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 22 }}>
        <button className="btn primary lg" onClick={onNext}>Next question <ArrowRight size={17} /></button>
        {canBreak && <button className="btn lg" onClick={onBreak}><Coffee size={17} /> Take a break</button>}
      </div>
    </div>
  );
}

function Submit({ capi, onDone, onError }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="cand-card result">
      <div className="badge-ic info"><ListChecks size={34} /></div>
      <h1>All questions answered</h1>
      <p className="lead" style={{ marginTop: 8 }}>Submit your interview to send it to the hiring team. You cannot change your answers after this.</p>
      <div style={{ marginTop: 22 }}>
        <button
          className="btn primary lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await capi.call('/submit', { method: 'POST' });
              onDone();
            } catch (err) {
              onError(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Submitting…' : 'Submit interview'}
        </button>
      </div>
    </div>
  );
}

/** One question: read it, think, answer (recorded and uploaded as it goes), save. */
function QuestionRunner({ capi, state, streamRef, trackerRef, attemptRef, logEvent, onError, onSaved }) {
  const [liveFace, setLiveFace] = useState('ok');
  const [noSound, setNoSound] = useState(false);
  const [micLvl, setMicLvl] = useState(0);
  const sound = useRef(null);
  const [q, setQ] = useState(null);
  const [phase, setPhase] = useState('loading'); // loading | intro | answer | saving | review | save_problem
  const [prepLeft, setPrepLeft] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [captions, setCaptions] = useState({ segments: [], interim: '' });
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState(null);
  const [clar, setClar] = useState(null);
  const [upload, setUpload] = useState({});
  const [problem, setProblem] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [review, setReview] = useState(null); // after a spoken answer: { seconds, text, timedOut }
  const [redoing, setRedoing] = useState(false);
  const videoRef = useRef(null);
  const rec = useRef(null);
  const cap = useRef(null);
  const finishing = useRef(false);
  const finalPayload = useRef(null);
  const timedOut = useRef(false);
  // When this answer's time runs out (set when the countdown starts). The countdown state starts at 0,
  // so "0 seconds left" alone must not end the answer before the countdown has begun.
  const deadlineRef = useRef(null);

  const mode = q?.mode;
  const recorded = mode === 'video' || mode === 'audio';

  // Microphone level during the answer: warn the candidate when nothing is heard, and send a summary.
  useEffect(() => {
    if (phase !== 'answer' || !q || !recorded || !streamRef.current) return undefined;
    const a = { n: 0, heard: 0, peak: 0, t0: performance.now(), last: performance.now() };
    sound.current = a;
    setNoSound(false);
    const stop = micLevel(streamRef.current, (level) => {
      a.level = level;
      a.n += 1;
      if (level > a.peak) a.peak = level;
      if (level > 0.06) {
        a.heard += 1;
        a.last = performance.now();
      }
    });
    const t = setInterval(() => {
      setNoSound(performance.now() - a.last > 8000);
      setMicLvl(a.level || 0);
    }, 200);
    return () => {
      stop();
      clearInterval(t);
      setNoSound(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, q]);

  // Stop measuring if this screen goes away in the middle of an answer.
  useEffect(() => () => trackerRef.current?.stopLoop(), [trackerRef]);

  // Load the current question (this also starts the attempt on the server). After "Record again" the
  // same question opens as a fresh attempt and the answer starts straight away (no second thinking time).
  const alive = useRef(true);
  const loadQuestion = useCallback(
    async (again = false) => {
      const r = await capi.call('/questions/current', { method: 'POST' });
      if (!alive.current) return;
      if (r.done) {
        onSaved({ done: true, next_position: r.total });
        return;
      }
      attemptRef.current = r.attempt_id;
      finishing.current = false;
      timedOut.current = false;
      finalPayload.current = null;
      setCaptions({ segments: [], interim: '' });
      setUpload({});
      setProblem(null);
      setReview(null);
      setQ(r);
      const hasPrep = !again && r.mode !== 'choice' && r.mode !== 'text' && r.question.prep_sec > 0;
      setPrepLeft(hasPrep ? r.question.prep_sec : 0);
      setPhase(hasPrep ? 'intro' : 'answer');
    },
    [capi, attemptRef, onSaved],
  );
  useEffect(() => {
    alive.current = true;
    loadQuestion().catch(onError);
    return () => {
      alive.current = false;
      stopSpeaking();
      rec.current?.abort();
      cap.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (videoRef.current && streamRef.current && mode === 'video') videoRef.current.srcObject = streamRef.current;
  }, [phase, mode, streamRef]);

  const readAloud = useCallback(
    async (text) => {
      setSpeaking(true);
      const ok = await speak(text, ttsLang(text, state.language));
      if (!ok) logEvent('tts_unavailable');
      setSpeaking(false);
    },
    [state.language, logEvent],
  );

  // Read the question when it appears.
  useEffect(() => {
    if (q && (phase === 'intro' || (phase === 'answer' && !recorded))) readAloud(q.question.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Thinking-time countdown.
  useEffect(() => {
    if (phase !== 'intro') return undefined;
    if (prepLeft <= 0) {
      setPhase('answer');
      return undefined;
    }
    const t = setTimeout(() => setPrepLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, prepLeft]);

  const submitAnswer = useCallback(
    async (payload) => {
      try {
        const r = await capi.call(`/attempts/${q.attempt_id}/finalize`, { method: 'POST', body: payload });
        attemptRef.current = null;
        onSaved(r);
      } catch (err) {
        if (err.code === 'CHUNKS_MISSING') {
          setProblem({ missing: true, text: 'Part of your recording has not reached us yet.' });
          setPhase('save_problem');
        } else if (err.code === 'OFFLINE' || err.status === 0 || err.status >= 500) {
          setProblem({ text: 'We could not save your answer because of a connection problem.' });
          setPhase('save_problem');
        } else {
          onError(err);
        }
      }
    },
    [capi, q, attemptRef, onSaved, onError],
  );

  const finish = useCallback(
    async (isTimeout = false) => {
      if (finishing.current) return;
      finishing.current = true;
      timedOut.current = isTimeout;
      stopSpeaking();
      setPhase('saving');
      let payload = { timed_out: isTimeout, language: state.language };
      let heardText = null;
      let seconds = 0;
      if (mode === 'choice') payload.selected_option = choice;
      else if (mode === 'text') payload.transcript = typed;
      else {
        seconds = Math.round((rec.current?.elapsedMs() || 0) / 1000);
        const segments = (await cap.current?.stop()) || [];
        heardText = segments.map((x) => x.text).join(' ').trim();
        const r = await rec.current.finish(90000);
        payload = { ...payload, segments, expected_chunks: r.expected };
        if (sound.current) {
          const a = sound.current;
          payload.audio = { heard_pct: a.n ? Math.round((1000 * a.heard) / a.n) / 10 : 0, peak: Math.round(a.peak * 1000) / 1000, seconds: Math.round((performance.now() - a.t0) / 1000) };
        }
        if (state.face_tracking && mode === 'video') payload.proctoring = trackerRef.current ? trackerRef.current.endAnswer() : { unavailable: true };
        if (r.failed) logEvent('recorder_error', { message: String(r.failed.message || '').slice(0, 200) });
      }
      finalPayload.current = payload;
      if (recorded) {
        // Review before submit (blueprint §15): the candidate confirms the recording or records it again.
        setReview({ seconds, text: heardText, timedOut: isTimeout });
        setPhase('review');
        return;
      }
      await submitAnswer(payload);
    },
    [mode, recorded, choice, typed, state.language, submitAnswer, logEvent],
  );

  const submitReviewed = async () => {
    setPhase('saving');
    await submitAnswer(finalPayload.current);
  };

  const recordAgain = async () => {
    setRedoing(true);
    try {
      await capi.call(`/attempts/${q.attempt_id}/redo`, { method: 'POST' });
      await loadQuestion(true);
    } catch (err) {
      if (err.code === 'NO_REDO_LEFT') setQ((x) => ({ ...x, redos_left: 0 }));
      else onError(err);
    } finally {
      setRedoing(false);
    }
  };

  // Answer phase: start recording and the countdown.
  useEffect(() => {
    if (phase !== 'answer' || !q) return undefined;
    const limit = q.question.time_limit_sec;
    if (recorded) {
      try {
        rec.current = new AnswerRecorder(streamRef.current, {
          withVideo: mode === 'video',
          upload: (ordinal, buf, sum, mime) =>
            capi.call(`/attempts/${q.attempt_id}/chunks/${ordinal}`, {
              method: 'PUT',
              rawBody: buf,
              headers: { 'Content-Type': 'application/octet-stream', 'X-Chunk-SHA256': sum, 'X-Recording-Mime': mime },
            }),
          onState: (s) => setUpload((u) => ({ ...u, ...s })),
          onRetry: (n) => n === 1 && logEvent('upload_retry'),
        });
        rec.current.start();
        if (mode === 'video' && trackerRef.current) {
          trackerRef.current.onLive = setLiveFace;
          trackerRef.current.startAnswer(() => rec.current.elapsedMs());
        }
      } catch (err) {
        logEvent('recorder_error', { message: err.message });
        onError(err);
        return undefined;
      }
      cap.current = new Captions({
        lang: state.language,
        clock: () => rec.current.elapsedMs(),
        onChange: (segments, interim) => setCaptions({ segments: [...segments], interim }),
        onError: (e) => logEvent('speech_error', { error: e }),
      });
      if (!cap.current.supported) logEvent('speech_unavailable');
      cap.current.start();
    }
    const deadline = Date.now() + limit * 1000;
    deadlineRef.current = deadline;
    setTimeLeft(limit);
    const t = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimeLeft(left);
      if (left <= 0) clearInterval(t);
    }, 250);
    return () => {
      clearInterval(t);
      deadlineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, q]);

  useEffect(() => {
    if (phase === 'answer' && q && timeLeft === 0 && deadlineRef.current && Date.now() >= deadlineRef.current && !finishing.current) {
      const started = rec.current?.startedAt;
      if (!recorded || started) finish(true);
    }
  }, [timeLeft, phase, q, recorded, finish]);

  const askClarification = async () => {
    try {
      const r = await capi.call(`/attempts/${q.attempt_id}/clarify`, { method: 'POST' });
      setClar(r.text);
      if (phase === 'intro') readAloud(r.text);
    } catch (err) {
      setClar(err.message);
    }
  };

  if (phase === 'loading' || !q) return <div className="center" style={{ padding: '100px 0' }}><Spinner label="Loading the question…" /></div>;
  const question = q.question;
  const low = timeLeft <= 15;
  const showCam = recorded && mode === 'video';
  const bars = 6;
  const lit = Math.round(Math.min(1, micLvl * 1.6) * bars);

  const tools = (
    <div className="q-tools">
      {mode !== 'choice' && (
        <button className="btn sm" disabled={speaking} onClick={() => { logEvent('question_repeated'); readAloud(question.prompt); }}>
          <Volume2 size={14} /> {speaking ? 'Reading…' : 'Hear again'}
        </button>
      )}
      {question.clarifications > 0 && !clar && ['intro', 'answer'].includes(phase) && (
        <button className="btn sm" onClick={askClarification}>
          <HelpCircle size={14} /> I don’t understand the question
        </button>
      )}
    </div>
  );

  const questionCard = (
    <div className="cand-card stack" style={{ gap: 16 }}>
      {q.interrupted && <Notice tone="warn">Your earlier try at this question was interrupted, so it starts again.</Notice>}
      <div className="ai-who">
        <span className="av" aria-hidden="true"><Bot size={16} /></span>
        <span><b>AI interviewer</b> · automated, not a person</span>
        <span className="qn">Q {String(question.position + 1).padStart(2, '0')} of {q.total}</span>
      </div>
      <div>
        {mode === 'choice' && <div className="q-label">Choose one answer</div>}
        <div className="question-text">{question.prompt}</div>
      </div>
      {tools}
      {clar && <Notice tone="info">{clar}</Notice>}

      {phase === 'intro' && (
        <div className="stack">
          <div className="timer-row">
            <Ring value={prepLeft} max={question.prep_sec || 1} label={`${prepLeft}s`} />
            <div className="tx">
              <b>Take a moment to think</b>
              <span>Your answer starts automatically. Recording begins then.</span>
            </div>
          </div>
          <div><button className="btn primary lg" onClick={() => setPhase('answer')}>Start answering now <ArrowRight size={17} /></button></div>
        </div>
      )}

      {phase === 'answer' && (
        <div className="stack">
          <div className="timer-row">
            <Ring value={timeLeft} max={question.time_limit_sec} label={fmtSec(timeLeft)} low={low} />
            <div className="tx">
              <b>{recorded ? 'Answer now. You are being recorded.' : mode === 'choice' ? 'Choose the best answer' : 'Type your answer'}</b>
              <span>You have {fmtSec(question.time_limit_sec)} for this answer.</span>
            </div>
          </div>
          {recorded && (
            <>
              {noSound && (
                <Notice tone="warn">
                  <b>We can’t hear you.</b> Check that your microphone is on and not muted, and speak a little louder.
                </Notice>
              )}
              {speechSupported() && (
                <div className="captions" aria-live="polite">
                  {captions.segments.map((x) => x.text).join(' ')} <span className="interim">{captions.interim}</span>
                  {!captions.segments.length && !captions.interim && <span className="muted">Start speaking. What you say appears here.</span>}
                </div>
              )}
              {upload.retrying && <Notice tone="warn">Your connection is slow. Keep going; we keep saving in the background.</Notice>}
              <div><button className="btn primary lg" onClick={() => finish(false)}><Check size={17} /> I’ve finished my answer</button></div>
            </>
          )}
          {mode === 'text' && (
            <>
              <textarea className="input" rows={8} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type your answer here" autoFocus />
              <div><button className="btn primary lg" disabled={!typed.trim()} onClick={() => finish(false)}>Save answer</button></div>
            </>
          )}
          {mode === 'choice' && (
            <>
              <div className="stack tight">
                {question.options.map((o, k) => (
                  <button key={k} type="button" className={`mcq-opt ${choice === k ? 'on' : ''}`} onClick={() => setChoice(k)}>
                    <span className="key">{String.fromCharCode(65 + k)}</span>
                    {o}
                  </button>
                ))}
              </div>
              <div><button className="btn primary lg" disabled={choice == null} onClick={() => finish(false)}>Save answer</button></div>
            </>
          )}
        </div>
      )}

      {phase === 'review' && review && (
        <div className="stack">
          <div className="review-box">
            <span className="st"><Check size={18} strokeWidth={3} /></span>
            <div className="tx">
              <b>Your answer is recorded</b>
              <span>{fmtSec(review.seconds)} {mode === 'video' ? 'of video' : 'of voice'} · saved safely</span>
            </div>
          </div>
          {review.timedOut && <Notice tone="info">The time for this question ran out, so the recording stopped there.</Notice>}
          {review.text ? (
            <div>
              <div className="small muted" style={{ marginBottom: 6 }}>What we heard (written automatically, may have small mistakes)</div>
              <div className="captions done">{review.text}</div>
            </div>
          ) : (
            speechSupported() && <p className="small muted">We could not show your words here, but your recording is saved and the hiring team can listen to it.</p>
          )}
          <p className="small muted">
            Happy with it? Submit it to go on.{' '}
            {q.redos_left > 0
              ? `If not, you can record it again${q.redos_left === 1 ? ' once' : ` up to ${q.redos_left} times`}. The hiring team can also see earlier recordings.`
              : 'This answer cannot be recorded again.'}
          </p>
          <div className="row">
            <button className="btn primary lg" disabled={redoing} onClick={submitReviewed}>
              <Check size={17} /> Submit this answer
            </button>
            {q.redos_left > 0 && (
              <button className="btn lg" disabled={redoing} onClick={recordAgain}>
                <RotateCcw size={16} /> {redoing ? 'Getting ready…' : 'Record again'}
              </button>
            )}
          </div>
        </div>
      )}

      {phase === 'saving' && (
        <div className="stack">
          {timedOut.current && !recorded && <Notice tone="info">Time is up for this question. Saving what you have.</Notice>}
          <Spinner label={recorded ? (finalPayload.current ? 'Sending your answer…' : 'Finishing your recording… please keep this page open.') : 'Saving…'} />
        </div>
      )}

      {phase === 'save_problem' && (
        <div className="stack">
          <Notice tone="warn">{problem?.text} Check your internet connection, then try again.</Notice>
          <div className="row">
            <button
              className="btn primary"
              onClick={async () => {
                setPhase('saving');
                if (rec.current) await rec.current.finish(60000);
                await submitAnswer(finalPayload.current);
              }}
            >
              <RotateCcw size={15} /> Try again
            </button>
            {problem?.missing && (
              <button
                className="btn"
                onClick={async () => {
                  setPhase('saving');
                  await submitAnswer({ ...finalPayload.current, give_up_missing: true });
                }}
              >
                Continue with what was saved
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const single = !(showCam || (recorded && phase === 'answer'));
  return (
    <div className={single ? 'q-narrow' : ''}>
      <div className="q-head">
        <span className="lbl">Question {question.position + 1} of {q.total}</span>
        <div className="q-progress" aria-hidden="true">
          {Array.from({ length: q.total }, (_, i) => (
            <span key={i} className={i < question.position ? 'done' : i === question.position ? 'now' : ''} />
          ))}
        </div>
      </div>
      <div className={`q-layout ${single ? 'single' : ''}`}>
        {questionCard}
        {recorded && (showCam ? (
          <div className="live-wrap">
            <div className="live">
              <video ref={videoRef} autoPlay muted playsInline />
              {phase === 'answer' ? (
                <span className="rec"><i /> Recording</span>
              ) : phase === 'review' || phase === 'saving' ? (
                <span className="rec" style={{ background: 'rgba(13,17,34,0.55)' }}><Check size={13} /> Recording stopped</span>
              ) : (
                <span className="rec" style={{ background: 'rgba(13,17,34,0.55)' }}><Camera size={13} /> Preview</span>
              )}
              {phase === 'answer' && (
                <span className="mic" aria-hidden="true">
                  <Mic size={13} />
                  <span className="lvl">{Array.from({ length: bars }, (_, i) => <i key={i} className={i < lit ? 'on' : ''} style={{ height: `${5 + i * 1.6}px` }} />)}</span>
                </span>
              )}
              {phase === 'answer' && ['no_face', 'multiple_faces', 'looking_away'].includes(liveFace) && (
                <span className="face-warn">
                  {liveFace === 'no_face' ? 'We cannot see your face' : liveFace === 'multiple_faces' ? 'Only you should be in front of the camera' : 'Please look at the screen'}
                </span>
              )}
            </div>
            <p className="live-note">{phase === 'answer' ? 'Look at the screen and speak clearly.' : phase === 'review' ? 'Nothing is being recorded now.' : 'Recording starts when your answer starts.'}</p>
          </div>
        ) : phase === 'answer' ? (
          <div>
            <div className="live audio-only">
              <span className="rec"><i /> Recording voice</span>
              <Mic size={38} />
            </div>
          </div>
        ) : null)}
      </div>
    </div>
  );
}

/** A countdown ring: the coloured part shrinks as time runs out. */
function Ring({ value, max, label, low }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <div className={`ring ${low ? 'low' : ''}`} role="timer" aria-label={label}>
      <svg viewBox="0 0 78 78">
        <circle className="bg" cx="39" cy="39" r={r} fill="none" strokeWidth="7" />
        <circle className="fg" cx="39" cy="39" r={r} fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
      </svg>
      <span className="val">{label}</span>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Camera, CheckCircle2, Clock, Coffee, HelpCircle, Keyboard, Mic, RotateCcw, ShieldAlert, Video, Volume2, XCircle } from 'lucide-react';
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
  return (
    <div className="cand">
      <div className="cand-top">
        <b>{company}</b>
        {info && <span className="small muted">{info.role}</span>}
      </div>
      <div className="cand-main">
        {monitored && (
          <div className="notice warn" style={{ marginBottom: 14 }}>
            <AlertTriangle size={17} />
            <div>
              <b>Stay on this page until you finish.</b> If you open another tab or app, or minimise this window, your interview ends.
            </div>
          </div>
        )}
        {fatal ? (
          <div className="cand-card stack">
            <h1>Something went wrong</h1>
            <Notice tone="error">{fatal}</Notice>
            <button className="btn" onClick={() => window.location.reload()}>Try again</button>
          </div>
        ) : step === 'loading' ? (
          <div className="center"><Spinner label="Loading your interview…" /></div>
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
          <div className="cand-card stack">
            <Coffee size={30} color="var(--brand)" />
            <h1>Take your time</h1>
            <p className="lead">Your answers so far are saved. You can close this page and come back with the same link before {fmtDateTime(info.expires_at)}.</p>
            <div><button className="btn primary lg" onClick={() => setStep('check')}>Continue the interview</button></div>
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
          <div className="cand-card stack" style={{ textAlign: 'center', alignItems: 'center' }}>
            <ShieldAlert size={44} color="var(--amber)" />
            <h1>Your interview has ended</h1>
            <p className="lead">
              You left the interview page, so the interview was closed, as explained in the terms. Your answers until then have been sent to the hiring team at {company}. Thank you for your time.
            </p>
            <p className="small muted">You can close this page now.</p>
          </div>
        ) : step === 'done' ? (
          <div className="cand-card stack" style={{ textAlign: 'center', alignItems: 'center' }}>
            <CheckCircle2 size={44} color="var(--green)" />
            <h1>Thank you, {info.candidate_first_name}!</h1>
            <p className="lead">Your interview has been submitted. The hiring team at {company} will review it and contact you about the next steps.</p>
            <p className="small muted">You can close this page now.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Blocked({ blocked, onRetry }) {
  return (
    <div className="cand-card stack">
      {blocked.done ? <CheckCircle2 size={36} color="var(--green)" /> : <XCircle size={36} color="var(--ink-3)" />}
      <h1>{blocked.title}</h1>
      <p className="lead">{blocked.text}</p>
      {blocked.retry && (
        <div>
          <button className="btn primary" onClick={onRetry}>Continue on this device</button>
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
      <div className="cand-card stack">
        <h1>Check your email</h1>
        <p className="lead">We sent a 6-digit code to {masked}. It works for {10} minutes.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <input className="input otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
        <button className="btn primary lg" disabled={busy || code.length !== 6} onClick={verify}>Verify</button>
        <button className="btn ghost" disabled={busy} onClick={sendCode}>Send a new code</button>
      </div>
    );
  }

  return (
    <div className="cand-card stack">
      <h1>Hi {info.candidate_first_name}, welcome to your interview</h1>
      <p className="lead">
        This is the first interview round for <b>{info.role}</b> at {info.company}. You answer {info.question_count} question{info.question_count === 1 ? '' : 's'} in your own time; it takes about {info.minutes} minutes.
      </p>
      <ul className="list">
        <li>Use Chrome or Edge on a laptop or phone, somewhere quiet.</li>
        <li>Each question is shown and read aloud. You get a little time to think, then answer by speaking{info.allow_text_mode ? ' (or typing, if you prefer)' : ''}.</li>
        <li>You can take a break between questions. If your connection drops, open this link again and continue where you were.</li>
        <li>Please finish by {fmtDateTime(info.expires_at)}.</li>
      </ul>
      {info.instructions && <Notice tone="info">{info.instructions}</Notice>}
      {!recorderOk && <Notice tone="warn">This browser cannot record answers. Please open this link in the latest Chrome or Edge.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <button className="btn primary lg" disabled={busy} onClick={info.otp_required ? sendCode : verify}>
          {info.otp_required ? `Email me a code to start` : 'Continue'}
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
    <div className="cand-card stack">
      <h1>Terms and conditions</h1>
      <p className="lead">Please read these carefully. You can start the interview only after you accept them.</p>
      <ol className="list terms">
        <li>
          <b>Do the interview yourself.</b> Answer on your own, without help from another person, notes, other websites or AI tools.
        </li>
        {info.end_on_tab_switch && (
          <li>
            <b>Stay on this page until you finish.</b> If you open another tab or app, minimise the browser, or close or reload this page while answering, the interview ends at once and cannot be restarted. Your answers until then are sent to the hiring team.
          </li>
        )}
        {info.face_tracking && (
          <li>
            <b>Face and eye tracking.</b> Your camera stays on while you answer. Your browser checks that your face is visible, that you are alone, and whether you are looking at the screen. A short check at the start (looking at the screen for 3 seconds) sets this up for you. The results are shown to the hiring team with your video; looking away for a moment while thinking is normal and does not count against you.
          </li>
        )}
        <li>
          <b>Your answers are recorded</b>: {mode === 'video' ? 'video and voice' : mode === 'audio' ? 'voice' : 'the text you type'}, and a written transcript of what you say. We also note when each answer starts and if you lose your connection.
        </li>
        <li>
          <b>An AI suggests a rating</b> for each answer, based only on what you say, using the same guide for every candidate. It does not look at your face, expressions, voice tone or background. People from the hiring team check every interview and make all decisions.
        </li>
        <li>
          <b>Your data is kept private.</b> Only the hiring team at {info.company} can see your answers. Recordings are deleted {info.media_retention_days} days after the hiring decision.
        </li>
        <li>
          <b>You can take the interview once.</b> The link is only for you; please do not share it.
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

      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read and I accept the terms and conditions.
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <button className="btn primary lg" disabled={!agree || busy} onClick={submit}>I accept, continue</button>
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
  return (
    <div className="cand-card stack">
      <h1>{resuming ? 'Welcome back' : 'Quick check'}</h1>
      {resuming && <p className="lead">You are at question {Math.min(state.current_position + 1, state.question_count)} of {state.question_count}. Your earlier answers are saved.</p>}
      {mode !== 'text' && (
        <>
          {mode === 'video' ? (
            <div className="preview">
              <video ref={videoRef} autoPlay muted playsInline />
            </div>
          ) : (
            <div className="preview audio-only"><Mic size={36} /></div>
          )}
          {status === 'asking' && <Notice tone="info">Please allow access to your {mode === 'video' ? 'camera and microphone' : 'microphone'} when your browser asks.</Notice>}
          {status === 'denied' && <Notice tone="error">{error}</Notice>}
          {status === 'ok' && (
            <div className="stack tight">
              <span className="small">Say a few words to test your microphone:</span>
              <div className="meter"><span style={{ width: `${Math.round(level * 100)}%` }} /></div>
              <ul className="check-list small">
                {mode === 'video' && <li><CheckCircle2 size={17} className="ok-ic" /> Camera works. Make sure your face is lit and visible.</li>}
                <li>{heard ? <CheckCircle2 size={17} className="ok-ic" /> : <Spinner />} {heard ? 'We can hear you.' : 'Waiting to hear you…'}</li>
                {!speechSupported() && <li><HelpCircle size={17} className="muted" /> Live captions are not available in this browser; your recording is still saved.</li>}
              </ul>
              {faceTracking && (
                <div className="stack tight" style={{ marginTop: 6 }}>
                  <b>Face and eye check</b>
                  {face.step === 'ok' ? (
                    <div className="row small" style={{ color: 'var(--green)' }}>
                      <CheckCircle2 size={17} /> Done. Keep looking at the screen while you answer.
                    </div>
                  ) : face.step === 'unavailable' ? (
                    <Notice tone="warn">Face tracking could not start in this browser. You can still do the interview; the hiring team will see that it was not available.</Notice>
                  ) : face.step === 'checking' || face.step === 'loading' ? (
                    <div className="stack tight">
                      <span className="small">{face.step === 'loading' ? 'Getting ready…' : 'Look at the centre of the screen and keep still…'}</span>
                      <div className="meter"><span style={{ width: `${Math.round(face.progress * 100)}%`, background: 'var(--brand)' }} /></div>
                    </div>
                  ) : (
                    <>
                      {face.problem && <Notice tone="warn">{face.problem}</Notice>}
                      <span className="small">Sit so your whole face is in the picture, look at the centre of the screen, then start the 3-second check.</span>
                      <div>
                        <button className="btn" onClick={runFaceCheck}>{face.problem ? 'Try the check again' : 'Start the face and eye check'}</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {mode === 'text' && <p className="lead">You chose to type your answers. Each question has a time limit, shown on screen.</p>}
      <div>
        <button
          className="btn primary lg"
          disabled={!ready || busy}
          onClick={async () => {
            setBusy(true);
            logEvent('device_check_passed');
            await onReady();
            setBusy(false);
          }}
        >
          {resuming ? 'Continue' : "I'm ready, start the interview"}
        </button>
      </div>
    </div>
  );
}

function Between({ state, onNext, onBreak, canBreak }) {
  return (
    <div className="cand-card stack">
      <CheckCircle2 size={30} color="var(--green)" />
      <h1>Answer saved</h1>
      <p className="lead">
        {state.current_position} of {state.question_count} done. Next is question {state.current_position + 1}.
      </p>
      <div className="row">
        <button className="btn primary lg" onClick={onNext}>Next question</button>
        {canBreak && <button className="btn lg" onClick={onBreak}><Coffee size={17} /> Take a break</button>}
      </div>
    </div>
  );
}

function Submit({ capi, onDone, onError }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="cand-card stack">
      <h1>All questions answered</h1>
      <p className="lead">Submit your interview to send it to the hiring team. You cannot change your answers after this.</p>
      <div>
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
  const sound = useRef(null);
  // Microphone level during the answer: warn the candidate when nothing is heard, and send a summary.
  useEffect(() => {
    if (phase !== 'answer' || !q || !recorded || !streamRef.current) return undefined;
    const a = { n: 0, heard: 0, peak: 0, t0: performance.now(), last: performance.now() };
    sound.current = a;
    setNoSound(false);
    const stop = micLevel(streamRef.current, (level) => {
      a.n += 1;
      if (level > a.peak) a.peak = level;
      if (level > 0.06) {
        a.heard += 1;
        a.last = performance.now();
      }
    });
    const t = setInterval(() => setNoSound(performance.now() - a.last > 8000), 1000);
    return () => {
      stop();
      clearInterval(t);
      setNoSound(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, q]);

  // Stop measuring if this screen goes away in the middle of an answer.
  useEffect(() => () => trackerRef.current?.stopLoop(), [trackerRef]);
  const [q, setQ] = useState(null);
  const [phase, setPhase] = useState('loading'); // loading | intro | answer | saving | save_problem
  const [prepLeft, setPrepLeft] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [captions, setCaptions] = useState({ segments: [], interim: '' });
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState(null);
  const [clar, setClar] = useState(null);
  const [upload, setUpload] = useState({});
  const [problem, setProblem] = useState(null);
  const [speaking, setSpeaking] = useState(false);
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

  // Load the current question (this also starts the attempt on the server).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await capi.call('/questions/current', { method: 'POST' });
        if (!alive) return;
        if (r.done) return onSaved({ done: true, next_position: r.total });
        attemptRef.current = r.attempt_id;
        setQ(r);
        const hasPrep = r.mode !== 'choice' && r.mode !== 'text' && r.question.prep_sec > 0;
        setPrepLeft(hasPrep ? r.question.prep_sec : 0);
        setPhase(hasPrep ? 'intro' : 'answer');
      } catch (err) {
        onError(err);
      }
      return undefined;
    })();
    return () => {
      alive = false;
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
      if (mode === 'choice') payload.selected_option = choice;
      else if (mode === 'text') payload.transcript = typed;
      else {
        const segments = (await cap.current?.stop()) || [];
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
      await submitAnswer(payload);
    },
    [mode, choice, typed, state.language, submitAnswer, logEvent],
  );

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

  if (phase === 'loading' || !q) return <div className="center"><Spinner label="Loading the question…" /></div>;
  const question = q.question;
  const low = timeLeft <= 15;

  return (
    <div className="stack">
      <div className="row between">
        <div className="progress-dots" aria-label={`Question ${question.position + 1} of ${q.total}`}>
          {Array.from({ length: q.total }, (_, i) => (
            <span key={i} className={i < question.position ? 'done' : i === question.position ? 'now' : ''} />
          ))}
        </div>
        <span className="small muted">Question {question.position + 1} of {q.total}</span>
      </div>

      <div className="cand-card stack">
        {q.attempt_no > 1 && <Notice tone="warn">Your earlier try at this question was interrupted, so it starts again.</Notice>}
        <div className="question-text">{question.prompt}</div>
        <div className="row">
          {mode !== 'choice' && (
            <button className="btn sm" disabled={speaking} onClick={() => { logEvent('question_repeated'); readAloud(question.prompt); }}>
              <Volume2 size={15} /> Hear again
            </button>
          )}
          {question.clarifications > 0 && !clar && ['intro', 'answer'].includes(phase) && (
            <button className="btn sm" onClick={askClarification}>
              <HelpCircle size={15} /> I don't understand the question
            </button>
          )}
        </div>
        {clar && <Notice tone="info">{clar}</Notice>}

        {phase === 'intro' && (
          <div className="stack">
            <div className="row between">
              <span className="lead">Take a moment to think. Your answer starts in</span>
              <span className="timer">{prepLeft}s</span>
            </div>
            <div className="bar"><span style={{ width: `${100 - (100 * prepLeft) / question.prep_sec}%` }} /></div>
            <div><button className="btn primary lg" onClick={() => setPhase('answer')}>Start answering now</button></div>
          </div>
        )}

        {phase === 'answer' && (
          <div className="stack">
            <div className="row between">
              <span className="small muted">
                <Clock size={14} style={{ verticalAlign: -2 }} /> You have {fmtSec(question.time_limit_sec)} for this answer
              </span>
              <span className={`timer ${low ? 'low' : ''}`}>{fmtSec(timeLeft)}</span>
            </div>
            {recorded && (
              <>
                {mode === 'video' ? (
                  <div className="preview">
                    <video ref={videoRef} autoPlay muted playsInline />
                    <span className="rec"><i /> Recording</span>
                    {['no_face', 'multiple_faces', 'looking_away'].includes(liveFace) && (
                      <span className="face-warn">
                        {liveFace === 'no_face' ? 'We cannot see your face' : liveFace === 'multiple_faces' ? 'Only you should be in front of the camera' : 'Please look at the screen'}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="preview audio-only">
                    <span className="rec"><i /> Recording</span>
                    <Mic size={34} />
                  </div>
                )}
                {noSound && (
                  <Notice tone="warn">
                    <b>We can't hear you.</b> Check that your microphone is on and not muted, and speak a little louder.
                  </Notice>
                )}
                {speechSupported() && (
                  <div className="captions" aria-live="polite">
                    {captions.segments.map((s) => s.text).join(' ')} <span className="interim">{captions.interim}</span>
                    {!captions.segments.length && !captions.interim && <span className="muted">Start speaking. What you say appears here.</span>}
                  </div>
                )}
                {upload.retrying && <Notice tone="warn">Your connection is slow. Keep going; we keep saving in the background.</Notice>}
                <div><button className="btn primary lg" onClick={() => finish(false)}>I've finished my answer</button></div>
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

        {phase === 'saving' && (
          <div className="stack">
            {timedOut.current && <Notice tone="info">Time is up for this question. Saving what you have.</Notice>}
            <Spinner label={recorded ? 'Saving your recording… please keep this page open.' : 'Saving…'} />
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
      {recorded && phase === 'intro' && (
        <p className="small muted" style={{ textAlign: 'center' }}>
          <Camera size={13} style={{ verticalAlign: -2 }} /> Recording starts when your answer starts.
        </p>
      )}
    </div>
  );
}

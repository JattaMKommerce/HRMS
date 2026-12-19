import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Check, CheckCircle2, ChevronRight, Info, X } from 'lucide-react';
import { STATUS_LABEL, STATUS_TONE, ROUTING_LABEL, ROUTING_TONE, DECISION_LABEL, DECISION_TONE } from '../lib/format';

export function Spinner({ label }) {
  return (
    <span className="row" role="status">
      <span className="spinner" />
      {label && <span className="muted small">{label}</span>}
    </span>
  );
}

export const Loading = ({ label = 'Loading…' }) => (
  <div className="center">
    <Spinner label={label} />
  </div>
);

export function Badge({ tone = 'grey', children, title }) {
  return (
    <span className={`badge ${tone}`} title={title}>
      {children}
    </span>
  );
}
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status] || status}</Badge>;
export const RoutingBadge = ({ routing }) => (routing ? <Badge tone={ROUTING_TONE[routing]}>{ROUTING_LABEL[routing] || routing}</Badge> : null);
export const DecisionBadge = ({ decision }) =>
  decision && decision !== 'pending' ? <Badge tone={DECISION_TONE[decision]}>{DECISION_LABEL[decision] || decision}</Badge> : null;

const NOTICE_ICON = { info: Info, warn: AlertTriangle, error: AlertCircle, ok: CheckCircle2 };
export function Notice({ tone = 'info', children }) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={17} />
      <div>{children}</div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span>
        {label} {hint && <span className="hint">· {hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="empty">
      {Icon && <Icon size={34} />}
      <div style={{ fontWeight: 600, color: 'var(--ink-2)' }}>{title}</div>
      {children && <div className="small" style={{ marginTop: 4 }}>{children}</div>}
    </div>
  );
}

const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, tone = 'ok') => {
    const id = Math.random();
    setItems((xs) => [...xs, { id, text, tone }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Runs an async action with a busy flag; shows errors as a toast. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn, success) => {
      setBusy(true);
      try {
        const r = await fn();
        if (success) toast(success);
        return r;
      } catch (err) {
        toast(err.message || 'Something went wrong', 'error');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [run, busy];
}

/** Loads data on mount and when deps change. */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn()
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => alive && setState({ data: null, error, loading: false }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

export function RatingDot({ value }) {
  if (value == null) return <span className="rating-dot" title="Not assessed">–</span>;
  return <span className={`rating-dot r${value}`}>{value}</span>;
}

/** Numbered steps across the top of a page: 1 Choose file → 2 Check → 3 Send. current is 0-based. */
export function Stepper({ steps, current }) {
  return (
    <ol className="stepper">
      {steps.map((label, i) => (
        <li key={label} className={i < current ? 'done' : i === current ? 'now' : ''}>
          <span className="dot">{i < current ? <Check size={14} /> : i + 1}</span>
          <span className="lbl">{label}</span>
        </li>
      ))}
    </ol>
  );
}

/** A numbered step card with a title, a short explanation, a status line and its buttons. */
export function StepCard({ n, title, done, children, status, actions, dim }) {
  return (
    <div className={`step-card ${done ? 'done' : ''} ${dim ? 'dim' : ''}`}>
      <div className="step-num">{done ? <Check size={16} /> : n}</div>
      <div className="step-body">
        <h3>{title}</h3>
        <div className="step-text">{children}</div>
        {status && <div className="step-status">{status}</div>}
        {actions && <div className="row" style={{ marginTop: 12 }}>{actions}</div>}
      </div>
    </div>
  );
}

/** Folded-away section for settings most people never need. */
export function More({ title = 'More options', children, open }) {
  return (
    <details className="more" open={open}>
      <summary>
        <ChevronRight size={15} className="chev" /> {title}
      </summary>
      <div className="more-body">{children}</div>
    </details>
  );
}

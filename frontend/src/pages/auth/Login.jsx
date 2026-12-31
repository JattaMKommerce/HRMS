import React, { useState, useContext, useEffect } from 'react';
import { useNavigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import {
  Lock, Mail, ShieldAlert, KeyRound, X, ArrowRight, ArrowLeft,
  Eye, EyeOff, Building2, User, CheckCircle2, Sparkles, Home,
  QrCode, IndianRupee, CalendarDays, Download, Smartphone, MessageSquareText
} from 'lucide-react';
import BookDemoModal from '../../components/marketing/BookDemoModal';
import heroBg from '../../assets/squarespace_hero_bg.jpg';
import './Login.css';

// Code sign-in (SMS/email) is built but switched off; set VITE_OTP_LOGIN=true (and OTP_LOGIN_ENABLED=true on the server) to offer it.
const OTP_LOGIN = import.meta.env.VITE_OTP_LOGIN === 'true';

// ── Test accounts (company testing phase) ─────────────────────────────────
// Off: the HRMS is in real use. Only for local testing, build with VITE_SHOW_TEST_ACCOUNTS=true.
// Never shown inside the Android/iOS app.
const SHOW_TEST_ACCOUNTS = import.meta.env.VITE_SHOW_TEST_ACCOUNTS === 'true';
// Shared logins for the company testing phase (created by the server, see backend/src/config/testing.js).
const TEST_ACCOUNTS = [
  { key: 'admin', label: 'Admin', role: 'Organization & HR admin', identifier: 'admin1@jattamkommerce.com', password: 'admin123' }
];

// Running inside the Android/iOS app (or the app's web mode): keep the screen focused on signing in.
const isAppContext = () => {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.Capacitor?.isNativePlatform?.()) ||
      window.location.protocol === 'capacitor:' ||
      localStorage.getItem('jmk_app_mode') === 'true';
  } catch {
    return false;
  }
};

const Login = ({ defaultMode }) => {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { login, requestOtp, loginWithOtp, registerOrganization, error: authError } = useContext(AuthContext);
  const inApp = isAppContext();
  // Phone users sign in with a one-time code by default; password stays one tap away.
  const [method, setMethod] = useState(OTP_LOGIN && inApp ? 'otp' : 'password');
  const [otpId, setOtpId] = useState('');
  const [otp, setOtp] = useState({ challenge: null, sentTo: '', code: '', devCode: '', resendIn: 0 });

  // Determine mode from prop, pathname, or query param
  const urlMode = searchParams.get('mode') || (location.pathname === '/signup' || location.pathname === '/register' ? 'signup' : 'signin');
  const [mode, setMode] = useState(defaultMode || urlMode);

  // Sign In State
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);

  // Sign Up State
  const [accountType, setAccountType] = useState(searchParams.get('type') === 'individual' ? 'individual' : 'business');
  const [orgName, setOrgName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // UI State
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);
  const [activeTestAccount, setActiveTestAccount] = useState(null);

  const appContext = isAppContext();

  // Update mode when URL or route changes
  useEffect(() => {
    if (urlMode) {
      setMode(urlMode);
    }
  }, [urlMode, location.pathname]);

  useEffect(() => {
    if (searchParams.get('type') === 'individual') setAccountType('individual');
  }, [searchParams]);

  // Detect if user was redirected due to expired session
  useEffect(() => {
    try {
      const wasExpired = sessionStorage.getItem('jmk_session_expired') === 'true' ||
                         window.location.search.includes('session_expired');
      if (wasExpired) {
        setFormError('Your session has expired. Please sign in again.');
        sessionStorage.removeItem('jmk_session_expired');
      }
    } catch {}
  }, []);

  // Clear errors when toggling modes
  useEffect(() => {
    setFormError('');
    setSuccessMessage('');
  }, [mode]);

  // Calculate password strength
  const getPasswordStrength = (pass) => {
    if (!pass) return { score: 0, text: '', color: '#e2e8f0' };
    let score = 0;
    if (pass.length >= 8) score += 1;
    if (/[A-Z]/.test(pass)) score += 1;
    if (/[0-9]/.test(pass)) score += 1;
    if (/[^A-Za-z0-9]/.test(pass)) score += 1;

    if (score <= 1) return { score: 25, text: 'Weak', color: '#ef4444' };
    if (score === 2) return { score: 50, text: 'Fair', color: '#f59e0b' };
    if (score === 3) return { score: 75, text: 'Good', color: '#3b82f6' };
    return { score: 100, text: 'Strong', color: '#10b981' };
  };

  const passStrength = getPasswordStrength(regPassword);

  const goHome = (loggedUser) => {
    if (!loggedUser) return navigate('/');
    const roles = loggedUser.roles || [];
    if (roles.includes('SUPER_ADMIN') && !roles.includes('ORG_ADMIN')) return navigate('/platform/dashboard');
    const isOnlyEmployee = roles.includes('EMPLOYEE') &&
      !['ORG_ADMIN', 'HR_ADMIN', 'MANAGER', 'PAYROLL_MANAGER', 'FINANCE'].some(r => roles.includes(r));
    navigate(isOnlyEmployee ? '/app/employee/dashboard' : '/app/dashboard');
  };

  // Sign in with the given credentials and route by role
  const signInWith = async (id, pass) => {
    setFormError('');
    setLoading(true);
    const result = await login(id, pass);
    setLoading(false);
    if (result?.success) goHome(result.user);
    else setFormError(result?.message || 'Login failed. Please verify your credentials.');
  };

  // Resend countdown for the one-time code
  useEffect(() => {
    if (!otp.resendIn) return undefined;
    const t = setTimeout(() => setOtp(o => ({ ...o, resendIn: Math.max(0, o.resendIn - 1) })), 1000);
    return () => clearTimeout(t);
  }, [otp.resendIn]);

  const sendOtp = async (e) => {
    e?.preventDefault();
    if (!otpId.trim()) { setFormError('Enter your mobile number or Employee ID'); return; }
    setFormError('');
    setSuccessMessage('');
    setLoading(true);
    const r = await requestOtp(otpId);
    setLoading(false);
    if (!r.success) {
      setFormError(r.message);
      if (r.retry_after) setOtp(o => ({ ...o, resendIn: r.retry_after }));
      return;
    }
    setOtp({ challenge: r.challenge, sentTo: r.message, code: '', devCode: r.dev_code || '', resendIn: r.resend_after || 30 });
  };

  const verifyOtp = async (e) => {
    e?.preventDefault();
    const code = otp.code.replace(/\D/g, '');
    if (code.length !== 6) { setFormError('Enter the 6-digit code'); return; }
    setFormError('');
    setLoading(true);
    const r = await loginWithOtp(otp.challenge, code);
    setLoading(false);
    if (r.success) goHome(r.user);
    else setFormError(r.message);
  };

  // Handle Sign In submission
  const handleSignIn = async (e) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setFormError('Please provide your Employee ID/Email and password');
      return;
    }
    await signInWith(identifier.trim(), password);
  };

  // One-click sign in with a test account (also fills the form so it is visible)
  const signInAsTestAccount = async (account) => {
    setIdentifier(account.identifier);
    setPassword(account.password);
    setActiveTestAccount(account.key);
    await signInWith(account.identifier, account.password);
    setActiveTestAccount(null);
  };

  // Handle Sign Up submission
  const handleSignUp = async (e) => {
    e.preventDefault();
    const isIndividual = accountType === 'individual';
    const workspaceName = orgName.trim() || (isIndividual && firstName.trim()
      ? `${firstName.trim()} ${lastName.trim()}`.trim() + "'s Home"
      : '');

    if (!workspaceName || !firstName.trim() || !lastName.trim() || !regEmail.trim() || !regPassword) {
      setFormError(isIndividual
        ? 'Please fill in your name, email and password'
        : 'All fields are required to register your organization');
      return;
    }

    if (regPassword.length < 8) {
      setFormError('Password must be at least 8 characters long');
      return;
    }

    if (!agreeTerms) {
      setFormError('Please accept the Terms of Service to continue');
      return;
    }

    setFormError('');
    setLoading(true);

    try {
      const res = await registerOrganization({
        orgName: workspaceName,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: regEmail.trim(),
        password: regPassword
      });
      setLoading(false);

      if (res && res.success) {
        setSuccessMessage(isIndividual
          ? '🎉 Your workspace is ready! You can now sign in.'
          : '🎉 Organization registered successfully! You can now sign in.');
        // Prefill email in login form and switch mode after short delay
        setIdentifier(regEmail.trim());
        setPassword('');
        setTimeout(() => {
          setMode('signin');
        }, 1800);
      } else {
        setFormError(res?.message || 'Registration failed. Please try again.');
      }
    } catch (err) {
      setLoading(false);
      setFormError(err.message || 'An unexpected error occurred during registration.');
    }
  };

  const showBackToSite = typeof window !== 'undefined' &&
    !appContext &&
    window.location.hostname !== 'localhost';

  return (
    <div className={`auth-shell ${appContext ? 'is-app' : ''}`}>
      {/* ── Brand panel (web only) ─────────────────────────────────── */}
      {!appContext && (
        <aside className="auth-brand-panel" style={{ backgroundImage: `url(${heroBg})` }}>
          <div className="auth-brand-shade" />
          <div className="auth-brand-content">
            <Link to="/" className="auth-brand">
              <span className="auth-brand-mark"><Building2 size={18} strokeWidth={2.4} /></span>
              <span>JMK HRMS</span>
            </Link>

            <div className="auth-brand-copy">
              <h1>Your people, attendance and payroll, finally calm.</h1>
              <p>For businesses of every size, and for households managing the people who help them.</p>
              <ul className="auth-brand-points">
                <li><span><Sparkles size={15} /></span> Stella AI ranks your day and clears the busywork</li>
                <li><span><QrCode size={15} /></span> QR & GPS attendance with no hardware</li>
                <li><span><IndianRupee size={15} /></span> Payroll with EPF, ESIC, PT and TDS built in</li>
              </ul>
            </div>

            <div className="auth-brand-cta">
              <div>
                <strong>New to JMK HRMS?</strong>
                <span>See it set up for your team in 20 minutes.</span>
              </div>
              <button type="button" className="auth-btn-light" onClick={() => setDemoOpen(true)}>
                <CalendarDays size={16} /> Book a demo
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* ── Form panel ─────────────────────────────────────────────── */}
      <main className="auth-form-panel">
        <div className="auth-form-top">
          {appContext ? (
            <span className="auth-brand auth-brand-dark">
              <span className="auth-brand-mark"><Building2 size={18} strokeWidth={2.4} /></span>
              <span>JMK HRMS</span>
            </span>
          ) : (
            <Link to="/" className="auth-brand auth-brand-dark auth-brand-mobile-only">
              <span className="auth-brand-mark"><Building2 size={18} strokeWidth={2.4} /></span>
              <span>JMK HRMS</span>
            </Link>
          )}
          {showBackToSite && (
            <Link to="/" className="auth-back-link">
              <ArrowLeft size={15} />
              <span>Back to website</span>
            </Link>
          )}
        </div>

        <div className="auth-card">
          {/* Mode tabs */}
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              className={mode === 'signin' ? 'is-active' : ''}
              onClick={() => setMode('signin')}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={mode === 'signup' ? 'is-active' : ''}
              onClick={() => setMode('signup')}
            >
              Create account
            </button>
          </div>

          <div className="auth-header">
            <h2>{mode === 'signin' ? 'Welcome back' : accountType === 'individual' ? 'Start free' : 'Create your organization'}</h2>
            <p>
              {mode === 'signin'
                ? (method === 'otp' ? 'Sign in with a one-time code sent to your phone.' : 'Sign in with your work email or employee ID.')
                : accountType === 'individual'
                  ? 'A personal workspace for your home staff or small team.'
                  : 'Launch an HRMS workspace for your company.'}
            </p>
          </div>

          {(formError || authError) && (
            <div className="auth-alert auth-alert-error" role="alert">
              <ShieldAlert size={17} />
              <span>{formError || authError}</span>
            </div>
          )}

          {successMessage && (
            <div className="auth-alert auth-alert-success" role="status">
              <CheckCircle2 size={17} />
              <span>{successMessage}</span>
            </div>
          )}

          {mode === 'signin' && OTP_LOGIN && (
            <div className="auth-method" role="tablist" aria-label="Sign-in method">
              <button type="button" role="tab" aria-selected={method === 'otp'} className={method === 'otp' ? 'is-active' : ''}
                onClick={() => { setMethod('otp'); setFormError(''); }}>
                <Smartphone size={15} /> Mobile OTP
              </button>
              <button type="button" role="tab" aria-selected={method === 'password'} className={method === 'password' ? 'is-active' : ''}
                onClick={() => { setMethod('password'); setFormError(''); }}>
                <Lock size={15} /> Password
              </button>
            </div>
          )}

          {/* ONE-TIME CODE SIGN IN */}
          {mode === 'signin' && method === 'otp' && (
            !otp.challenge ? (
              <form onSubmit={sendOtp} className="auth-form">
                <label className="auth-field">
                  <span>Mobile number or Employee ID</span>
                  <div className="auth-input-wrap">
                    <Smartphone size={17} />
                    <input
                      type="text"
                      inputMode="tel"
                      placeholder="98765 43210 or EMP-101"
                      value={otpId}
                      onChange={(e) => setOtpId(e.target.value)}
                      autoComplete="tel"
                      required
                    />
                  </div>
                </label>
                <button type="submit" className="auth-submit" disabled={loading || otp.resendIn > 0}>
                  {loading ? 'Sending code…' : otp.resendIn > 0 ? `Try again in ${otp.resendIn}s` : <>Send code <ArrowRight size={16} /></>}
                </button>
                <p className="auth-hint">No registration needed: use the mobile number HR has on file. The code arrives by SMS (or by email if SMS can't reach you).</p>
              </form>
            ) : (
              <form onSubmit={verifyOtp} className="auth-form">
                <div className="auth-alert auth-alert-success" role="status">
                  <MessageSquareText size={17} />
                  <span>{otp.sentTo}</span>
                </div>
                {otp.devCode && (
                  <div className="auth-alert auth-alert-dev" role="note">
                    <KeyRound size={17} />
                    <span>Test server: no SMS is set up, so your code is <strong>{otp.devCode}</strong></span>
                  </div>
                )}
                <label className="auth-field">
                  <span>6-digit code</span>
                  <input
                    className="auth-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="••••••"
                    value={otp.code}
                    onChange={(e) => setOtp(o => ({ ...o, code: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                    autoFocus
                    required
                  />
                </label>
                <button type="submit" className="auth-submit" disabled={loading || otp.code.length !== 6}>
                  {loading ? 'Verifying…' : <>Verify and sign in <ArrowRight size={16} /></>}
                </button>
                <div className="auth-row">
                  <button type="button" className="auth-text-btn" onClick={() => { setOtp({ challenge: null, sentTo: '', code: '', devCode: '', resendIn: 0 }); setFormError(''); }}>
                    <ArrowLeft size={14} /> Change number
                  </button>
                  <button type="button" className="auth-text-btn" onClick={sendOtp} disabled={loading || otp.resendIn > 0}>
                    {otp.resendIn > 0 ? `Resend in ${otp.resendIn}s` : 'Resend code'}
                  </button>
                </div>
              </form>
            )
          )}

          {/* SIGN IN FORM */}
          {mode === 'signin' && method === 'password' && (
            <form onSubmit={handleSignIn} className="auth-form">
              <label className="auth-field">
                <span>Employee ID or work email</span>
                <div className="auth-input-wrap">
                  <Mail size={17} />
                  <input
                    type="text"
                    placeholder="you@company.com or EMP-101"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    autoComplete="username"
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Password</span>
                <div className="auth-input-wrap">
                  <Lock size={17} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="auth-eye"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </label>

              <div className="auth-row">
                <label className="auth-check">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>
                <button type="button" onClick={() => setShowForgotModal(true)} className="auth-text-btn">
                  Forgot password?
                </button>
              </div>

              <button type="submit" className="auth-submit" disabled={loading}>
                {loading ? 'Signing in…' : <>Sign in <ArrowRight size={16} /></>}
              </button>

              {/* Test accounts: visible credentials + one-click sign in (pre-production) */}
              {SHOW_TEST_ACCOUNTS && !inApp && (
                <div className="auth-test-panel">
                  <div className="auth-test-head">
                    <span>Test accounts</span>
                    <em>For testing only</em>
                  </div>
                  {TEST_ACCOUNTS.map(acc => (
                    <div key={acc.key} className="auth-test-row">
                      <div className="auth-test-info">
                        <strong>{acc.label} <small>{acc.role}</small></strong>
                        <code title="Login ID">{acc.identifier}</code>
                        <code title="Password">{acc.password}</code>
                      </div>
                      <button
                        type="button"
                        className="auth-test-btn"
                        onClick={() => signInAsTestAccount(acc)}
                        disabled={loading}
                      >
                        {activeTestAccount === acc.key ? 'Signing in…' : <>Sign in <ArrowRight size={14} /></>}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="auth-footer-links">
                <span>Have an activation link?</span>
                <Link to="/activate">Activate account</Link>
              </div>
            </form>
          )}

          {/* SIGN UP FORM */}
          {mode === 'signup' && (
            <form onSubmit={handleSignUp} className="auth-form">
              <div className="auth-type" role="radiogroup" aria-label="Account type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'business'}
                  className={accountType === 'business' ? 'is-active' : ''}
                  onClick={() => setAccountType('business')}
                >
                  <Building2 size={18} />
                  <span><strong>Business</strong><em>Company or team</em></span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'individual'}
                  className={accountType === 'individual' ? 'is-active' : ''}
                  onClick={() => setAccountType('individual')}
                >
                  <Home size={18} />
                  <span><strong>Individual</strong><em>Home or freelancer</em></span>
                </button>
              </div>

              <label className="auth-field">
                <span>{accountType === 'individual' ? 'Workspace name (optional)' : 'Organization / company name'}</span>
                <div className="auth-input-wrap">
                  {accountType === 'individual' ? <Home size={17} /> : <Building2 size={17} />}
                  <input
                    type="text"
                    placeholder={accountType === 'individual'
                      ? (firstName ? `${firstName}'s Home` : 'e.g. Sharma Residence')
                      : 'e.g. Acme Corporation'}
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    required={accountType === 'business'}
                  />
                </div>
              </label>

              <div className="auth-grid-2">
                <label className="auth-field">
                  <span>First name</span>
                  <div className="auth-input-wrap">
                    <User size={17} />
                    <input
                      type="text"
                      placeholder="First name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      required
                      autoComplete="given-name"
                    />
                  </div>
                </label>
                <label className="auth-field">
                  <span>Last name</span>
                  <div className="auth-input-wrap">
                    <User size={17} />
                    <input
                      type="text"
                      placeholder="Last name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      required
                      autoComplete="family-name"
                    />
                  </div>
                </label>
              </div>

              <label className="auth-field">
                <span>{accountType === 'individual' ? 'Email' : 'Work email'}</span>
                <div className="auth-input-wrap">
                  <Mail size={17} />
                  <input
                    type="email"
                    placeholder={accountType === 'individual' ? 'you@gmail.com' : 'admin@company.com'}
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Password (min 8 characters)</span>
                <div className="auth-input-wrap">
                  <Lock size={17} />
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    placeholder="Create a strong password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    required
                    minLength={8}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword(!showRegPassword)}
                    className="auth-eye"
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  >
                    {showRegPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {regPassword && (
                  <div className="auth-strength">
                    <div className="auth-strength-bar">
                      <div style={{ width: `${passStrength.score}%`, backgroundColor: passStrength.color }} />
                    </div>
                    <span style={{ color: passStrength.color }}>{passStrength.text}</span>
                  </div>
                )}
              </label>

              <label className="auth-check auth-terms">
                <input
                  type="checkbox"
                  checked={agreeTerms}
                  onChange={(e) => setAgreeTerms(e.target.checked)}
                  required
                />
                <span>I agree to the JMK HRMS Terms of Service & Privacy Policy</span>
              </label>

              <button type="submit" className="auth-submit" disabled={loading}>
                {loading
                  ? 'Creating your workspace…'
                  : <>{accountType === 'individual' ? 'Create free account' : 'Create organization'} <ArrowRight size={16} /></>}
              </button>

              <div className="auth-footer-links">
                <span>Already have an account?</span>
                <button type="button" onClick={() => setMode('signin')}>Sign in</button>
              </div>
            </form>
          )}
        </div>

        {!appContext && (
          <div className="auth-below-card">
            <button type="button" className="auth-text-btn" onClick={() => setDemoOpen(true)}>
              <CalendarDays size={15} /> Prefer a guided tour? Book a demo
            </button>
            <a href="/jmk-hrms.apk" download className="auth-text-btn">
              <Download size={15} /> Android app
            </a>
          </div>
        )}
      </main>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="auth-modal-overlay" onClick={() => setShowForgotModal(false)}>
          <div className="auth-modal-card" role="dialog" aria-modal="true" aria-labelledby="forgot-title" onClick={(e) => e.stopPropagation()}>
            <div className="auth-modal-header">
              <div className="auth-modal-title-row">
                <KeyRound size={20} />
                <h3 id="forgot-title">Forgot your password?</h3>
              </div>
              <button
                type="button"
                className="auth-modal-close"
                onClick={() => setShowForgotModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="auth-modal-body">
              <p>For security, password resets are handled by your HR and IT administrators.</p>
              <div className="auth-info-box">
                <strong>Contact HR support</strong>
                <span>📧 <a href="mailto:hr.jattamkommerce@gmail.com">hr.jattamkommerce@gmail.com</a></span>
                <span>🏢 HR Desk: Ext. 104 / General Office</span>
              </div>
              <p className="auth-modal-muted">Once verified, your administrator will send you a secure temporary password.</p>
            </div>
            <div className="auth-modal-footer">
              <button type="button" className="auth-submit" onClick={() => setShowForgotModal(false)}>
                Understood
              </button>
            </div>
          </div>
        </div>
      )}

      <BookDemoModal
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        defaultSegment={accountType}
        source="login_page"
      />
    </div>
  );
};

export default Login;

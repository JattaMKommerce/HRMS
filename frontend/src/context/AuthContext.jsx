import React, { createContext, useState, useEffect, useRef } from 'react';
import api from '../services/api';

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  // Pre-load saved user from localStorage for instant, persistent login on launch
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('currentUser');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });
  const [loading, setLoading] = useState(() => {
    try {
      return Boolean(localStorage.getItem('accessToken') || localStorage.getItem('refreshToken'));
    } catch {
      return false;
    }
  });
  const [error, setError] = useState(null);
  // The temporary password typed at sign-in, kept in memory only, so the "create your password"
  // screen does not ask for it again. Gone on reload.
  const signInPassword = useRef('');

  useEffect(() => {
    const onRequired = () => setUser(u => {
      if (!u || u.must_change_password) return u;
      const next = { ...u, must_change_password: true };
      localStorage.setItem('currentUser', JSON.stringify(next));
      return next;
    });
    window.addEventListener('jmk:password-change-required', onRequired);
    return () => window.removeEventListener('jmk:password-change-required', onRequired);
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('accessToken');
      const refreshToken = localStorage.getItem('refreshToken');

      if (token) {
        try {
          const res = await api.get('/auth/me');
          if (res.data?.success) {
            const userData = res.data.data.user;
            setUser(userData);
            localStorage.setItem('currentUser', JSON.stringify(userData));
          }
        } catch (err) {
          // If 401, attempt silent refresh before clearing credentials
          if (err.response?.status === 401 && refreshToken) {
            try {
              const refreshRes = await api.post('/auth/refresh', { refreshToken });
              if (refreshRes.data?.success) {
                const newAccessToken = refreshRes.data.data.accessToken;
                localStorage.setItem('accessToken', newAccessToken);
                const retryRes = await api.get('/auth/me');
                if (retryRes.data?.success) {
                  const userData = retryRes.data.data.user;
                  setUser(userData);
                  localStorage.setItem('currentUser', JSON.stringify(userData));
                  setLoading(false);
                  return;
                }
              }
            } catch (refreshErr) {
              console.warn('Session refresh failed:', refreshErr?.message);
              // Only clear if refresh token is genuinely invalid or revoked
              if (refreshErr.response?.status === 401 || refreshErr.response?.status === 403) {
                localStorage.removeItem('accessToken');
                localStorage.removeItem('refreshToken');
                localStorage.removeItem('currentUser');
                sessionStorage.setItem('jmk_session_expired', 'true');
                setUser(null);
              }
            }
          } else if (err.response?.status === 401 || err.response?.status === 403) {
            localStorage.removeItem('accessToken');
            localStorage.removeItem('refreshToken');
            localStorage.removeItem('currentUser');
            sessionStorage.setItem('jmk_session_expired', 'true');
            setUser(null);
          }
          // Note: If error was a network error (offline, phone booting up), we preserve the saved user!
        }
      } else {
        localStorage.removeItem('currentUser');
        setUser(null);
      }
      setLoading(false);
    };

    initAuth();
  }, []);

  const storeSession = ({ user: userData, accessToken, refreshToken }) => {
    localStorage.setItem('accessToken', accessToken);
    localStorage.setItem('refreshToken', refreshToken);
    localStorage.setItem('currentUser', JSON.stringify(userData));
    setUser(userData);
  };

  const errorMessage = (err, fallback) => {
    const msg = err.response?.data?.message;
    if (msg) return msg;
    if (err.message === 'Network Error') return 'Unable to reach the HRMS server. Please check your internet connection.';
    if (err.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
    return err.message || fallback;
  };

  const login = async (identifier, password) => {
    setError(null);
    const cleanIdentifier = (identifier || '').trim();
    try {
      const res = await api.post('/auth/login', { email: cleanIdentifier, identifier: cleanIdentifier, password });
      if (res.data?.success) {
        signInPassword.current = res.data.data.user?.must_change_password ? password : '';
        storeSession(res.data.data);
        return { success: true, user: res.data.data.user };
      }
      return { success: false, message: res.data?.message || 'Login failed' };
    } catch (err) {
      const msg = errorMessage(err, 'Login failed. Please check your credentials.');
      setError(msg);
      return { success: false, message: msg };
    }
  };

  /** Phone number / Employee ID / email -> a one-time code by SMS or email. */
  const requestOtp = async (identifier) => {
    setError(null);
    try {
      const res = await api.post('/auth/otp/request', { identifier: (identifier || '').trim() });
      return { success: true, message: res.data?.message, ...res.data?.data };
    } catch (err) {
      return { success: false, message: errorMessage(err, 'Could not send the code.'), retry_after: err.response?.data?.retry_after };
    }
  };

  const loginWithOtp = async (challenge, code) => {
    setError(null);
    try {
      const res = await api.post('/auth/otp/verify', { challenge, code });
      storeSession(res.data.data);
      return { success: true, user: res.data.data.user };
    } catch (err) {
      return { success: false, message: errorMessage(err, 'Could not verify the code.') };
    }
  };

  /** Replace the temporary password with the person's own. currentPassword may be omitted right after sign-in. */
  const setOwnPassword = async (newPassword, currentPassword) => {
    try {
      await api.post('/employee/change-password', { currentPassword: currentPassword || signInPassword.current, newPassword });
      signInPassword.current = '';
      setUser(u => {
        const next = { ...u, must_change_password: false };
        localStorage.setItem('currentUser', JSON.stringify(next));
        return next;
      });
      return { success: true };
    } catch (err) {
      return { success: false, message: errorMessage(err, 'Could not save your password.') };
    }
  };
  const hasSignInPassword = () => Boolean(signInPassword.current);

  const registerOrganization = async ({ orgName, email, password, firstName, lastName }) => {
    setError(null);
    try {
      const res = await api.post('/auth/register-organization', {
        orgName,
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim()
      });
      return res.data;
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Registration failed';
      setError(msg);
      return { success: false, message: msg };
    }
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (refreshToken) {
        await api.post('/auth/logout', { refreshToken });
      }
    } catch (err) {
      console.warn("Logout error:", err);
    } finally {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('currentUser');
      signInPassword.current = '';
      setUser(null);
    }
  };

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-app-gradient, var(--bg-f0f4f9))',
        fontFamily: "'Outfit', 'Plus Jakarta Sans', -apple-system, sans-serif"
      }}>
        <div style={{
          width: '38px',
          height: '38px',
          border: '3px solid rgba(37, 99, 235, 0.15)',
          borderTopColor: '#2563eb',
          borderRadius: '50%',
          animation: 'authSpin 0.75s linear infinite'
        }} />
        <style>{`@keyframes authSpin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, loading, error, login, requestOtp, loginWithOtp, logout, registerOrganization, setOwnPassword, hasSignInPassword }}>
      {children}
    </AuthContext.Provider>
  );
};

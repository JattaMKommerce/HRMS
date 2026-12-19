import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api';

/**
 * What the signed-in HRMS user may do in AI Interviews (the server decides from their HRMS roles).
 * Signing in and out is the HRMS's own; this only loads the permissions.
 */
const AuthCtx = createContext(null);

export function AiInterviewAuthProvider({ children }) {
  const [state, setState] = useState({ user: null, ready: false, error: null });

  useEffect(() => {
    let live = true;
    api('/admin/me')
      .then((me) => live && setState({ user: me, ready: true, error: null }))
      .catch((err) => live && setState({ user: null, ready: true, error: err }));
    return () => {
      live = false;
    };
  }, []);

  const can = (perm) => !!state.user?.permissions?.includes(perm);
  return <AuthCtx.Provider value={{ ...state, can }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

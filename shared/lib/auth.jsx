import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setToken, refreshSession, onSessionLost } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    refreshSession().then((s) => { if (s) setUser(s.user); setReady(true); });
    return onSessionLost(() => setUser(null));
  }, []);

  const accept = (d) => { setToken(d.access_token); setUser(d.user); return d.user; };
  const login = useCallback(async (identifier, password) =>
    accept(await api('/auth/login', { method: 'POST', body: { identifier, password } })), []);
  const register = useCallback(async (payload) =>
    accept(await api('/auth/register', { method: 'POST', body: payload })), []);
  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null); setUser(null);
  }, []);
  const reload = useCallback(async () => {
    const d = await api('/auth/me');
    setUser(d.user);
    return d.user;
  }, []);

  return <AuthCtx.Provider value={{ user, ready, login, register, logout, reload }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

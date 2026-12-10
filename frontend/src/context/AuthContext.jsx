import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function normalizeRole(role) {
  if (role === 'LAB_TECH') return 'LAB_TECHNICIAN';
  return role;
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('smartcare_token'));
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('smartcare_user') || 'null');
    } catch {
      return null;
    }
  });
  const [checking, setChecking] = useState(Boolean(localStorage.getItem('smartcare_token')));

  const clearSession = useCallback(() => {
    localStorage.removeItem('smartcare_token');
    localStorage.removeItem('smartcare_user');
    localStorage.removeItem('smartcare_expires_at');
    setToken(null);
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (localStorage.getItem('smartcare_token')) {
        await api.post('/auth/logout');
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const login = useCallback((newToken, userData, expiresAt) => {
    localStorage.setItem('smartcare_token', newToken);
    localStorage.setItem('smartcare_user', JSON.stringify(userData));
    if (expiresAt) {
      localStorage.setItem('smartcare_expires_at', String(expiresAt));
    }
    setToken(newToken);
    setUser(userData);
  }, []);

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!token) {
        setChecking(false);
        return;
      }
      const exp = Number(localStorage.getItem('smartcare_expires_at') || 0);
      if (exp && Date.now() > exp) {
        clearSession();
        setChecking(false);
        return;
      }
      try {
        const res = await api.get('/auth/me');
        if (active && res.data?.user) {
          localStorage.setItem('smartcare_user', JSON.stringify(res.data.user));
          setUser(res.data.user);
        }
      } catch {
        if (active) clearSession();
      } finally {
        if (active) setChecking(false);
      }
    }
    verify();
    return () => { active = false; };
  }, [token, clearSession]);

  // Auto-expire session when JWT expiration time is reached
  useEffect(() => {
    const exp = Number(localStorage.getItem('smartcare_expires_at') || 0);
    if (!token || !exp) return undefined;
    const delay = exp - Date.now();
    if (delay <= 0) {
      clearSession();
      return undefined;
    }
    const timer = setTimeout(() => {
      clearSession();
    }, Math.min(delay, 2147483647));
    return () => clearTimeout(timer);
  }, [token, clearSession]);

  const hasRole = useCallback(
    (...roles) => {
      if (!user) return false;
      const userRole = normalizeRole(user.role);
      return roles.map(normalizeRole).includes(userRole);
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ token, user, checking, login, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

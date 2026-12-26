import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AdminProfile, AuthStatus } from '../types/gym.ts';
import { apiRequest, setApiAuthToken } from '../lib/api.ts';

interface AuthContextValue {
  admin: AdminProfile | null;
  token: string | null;
  authStatus: AuthStatus | null;
  loading: boolean;
  refreshStatus: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  setupOwner: (fullName: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        mode: 'server',
        needsSetup: false,
        configured: true,
        supabaseConfigured: false,
        gymName: 'MUFSA GYM',
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshStatus();
      try {
        const me = await apiRequest<{ admin: AdminProfile }>('/api/auth/me');
        if (!cancelled) {
          setAdmin(me.admin);
        }
      } catch {
        if (!cancelled) setAdmin(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ admin: AdminProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setApiAuthToken(res.token);
    setToken(res.token);
    setAdmin(res.admin);
  }, []);

  const setupOwner = useCallback(async (fullName: string, email: string, password: string) => {
    const res = await apiRequest<{ admin: AdminProfile; token: string }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ fullName, email, password }),
    });
    setApiAuthToken(res.token);
    setToken(res.token);
    setAdmin(res.admin);
    setAuthStatus((prev) =>
      prev ? { ...prev, needsSetup: false, configured: true } : prev,
    );
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout transport error
    }
    setApiAuthToken(null);
    setToken(null);
    setAdmin(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        admin,
        token,
        authStatus,
        loading,
        refreshStatus,
        login,
        setupOwner,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}

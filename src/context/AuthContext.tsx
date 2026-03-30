/**
 * AuthContext — Domain context for authentication state.
 *
 * Manages current user, session persistence (localStorage),
 * login/logout, and role checks. Extracted from AppContext.
 *
 * Must be mounted ABOVE AppProvider in the component tree.
 */

import React, { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import type { AppUser } from '@/types';
import { getStoredUserId, setStoredUserId, clearStoredUserId } from '@/utils/auth';
import { getUserById } from '@/utils/dataLayer';

// ─── Structured logger (matches AppContext pattern) ───────────

const LOG_LEVEL: string = import.meta.env.PROD ? 'warn' : 'debug';
const logger = {
  warn: (...args: unknown[]) => console.warn(...args),
  error: (...args: unknown[]) => console.error(...args),
};

// ─── Context shape ────────────────────────────────────────────

interface AuthContextType {
  currentUser: AppUser | null;
  authChecked: boolean;
  isAdmin: boolean;
  login: (user: AppUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

// ─── Provider ─────────────────────────────────────────────────

const AUTH_TIMEOUT_MS = 10000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Restore session on mount — with timeout safety net
  useEffect(() => {
    let resolved = false;
    const finish = (user?: AppUser | null) => {
      if (resolved) return;
      resolved = true;
      if (user) setCurrentUser(user);
      setAuthChecked(true);
    };

    const safetyTimeout = setTimeout(() => {
      if (!resolved) {
        logger.warn('[Auth] Session restore timed out — showing login screen');
        finish();
      }
    }, AUTH_TIMEOUT_MS);

    const storedId = getStoredUserId();
    if (storedId) {
      getUserById(storedId).then(async (user) => {
        if (user) {
          finish(user);
        } else if (storedId === 'user-admin-001') {
          const { createDefaultAdmin } = await import('@/utils/auth');
          const fallback = await createDefaultAdmin();
          finish(fallback);
        } else {
          finish();
        }
      }).catch(async () => {
        if (storedId === 'user-admin-001') {
          const { createDefaultAdmin } = await import('@/utils/auth');
          const fallback = await createDefaultAdmin();
          finish(fallback);
        } else {
          finish();
        }
      });
    } else {
      finish();
    }

    return () => clearTimeout(safetyTimeout);
  }, []);

  const login = useCallback((user: AppUser) => {
    setCurrentUser(user);
    setStoredUserId(user.id);
  }, []);

  const logout = useCallback(() => {
    if (currentUser) {
      import('@/utils/localDb').then(({ logAudit, resetAuditSessionId }) => {
        logAudit({
          userId: currentUser.id,
          userEmail: currentUser.email,
          userName: currentUser.displayName,
          action: 'user.logout',
        });
        resetAuditSessionId();
      });
    }
    setCurrentUser(null);
    clearStoredUserId();
  }, [currentUser]);

  const isAdmin = currentUser?.role === 'admin';

  // Wait for auth check before rendering children — prevents blank screen
  if (!authChecked) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-950">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-slate-500 text-sm">Initializing...</p>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ currentUser, authChecked, isAdmin, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}

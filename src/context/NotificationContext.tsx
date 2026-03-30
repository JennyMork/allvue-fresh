/**
 * NotificationContext — Domain context for toast notifications.
 *
 * Extracted from AppContext to allow independent consumption
 * (e.g. by other providers that need to show notifications
 * without depending on the full app state).
 *
 * Must be mounted ABOVE AppProvider in the component tree.
 */

import React, { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react';
import type { Notification, NotificationType } from '@/types';

// ─── Context shape ────────────────────────────────────────────

interface NotificationContextType {
  notifications: Notification[];
  showNotification: (message: string, type?: NotificationType) => void;
  dismissNotification: (id: string) => void;
}

const NotificationContext = createContext<NotificationContextType | null>(null);

// ─── Provider ─────────────────────────────────────────────────

const AUTO_DISMISS_MS = 5000;

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const timeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const showNotification = useCallback((message: string, type: NotificationType = 'info') => {
    const id = `notif-${Date.now()}`;
    setNotifications(prev => [...prev, { id, message, type }]);

    const timeoutId = setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
      timeoutsRef.current.delete(id);
    }, AUTO_DISMISS_MS);

    timeoutsRef.current.set(id, timeoutId);
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
    const timeoutId = timeoutsRef.current.get(id);
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutsRef.current.delete(id);
    }
  }, []);

  return (
    <NotificationContext.Provider value={{ notifications, showNotification, dismissNotification }}>
      {children}
    </NotificationContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────

export function useNotification(): NotificationContextType {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotification must be used within NotificationProvider');
  }
  return ctx;
}

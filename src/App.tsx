import React, { useState, useCallback, useEffect, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useApp } from '@/context/AppContext';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { Notifications } from '@/components/shared/Notifications';
import { EntryPathSelector } from '@/components/shared/EntryPathSelector';
import { LoginScreen } from '@/components/auth/LoginScreen';
import { VeraFloatingWidget } from '@/components/vera/VeraFloatingWidget';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary';
import { SessionTimeoutProvider } from '@/components/auth/SessionTimeoutProvider';
import { ChangePasswordScreen } from '@/components/auth/ChangePasswordScreen';
import { Loader2 } from 'lucide-react';
import { startSnapshotScheduler } from '@/utils/backupService';
import type { MainView } from '@/types';

// ─── Eagerly-loaded views (used most frequently) ─────────────
import { ScopeView } from '@/components/views/ScopeView';
import { PlanView } from '@/components/views/PlanView';
import { ExecuteView } from '@/components/views/ExecuteView';

import { EssentialsScopingView } from '@/components/scoping/EssentialsScopingView';

// ─── Lazy-loaded views (code-split for smaller initial bundle) ─
const MonitorView = React.lazy(() => import('@/components/views/MonitorView').then(m => ({ default: m.MonitorView })));
const LibraryView = React.lazy(() => import('@/components/views/LibraryView').then(m => ({ default: m.LibraryView })));
const AIView = React.lazy(() => import('@/components/views/AIView').then(m => ({ default: m.AIView })));
const GuideView = React.lazy(() => import('@/components/guide/GuideView').then(m => ({ default: m.GuideView })));
const MyApprovalsView = React.lazy(() => import('@/components/sow/MyApprovalsView').then(m => ({ default: m.MyApprovalsView })));
const ProspectMatcherView = React.lazy(() => import('@/components/prospect/ProspectMatcherView').then(m => ({ default: m.ProspectMatcherView })));
const VeraDashboard = React.lazy(() => import('@/components/vera/VeraDashboard').then(m => ({ default: m.VeraDashboard })));
const AuditLogViewer = React.lazy(() => import('@/components/admin/AuditLogViewer').then(m => ({ default: m.AuditLogViewer })));
const BackupManager = React.lazy(() => import('@/components/admin/BackupManager').then(m => ({ default: m.default })));

// ─── Route ↔ activeView mapping ──────────────────────────────

const VIEW_TO_PATH: Record<string, string> = {
  'home': '/',
  'scope': '/scope',
  'plan': '/plan',
  'execute': '/execute',
  'monitor': '/monitor',
  'library': '/library',
  'ai': '/ai',
  'guide': '/guide',
  'my-approvals': '/approvals',
  'prospect-matcher': '/prospect-matcher',
  'vera': '/vera',
  'audit-log': '/audit-log',
  'backup': '/backup',
  'essentials-scoping': '/essentials-scoping',
};

const PATH_TO_VIEW: Record<string, MainView> = Object.fromEntries(
  Object.entries(VIEW_TO_PATH).map(([view, path]) => [path, view as MainView])
) as Record<string, MainView>;

// ─── Loading fallback for Suspense (lazy-loaded views) ────────

function ViewLoading() {
  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center">
        <Loader2 size={32} className="mx-auto text-blue-500 animate-spin mb-3" />
        <p className="text-slate-500 text-sm">Loading view...</p>
      </div>
    </div>
  );
}

// ─── Route sync: keeps URL ↔ activeView in sync ──────────────
//
// Bridges React Router's URL state with the existing `activeView`
// context state. This ensures:
//   1. URL updates when user navigates via Sidebar (setActiveView)
//   2. Context updates when user uses browser back/forward
//
// Rendering is driven by `activeView` (not URL), so there's no
// flash during the sync cycle. React Router is used purely for
// URL management and browser history.

function RouteSync() {
  const { activeView, setActiveView } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  // Ref tracks the last value we synced to prevent A→B→A→B loops.
  const lastSyncedView = React.useRef(activeView);
  const lastSyncedPath = React.useRef(location.pathname);

  // When context activeView changes → update URL
  useEffect(() => {
    const expectedPath = VIEW_TO_PATH[activeView] || '/';
    if (activeView !== lastSyncedView.current && location.pathname !== expectedPath) {
      lastSyncedView.current = activeView;
      lastSyncedPath.current = expectedPath;
      navigate(expectedPath, { replace: true });
    }
  }, [activeView, navigate, location.pathname]);

  // When URL changes (back/forward button) → update context
  useEffect(() => {
    const viewFromPath = PATH_TO_VIEW[location.pathname];
    if (location.pathname !== lastSyncedPath.current && viewFromPath && viewFromPath !== activeView) {
      lastSyncedView.current = viewFromPath;
      lastSyncedPath.current = location.pathname;
      setActiveView(viewFromPath);
    }
  }, [location.pathname, activeView, setActiveView]);

  return null;
}

// ─── Main content renderer (driven by activeView, not URL) ────

function MainContent() {
  const { activeView, isAdmin } = useApp();

  return (
    <Suspense fallback={<ViewLoading />}>
      {activeView === 'scope' && <ScopeView />}
      {activeView === 'plan' && <PlanView />}
      {activeView === 'execute' && <ExecuteView />}
      {activeView === 'monitor' && (
        <ErrorBoundary variant="inline" viewLabel="Monitor"><MonitorView /></ErrorBoundary>
      )}
      {(activeView as string) === 'essentials-scoping' && <EssentialsScopingView />}
      {activeView === 'library' && <LibraryView />}
      {activeView === 'ai' && <AIView />}
      {activeView === 'guide' && (
        <ErrorBoundary variant="inline" viewLabel="Guide"><GuideView /></ErrorBoundary>
      )}
      {activeView === 'my-approvals' && (
        <ErrorBoundary variant="inline" viewLabel="Approvals"><MyApprovalsView /></ErrorBoundary>
      )}
      {activeView === 'prospect-matcher' && (
        <ErrorBoundary variant="inline" viewLabel="Prospect Matcher"><ProspectMatcherView /></ErrorBoundary>
      )}
      {activeView === 'vera' && (
        <ErrorBoundary variant="inline" viewLabel="Vera"><VeraDashboard /></ErrorBoundary>
      )}
      {activeView === 'audit-log' && isAdmin && (
        <ErrorBoundary variant="inline" viewLabel="Audit Log"><div className="flex-1 p-6 overflow-y-auto"><AuditLogViewer /></div></ErrorBoundary>
      )}
      {activeView === 'backup' && isAdmin && (
        <ErrorBoundary variant="inline" viewLabel="Backup"><div className="flex-1 p-6 overflow-y-auto"><BackupManager /></div></ErrorBoundary>
      )}
    </Suspense>
  );
}

// ─── Root App component ───────────────────────────────────────

export function App() {
  const { loading, activeView, currentUser, login, logout } = useApp();
  const [passwordChangeUser, setPasswordChangeUser] = useState<typeof currentUser>(null);

  // Start auto-snapshot scheduler on app mount
  useEffect(() => {
    startSnapshotScheduler();
  }, []);

  const handleLogin = useCallback((user: Parameters<typeof login>[0]) => {
    if (user.mustChangePassword) {
      setPasswordChangeUser(user);
    } else {
      login(user);
    }
  }, [login]);

  const handlePasswordChanged = useCallback((updatedUser: Parameters<typeof login>[0]) => {
    setPasswordChangeUser(null);
    login(updatedUser);
  }, [login]);

  const handleSessionTimeout = useCallback(() => {
    logout();
  }, [logout]);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="text-center">
          <Loader2 size={48} className="mx-auto text-blue-500 animate-spin mb-4" />
          <p className="text-slate-400">Loading...</p>
        </div>
      </div>
    );
  }

  // Not logged in — show login screen
  if (!currentUser) {
    if (passwordChangeUser) {
      return (
        <>
          <ChangePasswordScreen user={passwordChangeUser} onComplete={handlePasswordChanged} />
          <Notifications />
        </>
      );
    }
    return (
      <>
        <LoginScreen onLogin={handleLogin} />
        <Notifications />
      </>
    );
  }

  // Home screen — shown when no project is loaded and user hasn't navigated elsewhere
  if (activeView === 'home') {
    return (
      <SessionTimeoutProvider onTimeout={handleSessionTimeout}>
        <RouteSync />
        <EntryPathSelector />
        <Notifications />
      </SessionTimeoutProvider>
    );
  }

  return (
    <SessionTimeoutProvider onTimeout={handleSessionTimeout}>
      <RouteSync />
      <div className="h-screen flex">
        <Sidebar />
        <div className="flex-1 flex flex-col overflow-hidden">
          <Header />
          <main className="flex-1 bg-slate-950 overflow-hidden flex">
            <MainContent />
          </main>
        </div>
        <VeraFloatingWidget />
        <Notifications />
      </div>
    </SessionTimeoutProvider>
  );
}

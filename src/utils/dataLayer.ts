/**
 * dataLayer.ts — Unified Data Layer
 *
 * Write-Through Cache pattern:
 *  - Reads:  IndexedDB first (instant), background refresh from API → update IndexedDB
 *  - Writes: API first (source of truth) → update IndexedDB on success
 *           If offline: queue write, update IndexedDB optimistically
 *
 * Drop-in replacement for localDb.ts with same function signatures.
 * Components only need to change import path to use data layer.
 */

import type {
  Product,
  SOE,
  ExecutionStep,
  Skill,
  FunctionalSpec,
  ScopeDoc,
  ReferenceLink,
  SOETemplate,
  TroubleshootingEntry,
  AppUser,
  AuditEntry,
  Playbook,
  SOWLibraryEntry,
  CustomLibraryEntry,
} from '@/types';

import * as local from '@/utils/localDb';
import * as syncEngine from '@/utils/syncEngine';

// Re-export db for direct table access (AuditLogViewer, SOELibraryManager, etc.)
export { db } from '@/utils/localDb';
export { normalizeSOE } from '@/utils/localDb';

// Track in-flight background refreshes to avoid duplicate API calls
const backgroundRefreshes = new Map<string, Promise<void>>();

/**
 * Fire-and-forget background refresh from API → update IndexedDB
 * Avoids duplicate concurrent requests for the same collection
 */
async function refreshInBackground<T>(
  endpoint: string,
  table: string,
  mapper?: (data: T[]) => Promise<void>
): Promise<void> {
  const key = `${endpoint}:${table}`;

  // Skip if already refreshing
  if (backgroundRefreshes.has(key)) {
    return;
  }

  const promise = (async () => {
    try {
      const data = await syncEngine.readFromAPI<T[]>(endpoint);
      if (mapper) {
        await mapper(data);
      }
      // Mark the full reference data sync as complete
      syncEngine.markSynced();
    } catch (err) {
      console.warn(`[DataLayer] Background refresh failed for ${endpoint}:`, err);
    } finally {
      backgroundRefreshes.delete(key);
    }
  })();

  backgroundRefreshes.set(key, promise);
}

// ─── Reference Data Reads (Write-Through Cache) ───────────────────────────

export async function loadProducts(): Promise<Product[]> {
  // Return local data immediately
  const localData = await local.loadProducts();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Product>(
    '/products',
    'products',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const product of data) {
        await local.db.products.put(product);
      }
    }
  );

  return localData;
}

export async function loadSOEs(): Promise<SOE[]> {
  // Return local data immediately
  const localData = await local.loadSOEs();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<SOE>(
    '/soes',
    'soes',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const soe of data) {
        await local.db.soes.put(soe);
      }
    }
  );

  return localData;
}

export async function loadSkills(): Promise<Skill[]> {
  // Return local data immediately
  const localData = await local.loadSkills();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Skill>(
    '/skills',
    'skills',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const skill of data) {
        await local.db.skills.put(skill);
      }
    }
  );

  return localData;
}

export async function loadScopeDocs(): Promise<ScopeDoc[]> {
  // Return local data immediately
  const localData = await local.loadScopeDocs();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<ScopeDoc>(
    '/scope-docs',
    'scopeDocs',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const doc of data) {
        await local.db.scopeDocs.put(doc);
      }
    }
  );

  return localData;
}

export async function getScopeDocByProduct(productId: string): Promise<ScopeDoc | undefined> {
  // Return local data immediately
  const localData = await local.getScopeDocByProduct(productId);

  // Background refresh for this product (fire-and-forget)
  refreshInBackground<ScopeDoc>(
    `/scope-docs/${productId}`,
    `scopeDocs:${productId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      if (data && data.length > 0) {
        await local.db.scopeDocs.put(data[0]);
      }
    }
  );

  return localData;
}

export async function loadFunctionalSpecs(): Promise<FunctionalSpec[]> {
  // Return local data immediately
  const localData = await local.loadFunctionalSpecs();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<FunctionalSpec>(
    '/functional-specs',
    'functionalSpecs',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const spec of data) {
        await local.db.functionalSpecs.put(spec);
      }
    }
  );

  return localData;
}

export async function getFunctionalSpecByProduct(productId: string): Promise<FunctionalSpec | undefined> {
  // Return local data immediately
  const localData = await local.getFunctionalSpecByProduct(productId);

  // Background refresh for this product (fire-and-forget)
  refreshInBackground<FunctionalSpec>(
    `/functional-specs/${productId}`,
    `functionalSpecs:${productId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      if (data && data.length > 0) {
        await local.db.functionalSpecs.put(data[0]);
      }
    }
  );

  return localData;
}

export async function loadFunctionalSpecVersions(productId: string): Promise<FunctionalSpec[]> {
  // Return local data immediately
  const localData = await local.loadFunctionalSpecVersions(productId);

  // Background refresh from API (fire-and-forget)
  refreshInBackground<FunctionalSpec>(
    `/functional-specs/${productId}/versions`,
    `functionalSpecVersions:${productId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      for (const spec of data) {
        await local.db.functionalSpecs.put(spec);
      }
    }
  );

  return localData;
}

// ─── SOE Writes (Write-Through Cache) ──────────────────────────────────────

export async function updateSOE(soeId: string, updates: Partial<SOE>): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/soes/${soeId}`, 'PUT', updates);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/soes/${soeId}`, 'PUT', updates);
  }

  // Update local cache optimistically
  await local.updateSOE(soeId, updates);
}

export async function deleteSOE(soeId: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/soes/${soeId}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/soes/${soeId}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteSOE(soeId);
}

export async function addSOE(soe: SOE): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/soes', 'POST', soe);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/soes', 'POST', soe);
  }

  // Update local cache optimistically
  await local.addSOE(soe);
}

export async function reseedProductSOEs(productId: string): Promise<number> {
  // Local reseed (no API call for this operation)
  return local.reseedProductSOEs(productId);
}

// ─── Skill Writes (Write-Through Cache) ────────────────────────────────────

export async function saveSkill(skill: Skill): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/skills/${skill.skillId}`, 'PUT', skill);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/skills/${skill.skillId}`, 'PUT', skill);
  }

  // Update local cache optimistically
  await local.saveSkill(skill);
}

export async function deleteSkill(skillId: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/skills/${skillId}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/skills/${skillId}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteSkill(skillId);
}

export async function getSkillDoc(skillId: string): Promise<Record<string, unknown> | undefined> {
  // Client-side only, no API call
  return local.getSkillDoc(skillId);
}

export async function updateSkillDoc(skillId: string, updates: Record<string, unknown>): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/skills/${skillId}`, 'PUT', updates);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/skills/${skillId}`, 'PUT', updates);
  }

  // Update local cache optimistically
  await local.updateSkillDoc(skillId, updates);
}

// ─── Custom SOE Writes (Write-Through Cache) ──────────────────────────────

export async function saveCustomSOE(soe: Record<string, unknown> | { [key: string]: any }, userId?: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/custom-soes', 'POST', { ...soe, userId });
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/custom-soes', 'POST', { ...soe, userId });
  }

  // Update local cache optimistically
  await local.saveCustomSOE(soe, userId);
}

export async function loadCustomSOEsForUser(userId: string): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.loadCustomSOEsForUser(userId);

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Record<string, unknown>>(
    `/custom-soes?userId=${encodeURIComponent(userId)}`,
    `customSOEs:${userId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      for (const soe of data) {
        await local.db.customSOEs.put(soe as Parameters<typeof local.db.customSOEs.put>[0]);
      }
    }
  );

  return localData;
}

export async function loadCustomSOEs(): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.loadCustomSOEs();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Record<string, unknown>>(
    '/custom-soes',
    'customSOEs',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const soe of data) {
        await local.db.customSOEs.put(soe as Parameters<typeof local.db.customSOEs.put>[0]);
      }
    }
  );

  return localData;
}

export async function deleteCustomSOE(soeId: string, userId?: string): Promise<void> {
  // Write to API first (source of truth)
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/custom-soes/${soeId}${query}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/custom-soes/${soeId}${query}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteCustomSOE(soeId, userId);
}

// ─── Project Writes (Write-Through Cache) ─────────────────────────────────

export async function saveProjectToFirebase(project: Record<string, unknown> | { [key: string]: any }, userId?: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/projects', 'POST', { ...project, userId });
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/projects', 'POST', { ...project, userId });
  }

  // Update local cache optimistically
  await local.saveProjectToFirebase(project, userId);
}

export async function loadProjectsForUser(userId: string): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.loadProjectsForUser(userId);

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Record<string, unknown>>(
    `/projects?userId=${encodeURIComponent(userId)}`,
    `projects:${userId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      for (const project of data) {
        await local.db.projects.put(project as Parameters<typeof local.db.projects.put>[0]);
      }
    }
  );

  return localData;
}

export async function loadAllProjectsAdmin(): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.loadAllProjectsAdmin();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Record<string, unknown>>(
    '/projects',
    'projects',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const project of data) {
        await local.db.projects.put(project as Parameters<typeof local.db.projects.put>[0]);
      }
    }
  );

  return localData;
}

export async function loadProjectsFromFirebase(): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.loadProjectsFromFirebase();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Record<string, unknown>>(
    '/projects',
    'projects',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const project of data) {
        await local.db.projects.put(project as Parameters<typeof local.db.projects.put>[0]);
      }
    }
  );

  return localData;
}

export async function deleteProjectFromFirebase(projectId: string, userId?: string): Promise<void> {
  // Write to API first (source of truth)
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/projects/${projectId}${query}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/projects/${projectId}${query}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteProjectFromFirebase(projectId, userId);
}

// ─── Project Storage (Override with Write-Through) ───────────────────────

export const ProjectStorage = {
  async loadProjects(): Promise<Record<string, unknown>[]> {
    // Return local data immediately
    const localData = await local.ProjectStorage.loadProjects();

    // Background refresh (fire-and-forget) - note: ProjectStorage uses localStorage, no API refresh
    return localData;
  },

  async saveProject(project: Record<string, unknown>): Promise<void> {
    // Save to local storage
    await local.ProjectStorage.saveProject(project);
  },

  async deleteProject(projectId: string): Promise<void> {
    // Delete from local storage
    await local.ProjectStorage.deleteProject(projectId);
  },
};

// ─── Corrections Writes (Write-Through Cache) ──────────────────────────────

export async function storeCorrection(correction: Record<string, unknown>): Promise<string> {
  let id = '';

  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      const result = await syncEngine.writeThrough<{ id: string }>('/corrections', 'POST', correction);
      if (result?.id) {
        id = result.id;
      }
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write and generate local ID
    await syncEngine.writeThrough('/corrections', 'POST', correction);
    id = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  // Update local cache optimistically
  const localId = await local.storeCorrection(correction);
  return id || localId;
}

export async function getRecentCorrections(daysBack = 30, limitCount = 100): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.getRecentCorrections(daysBack, limitCount);

  // Background refresh from API (fire-and-forget)
  const params = new URLSearchParams();
  params.append('daysBack', String(daysBack));
  params.append('limit', String(limitCount));
  refreshInBackground<Record<string, unknown>>(
    `/corrections?${params.toString()}`,
    'corrections',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const correction of data) {
        await local.db.corrections.put(correction as Parameters<typeof local.db.corrections.put>[0]);
      }
    }
  );

  return localData;
}

export async function getCorrectionsForSkill(skillId: string, limitCount = 50): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.getCorrectionsForSkill(skillId, limitCount);

  // Background refresh from API (fire-and-forget)
  const params = new URLSearchParams();
  params.append('limit', String(limitCount));
  refreshInBackground<Record<string, unknown>>(
    `/corrections/skill/${encodeURIComponent(skillId)}?${params.toString()}`,
    `corrections:${skillId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      for (const correction of data) {
        await local.db.corrections.put(correction as Parameters<typeof local.db.corrections.put>[0]);
      }
    }
  );

  return localData;
}

export async function getCorrectionsForWorkItemType(workItemType: string, limitCount = 50): Promise<Record<string, unknown>[]> {
  // Return local data immediately
  const localData = await local.getCorrectionsForWorkItemType(workItemType, limitCount);

  // Background refresh from API (fire-and-forget)
  const params = new URLSearchParams();
  params.append('limit', String(limitCount));
  refreshInBackground<Record<string, unknown>>(
    `/corrections/work-item/${encodeURIComponent(workItemType)}?${params.toString()}`,
    `corrections:${workItemType}`,
    async (data) => {
      // Update IndexedDB with fresh data
      for (const correction of data) {
        await local.db.corrections.put(correction as Parameters<typeof local.db.corrections.put>[0]);
      }
    }
  );

  return localData;
}

// ─── Learning Events Writes (Write-Through Cache) ───────────────────────────

export async function addLearningEvent(event: Record<string, unknown>): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/learning-events', 'POST', event);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/learning-events', 'POST', event);
  }

  // Update local cache optimistically
  await local.addLearningEvent(event);
}

// ─── Functional Spec Writes (Write-Through Cache) ────────────────────────

export async function saveFunctionalSpec(spec: FunctionalSpec): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/functional-specs', 'POST', spec);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/functional-specs', 'POST', spec);
  }

  // Update local cache optimistically
  await local.saveFunctionalSpec(spec);
}

export async function promoteSpecVersion(specId: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/functional-specs/${encodeURIComponent(specId)}/promote`, 'PUT');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/functional-specs/${encodeURIComponent(specId)}/promote`, 'PUT');
  }

  // Update local cache optimistically
  await local.promoteSpecVersion(specId);
}

export async function deleteFunctionalSpec(specId: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/functional-specs/${encodeURIComponent(specId)}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/functional-specs/${encodeURIComponent(specId)}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteFunctionalSpec(specId);
}

// ─── User Management Writes (Write-Through Cache) ────────────────────────

export async function authenticateUser(email: string, password: string): Promise<AppUser | null> {
  // Local-first: authenticate against IndexedDB (always works, even offline)
  const user = await local.authenticateUser(email, password);
  if (!user) return null;

  // Background sync with API (fire-and-forget, non-blocking)
  if (syncEngine.isOnline()) {
    syncEngine.writeThrough('/auth/login', 'POST', { email, password }).catch(() => {});
  }

  return user;
}

export async function getUserById(userId: string): Promise<AppUser | null> {
  // Return local data immediately
  const localData = await local.getUserById(userId);

  // Background refresh from API (fire-and-forget)
  if (syncEngine.isOnline()) {
    refreshInBackground<AppUser>(
      `/users/${encodeURIComponent(userId)}`,
      `users:${userId}`,
      async (data) => {
        // Update IndexedDB with fresh data
        if (data && data.length > 0) {
          await local.db.users.put(data[0]);
        }
      }
    );
  }

  return localData;
}

export async function getAllUsers(): Promise<AppUser[]> {
  // Return local data immediately
  const localData = await local.getAllUsers();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<AppUser>(
    '/users',
    'users',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const user of data) {
        await local.db.users.put(user);
      }
    }
  );

  return localData;
}

export async function createUser(user: AppUser): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/users', 'POST', user);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/users', 'POST', user);
  }

  // Update local cache optimistically
  await local.createUser(user);
}

export async function updateUser(userId: string, updates: Partial<AppUser>): Promise<void> {
  // Local-first for user updates (auth-critical — must not block on API)
  await local.updateUser(userId, updates);

  // Sync to API in background (queue if offline)
  syncEngine.writeThrough(`/users/${encodeURIComponent(userId)}`, 'PUT', updates).catch(err => {
    console.warn('[DataLayer] API user update failed (local update succeeded):', err);
  });
}

export async function deleteUser(userId: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/users/${encodeURIComponent(userId)}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/users/${encodeURIComponent(userId)}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteUser(userId);
}

// ─── Audit Logs (Client-Side) ──────────────────────────────────────────────

export function getAuditSessionId(): string {
  // Client-side only
  return local.getAuditSessionId();
}

export function resetAuditSessionId(): void {
  // Client-side only
  local.resetAuditSessionId();
}

export async function logAudit(entry: Omit<AuditEntry, 'id' | 'timestamp' | 'sessionId'>): Promise<void> {
  // Write to API first if online
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/audit', 'POST', {
        ...entry,
        sessionId: getAuditSessionId(),
      });
    } catch (err) {
      // Non-fatal: API audit failed but local audit will be recorded
      console.warn('[DataLayer] API audit failed:', err);
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/audit', 'POST', {
      ...entry,
      sessionId: getAuditSessionId(),
    });
  }

  // Update local cache
  await local.logAudit(entry);
}

export async function getAuditLog(options?: {
  userId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ entries: AuditEntry[]; total: number }> {
  // Return local data immediately
  const localData = await local.getAuditLog(options);

  // Background refresh from API (fire-and-forget) - optional, audit is secondary
  if (syncEngine.isOnline()) {
    const params = new URLSearchParams();
    if (options?.userId) params.append('userId', options.userId);
    if (options?.action) params.append('action', options.action);
    if (options?.targetType) params.append('targetType', options.targetType);
    if (options?.limit) params.append('limit', String(options.limit));

    refreshInBackground<AuditEntry>(
      `/audit?${params.toString()}`,
      'auditLog',
      async (data) => {
        // Update IndexedDB with fresh data
        for (const entry of data) {
          await local.db.auditLog.put(entry);
        }
      }
    );
  }

  return localData;
}

export async function getAuditLogForProject(projectId: string, limit = 100): Promise<AuditEntry[]> {
  // Return local data immediately
  const localData = await local.getAuditLogForProject(projectId, limit);

  // Background refresh from API (fire-and-forget)
  refreshInBackground<AuditEntry>(
    `/audit/project/${encodeURIComponent(projectId)}?limit=${limit}`,
    `auditLog:${projectId}`,
    async (data) => {
      // Update IndexedDB with fresh data
      for (const entry of data) {
        await local.db.auditLog.put(entry);
      }
    }
  );

  return localData;
}

export async function purgeAuditLog(olderThanDays = 90): Promise<number> {
  // Purge from API first if online
  let result = 0;
  if (syncEngine.isOnline()) {
    try {
      const apiResult = await syncEngine.writeThrough<{ purgedCount: number }>(
        `/audit/purge?olderThanDays=${olderThanDays}`,
        'DELETE'
      );
      if (apiResult?.purgedCount) {
        result = apiResult.purgedCount;
      }
    } catch (err) {
      // Non-fatal: API purge failed but local purge will happen
      console.warn('[DataLayer] API audit purge failed:', err);
    }
  }

  // Purge locally
  const localResult = await local.purgeAuditLog(olderThanDays);
  return result || localResult;
}

// ─── Playbook Reads/Writes (Write-Through Cache) ───────────────────────────

export async function loadPlaybooks(): Promise<Playbook[]> {
  // Return local data immediately
  const localData = await local.loadPlaybooks();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Playbook>(
    '/playbooks',
    'playbooks',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const playbook of data) {
        await local.db.playbooks.put(playbook);
      }
    }
  );

  return localData;
}

export async function getPlaybook(id: string): Promise<Playbook | undefined> {
  // Return local data immediately
  const localData = await local.getPlaybook(id);

  // Background refresh from API (fire-and-forget)
  refreshInBackground<Playbook>(
    `/playbooks/${encodeURIComponent(id)}`,
    `playbooks:${id}`,
    async (data) => {
      // Update IndexedDB with fresh data
      if (data && data.length > 0) {
        await local.db.playbooks.put(data[0]);
      }
    }
  );

  return localData;
}

export async function savePlaybook(playbook: Playbook): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/playbooks', 'POST', playbook);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/playbooks', 'POST', playbook);
  }

  // Update local cache optimistically
  await local.savePlaybook(playbook);
}

export async function deletePlaybook(id: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/playbooks/${encodeURIComponent(id)}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/playbooks/${encodeURIComponent(id)}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deletePlaybook(id);
}

// ─── SOW Library Reads/Writes (Write-Through Cache) ──────────────────────────

export async function loadSOWLibrary(): Promise<SOWLibraryEntry[]> {
  // Return local data immediately
  const localData = await local.loadSOWLibrary();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<SOWLibraryEntry>(
    '/sow-library',
    'sowLibrary',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const entry of data) {
        await local.db.sowLibrary.put(entry);
      }
    }
  );

  return localData;
}

export async function getSOWLibraryEntry(id: string): Promise<SOWLibraryEntry | undefined> {
  // Return local data immediately
  const localData = await local.getSOWLibraryEntry(id);

  // Background refresh from API (fire-and-forget)
  refreshInBackground<SOWLibraryEntry>(
    `/sow-library/${encodeURIComponent(id)}`,
    `sowLibrary:${id}`,
    async (data) => {
      // Update IndexedDB with fresh data
      if (data && data.length > 0) {
        await local.db.sowLibrary.put(data[0]);
      }
    }
  );

  return localData;
}

export async function saveSOWLibraryEntry(entry: SOWLibraryEntry): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough('/sow-library', 'POST', entry);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough('/sow-library', 'POST', entry);
  }

  // Update local cache optimistically
  await local.saveSOWLibraryEntry(entry);
}

export async function deleteSOWLibraryEntry(id: string): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/sow-library/${encodeURIComponent(id)}`, 'DELETE');
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/sow-library/${encodeURIComponent(id)}`, 'DELETE');
  }

  // Update local cache optimistically
  await local.deleteSOWLibraryEntry(id);
}

export async function updateSOWLibraryEntry(id: string, updates: Partial<SOWLibraryEntry>): Promise<void> {
  // Write to API first (source of truth)
  if (syncEngine.isOnline()) {
    try {
      await syncEngine.writeThrough(`/sow-library/${encodeURIComponent(id)}`, 'PUT', updates);
    } catch (err) {
      // API error - don't queue, let it bubble
      throw err;
    }
  } else {
    // Queue offline write
    await syncEngine.writeThrough(`/sow-library/${encodeURIComponent(id)}`, 'PUT', updates);
  }

  // Update local cache optimistically
  await local.updateSOWLibraryEntry(id, updates);
}

// ─── Custom Library Reads/Writes (Write-Through Cache) ────────────────────

export async function loadCustomLibrary(): Promise<CustomLibraryEntry[]> {
  // Return local data immediately
  const localData = await local.loadCustomLibrary();

  // Background refresh from API (fire-and-forget)
  refreshInBackground<CustomLibraryEntry>(
    '/custom-library',
    'customLibrary',
    async (data) => {
      // Update IndexedDB with fresh data
      for (const entry of data) {
        await local.db.customLibrary.put(entry);
      }
    }
  );

  return localData;
}

export async function saveCustomLibraryEntry(entry: CustomLibraryEntry): Promise<void> {
  // Save locally first (optimistic) so the item is never lost
  await local.saveCustomLibraryEntry(entry);

  // Then attempt API sync (best-effort)
  try {
    await syncEngine.writeThrough('/custom-library', 'POST', entry);
  } catch (err) {
    console.warn('[DataLayer] saveCustomLibraryEntry API sync failed (local save preserved):', err);
  }
}

export async function deleteCustomLibraryEntry(id: string): Promise<void> {
  // Delete locally first (optimistic) so the UI updates immediately
  await local.deleteCustomLibraryEntry(id);

  // Then attempt API sync (best-effort)
  try {
    await syncEngine.writeThrough(`/custom-library/${encodeURIComponent(id)}`, 'DELETE');
  } catch (err) {
    console.warn('[DataLayer] deleteCustomLibraryEntry API sync failed (local delete preserved):', err);
  }
}

export async function updateCustomLibraryEntry(id: string, updates: Partial<CustomLibraryEntry>): Promise<void> {
  // Update locally first (optimistic) so the change is never lost
  await local.updateCustomLibraryEntry(id, updates);

  // Then attempt API sync (best-effort)
  try {
    await syncEngine.writeThrough(`/custom-library/${encodeURIComponent(id)}`, 'PUT', updates);
  } catch (err) {
    console.warn('[DataLayer] updateCustomLibraryEntry API sync failed (local update preserved):', err);
  }
}

// ─── Scoping Questions ──────────────────────────────────────────────────────

export async function loadScopingQuestions(): Promise<import('@/types').ScopingQuestion[]> {
  return local.loadScopingQuestions();
}

export async function saveScopingQuestion(question: import('@/types').ScopingQuestion): Promise<void> {
  await local.saveScopingQuestion(question);
  try {
    await syncEngine.writeThrough('/scoping-questions', 'POST', question);
  } catch (err) {
    console.warn('[DataLayer] saveScopingQuestion API sync failed (local save preserved):', err);
  }
}

export async function deleteScopingQuestion(id: string): Promise<void> {
  await local.deleteScopingQuestion(id);
  try {
    await syncEngine.writeThrough(`/scoping-questions/${encodeURIComponent(id)}`, 'DELETE');
  } catch (err) {
    console.warn('[DataLayer] deleteScopingQuestion API sync failed (local delete preserved):', err);
  }
}

export async function updateScopingQuestion(id: string, updates: Partial<import('@/types').ScopingQuestion>): Promise<void> {
  await local.updateScopingQuestion(id, updates);
  try {
    await syncEngine.writeThrough(`/scoping-questions/${encodeURIComponent(id)}`, 'PUT', updates);
  } catch (err) {
    console.warn('[DataLayer] updateScopingQuestion API sync failed (local update preserved):', err);
  }
}

export async function getScopingQuestionsByIds(ids: string[]): Promise<import('@/types').ScopingQuestion[]> {
  return local.getScopingQuestionsByIds(ids);
}

export async function getScopingQuestionsByProductId(productId: string): Promise<import('@/types').ScopingQuestion[]> {
  return local.getScopingQuestionsByProductId(productId);
}

export async function getScopingQuestionsByCustomItemId(customItemId: string): Promise<import('@/types').ScopingQuestion[]> {
  return local.getScopingQuestionsByCustomItemId(customItemId);
}

export async function getScopingQuestionsForScope(
  productIds: string[],
  customItemIds: string[]
): Promise<import('@/types').ScopingQuestion[]> {
  return local.getScopingQuestionsForScope(productIds, customItemIds);
}

// ─── Scoping Questionnaires ──────────────────────────────────────────────────

export async function loadScopingQuestionnaires(): Promise<import('@/types').ScopingQuestionnaire[]> {
  return local.loadScopingQuestionnaires();
}

export async function saveScopingQuestionnaire(questionnaire: import('@/types').ScopingQuestionnaire): Promise<void> {
  await local.saveScopingQuestionnaire(questionnaire);
  try {
    await syncEngine.writeThrough('/scoping-questionnaires', 'POST', questionnaire);
  } catch (err) {
    console.warn('[DataLayer] saveScopingQuestionnaire API sync failed (local save preserved):', err);
  }
}

export async function deleteScopingQuestionnaire(id: string): Promise<void> {
  await local.deleteScopingQuestionnaire(id);
  try {
    await syncEngine.writeThrough(`/scoping-questionnaires/${encodeURIComponent(id)}`, 'DELETE');
  } catch (err) {
    console.warn('[DataLayer] deleteScopingQuestionnaire API sync failed (local delete preserved):', err);
  }
}

export async function updateScopingQuestionnaire(id: string, updates: Partial<import('@/types').ScopingQuestionnaire>): Promise<void> {
  await local.updateScopingQuestionnaire(id, updates);
  try {
    await syncEngine.writeThrough(`/scoping-questionnaires/${encodeURIComponent(id)}`, 'PUT', updates);
  } catch (err) {
    console.warn('[DataLayer] updateScopingQuestionnaire API sync failed (local update preserved):', err);
  }
}

// ─── Initialization ────────────────────────────────────────────────────────

/**
 * Initialize the data layer on app boot.
 * Starts the sync engine and triggers background refresh of all reference data.
 */
export async function initDataLayer(): Promise<void> {
  // Start the sync engine
  syncEngine.start();

  // Background refresh of all reference data
  // Fire-and-forget — don't wait for these to complete
  Promise.all([
    refreshInBackground<Product>(
      '/products',
      'products',
      async (data) => {
        for (const product of data) {
          await local.db.products.put(product);
        }
      }
    ),
    refreshInBackground<SOE>(
      '/soes',
      'soes',
      async (data) => {
        for (const soe of data) {
          await local.db.soes.put(soe);
        }
      }
    ),
    refreshInBackground<Skill>(
      '/skills',
      'skills',
      async (data) => {
        for (const skill of data) {
          await local.db.skills.put(skill);
        }
      }
    ),
    refreshInBackground<ScopeDoc>(
      '/scope-docs',
      'scopeDocs',
      async (data) => {
        for (const doc of data) {
          await local.db.scopeDocs.put(doc);
        }
      }
    ),
    refreshInBackground<FunctionalSpec>(
      '/functional-specs',
      'functionalSpecs',
      async (data) => {
        for (const spec of data) {
          await local.db.functionalSpecs.put(spec);
        }
      }
    ),
  ]).catch(err => {
    console.warn('[DataLayer] Failed to refresh some reference data during init:', err);
  });
}

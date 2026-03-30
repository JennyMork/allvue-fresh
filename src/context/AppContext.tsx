import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
import type {
  Product, SOE, SOWImportState, PlanningData, CustomSOEState, CustomSOE,
  DBStats, Notification, NotificationType, MainView, PlanSubView, ExecuteSubView, ScopingSubView,
  ExecuteState, SOEProgressData, DetailLevel, ViewMode, ExecuteFilters, SOEStatus,
  Project, ProjectSummary, FunctionalSpec, ScopeDoc, EntryPath,
  ScopingState, ScopingClient, ProductScopeConfig, IntegrationDecision, ScopingRisk,
  ComponentDecision, ScopeEnvelopeEntry, ScopingAssumption, ClientObligation,
  SOWDocument, TOMScopeDetails, TOMAssetTypeSelection, TOMTransactionTypeSelection,
  TOMAllocationMethodSelection, TOMExecutionVenueSelection,
  IAScopeDetails, IAInstrumentTypeSelection, IATransactionTypeSelection,
  IAAccrualMethodSelection, IARateIndexSelection, IAOptionalModuleSelection,
  AppUser, UserRole,
  ScopingNotesState, ScopingNotesMatch, ScopingNotesAnalysis,
  PRMPipelineStep, PRMSourceType, PRMStructuredRequirements, PRMProductMatchMatrix,
  PRMRecommendedBundle, PRMCustomRegister, PRMCoverageSummary,
  SOWLibraryEntry, SOWLibrarySource, CustomLibraryEntry,
} from '@/types';
import type { SOWCustomScopeItem, SOWVersionEntry, SOWStatus, SOWValidationResult, SOWApprovalRequest, ApproverSlot, ApprovalComment } from '@/types/sowBuilder';
import { assembleSOWFromScope } from '@/utils/sowAssemblyService';
import { validateSOWDocument, canTransitionStatus, canPublish } from '@/utils/sowSchemaValidator';
import { exportSOWAsWord, exportSOWAsPDF, exportSOWAsTruePDF, exportSOWAsExecutiveDeck } from '@/utils/sowExportService';
import scopeDefaultsData from '@/data/scopeDefaults.json';
import { getProductScopeEnvelopeDimensions, getServiceDeliveryParameters } from '@/utils/scopeEnvelopeService';
import { loadProducts, loadSOEs, saveCustomSOE, saveProjectToFirebase, loadFunctionalSpecs, loadScopeDocs, getAllUsers, saveSOWLibraryEntry, saveCustomLibraryEntry } from '@/utils/dataLayer';
import { useNotification } from '@/context/NotificationContext';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { mapSOWData, parseSOW, parseDescriptionToSteps, enrichCustomWorkItems } from '@/utils/sowParser';
import * as AgentService from '@/utils/agentService';
import type { GenerationProgress, AIModel } from '@/utils/agentService';
import { ai, initializeAI } from '@/ai';
import { cascade } from '@/ai/services/cascadeRouter';

// PRM Pipeline State — persisted in context for cross-navigation survival
export interface PRMState {
  currentStep: PRMPipelineStep;
  sourceText: string;
  sourceType: PRMSourceType;
  fileName: string | null;
  structuredReqs: PRMStructuredRequirements | null;
  matchMatrix: PRMProductMatchMatrix | null;
  bundle: PRMRecommendedBundle | null;
  customRegister: PRMCustomRegister | null;
  coverageSummary: PRMCoverageSummary | null;
}

export const initialPRMState: PRMState = {
  currentStep: 'upload',
  sourceText: '',
  sourceType: 'RFI',
  fileName: null,
  structuredReqs: null,
  matchMatrix: null,
  bundle: null,
  customRegister: null,
  coverageSummary: null,
};

// Structured logging utility
const LOG_LEVEL: string = import.meta.env.PROD ? 'warn' : 'debug';
const logger = {
  debug: (...args: unknown[]) => { if (LOG_LEVEL === 'debug') console.log(...args); },
  info: (...args: unknown[]) => { if (['debug', 'info'].includes(LOG_LEVEL)) console.info(...args); },
  warn: (...args: unknown[]) => console.warn(...args),
  error: (...args: unknown[]) => console.error(...args),
};

// Storage keys for local persistence
const PROJECTS_STORAGE_KEY = 'allvue-platform-projects';
const PROJECTS_BACKUP_KEY = 'allvue-platform-projects-backup';
const CURRENT_PROJECT_ID_KEY = 'allvue-current-project-id';
// Generate unique project ID
const generateProjectId = () => `proj-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

// Import Theme for use within this file; re-export for backward compatibility
import type { Theme } from '@/context/ThemeContext';
export type { Theme } from '@/context/ThemeContext';

// Initial states
const initialSOWImport: SOWImportState = {
  isImported: false,
  parsing: false,
  parsingMode: 'traditional' as const,
  parsingProgress: null,
  error: null,
  client: { name: '' },
  budget: { fixedFee: 0, tmEstimate: 0 },
  mappedProducts: [],
  mappedIntegrations: [],
  customWork: [],
  outOfScope: [],
  assumptions: [],
  dataFlows: [],
  unmatchedProducts: [],
  unmatchedIntegrations: []
};

const initialPlanningData: PlanningData = {
  name: '',
  industry: 'Private Credit',
  aum: '',
  kickoffDate: '',
  goLiveDate: '',
  selectedProducts: {},
  selectedSOEs: {},
  selectedSteps: {}
};

const initialCustomSOEs: CustomSOEState = {
  items: {},
  generating: null,
  error: null
};

const initialScopingClient: ScopingClient = {
  name: '',
  industry: 'private-credit',
  aum: '',
  entityCount: 1,
  fundCount: 1,
  currentSystems: [],
  engagementType: 'new',
  salesContact: '',
  targetKickoff: '',
  targetGoLive: '',
  notes: ''
};

export const initialScopingState: ScopingState = {
  isStarted: false,
  isComplete: false,
  client: initialScopingClient,
  selectedProducts: {},
  productScopes: {},
  integrations: [],
  globalAssumptions: [...scopeDefaultsData.defaultAssumptions],
  globalRisks: [],
  generatedDoc: null,
  versions: [],
  lastModified: '',
  version: 1
};

export const initialScopingNotes: ScopingNotesState = {
  rawText: '',
  inputMode: 'paste',
  analyzing: false,
  analysisProgress: null,
  analysis: null,
  error: null,
  appliedToScope: false,
};

const initialExecuteState: ExecuteState = {
  soeProgress: {},
  stepComments: {},
  soeNotes: {},
  detailLevel: 'detailed',
  viewMode: 'list',
  filters: {
    phase: 'all',
    products: [],
    statuses: [],
    search: ''
  },
  expandedSOE: null
};

// ─── Project Integrity Verification ──────────────────
// Validates project objects have required fields and recovers partial corruption.

const validateProject = (obj: unknown): obj is Project => {
  if (!obj || typeof obj !== 'object') return false;
  const p = obj as Record<string, unknown>;
  // Minimum required: id and createdAt
  return typeof p.id === 'string' && p.id.length > 0 && typeof p.createdAt === 'string';
};

// Ensures numeric fields survive JSON round-trip (localStorage stores everything as strings).
const sanitizeNumericFields = (project: Project): Project => {
  // Fix sowImport.budget numeric fields
  if (project.sowImport?.budget) {
    project.sowImport.budget.fixedFee = Number(project.sowImport.budget.fixedFee) || 0;
    project.sowImport.budget.tmEstimate = Number(project.sowImport.budget.tmEstimate) || 0;
  }
  // Fix planningData.sowReference numeric fields
  if (project.planningData?.sowReference) {
    project.planningData.sowReference.fixedBudget = Number(project.planningData.sowReference.fixedBudget) || 0;
    project.planningData.sowReference.tmBudget = Number(project.planningData.sowReference.tmBudget) || 0;
  }
  // Fix custom work item costs
  if (project.sowImport?.customWork) {
    project.sowImport.customWork = project.sowImport.customWork.map(cw => ({
      ...cw,
      cost: Number(cw.cost) || 0,
      effortDays: Number(cw.effortDays) || 0,
    }));
  }
  return project;
};

const repairProject = (raw: Record<string, unknown>): Project => {
  // Ensure every required field has a safe default
  const project: Project = {
    id: String(raw.id || `recovered-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`),
    name: String(raw.name || raw.clientName || ''),
    clientName: String(raw.clientName || raw.name || ''),
    createdAt: String(raw.createdAt || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || raw.createdAt || new Date().toISOString()),
    entryPath: (raw.entryPath as Project['entryPath']) ?? null,
    scopingState: (raw.scopingState as ScopingState) || initialScopingState,
    scopingNotes: (raw.scopingNotes as ScopingNotesState) || initialScopingNotes,
    sowImport: (raw.sowImport as SOWImportState) || initialSOWImport,
    planningData: (raw.planningData as PlanningData) || initialPlanningData,
    customSOEs: (raw.customSOEs as CustomSOEState) || initialCustomSOEs,
    executeState: (raw.executeState as ExecuteState) || initialExecuteState,
    sowDocument: (raw.sowDocument as SOWDocument) || null,
    prmState: (raw.prmState as PRMState) || initialPRMState,
  };
  return sanitizeNumericFields(project);
};

const loadAndValidateProjects = (raw: string): Project[] | null => {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    const validated: Project[] = [];
    let repairCount = 0;

    for (const item of parsed) {
      if (validateProject(item)) {
        validated.push(sanitizeNumericFields(item as Project));
      } else if (item && typeof item === 'object' && (item as Record<string, unknown>).id) {
        // Partially corrupt — attempt repair
        validated.push(repairProject(item as Record<string, unknown>));
        repairCount++;
      }
      // Skip completely invalid entries (no id at all)
    }

    if (repairCount > 0) {
      console.warn(`[Projects] Repaired ${repairCount} partially corrupt project(s)`);
    }

    return validated.length > 0 ? validated : null;
  } catch {
    return null;
  }
};

// ─── Hardened Project Storage ─────────────────────────
// Projects use a primary + backup strategy to prevent data loss.
// On save: write to primary, then rotate primary → backup.
// On load: try primary → validate → if corrupt try backup → validate → if both fail return [].

const loadAllProjects = (): Project[] => {
  // 1. Try primary with integrity validation
  try {
    const saved = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (saved) {
      const projects = loadAndValidateProjects(saved);
      if (projects) return projects;
      console.warn('[Projects] Primary storage failed validation');
    }
  } catch (err) {
    console.error('[Projects] Primary storage corrupted:', err);
  }

  // 2. Try backup with integrity validation
  try {
    const backup = localStorage.getItem(PROJECTS_BACKUP_KEY);
    if (backup) {
      const projects = loadAndValidateProjects(backup);
      if (projects) {
        console.warn('[Projects] Recovered from backup! Restoring to primary.');
        localStorage.setItem(PROJECTS_STORAGE_KEY, backup);
        return projects;
      }
    }
  } catch (err) {
    console.error('[Projects] Backup storage also corrupted:', err);
  }

  return [];
};

const saveAllProjects = (projects: Project[]) => {
  try {
    // Validate before saving — never save empty array if we had data before
    const serialized = JSON.stringify(projects);

    // Safety check: don't overwrite non-empty with empty
    if (projects.length === 0) {
      const existing = localStorage.getItem(PROJECTS_STORAGE_KEY);
      if (existing) {
        try {
          const existingParsed = JSON.parse(existing);
          if (Array.isArray(existingParsed) && existingParsed.length > 0) {
            console.warn('[Projects] Refusing to overwrite', existingParsed.length, 'projects with empty array');
            return;
          }
        } catch { /* existing is corrupt anyway, safe to overwrite */ }
      }
    }

    // Rotate current → backup before writing new data
    const currentPrimary = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (currentPrimary) {
      try {
        localStorage.setItem(PROJECTS_BACKUP_KEY, currentPrimary);
      } catch {
        // If backup write fails (quota), continue with primary save
      }
    }

    localStorage.setItem(PROJECTS_STORAGE_KEY, serialized);

    // Verify the write succeeded
    const verification = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (verification !== serialized) {
      console.error('[Projects] Write verification failed!');
    }
  } catch (e) {
    console.error('[Projects] CRITICAL: Failed to save projects:', e);
    // If localStorage is full, try to at least keep backup intact
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      console.error('[Projects] localStorage quota exceeded. Consider clearing old data.');
    }
  }
};

const getCurrentProjectId = (): string | null => {
  try {
    return localStorage.getItem(CURRENT_PROJECT_ID_KEY);
  } catch {
    return null;
  }
};

const setCurrentProjectId = (id: string | null) => {
  try {
    if (id) {
      localStorage.setItem(CURRENT_PROJECT_ID_KEY, id);
    } else {
      localStorage.removeItem(CURRENT_PROJECT_ID_KEY);
    }
  } catch {}
};

// Context type
interface AppContextType {
  // Data
  products: Product[];
  soeLibrary: SOE[];
  functionalSpecs: FunctionalSpec[];
  refreshFunctionalSpecs: () => Promise<void>;
  scopeDocs: ScopeDoc[];
  getScopeDocForProduct: (productId: string) => ScopeDoc | undefined;
  dbStats: DBStats;
  loading: boolean;

  // Views & Entry Path
  entryPath: EntryPath;
  setEntryPath: (path: EntryPath) => void;
  activeView: MainView;
  setActiveView: (view: MainView) => void;
  activeSubView: PlanSubView;
  setActiveSubView: (view: PlanSubView) => void;
  executeSubView: ExecuteSubView;
  setExecuteSubView: (view: ExecuteSubView) => void;
  scopingSubView: ScopingSubView;
  setScopingSubView: (view: ScopingSubView) => void;

  // Scoping
  scopingState: ScopingState;
  setScopingState: React.Dispatch<React.SetStateAction<ScopingState>>;
  updateScopingClient: (updates: Partial<ScopingClient>) => void;
  toggleScopingProduct: (productId: string, selected: boolean) => void;
  updateProductScopeConfig: (productId: string, config: Partial<ProductScopeConfig>) => void;
  updateIntegrations: (integrations: IntegrationDecision[]) => void;
  updateGlobalAssumptions: (assumptions: string[]) => void;
  addScopingRisk: (risk: ScopingRisk) => void;
  removeScopingRisk: (riskId: string) => void;
  initProductScope: (productId: string) => void;
  sendScopeToPlan: () => void;
  completeScopingPhase: () => void;

  // Scoping Notes
  scopingNotes: ScopingNotesState;
  setScopingNotes: React.Dispatch<React.SetStateAction<ScopingNotesState>>;
  handleAnalyzeScopingNotes: (text: string) => Promise<void>;
  applyScopingNotesToScope: () => void;
  updateNoteMatch: (matchId: string, override: 'standard' | 'custom') => void;
  clearScopingNotes: () => void;

  // PRM Pipeline State
  prmState: PRMState;
  setPRMState: React.Dispatch<React.SetStateAction<PRMState>>;

  // SOW Import
  sowImport: SOWImportState;
  setSOWImport: React.Dispatch<React.SetStateAction<SOWImportState>>;
  handleSOWParse: (file: File, mode?: 'traditional' | 'value-based') => Promise<void>;
  saveToSOWLibrary: (sowImportData: SOWImportState, source: SOWLibrarySource, clientName: string, extraTags?: string[]) => Promise<void>;
  resetSOWImport: () => void;

  // Planning
  planningData: PlanningData;
  setPlanningData: React.Dispatch<React.SetStateAction<PlanningData>>;

  // Custom SOEs
  customSOEs: CustomSOEState;
  generateCustomSOE: (customWorkItem: { name: string; description?: string; effortDays?: number }) => Promise<void>;
  approveCustomSOE: (soeId: string) => void;
  updateCustomSOE: (soeId: string, updates: Partial<CustomSOE>) => void;
  
  // ULTIMATE SOE Generation (AI-Powered)
  generateUltimateSOE: (customWorkItem: any, onProgress: (progress: GenerationProgress) => void) => Promise<CustomSOE>;
  generateUltimateSOEBatch: (customWorkItems: any[], onProgress: (progress: GenerationProgress) => void) => Promise<{ successful: CustomSOE[]; failed: { item: any; error: string }[] }>;

  // SOW Enrichment (Value Framework, User Stories, Technical Design)
  handleEnrichCustomWork: () => Promise<void>;
  enriching: boolean;

  // Project persistence (legacy - now saves per-project)
  saveProject: () => void;
  projectSaved: boolean;
  lastSaved: string | null;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';

  // Multi-project management
  projects: ProjectSummary[];
  currentProjectId: string | null;
  createNewProject: () => void;
  switchProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;

  // API Keys and AI Model
  apiKey: string;
  setApiKey: (key: string) => void;
  openaiApiKey: string;
  setOpenAIApiKey: (key: string) => void;
  allvueProxyKey: string;
  setAllvueProxyKey: (key: string) => void;
  useProxy: boolean;
  setUseProxy: (enabled: boolean) => void;
  activeModelId: string;
  setActiveModel: (modelId: string) => void;
  availableModels: AIModel[];

  // Notifications
  notifications: Notification[];
  showNotification: (message: string, type: NotificationType) => void;
  dismissNotification: (id: string) => void;

  // Execute State
  executeState: ExecuteState;
  setExecuteState: React.Dispatch<React.SetStateAction<ExecuteState>>;
  updateSOEProgress: (soeId: string, updates: Partial<SOEProgressData>) => void;
  updateStepComment: (soeId: string, stepNum: number, comment: string) => void;
  updateSOENote: (soeId: string, note: string) => void;
  setDetailLevel: (level: DetailLevel) => void;
  setViewMode: (mode: ViewMode) => void;
  setExecuteFilters: (filters: Partial<ExecuteFilters>) => void;
  setExpandedSOE: (soeId: string | null) => void;
  resetExecuteState: () => void;

  // Theme
  theme: Theme;
  toggleTheme: () => void;

  // AI Cost Optimization
  aiStatus: {
    ollamaAvailable: boolean;
    soeIndexReady: boolean;
    initialized: boolean;
    indexingProgress: number;
  };
  aiService: typeof ai;

  // SOW Builder
  sowDocument: SOWDocument | null;
  initSOWDocument: () => void;
  updateSOWDocument: (updates: Partial<SOWDocument>) => void;
  addSOWCustomItem: (item: import('@/types/sowBuilder').SOWCustomScopeItem) => void;
  removeSOWCustomItem: (id: string) => void;
  validateSOWSchema: () => SOWValidationResult;
  transitionSOWStatus: (to: SOWStatus) => boolean;
  exportSOWWord: () => Promise<void>;
  exportSOWPDF: () => void;
  exportSOWTruePDF: () => Promise<void>;
  exportSOWExecutiveDeck: () => Promise<void>;

  // SOW Approval Workflow
  createApprovalRequest: (approverIds: string[], message: string) => Promise<void>;
  submitApprovalDecision: (decision: 'approved' | 'rejected', comment?: string) => void;
  recallApprovalRequest: () => void;
  addApprovalComment: (text: string, sectionRef?: string) => void;
  getApproverUsers: () => Promise<AppUser[]>;

  // Auth
  currentUser: AppUser | null;
  login: (user: AppUser) => void;
  logout: () => void;
  isAdmin: boolean;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  // ─── Consume domain contexts (mounted above us in the tree) ──
  const { notifications, showNotification, dismissNotification } = useNotification();
  const { theme, toggleTheme } = useTheme();
  const { currentUser, authChecked, isAdmin, login, logout } = useAuth();

  // Core data state
  const [products, setProducts] = useState<Product[]>([]);
  const [soeLibrary, setSOELibrary] = useState<SOE[]>([]);
  const [functionalSpecs, setFunctionalSpecs] = useState<FunctionalSpec[]>([]);
  const [scopeDocs, setScopeDocs] = useState<ScopeDoc[]>([]);
  const [dbStats, setDbStats] = useState<DBStats>({ products: 0, soes: 0, steps: 0 });
  const [loading, setLoading] = useState(true);

  const refreshFunctionalSpecs = useCallback(async () => {
    try {
      const specs = await loadFunctionalSpecs();
      setFunctionalSpecs(specs);
    } catch (err) {
      logger.error('[refreshFunctionalSpecs] Failed to load functional specs:', err);
      // Note: showNotification not available here (declared later). Errors are
      // logged and callers should catch + notify if user-facing action triggered this.
    }
  }, []);

  const getScopeDocForProduct = useCallback((productId: string): ScopeDoc | undefined => {
    return scopeDocs.find(doc => doc.productId === productId);
  }, [scopeDocs]);

  // View state
  const [entryPath, setEntryPathState] = useState<EntryPath>(() => {
    // Load from current project if it exists, otherwise null (show selector)
    const savedId = getCurrentProjectId();
    if (savedId) {
      const projects = loadAllProjects();
      const project = projects.find(p => p.id === savedId);
      if (project?.entryPath) return project.entryPath;
    }
    return null;
  });
  const [activeView, setActiveView] = useState<MainView>(() => {
    const savedId = getCurrentProjectId();
    if (savedId) {
      const projects = loadAllProjects();
      const project = projects.find(p => p.id === savedId);
      if (project?.entryPath === 'sow-first') return 'plan';
      if (project?.entryPath === 'scope-first') return 'scope';
    }
    // No project loaded — start at home screen
    return 'home';
  });
  const [activeSubView, setActiveSubView] = useState<PlanSubView>('sow-import');
  const [executeSubView, setExecuteSubView] = useState<ExecuteSubView>('generator');
  const [scopingSubView, setScopingSubView] = useState<ScopingSubView>('scope-client');

  // Multi-project state
  const [allProjects, setAllProjects] = useState<Project[]>(() => loadAllProjects());
  const [currentProjectId, setCurrentProjectIdState] = useState<string | null>(() => getCurrentProjectId());

  const setEntryPath = useCallback((path: EntryPath) => {
    setEntryPathState(path);

    // Auto-create project so auto-save works from the start
    if (!currentProjectId) {
      const newId = generateProjectId();
      const timestamp = new Date().toISOString();
      const newProject: Project = {
        id: newId,
        name: 'Untitled Project',
        clientName: '',
        createdAt: timestamp,
        updatedAt: timestamp,
        entryPath: path,
        scopingState: initialScopingState,
        scopingNotes: initialScopingNotes,
        sowImport: initialSOWImport,
        planningData: initialPlanningData,
        customSOEs: initialCustomSOEs,
        executeState: initialExecuteState,
        sowDocument: null,
      };
      const updated = [...allProjects, newProject];
      setAllProjects(updated);
      saveAllProjects(updated);
      setCurrentProjectIdState(newId);
      setCurrentProjectId(newId);
      logger.debug('[Project] Auto-created project on entry path:', newId);
    }

    if (path === 'scope-first') {
      setActiveView('scope');
      setScopingSubView('scope-client');
    } else {
      setActiveView('plan');
      setActiveSubView('sow-import');
    }
  }, [currentProjectId, allProjects]);

  // Helper to get current project from allProjects
  const currentProject = allProjects.find(p => p.id === currentProjectId);

  // SOW Import state - load from current project
  const [sowImport, setSOWImport] = useState<SOWImportState>(() => {
    return currentProject?.sowImport || initialSOWImport;
  });

  // Planning state - load from current project
  const [planningData, setPlanningData] = useState<PlanningData>(() => {
    return currentProject?.planningData || initialPlanningData;
  });

  // Project persistence state
  const [projectSaved, setProjectSaved] = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(() => {
    return currentProject?.updatedAt || null;
  });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Custom SOEs state - load from current project
  const [customSOEs, setCustomSOEs] = useState<CustomSOEState>(() => {
    return currentProject?.customSOEs || initialCustomSOEs;
  });

  // Scoping state - load from current project
  const [scopingState, setScopingState] = useState<ScopingState>(() => {
    return currentProject?.scopingState || initialScopingState;
  });

  // Scoping Notes state - load from current project
  const [scopingNotes, setScopingNotes] = useState<ScopingNotesState>(() => {
    return currentProject?.scopingNotes || initialScopingNotes;
  });

  // PRM pipeline state — persisted across navigation
  const [prmState, setPRMState] = useState<PRMState>(() => {
    return currentProject?.prmState || initialPRMState;
  });

  // Execute state - load from current project
  const [executeState, setExecuteState] = useState<ExecuteState>(() => {
    return currentProject?.executeState || initialExecuteState;
  });

  // SOW Builder state - load from current project (with v2 migration)
  const [sowDocument, setSowDocument] = useState<SOWDocument | null>(() => {
    const doc = currentProject?.sowDocument || null;
    if (doc && !doc.versionHistory) {
      // Migrate legacy v1 format to v2
      return {
        ...doc,
        versionHistory: [{
          versionNum: 1,
          timestamp: doc.lastModified || new Date().toISOString(),
          author: 'Migrated',
          status: doc.status || 'draft',
          summary: 'Migrated from v1 format',
        }],
        timeline: null,
        createdBy: doc.createdBy || 'Migrated',
      } as SOWDocument;
    }
    return doc;
  });

  // AI Cost Optimization state
  const [aiStatus, setAiStatus] = useState({
    ollamaAvailable: false,
    soeIndexReady: false,
    initialized: false,
    indexingProgress: 0
  });

  // Compute project summaries for the UI
  const projects: ProjectSummary[] = allProjects.map(p => {
    const selectedSOECount = Object.values(p.planningData.selectedSOEs).filter(Boolean).length;
    const completedSOEs = Object.values(p.executeState.soeProgress).filter(s => s.status === 'complete').length;
    const progress = selectedSOECount > 0 ? Math.round((completedSOEs / selectedSOECount) * 100) : 0;
    return {
      id: p.id,
      name: p.name || 'Untitled Project',
      clientName: p.clientName || p.planningData.name || 'No client',
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      progress,
      soeCount: selectedSOECount
    };
  });

  // Execute state helper functions
  const updateSOEProgress = useCallback((soeId: string, updates: Partial<SOEProgressData>) => {
    setExecuteState(prev => ({
      ...prev,
      soeProgress: {
        ...prev.soeProgress,
        [soeId]: {
          status: updates.status ?? prev.soeProgress[soeId]?.status ?? 'not-started',
          stepsComplete: updates.stepsComplete ?? prev.soeProgress[soeId]?.stepsComplete ?? [],
          percentComplete: updates.percentComplete ?? prev.soeProgress[soeId]?.percentComplete ?? 0,
          blockedReason: updates.blockedReason ?? prev.soeProgress[soeId]?.blockedReason,
          blockedDate: updates.blockedDate ?? prev.soeProgress[soeId]?.blockedDate,
          blockedType: updates.blockedType ?? prev.soeProgress[soeId]?.blockedType,
          expectedResolution: updates.expectedResolution ?? prev.soeProgress[soeId]?.expectedResolution
        }
      }
    }));
  }, []);

  const updateStepComment = useCallback((soeId: string, stepNum: number, comment: string) => {
    const key = `${soeId}-${stepNum}`;
    setExecuteState(prev => ({
      ...prev,
      stepComments: { ...prev.stepComments, [key]: comment }
    }));
  }, []);

  const updateSOENote = useCallback((soeId: string, note: string) => {
    setExecuteState(prev => ({
      ...prev,
      soeNotes: { ...prev.soeNotes, [soeId]: note }
    }));
  }, []);

  const setDetailLevel = useCallback((level: DetailLevel) => {
    setExecuteState(prev => ({ ...prev, detailLevel: level }));
  }, []);

  const setViewMode = useCallback((mode: ViewMode) => {
    setExecuteState(prev => ({ ...prev, viewMode: mode }));
  }, []);

  const setExecuteFilters = useCallback((filters: Partial<ExecuteFilters>) => {
    setExecuteState(prev => ({
      ...prev,
      filters: { ...prev.filters, ...filters }
    }));
  }, []);

  const setExpandedSOE = useCallback((soeId: string | null) => {
    setExecuteState(prev => ({ ...prev, expandedSOE: soeId }));
  }, []);

  const resetExecuteState = useCallback(() => {
    setExecuteState(initialExecuteState);
  }, []);

  // ─── Scoping Methods ─────────────────────────────

  const updateScopingClient = useCallback((updates: Partial<ScopingClient>) => {
    setScopingState(prev => ({
      ...prev,
      isStarted: true,
      client: { ...prev.client, ...updates },
      lastModified: new Date().toISOString()
    }));
  }, []);

  const toggleScopingProduct = useCallback((productId: string, selected: boolean) => {
    setScopingState(prev => {
      const newSelected = { ...prev.selectedProducts, [productId]: selected };
      if (!selected) {
        delete newSelected[productId];
        // Also remove product scope config
        const newScopes = { ...prev.productScopes };
        delete newScopes[productId];
        return { ...prev, selectedProducts: newSelected, productScopes: newScopes, lastModified: new Date().toISOString() };
      }
      return { ...prev, selectedProducts: newSelected, lastModified: new Date().toISOString() };
    });
  }, []);

  // Build default TOM scope details based on product tier
  function buildDefaultTOMDetails(productId: string): TOMScopeDetails {
    const isPublicCredit = productId === 'PC';
    const isPrivateDebt = productId === 'PD' || productId === 'PDE';

    const assetTypes: TOMAssetTypeSelection[] = [
      // Core (PD TOM) — always pre-selected for any TOM product
      { id: 'loan', name: 'Loan', everestAssetTypeId: 1, tier: 'core', selected: true,
        subtypes: [
          { id: 'term-loan', name: 'Term Loan', selected: true },
          { id: 'revolver', name: 'Revolver', selected: true },
          { id: 'ddtl', name: 'Delayed Draw Term Loan (DDTL)', selected: true },
          { id: 'loc', name: 'Letter of Credit', selected: false }
        ]},
      { id: 'bond', name: 'Bond', everestAssetTypeId: 2, tier: 'core', selected: true,
        subtypes: [
          { id: 'corporate-bond', name: 'Corporate Bond', selected: true },
          { id: 'high-yield', name: 'High Yield', selected: true },
          { id: 'structured-product', name: 'Structured Products', selected: false }
        ]},
      { id: 'equity', name: 'Equity', everestAssetTypeId: 3, tier: 'core', selected: true,
        subtypes: [
          { id: 'common-stock', name: 'Common Stock', selected: true },
          { id: 'preferred-stock', name: 'Preferred Stock', selected: false },
          { id: 'warrants', name: 'Warrants', selected: false }
        ]},
      // Extended (Public Credit) — pre-selected only for PC
      { id: 'muni-bond', name: 'Muni Bond', everestAssetTypeId: null, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'option', name: 'Option', everestAssetTypeId: null, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'cds', name: 'CDS (Credit Default Swap)', everestAssetTypeId: 8, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'irs', name: 'IRS (Interest Rate Swap)', everestAssetTypeId: 7, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'trs', name: 'TRS (Total Return Swap)', everestAssetTypeId: 9, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'abs', name: 'ABS (Asset-Backed Securities)', everestAssetTypeId: 6, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'trade-claim', name: 'Trade Claim', everestAssetTypeId: 10, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'fx', name: 'FX (Spot, Forward)', everestAssetTypeId: 5, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'future', name: 'Future', everestAssetTypeId: null, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'repo', name: 'Repo', everestAssetTypeId: null, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
      { id: 'clo-debt-equity', name: 'CLO Debt/Equity', everestAssetTypeId: null, tier: 'extended', selected: isPublicCredit,
        subtypes: [] },
    ];

    const transactionTypes: TOMTransactionTypeSelection[] = [
      // Standard — always included
      { id: 'buy-sell', name: 'Buy / Sell', tier: 'standard', selected: true, description: 'Outright purchase and sale with settlement tracking' },
      { id: 'paydown', name: 'Paydown', tier: 'standard', selected: true, description: 'Scheduled, Voluntary, and Mandatory paydowns' },
      { id: 'rollover', name: 'Rollover', tier: 'standard', selected: true, description: 'Collect interest, define next accrual period terms' },
      { id: 'restructure', name: 'Restructure', tier: 'standard', selected: true, description: 'Exit one instrument, acquire new without cash exchange' },
      { id: 'amendment', name: 'Amendment', tier: 'standard', selected: true, description: 'Modify credit terms without new trade' },
      // Extended — Public Credit only
      { id: 'short-cover', name: 'Short Sell / Cover', tier: 'extended', selected: isPublicCredit, description: 'Short sale initiation and cover for bonds/equity' },
      { id: 'pik-toggle', name: 'PIK Toggle', tier: 'extended', selected: isPublicCredit, description: 'Switch between cash pay and payment-in-kind' },
      { id: 'rate-set', name: 'Rate Set', tier: 'extended', selected: isPublicCredit, description: 'Periodic rate reset for floating-rate instruments' },
      { id: 'coupon-payment', name: 'Coupon / Interest Payment', tier: 'extended', selected: isPublicCredit, description: 'Scheduled coupon receipt processing' },
      { id: 'dividend', name: 'Dividend', tier: 'extended', selected: isPublicCredit, description: 'Equity dividend receipt processing' },
      { id: 'cds-event', name: 'CDS Event Processing', tier: 'extended', selected: isPublicCredit, description: 'Credit event settlement, coupon, termination' },
      { id: 'trs-reset', name: 'TRS Reset', tier: 'extended', selected: isPublicCredit, description: 'Periodic reset and margin settlement' },
      { id: 'irs-payment', name: 'IRS Payment', tier: 'extended', selected: isPublicCredit, description: 'Fixed/floating leg payment processing' },
      { id: 'fx-settlement', name: 'FX Settlement', tier: 'extended', selected: isPublicCredit, description: 'Forward contract settlement and roll' },
      { id: 'repo-open-close', name: 'Repo Open / Close', tier: 'extended', selected: isPublicCredit, description: 'Repo initiation and maturity settlement' },
    ];

    const allocationMethods: TOMAllocationMethodSelection[] = [
      { id: 'targeted', name: 'Targeted (Manual)', tier: 'standard', selected: true, description: 'Manual allocation entry per fund' },
      { id: 'pro-rata-aum', name: 'Pro Rata by AUM', tier: 'extended', selected: isPublicCredit, description: 'Allocate by relative Assets Under Management' },
      { id: 'pro-rata-exposure', name: 'Pro Rata by Exposure', tier: 'extended', selected: isPublicCredit, description: 'Allocate by relative issuer exposure ("as held")' },
      { id: 'target-bps', name: 'Target Basis Point (BPS)', tier: 'extended', selected: isPublicCredit, description: 'Target percentage per issuer, system calculates allocation' },
      { id: 'open-to-buy', name: 'Open to Buy', tier: 'extended', selected: isPublicCredit, description: 'Allocate based on compliance capacity limits' },
      { id: 'waterfall', name: 'Waterfall to Target', tier: 'extended', selected: isPublicCredit, description: 'Allocate to funds furthest from target first' },
    ];

    const executionVenues: TOMExecutionVenueSelection[] = [
      { id: 'emsx', name: 'Bloomberg EMSX', selected: false, estimatedHours: 100, integrationId: 'INT-009' },
      { id: 'marketaxess', name: 'MarketAxess', selected: false, estimatedHours: 200, integrationId: 'INT-011' },
      { id: 'fx-connect', name: 'FX Connect', selected: false, estimatedHours: 80, integrationId: 'INT-010' },
      { id: 'octaura', name: 'Octaura', selected: false, estimatedHours: 100, integrationId: 'INT-012' },
    ];

    const hasExtended = assetTypes.some(at => at.tier === 'extended' && at.selected);

    return {
      assetTypes,
      transactionTypes,
      allocationMethods,
      executionVenues,
      backOfficeTarget: [],
      requiresPublicCreditLicense: hasExtended,
    };
  }

  function buildDefaultIADetails(): IAScopeDetails {
    const instrumentTypes: IAInstrumentTypeSelection[] = [
      {
        id: 'ia-loan', name: 'Loan', category: 'loan', selected: true,
        subtypes: [
          { id: 'term-loan', name: 'Term Loan', selected: true },
          { id: 'revolver', name: 'Revolver', selected: true },
          { id: 'ddtl', name: 'Delayed Draw Term Loan (DDTL)', selected: true },
          { id: 'bridge-loan', name: 'Bridge Loan', selected: false },
          { id: 'letter-of-credit', name: 'Letter of Credit', selected: false },
        ]
      },
      {
        id: 'ia-bond', name: 'Bond', category: 'bond', selected: false,
        subtypes: [
          { id: 'corporate-bond', name: 'Corporate Bond', selected: false },
          { id: 'clo-note', name: 'CLO Note / Tranche', selected: false },
          { id: 'high-yield', name: 'High Yield Bond', selected: false },
          { id: 'convertible', name: 'Convertible Bond', selected: false },
        ]
      },
      {
        id: 'ia-equity', name: 'Equity', category: 'equity', selected: false,
        subtypes: [
          { id: 'preferred', name: 'Preferred Equity', selected: false },
          { id: 'common', name: 'Common Equity', selected: false },
          { id: 'warrant', name: 'Warrant', selected: false },
        ]
      },
      {
        id: 'ia-cash-fx', name: 'Cash / FX', category: 'cash-fx', selected: true,
        subtypes: [
          { id: 'fx-position', name: 'FX Position', selected: false },
          { id: 'money-market', name: 'Money Market', selected: false },
        ]
      },
    ];

    const transactionTypes: IATransactionTypeSelection[] = [
      { id: 'ia-buy-sell', name: 'Buy / Sell', category: 'standard', selected: true, description: 'Origination from FO or direct entry in IA' },
      { id: 'ia-rollover', name: 'Rollover', category: 'standard', selected: true, description: 'Collect interest, define next accrual period terms' },
      { id: 'ia-paydown', name: 'Paydown', category: 'standard', selected: true, description: 'Decrease funded; optional increase unfunded for revolvers/DDTL' },
      { id: 'ia-drawdown', name: 'Drawdown / Borrow', category: 'standard', selected: true, description: 'Fund revolver or DDTL; increase funded, decrease unfunded' },
      { id: 'ia-principal-increase', name: 'Principal Increase', category: 'standard', selected: true, description: 'Increase par/commitment and fund simultaneously' },
      { id: 'ia-commitment-change', name: 'Commitment Increase / Reduction', category: 'servicing', selected: true, description: 'Unfunded commitment adjustments' },
      { id: 'ia-restructure', name: 'Restructure', category: 'restructuring', selected: false, description: 'Exit one instrument, acquire new instruments without cash exchange' },
      { id: 'ia-fee', name: 'Fee Processing', category: 'servicing', selected: true, description: 'Commitment fees, facility fees, amendment fees' },
      { id: 'ia-rate-reset', name: 'Rate Reset', category: 'servicing', selected: true, description: 'Interest rate resets and index changes' },
      { id: 'ia-accrual', name: 'Period-End Accrual', category: 'servicing', selected: true, description: 'Period-end accrual processing for all instruments' },
    ];

    const accrualMethods: IAAccrualMethodSelection[] = [
      { id: 'simple-interest', name: 'Simple Interest', selected: true, description: 'Standard simple interest accrual (most common)' },
      { id: 'compound-interest', name: 'Compound Interest', selected: false, description: 'Interest compounded at defined intervals' },
      { id: 'fifo', name: 'FIFO', selected: true, description: 'First-in first-out lot accounting' },
      { id: 'lifo', name: 'LIFO', selected: false, description: 'Last-in first-out lot accounting' },
      { id: 'weighted-avg', name: 'Weighted Average', selected: false, description: 'Weighted average cost basis across lots' },
      { id: 'pik', name: 'PIK (Payment In Kind)', selected: false, description: 'Interest capitalized into principal balance' },
    ];

    const rateIndices: IARateIndexSelection[] = [
      { id: 'sofr', name: 'SOFR', region: 'us', selected: true },
      { id: 'term-sofr', name: 'Term SOFR', region: 'us', selected: true },
      { id: 'fed-funds', name: 'Fed Funds', region: 'us', selected: false },
      { id: 'prime', name: 'Prime Rate', region: 'us', selected: false },
      { id: 'sonia', name: 'SONIA', region: 'uk', selected: false },
      { id: 'estr', name: 'ESTR (€STR)', region: 'eu', selected: false },
      { id: 'euribor', name: 'EURIBOR', region: 'eu', selected: false },
      { id: 'cpi', name: 'CPI', region: 'global', selected: false },
      { id: 'rpi', name: 'RPI', region: 'global', selected: false },
    ];

    const optionalModules: IAOptionalModuleSelection[] = [
      { id: 'data-migration', name: 'Data Migration (DMT)', selected: false, description: 'Historical position and transaction data migration', estimatedHours: 40, requiresSeparateSOW: false },
      { id: 'notice-mgmt', name: 'Notice Management', selected: false, description: 'Automated notice generation and distribution', estimatedHours: 20, requiresSeparateSOW: false },
      { id: 'reconciliation', name: 'Reconciliation Module', selected: false, description: 'Third-party position/cash/cashflow reconciliation', estimatedHours: 0, requiresSeparateSOW: true },
      { id: 'excel-addin', name: 'Excel Add-In', selected: false, description: 'Excel integration for data retrieval and analysis', estimatedHours: 15, requiresSeparateSOW: false },
      { id: 'data-segregation', name: 'Data Segregation', selected: false, description: 'Portfolio-level user access restrictions', estimatedHours: 2, requiresSeparateSOW: false },
      { id: 'custom-curves', name: 'Custom Curve Types', selected: false, description: 'Non-standard curve type configuration via MongoDB', estimatedHours: 4, requiresSeparateSOW: false },
      { id: 'gl-hub-custom', name: 'GL Hub Customization (CBO)', selected: false, description: 'Custom GL mapping, reporting periods, reconciliation', estimatedHours: 0, requiresSeparateSOW: true },
      { id: 'k2-historical', name: 'K2 Historical Queue', selected: false, description: 'Month/quarter-end historical imports for reporting', estimatedHours: 0, requiresSeparateSOW: true },
    ];

    return {
      instrumentTypes,
      transactionTypes,
      accrualMethods,
      rateIndices,
      integrationMode: 'fo-standard',
      requiresCBOBridge: false,
      optionalModules,
      deploymentModel: 'greenfield',
      dataMigrationScope: 'none',
    };
  }

  const initProductScope = useCallback((productId: string) => {
    setScopingState(prev => {
      // If scope exists but is missing serviceDeliveryParameters, backfill it
      if (prev.productScopes[productId]) {
        const existing = prev.productScopes[productId];
        if (!existing.serviceDeliveryParameters) {
          return {
            ...prev,
            productScopes: {
              ...prev.productScopes,
              [productId]: {
                ...existing,
                serviceDeliveryParameters: getServiceDeliveryParameters(productId),
                // Also backfill product-specific scope envelope dimensions if still using generic defaults
                scopeEnvelope: existing.scopeEnvelope.length <= 6
                  ? getProductScopeEnvelopeDimensions(productId).map((dim, idx) => {
                      // Preserve any client needs the user already entered for matching dimensions
                      const match = existing.scopeEnvelope.find(e => e.dimension === dim.dimension);
                      return match ? { ...dim, clientNeed: match.clientNeed, status: match.status } : dim;
                    })
                  : existing.scopeEnvelope
              }
            }
          };
        }
        return prev; // Already fully initialized
      }

      // Guard against empty scopeDocs array
      if (!scopeDocs || scopeDocs.length === 0) {
        logger.warn('[ScopingState] No scope documents available for product', productId);
        return prev;
      }

      // Find the scope doc for this product
      const scopeDoc = scopeDocs.find(d => d.productId === productId);

      // Build component decisions from scope doc summary table (or fall back to components array)
      let componentDecisions: ComponentDecision[] = [];

      const summaryTable = scopeDoc?.productScope.summaryTable || [];
      if (summaryTable.length > 0) {
        // Primary path: use structured summaryTable
        componentDecisions = summaryTable.map(row => {
          const isExcluded = row.category === 'Not Included';
          const decision = isExcluded ? 'out' as const : 'in' as const;
          return {
            componentId: row.id,
            componentName: row.component,
            predictability: row.predictability,
            decision,
            defaultDecision: decision,
          };
        });
      } else if (scopeDoc?.productScope.components && scopeDoc.productScope.components.length > 0) {
        // Fallback: flatten grouped components array into component decisions
        let idx = 0;
        const prefix = productId.substring(0, 3).toUpperCase();
        for (const group of scopeDoc.productScope.components) {
          for (const item of (group.items || [])) {
            idx++;
            componentDecisions.push({
              componentId: `${prefix}-${String(idx).padStart(3, '0')}`,
              componentName: typeof item === 'string' ? item : (item as { name?: string }).name || String(item),
              predictability: 'High',
              decision: 'in',
              defaultDecision: 'in',
            });
          }
        }
      }

      // Build product-specific scope envelope (falls back to generic defaults)
      const scopeEnvelope: ScopeEnvelopeEntry[] = getProductScopeEnvelopeDimensions(productId);
      const serviceDeliveryParameters = getServiceDeliveryParameters(productId);

      // Build default assumptions
      const assumptions: ScopingAssumption[] = scopeDefaultsData.defaultAssumptions.map((text, i) => ({
        id: `assumption-${productId}-${i}`,
        text,
        source: 'standard' as const,
        productId,
        isVerified: true,
        citation: 'PS Standards'
      }));

      // Build default obligations
      const obligations: ClientObligation[] = [
        ...scopeDefaultsData.defaultObligations.preKickoff.map((text, i) => ({
          id: `obl-pre-${productId}-${i}`,
          text,
          timing: 'pre-kickoff' as const,
          isStandard: true,
          isAcknowledged: false
        })),
        ...scopeDefaultsData.defaultObligations.during.map((text, i) => ({
          id: `obl-dur-${productId}-${i}`,
          text,
          timing: 'during' as const,
          isStandard: true,
          isAcknowledged: false
        })),
        ...scopeDefaultsData.defaultObligations.goLive.map((text, i) => ({
          id: `obl-go-${productId}-${i}`,
          text,
          timing: 'go-live' as const,
          isStandard: true,
          isAcknowledged: false
        }))
      ];

      // Build TOM-specific details for trade-related products
      const tomProductIds = ['TOM', 'PC', 'PD', 'PDE'];
      const tomDetails = tomProductIds.includes(productId) ? buildDefaultTOMDetails(productId) : undefined;

      // Build IA-specific details for Investment Accounting
      const iaDetails = productId === 'IA' ? buildDefaultIADetails() : undefined;

      return {
        ...prev,
        productScopes: {
          ...prev.productScopes,
          [productId]: {
            productId,
            componentDecisions,
            scopeEnvelope,
            serviceDeliveryParameters,
            assumptions,
            obligations,
            notes: '',
            tomDetails,
            iaDetails
          }
        },
        lastModified: new Date().toISOString()
      };
    });
  }, [scopeDocs]);

  const updateProductScopeConfig = useCallback((productId: string, config: Partial<ProductScopeConfig>) => {
    setScopingState(prev => ({
      ...prev,
      productScopes: {
        ...prev.productScopes,
        [productId]: { ...prev.productScopes[productId], ...config }
      },
      lastModified: new Date().toISOString()
    }));
  }, []);

  const updateIntegrations = useCallback((integrations: IntegrationDecision[]) => {
    setScopingState(prev => ({ ...prev, integrations, lastModified: new Date().toISOString() }));
  }, []);

  const updateGlobalAssumptions = useCallback((assumptions: string[]) => {
    setScopingState(prev => ({ ...prev, globalAssumptions: assumptions, lastModified: new Date().toISOString() }));
  }, []);

  const addScopingRisk = useCallback((risk: ScopingRisk) => {
    setScopingState(prev => ({
      ...prev,
      globalRisks: [...prev.globalRisks, risk],
      lastModified: new Date().toISOString()
    }));
  }, []);

  const removeScopingRisk = useCallback((riskId: string) => {
    setScopingState(prev => ({
      ...prev,
      globalRisks: prev.globalRisks.filter(r => r.id !== riskId),
      lastModified: new Date().toISOString()
    }));
  }, []);

  const completeScopingPhase = useCallback(() => {
    setScopingState(prev => ({ ...prev, isComplete: true, lastModified: new Date().toISOString() }));
  }, []);

  // ── SOW Builder Methods ─────────────────────────────────────

  const initSOWDocument = useCallback(() => {
    const assembled = assembleSOWFromScope(scopingState, products, soeLibrary, sowImport, scopeDocs);
    setSowDocument(assembled);
  }, [scopingState, products, soeLibrary, sowImport, scopeDocs]);

  const updateSOWDocument = useCallback((updates: Partial<SOWDocument>) => {
    setSowDocument(prev => {
      if (!prev) return prev;
      const now = new Date().toISOString();
      const merged = { ...prev, ...updates, lastModified: now };

      // Track status transitions in version history
      if (updates.status && updates.status !== prev.status) {
        const entry: SOWVersionEntry = {
          versionNum: (prev.versionHistory?.length || 0) + 1,
          timestamp: now,
          author: 'User',
          status: updates.status,
          summary: `Status: ${prev.status} \u2192 ${updates.status}`,
        };
        merged.versionHistory = [...(prev.versionHistory || []), entry];
      }

      return merged;
    });
  }, []);

  const addSOWCustomItem = useCallback((item: SOWCustomScopeItem) => {
    setSowDocument(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        customItems: [...prev.customItems, item],
        lastModified: new Date().toISOString(),
      };
    });
  }, []);

  const removeSOWCustomItem = useCallback((id: string) => {
    setSowDocument(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        customItems: prev.customItems.filter(ci => ci.id !== id),
        lastModified: new Date().toISOString(),
      };
    });
  }, []);

  const validateSOWSchema = useCallback((): SOWValidationResult => {
    if (!sowDocument) {
      return { isValid: false, errors: [{ section: 'cover', field: 'document', message: 'No SOW document initialized', severity: 'error' }], completeness: 0 };
    }
    return validateSOWDocument(sowDocument);
  }, [sowDocument]);

  const transitionSOWStatus = useCallback((to: SOWStatus): boolean => {
    if (!sowDocument) return false;
    if (!canTransitionStatus(sowDocument.status, to)) return false;
    const updates: Partial<SOWDocument> = { status: to };
    if (to === 'approved') updates.approvedBy = currentUser?.displayName || 'User';
    if (to === 'signed') updates.signedDate = new Date().toISOString();
    updateSOWDocument(updates);
    return true;
  }, [sowDocument, updateSOWDocument, currentUser]);

  // ─── Notifications are now provided by NotificationContext (consumed via hook above) ──

  // ─── SOW Approval Workflow ──────────────────────────────────────

  const createApprovalRequest = useCallback(async (approverIds: string[], message: string) => {
    if (!sowDocument || sowDocument.status !== 'final') {
      showNotification('SOW must be in FINAL status to request approval', 'warning');
      return;
    }
    if (!canPublish(sowDocument)) {
      showNotification('SOW must pass validation before requesting approval', 'warning');
      return;
    }
    if (approverIds.length < 1 || approverIds.length > 3) {
      showNotification('Select between 1 and 3 approvers', 'warning');
      return;
    }
    // Self-approval allowed for testing; in production, uncomment this check:
    // if (approverIds.includes(currentUser?.id || '')) {
    //   showNotification('You cannot approve your own SOW', 'warning');
    //   return;
    // }

    try {
      const allUsers = await getAllUsers();
      const approverSlots: ApproverSlot[] = approverIds.map(id => {
        const user = allUsers.find(u => u.id === id);
        return {
          userId: id,
          displayName: user?.displayName || 'Unknown',
          email: user?.email || '',
          decision: 'pending' as const,
          comments: [],
        };
      });

      const request: SOWApprovalRequest = {
        id: `approval-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        projectId: currentProjectId || '',
        requestedBy: currentUser?.id || '',
        requestedByName: currentUser?.displayName || 'User',
        requestedAt: new Date().toISOString(),
        requestMessage: message,
        approvers: approverSlots as ApproverSlot[],
        overallStatus: 'in-progress',
        sowVersionAtRequest: sowDocument.version,
      };

      updateSOWDocument({
        status: 'pending-approval' as SOWStatus,
        currentApproval: request,
        approvalHistory: [...(sowDocument.approvalHistory || [])],
      });

      showNotification('Approval request sent successfully', 'success');
    } catch (error) {
      showNotification('Failed to create approval request', 'error');
    }
  }, [sowDocument, currentUser, currentProjectId, updateSOWDocument, showNotification]);

  const submitApprovalDecision = useCallback((decision: 'approved' | 'rejected', comment?: string) => {
    if (!sowDocument?.currentApproval || !currentUser) return;
    const approval = sowDocument.currentApproval;
    if (approval.overallStatus !== 'in-progress') return;

    const updatedApprovers = approval.approvers.map(a => {
      if (a.userId !== currentUser.id) return a;
      const updatedSlot: ApproverSlot = {
        ...a,
        decision,
        decidedAt: new Date().toISOString(),
        comments: comment ? [...a.comments, {
          id: `comment-${Date.now()}`,
          authorId: currentUser.id,
          authorName: currentUser.displayName,
          text: comment,
          createdAt: new Date().toISOString(),
        }] : a.comments,
      };
      return updatedSlot;
    }) as ApproverSlot[];

    // Resolve overall status
    const allApproved = updatedApprovers.every(a => a.decision === 'approved');
    const anyRejected = updatedApprovers.some(a => a.decision === 'rejected');

    let overallStatus: 'in-progress' | 'approved' | 'rejected' = 'in-progress';
    if (allApproved) overallStatus = 'approved';
    else if (anyRejected) overallStatus = 'rejected';

    const updatedRequest: SOWApprovalRequest = {
      ...approval,
      approvers: updatedApprovers,
      overallStatus,
      ...(overallStatus !== 'in-progress' ? { resolvedAt: new Date().toISOString() } : {}),
    };

    const updates: Partial<SOWDocument> = { currentApproval: updatedRequest };

    if (allApproved) {
      updates.status = 'approved' as SOWStatus;
      updates.approvedBy = updatedApprovers.map(a => a.displayName).join(', ');
      updates.approvalHistory = [...(sowDocument.approvalHistory || []), updatedRequest];
      showNotification('SOW has been fully approved!', 'success');
    } else if (anyRejected) {
      showNotification('SOW approval has been rejected', 'warning');
    } else {
      showNotification(`Decision recorded: ${decision}`, 'success');
    }

    updateSOWDocument(updates);
  }, [sowDocument, currentUser, updateSOWDocument, showNotification]);

  const recallApprovalRequest = useCallback(() => {
    if (!sowDocument?.currentApproval) return;
    const approval = sowDocument.currentApproval;
    if (approval.overallStatus !== 'in-progress') return;
    if (approval.requestedBy !== currentUser?.id) {
      showNotification('Only the requester can recall an approval', 'warning');
      return;
    }

    const recalledRequest: SOWApprovalRequest = {
      ...approval,
      overallStatus: 'recalled',
      resolvedAt: new Date().toISOString(),
      approvers: approval.approvers.map(a => ({
        ...a,
        decision: a.decision === 'pending' ? 'recalled' as const : a.decision,
      })) as ApproverSlot[],
    };

    updateSOWDocument({
      status: 'final' as SOWStatus,
      currentApproval: undefined,
      approvalHistory: [...(sowDocument.approvalHistory || []), recalledRequest],
    });

    showNotification('Approval request recalled. SOW returned to FINAL status.', 'info');
  }, [sowDocument, currentUser, updateSOWDocument, showNotification]);

  const addApprovalComment = useCallback((text: string, sectionRef?: string) => {
    if (!sowDocument?.currentApproval || !currentUser) return;
    const approval = sowDocument.currentApproval;

    const newComment: ApprovalComment = {
      id: `comment-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      authorId: currentUser.id,
      authorName: currentUser.displayName,
      text,
      sectionRef: sectionRef as ApprovalComment['sectionRef'],
      createdAt: new Date().toISOString(),
    };

    const updatedApprovers = approval.approvers.map(a => {
      if (a.userId !== currentUser.id) return a;
      return { ...a, comments: [...a.comments, newComment] };
    }) as ApproverSlot[];

    updateSOWDocument({
      currentApproval: { ...approval, approvers: updatedApprovers },
    });
  }, [sowDocument, currentUser, updateSOWDocument]);

  const getApproverUsers = useCallback(async (): Promise<AppUser[]> => {
    const allUsers = await getAllUsers();
    // Allow any user to serve as an approver (including self, for testing)
    return allUsers;
  }, [currentUser]);

  // ─── SOW Library Auto-Save ──────────────────────────────
  // Automatically saves imported SOWs to the library for reuse.
  const saveToSOWLibrary = useCallback(async (
    sowImportData: SOWImportState,
    source: SOWLibrarySource,
    clientName: string,
    extraTags?: string[]
  ) => {
    try {
      const now = new Date().toISOString();
      const entry: SOWLibraryEntry = {
        id: `sow-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        clientName: clientName || 'Unnamed SOW',
        source,
        projectId: currentProjectId || undefined,
        sowImport: sowImportData,
        productIds: sowImportData.mappedProducts
          .filter(p => p.selected !== false)
          .map(p => p.platformId),
        fixedFee: Number(sowImportData.budget?.fixedFee) || 0,
        tmEstimate: Number(sowImportData.budget?.tmEstimate) || 0,
        customWorkCount: sowImportData.customWork?.length || 0,
        tags: [
          source,
          ...(sowImportData.mappedProducts.map(p => p.sowName) || []),
          ...(extraTags || []),
        ].filter(Boolean),
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      await saveSOWLibraryEntry(entry);
      logger.info(`[SOW Library] Auto-saved: ${entry.clientName} (${source})`);
    } catch (err) {
      logger.warn('[SOW Library] Failed to auto-save SOW:', err);
      // Non-critical — don't show user-facing error
    }
  }, [currentProjectId]);

  const sendScopeToPlan = useCallback(() => {
    // 1. Pre-select products in planningData
    const selectedProducts: Record<string, boolean> = {};
    Object.keys(scopingState.selectedProducts).forEach(pid => {
      if (scopingState.selectedProducts[pid]) {
        selectedProducts[pid] = true;
      }
    });

    // 2. Auto-select SOEs for selected products
    const selectedSOEs: Record<string, boolean> = {};
    const normalizeId = (id: string) => (id || '').toLowerCase().replace(/^prod-/, '').replace(/-/g, '');
    Object.keys(selectedProducts).forEach(pid => {
      const normalizedPid = normalizeId(pid);
      soeLibrary.forEach(soe => {
        const normalizedSoeId = normalizeId(soe.productId || '');
        if (soe.productId === pid || normalizedSoeId === normalizedPid ||
            normalizedPid.includes(normalizedSoeId) || normalizedSoeId.includes(normalizedPid)) {
          selectedSOEs[soe.soeId] = true;
        }
      });
    });

    // 3. Build custom work items from CUSTOM component decisions
    const customWork = Object.values(scopingState.productScopes).flatMap(ps =>
      ps.componentDecisions
        .filter(cd => cd.decision === 'custom' && cd.customEstimate)
        .map(cd => ({
          name: cd.componentName,
          description: cd.customEstimate?.description || cd.componentName,
          priority: 1,
          effortDays: Math.ceil((cd.customEstimate?.hours || 8) / 8),
          cost: (cd.customEstimate?.hours || 8) * scopeDefaultsData.marginTargets.blendedRate,
          thirdParties: [] as string[],
        }))
    );

    // 4. Collect all assumptions
    const assumptions = [
      ...scopingState.globalAssumptions,
      ...Object.values(scopingState.productScopes).flatMap(ps =>
        ps.assumptions.map(a => a.text)
      )
    ];

    // 5. Update planning data
    setPlanningData(prev => ({
      ...prev,
      name: scopingState.client.name || prev.name,
      industry: scopingState.client.industry.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
      aum: scopingState.client.aum || prev.aum,
      kickoffDate: scopingState.client.targetKickoff || prev.kickoffDate,
      goLiveDate: scopingState.client.targetGoLive || prev.goLiveDate,
      selectedProducts,
      selectedSOEs,
      sowReference: {
        fixedBudget: 0,
        tmBudget: 0,
        outOfScope: Object.values(scopingState.productScopes).flatMap(ps =>
          ps.componentDecisions.filter(cd => cd.decision === 'out').map(cd => cd.componentName)
        ),
        customWork
      }
    }));

    // 6. Build mapped products from component decisions
    const mappedProducts = Object.entries(scopingState.productScopes).flatMap(([pid, ps]) => {
      const product = products.find(p => p.productId === pid);
      if (!product) return [];
      return [{
        sowName: product.name,
        platformId: pid,
        confidence: 1.0,
        matchType: 'scope-selected',
        selected: true,
      }];
    });

    // 7. Build mapped integrations from integration decisions
    const mappedIntegrations = scopingState.integrations
      .filter(ig => ig.isInScope)
      .map(ig => ({
        sowName: `${ig.sourceProductId} → ${ig.targetProductId}`,
        soeId: ig.integrationProductId || `${ig.sourceProductId}-${ig.targetProductId}`,
        confidence: 1.0,
        matchType: ig.integrationType,
        selected: true,
        thirdParties: [] as string[],
      }));

    // 8. Build data flows from integration decisions (basic inference)
    const dataFlows = scopingState.integrations
      .filter(ig => ig.isInScope)
      .map(ig => ({
        thirdParty: ig.targetProductId,
        direction: 'two-way' as const,
        frequency: 'daily',
        format: 'API',
        purpose: `${ig.sourceProductId} to ${ig.targetProductId} integration (${ig.integrationType})`,
      }));

    // 9. Build global risks from scoping risks
    const globalRisks = scopingState.globalRisks.map(r => r.description);

    // 10. Build out-of-scope items
    const outOfScope = Object.values(scopingState.productScopes).flatMap(ps =>
      ps.componentDecisions.filter(cd => cd.decision === 'out').map(cd => cd.componentName)
    );

    // 11. Build timeline from scope dates
    const timeline = {
      startDate: scopingState.client.targetKickoff || undefined,
      goLiveDate: scopingState.client.targetGoLive || undefined,
      phases: [] as { name: string; startDate?: string; endDate?: string }[],
    };

    // 12. Update SOW import with full scope data
    setSOWImport(prev => ({
      ...prev,
      isImported: true,
      client: {
        name: scopingState.client.name,
        effectiveDate: scopingState.client.targetKickoff || undefined,
      },
      mappedProducts,
      mappedIntegrations,
      customWork,
      outOfScope,
      assumptions,
      globalRisks,
      dataFlows,
      timeline,
    }));

    // 7. Auto-save to SOW Library
    const scopeSowState: SOWImportState = {
      isImported: true, parsing: false, parsingMode: 'traditional',
      parsingProgress: null, error: null,
      client: { name: scopingState.client.name, effectiveDate: scopingState.client.targetKickoff || undefined },
      budget: { fixedFee: 0, tmEstimate: 0 },
      mappedProducts, mappedIntegrations, customWork,
      outOfScope, assumptions, globalRisks, dataFlows,
      unmatchedProducts: [], unmatchedIntegrations: [],
    };
    saveToSOWLibrary(scopeSowState, 'scope-first', scopingState.client.name || 'Scope-First SOW');

    // 8. Mark scoping as complete and navigate to final prep
    completeScopingPhase();
    setScopingSubView('scope-final-prep');
    logger.info(`[Scope→Plan] Sent ${Object.keys(selectedProducts).length} products, ${Object.keys(selectedSOEs).length} SOEs — proceeding to final prep`);
  }, [scopingState, soeLibrary, products, completeScopingPhase, saveToSOWLibrary]);

  // API Keys
  const [apiKey, setApiKeyState] = useState<string>(() => {
    return localStorage.getItem('claude-api-key') || '';
  });

  const setApiKey = useCallback((key: string) => {
    setApiKeyState(key);
    localStorage.setItem('claude-api-key', key);
    // Also update agent service
    AgentService.setClaudeApiKey(key);
  }, []);

  // OpenAI API Key
  const [openaiApiKey, setOpenAIApiKeyState] = useState<string>(() => {
    return localStorage.getItem('openai-api-key') || '';
  });

  const setOpenAIApiKey = useCallback((key: string) => {
    setOpenAIApiKeyState(key);
    localStorage.setItem('openai-api-key', key);
    // Also update agent service
    AgentService.setOpenAIApiKey(key);
  }, []);

  // Allvue Proxy Key — routes all model calls through proxy.int.allvue.ai
  const [allvueProxyKey, setAllvueProxyKeyState] = useState<string>(() => {
    return localStorage.getItem('allvue-proxy-key') || '';
  });

  const setAllvueProxyKey = useCallback((key: string) => {
    setAllvueProxyKeyState(key);
    localStorage.setItem('allvue-proxy-key', key);
    AgentService.setAllvueProxyKey(key);
    cascade.setProxyKey(key);
  }, []);

  // Proxy routing toggle — when false, uses direct API keys even if proxy key is stored
  const [useProxy, setUseProxyState] = useState<boolean>(() => {
    const saved = localStorage.getItem('use-proxy-routing');
    return saved !== null ? saved === 'true' : true; // Default to proxy when key exists
  });

  const setUseProxy = useCallback((enabled: boolean) => {
    setUseProxyState(enabled);
    localStorage.setItem('use-proxy-routing', String(enabled));
    AgentService.setUseProxy(enabled);
    cascade.setProxyEnabled(enabled);
  }, []);

  // AI Model selection
  const [activeModelId, setActiveModelIdState] = useState<string>(() => {
    return localStorage.getItem('ai-model') || 'claude-opus';
  });

  const setActiveModel = useCallback((modelId: string) => {
    setActiveModelIdState(modelId);
    localStorage.setItem('ai-model', modelId);
    // Also update agent service
    AgentService.setActiveModel(modelId);
  }, []);

  // Theme is now provided by ThemeContext (consumed via hook above)

  // Initialize agent service with saved keys and model
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (apiKey) AgentService.setClaudeApiKey(apiKey);
    if (openaiApiKey) AgentService.setOpenAIApiKey(openaiApiKey);
    if (allvueProxyKey) {
      AgentService.setAllvueProxyKey(allvueProxyKey);
      cascade.setProxyKey(allvueProxyKey);
    }
    AgentService.setUseProxy(useProxy);
    cascade.setProxyEnabled(useProxy);
    AgentService.setActiveModel(activeModelId);
  }, []);  // Only on mount
  
  const exportSOWWord = useCallback(async () => {
    if (!sowDocument) {
      showNotification('No SOW document to export', 'warning');
      return;
    }
    try {
      await exportSOWAsWord(sowDocument);
      showNotification('SOW exported as Word document', 'success');
    } catch (err) {
      logger.error('SOW Word export failed:', err);
      showNotification('Export failed — see console for details', 'error');
    }
  }, [sowDocument, showNotification]);

  const exportSOWPDFHandler = useCallback(() => {
    if (!sowDocument) {
      showNotification('No SOW document to export', 'warning');
      return;
    }
    try {
      exportSOWAsPDF(sowDocument);
      showNotification('SOW exported as HTML (print to PDF)', 'success');
    } catch (err) {
      logger.error('SOW PDF export failed:', err);
      showNotification('Export failed — see console for details', 'error');
    }
  }, [sowDocument, showNotification]);

  const exportSOWTruePDFHandler = useCallback(async () => {
    if (!sowDocument) {
      showNotification('No SOW document to export', 'warning');
      return;
    }
    try {
      await exportSOWAsTruePDF(sowDocument);
      showNotification('SOW exported as PDF', 'success');
    } catch (err) {
      logger.error('SOW true PDF export failed:', err);
      showNotification('PDF export failed — see console for details', 'error');
    }
  }, [sowDocument, showNotification]);

  const exportSOWExecutiveDeckHandler = useCallback(async () => {
    if (!sowDocument) {
      showNotification('No SOW document to export', 'warning');
      return;
    }
    try {
      await exportSOWAsExecutiveDeck(sowDocument);
      showNotification('Executive Summary Deck exported', 'success');
    } catch (err) {
      logger.error('SOW Executive Deck export failed:', err);
      showNotification('Export failed — see console for details', 'error');
    }
  }, [sowDocument, showNotification]);

  // Notification timeout cleanup is now handled by NotificationProvider

  // Load data with timeout protection
  useEffect(() => {
    async function loadData() {
      try {
        logger.debug('Loading data...');

        // Timeout wrapper to prevent infinite loading state
        const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
          Promise.race([
            promise,
            new Promise<T>((_, reject) =>
              setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
            ),
          ]);

        const prods = await withTimeout(loadProducts(), 15000, 'loadProducts');
        setProducts(prods);
        logger.debug('Products:', prods.map(p => `${p.name} (${p.productId})`));

        const soes = await withTimeout(loadSOEs(), 15000, 'loadSOEs');
        setSOELibrary(soes);

        const totalSteps = soes.reduce((sum, s) => sum + (s.executionSteps?.length || 0), 0);
        setDbStats({ products: prods.length, soes: soes.length, steps: totalSteps });

        // Load functional specs and scope docs
        await refreshFunctionalSpecs();

        try {
          const scopes = await withTimeout(loadScopeDocs(), 10000, 'loadScopeDocs');
          setScopeDocs(scopes);
          logger.debug('Scope docs loaded:', scopes.length);
        } catch (err) {
          logger.warn('Failed to load scope docs:', err);
        }

        // Integrity check: warn about orphaned product references
        if (currentProjectId) {
          const currentProj = allProjects.find(p => p.id === currentProjectId);
          if (currentProj?.planningData?.selectedProducts) {
            const orphaned = Object.keys(currentProj.planningData.selectedProducts).filter(
              pid => !prods.some(p => p.productId === pid)
            );
            if (orphaned.length > 0) {
              logger.warn('[Integrity] Project references', orphaned.length, 'products not in library:', orphaned);
            }
          }
        }

        setLoading(false);
      } catch (error) {
        logger.error('Failed to load data:', error);
        showNotification('Failed to load data — try closing other tabs and refreshing', 'error');
        setLoading(false);
      }
    }
    loadData();
  }, [showNotification]);

  // Check Ollama availability early (independent of SOE library loading)
  useEffect(() => {
    async function checkOllama() {
      try {
        const { ollama } = await import('@/ai/services/ollamaService');
        const available = await ollama.checkHealth();
        logger.debug('[AI] Ollama health check:', available ? 'AVAILABLE' : 'not running');
        setAiStatus(prev => ({ ...prev, ollamaAvailable: available }));
      } catch (err) {
        logger.debug('[AI] Ollama health check failed:', err);
      }
    }
    checkOllama();
  }, []);

  // Initialize AI Cost Optimization services (after SOE library loads)
  useEffect(() => {
    if (soeLibrary.length > 0 && !aiStatus.initialized) {
      logger.debug('[AI] Initializing cost optimization services...');

      let mounted = true; // Track if component is still mounted

      initializeAI(apiKey || null, soeLibrary, (message, progress) => {
        if (!mounted) return; // Ignore updates from stale initializations
        logger.debug(`[AI] ${message} (${progress}%)`);
        setAiStatus(prev => ({
          ...prev,
          indexingProgress: progress,
          ollamaAvailable: message.includes('Ollama is available') || prev.ollamaAvailable,
          soeIndexReady: message.includes('SOE index ready') || prev.soeIndexReady
        }));
      }).then(() => {
        if (!mounted) return; // Abort if apiKey changed or component unmounted
        // Re-check Ollama status after full initialization (in case it came online during indexing)
        import('@/ai/services/ollamaService').then(({ ollama }) => {
          if (!mounted) return;
          ollama.checkHealth().then(available => {
            if (!mounted) return;
            setAiStatus(prev => ({ ...prev, initialized: true, ollamaAvailable: available || prev.ollamaAvailable }));
          });
        }).catch(() => {
          if (!mounted) return;
          setAiStatus(prev => ({ ...prev, initialized: true }));
        });
        logger.debug('[AI] Cost optimization services ready!');
      }).catch(err => {
        if (!mounted) return; // Ignore errors from stale initializations
        logger.warn('[AI] Initialization failed (will use API fallback):', err);
        setAiStatus(prev => ({ ...prev, initialized: true })); // Mark as initialized anyway
      });

      // Cleanup: prevent state updates when dependencies change or component unmounts
      return () => {
        mounted = false;
      };
    }
  }, [soeLibrary, apiKey, aiStatus.initialized]);

  // SOW Parse handler
  const handleSOWParse = useCallback(async (file: File, mode: 'traditional' | 'value-based' = 'traditional') => {
    if (!apiKey) {
      showNotification('Please set your Claude API key first', 'error');
      return;
    }
    
    setSOWImport(prev => ({
      ...prev,
      parsing: true,
      error: null,
      parsingProgress: { stage: 'reading', percent: 10, message: 'Reading PDF file...' }
    }));

    try {
      // Read file as base64
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          const parts = result.split(',');
          // Safely extract base64 content after data URL prefix
          resolve(parts.length > 1 ? parts[1] : result);
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      // Parse SOW
      setSOWImport(prev => ({
        ...prev,
        parsingProgress: { stage: 'sending', percent: 25, message: 'Sending to Claude for analysis...' }
      }));

      const sowData = await parseSOW(base64, apiKey, mode);

      // Map to platform entities
      setSOWImport(prev => ({
        ...prev,
        parsingProgress: { stage: 'extracting', percent: 60, message: 'Extracting products & integrations...' }
      }));

      const mapped = mapSOWData(sowData, products, soeLibrary);
      
      // Pre-select products
      const selectedProducts: Record<string, boolean> = {};
      mapped.products.forEach(p => {
        if (p.selected && p.platformId) {
          selectedProducts[p.platformId] = true;
        }
      });
      
      // Pre-select integration SOEs
      const selectedSOEs: Record<string, boolean> = {};
      mapped.integrations.forEach(i => {
        if (i.selected && i.soeId) {
          selectedSOEs[i.soeId] = true;
        }
      });
      
      // Also select standard SOEs for matched products
      const normalizeId = (id: string) => (id || '').toLowerCase().replace(/^prod-/, '').replace(/-/g, '');
      
      Object.keys(selectedProducts).forEach(pid => {
        const normalizedPid = normalizeId(pid);
        soeLibrary.forEach(soe => {
          const normalizedSoeId = normalizeId(soe.productId || '');
          if (soe.productId === pid || normalizedSoeId === normalizedPid ||
              normalizedPid.includes(normalizedSoeId) || normalizedSoeId.includes(normalizedPid)) {
            selectedSOEs[soe.soeId] = true;
          }
        });
      });
      
      // Update state
      setSOWImport(prev => ({
        ...prev,
        parsingProgress: { stage: 'mapping', percent: 85, message: 'Mapping products & SOEs...' }
      }));
      // FIX v10.5.0: Use globalAssumptions and globalRisks from mapper
      setSOWImport(prev => ({
        ...prev,
        isImported: true,
        parsing: false,
        parsingProgress: { stage: 'complete', percent: 100, message: 'Import complete!' },
        parsingMode: mode,
        raw: sowData,
        client: sowData.client || prev.client,
        budget: sowData.budget || prev.budget,
        mappedProducts: mapped.products,
        mappedIntegrations: mapped.integrations,
        customWork: mapped.customWork,
        outOfScope: sowData.outOfScope || [],
        assumptions: mapped.globalAssumptions || sowData.assumptions || [],
        globalRisks: mapped.globalRisks || sowData.globalRisks || [],
        dataFlows: mapped.dataFlows || sowData.dataFlows || [],
        unmatchedProducts: mapped.unmatchedProducts,
        unmatchedIntegrations: mapped.unmatchedIntegrations
      }));
      
      setPlanningData(prev => ({
        ...prev,
        name: sowData.client?.name || prev.name,
        kickoffDate: sowData.client?.effectiveDate || prev.kickoffDate,
        goLiveDate: sowData.client?.expirationDate || prev.goLiveDate,
        selectedProducts,
        selectedSOEs,
        sowReference: {
          fixedBudget: sowData.budget?.fixedFee || 0,
          tmBudget: sowData.budget?.tmEstimate || 0,
          outOfScope: sowData.outOfScope || [],
          customWork: mapped.customWork
        }
      }));
      
      showNotification(
        `SOW imported: ${mapped.products.length} products, ${mapped.integrations.length} integrations`,
        'success'
      );
      setActiveSubView('sow-review');

      // Auto-save to SOW Library
      const finalSowState: SOWImportState = {
        isImported: true,
        parsing: false,
        parsingMode: mode,
        parsingProgress: { stage: 'complete', percent: 100, message: 'Import complete!' },
        error: null,
        client: sowData.client || { name: '' },
        budget: sowData.budget || { fixedFee: 0, tmEstimate: 0 },
        mappedProducts: mapped.products,
        mappedIntegrations: mapped.integrations,
        customWork: mapped.customWork,
        outOfScope: sowData.outOfScope || [],
        assumptions: mapped.globalAssumptions || sowData.assumptions || [],
        globalRisks: mapped.globalRisks || sowData.globalRisks || [],
        dataFlows: mapped.dataFlows || sowData.dataFlows || [],
        unmatchedProducts: mapped.unmatchedProducts,
        unmatchedIntegrations: mapped.unmatchedIntegrations,
      };
      saveToSOWLibrary(finalSowState, 'sow-import', sowData.client?.name || 'Imported SOW');

      // Auto-capture custom work items to Custom Library (fire-and-forget)
      if (mapped.customWork.length > 0) {
        const clientName = sowData.client?.name || 'Unknown Client';
        for (const cw of mapped.customWork) {
          try {
            const now = new Date().toISOString();
            const entry: CustomLibraryEntry = {
              id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              title: cw.name || 'Untitled Custom Work',
              description: cw.description || '',
              type: 'requirement',
              source: 'sow-import',
              clientName,
              projectId: currentProjectId || undefined,
              estimatedHours: (Number(cw.effortDays) || 0) * 8,
              estimatedCost: Number(cw.cost) || 0,
              priority: (cw.priority === 1 ? 1 : cw.priority === 2 ? 2 : 3) as 1 | 2 | 3,
              status: 'draft',
              productIds: mapped.products.filter(p => p.selected && p.platformId).map(p => p.platformId!),
              scopingQuestionIds: [],
              tags: ['sow-import', clientName.toLowerCase().replace(/\s+/g, '-')],
              createdAt: now,
              updatedAt: now,
            };
            await saveCustomLibraryEntry(entry);
          } catch {
            // Silent — don't block SOW import for custom library failures
          }
        }
      }

    } catch (error: any) {
      logger.error('SOW Parse Error:', error);
      setSOWImport(prev => ({
        ...prev,
        parsing: false,
        parsingProgress: { stage: 'error', percent: 0, message: error.message },
        error: error.message
      }));
      showNotification(`Failed to parse SOW: ${error.message}`, 'error');
    }
  }, [apiKey, products, soeLibrary, showNotification, saveToSOWLibrary]);

  // SOW Enrichment handler — adds Value Framework, User Stories, Technical Design
  const [enriching, setEnriching] = useState(false);

  const handleEnrichCustomWork = useCallback(async () => {
    if (!apiKey) {
      showNotification('Please set your Claude API key first', 'error');
      return;
    }
    if (sowImport.customWork.length === 0) {
      showNotification('No custom work items to enrich', 'warning');
      return;
    }

    setEnriching(true);
    try {
      const productsInScope = products
        .filter(p => planningData.selectedProducts[p.productId])
        .map(p => p.name);

      const enriched = await enrichCustomWorkItems(
        sowImport.customWork,
        sowImport.client.name || planningData.name || 'Client',
        productsInScope,
        sowImport.assumptions || [],
        apiKey
      );

      // Update customWork in SOW import state
      setSOWImport(prev => ({ ...prev, customWork: enriched }));

      // Also update planning data's sowReference
      setPlanningData(prev => ({
        ...prev,
        sowReference: prev.sowReference ? { ...prev.sowReference, customWork: enriched } : prev.sowReference
      }));

      const enrichedCount = enriched.filter(
        cw => cw.valueFramework || (cw.userStories && cw.userStories.length > 0) || cw.technicalDesign
      ).length;

      showNotification(
        `Enrichment complete: ${enrichedCount}/${enriched.length} items enriched with Value Framework, User Stories & Technical Design`,
        'success'
      );
    } catch (error: any) {
      logger.error('Enrichment Error:', error);
      showNotification(`Enrichment failed: ${error.message}`, 'error');
    } finally {
      setEnriching(false);
    }
  }, [apiKey, sowImport.customWork, sowImport.client.name, sowImport.assumptions, products, planningData.selectedProducts, planningData.name, showNotification]);

  // Reset SOW Import (clears current project state but keeps project in list)
  // ─── Scoping Notes Actions ──────────────────────────────

  const handleAnalyzeScopingNotes = useCallback(async (text: string) => {
    const hasCloudKey = !!(apiKey || allvueProxyKey);
    let hasOllama = aiStatus.ollamaAvailable;

    // Re-check Ollama if it wasn't available at startup (user may have started it since)
    if (!hasCloudKey && !hasOllama) {
      try {
        const { ollama } = await import('@/ai/services/ollamaService');
        hasOllama = await ollama.checkHealth();
        if (hasOllama) {
          setAiStatus(prev => ({ ...prev, ollamaAvailable: true }));
          logger.debug('[AI] Ollama re-check: now available!');
        }
      } catch { /* still not available */ }
    }

    if (!hasCloudKey && !hasOllama) {
      // No AI available — fall back to keyword-based dry-run mode
      showNotification('No AI available — running keyword-based DRY RUN. Configure Claude API or start Ollama for accurate analysis.', 'warning');
      setScopingNotes(prev => ({
        ...prev,
        rawText: text,
        analyzing: true,
        error: null,
        analysisProgress: { stage: 'reading', percent: 5, message: '[DRY RUN] No AI — keyword matching...' }
      }));
      try {
        const { analyzeScopingNotesDryRun } = await import('@/utils/scopingNotesParser');
        const analysis = await analyzeScopingNotesDryRun(text, products, (progress) => {
          setScopingNotes(prev => ({ ...prev, analysisProgress: progress }));
        });
        setScopingNotes(prev => ({ ...prev, analyzing: false, analysis, analysisProgress: { stage: 'complete', percent: 100, message: '[DRY RUN] Complete!' }, appliedToScope: true, error: null }));

        // Auto-apply dry-run products to scope + initialize product scopes
        const dryProdUpdates: Record<string, boolean> = {};
        (analysis.matches || []).forEach(dm => {
          if ((dm.userOverride || dm.matchType) === 'standard' && dm.productId) dryProdUpdates[dm.productId] = true;
        });
        (analysis.clientInsights?.inferredProducts || []).forEach(pid => { dryProdUpdates[pid] = true; });
        setScopingState(prev => ({
          ...prev, isStarted: true,
          selectedProducts: { ...prev.selectedProducts, ...dryProdUpdates },
          globalAssumptions: [...prev.globalAssumptions, ...(analysis.assumptions || []).filter(a => !prev.globalAssumptions.includes(a))],
          lastModified: new Date().toISOString()
        }));
        Object.keys(dryProdUpdates).forEach(pid => initProductScope(pid));

        showNotification(`DRY RUN: ${analysis.matches.length} keyword matches (limited accuracy). Use Claude API or Ollama for full analysis.`, 'info');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Dry run failed';
        setScopingNotes(prev => ({ ...prev, analyzing: false, error: msg }));
      }
      return;
    }

    setScopingNotes(prev => ({
      ...prev,
      rawText: text,
      analyzing: true,
      error: null,
      analysisProgress: { stage: 'reading', percent: 5, message: 'Preparing notes...' }
    }));

    try {
      let analysis: ScopingNotesAnalysis;

      if (hasCloudKey) {
        // Cloud path — Claude API
        const { analyzeScopingNotes } = await import('@/utils/scopingNotesParser');
        analysis = await analyzeScopingNotes(
          text,
          products,
          scopeDocs,
          soeLibrary,
          apiKey || '',
          (progress) => {
            setScopingNotes(prev => ({ ...prev, analysisProgress: progress }));
          }
        );
      } else {
        // Local Ollama path — warn the user clearly
        try {
          const { ollama } = await import('@/ai/services/ollamaService');
          const modelName = await ollama.autoSelectBestModel();
          const isCapable = ollama.isModelCapableForJSON();
          showNotification(
            `No Claude API key — using local Ollama (${modelName}).${!isCapable ? ' This model is small and may produce poor results. Try installing a 7B+ model: ollama pull qwen2.5:7b' : ' Results may be less accurate than Claude. Set your API key in Settings for best results.'}`,
            isCapable ? 'warning' : 'error'
          );
        } catch {
          showNotification('No Claude API key — falling back to local Ollama. Set your API key in Settings for best results.', 'warning');
        }
        const { analyzeScopingNotesWithOllama } = await import('@/utils/scopingNotesParser');
        analysis = await analyzeScopingNotesWithOllama(
          text,
          products,
          scopeDocs,
          soeLibrary,
          (progress) => {
            setScopingNotes(prev => ({ ...prev, analysisProgress: progress }));
          }
        );
      }

      setScopingNotes(prev => ({
        ...prev,
        analyzing: false,
        analysis,
        analysisProgress: { stage: 'complete', percent: 100, message: 'Analysis complete!' },
        appliedToScope: true,
        error: null
      }));

      // Auto-apply matches to scope so products are pre-selected when user navigates to Products step
      const productUpdates: Record<string, boolean> = {};
      (analysis.matches || []).forEach(m => {
        const effectiveType = m.userOverride || m.matchType;
        if (effectiveType === 'standard' && m.productId) {
          productUpdates[m.productId] = true;
        }
      });
      (analysis.clientInsights.inferredProducts || []).forEach(pid => {
        productUpdates[pid] = true;
      });

      setScopingState(prev => {
        const newSelected = { ...prev.selectedProducts, ...productUpdates };
        const newAssumptions = [
          ...prev.globalAssumptions,
          ...(analysis.assumptions || []).filter(a => !prev.globalAssumptions.includes(a))
        ];
        const newClient = { ...prev.client };
        if (analysis.clientInsights.inferredIndustry && newClient.industry === 'private-credit') {
          newClient.industry = analysis.clientInsights.inferredIndustry;
        }
        if (!newClient.currentSystems.length && analysis.clientInsights.currentSystems.length) {
          newClient.currentSystems = analysis.clientInsights.currentSystems;
        }
        if (analysis.clientInsights.timeline?.kickoff && !newClient.targetKickoff) {
          newClient.targetKickoff = analysis.clientInsights.timeline.kickoff;
        }
        if (analysis.clientInsights.timeline?.goLive && !newClient.targetGoLive) {
          newClient.targetGoLive = analysis.clientInsights.timeline.goLive;
        }
        return {
          ...prev,
          isStarted: true,
          client: newClient,
          selectedProducts: newSelected,
          globalAssumptions: newAssumptions,
          lastModified: new Date().toISOString()
        };
      });

      // Initialize product scopes for newly selected products so Config step has data
      Object.keys(productUpdates).forEach(pid => {
        initProductScope(pid);
      });

      const stdCount = (analysis.matches || []).filter(m => m.matchType === 'standard').length;
      const custCount = (analysis.matches || []).filter(m => m.matchType === 'custom').length;
      const source = hasCloudKey ? 'Cloud AI' : 'Local AI (Ollama)';
      showNotification(`${source}: ${stdCount} standard, ${custCount} custom — auto-applied to scope`, 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[ScopingNotes] Analysis error:', error);

      // If the error is a billing/credits issue, auto-fallback to dry-run
      if (message.includes('credit balance') || message.includes('billing') || message.includes('402')) {
        showNotification('API credits depleted — falling back to DRY RUN mode', 'warning');
        try {
          const { analyzeScopingNotesDryRun } = await import('@/utils/scopingNotesParser');
          const dryAnalysis = await analyzeScopingNotesDryRun(text, products, (progress) => {
            setScopingNotes(prev => ({ ...prev, analysisProgress: progress }));
          });
          setScopingNotes(prev => ({ ...prev, analyzing: false, analysis: dryAnalysis, analysisProgress: { stage: 'complete', percent: 100, message: '[DRY RUN] Complete!' }, appliedToScope: true, error: null }));

          // Auto-apply dry-run products to scope + initialize product scopes
          const dryProductUpdates: Record<string, boolean> = {};
          (dryAnalysis.matches || []).forEach(dm => {
            if ((dm.userOverride || dm.matchType) === 'standard' && dm.productId) dryProductUpdates[dm.productId] = true;
          });
          (dryAnalysis.clientInsights?.inferredProducts || []).forEach(pid => { dryProductUpdates[pid] = true; });
          setScopingState(prev => ({
            ...prev, isStarted: true,
            selectedProducts: { ...prev.selectedProducts, ...dryProductUpdates },
            globalAssumptions: [...prev.globalAssumptions, ...(dryAnalysis.assumptions || []).filter(a => !prev.globalAssumptions.includes(a))],
            lastModified: new Date().toISOString()
          }));
          Object.keys(dryProductUpdates).forEach(pid => initProductScope(pid));

          showNotification(`DRY RUN: ${dryAnalysis.matches.length} test matches — review mappings before spending credits`, 'success');
          return;
        } catch { /* dry-run failed too, fall through to error display */ }
      }

      setScopingNotes(prev => ({
        ...prev,
        analyzing: false,
        analysisProgress: { stage: 'error', percent: 0, message },
        error: message
      }));
      showNotification(`Notes analysis failed: ${message}`, 'error');
    }
  }, [apiKey, allvueProxyKey, aiStatus.ollamaAvailable, products, scopeDocs, soeLibrary, showNotification]);

  const applyScopingNotesToScope = useCallback(() => {
    const analysis = scopingNotes.analysis;
    if (!analysis) return;

    const productUpdates: Record<string, boolean> = {};
    analysis.matches.forEach(m => {
      const effectiveType = m.userOverride || m.matchType;
      if (effectiveType === 'standard' && m.productId) {
        productUpdates[m.productId] = true;
      }
    });

    analysis.clientInsights.inferredProducts.forEach(pid => {
      productUpdates[pid] = true;
    });

    setScopingState(prev => {
      const newSelected = { ...prev.selectedProducts, ...productUpdates };
      const newAssumptions = [
        ...prev.globalAssumptions,
        ...analysis.assumptions.filter(a => !prev.globalAssumptions.includes(a))
      ];
      const newClient = { ...prev.client };

      if (analysis.clientInsights.inferredIndustry && newClient.industry === 'private-credit') {
        newClient.industry = analysis.clientInsights.inferredIndustry;
      }
      if (!newClient.currentSystems.length && analysis.clientInsights.currentSystems.length) {
        newClient.currentSystems = analysis.clientInsights.currentSystems;
      }
      if (analysis.clientInsights.timeline?.kickoff && !newClient.targetKickoff) {
        newClient.targetKickoff = analysis.clientInsights.timeline.kickoff;
      }
      if (analysis.clientInsights.timeline?.goLive && !newClient.targetGoLive) {
        newClient.targetGoLive = analysis.clientInsights.timeline.goLive;
      }

      return {
        ...prev,
        isStarted: true,
        client: newClient,
        selectedProducts: newSelected,
        globalAssumptions: newAssumptions,
        lastModified: new Date().toISOString()
      };
    });

    setScopingNotes(prev => ({ ...prev, appliedToScope: true }));

    // Initialize product scopes for applied products so Config step populates
    const appliedProducts: Record<string, boolean> = {};
    analysis.matches.forEach(m => {
      if ((m.userOverride || m.matchType) === 'standard' && m.productId) appliedProducts[m.productId] = true;
    });
    analysis.clientInsights.inferredProducts.forEach(pid => { appliedProducts[pid] = true; });
    Object.keys(appliedProducts).forEach(pid => initProductScope(pid));

    showNotification('Scoping notes applied — products and insights merged into scope', 'success');
  }, [scopingNotes.analysis, showNotification, initProductScope]);

  const updateNoteMatch = useCallback((matchId: string, override: 'standard' | 'custom') => {
    setScopingNotes(prev => {
      if (!prev.analysis) return prev;
      const updatedMatches = prev.analysis.matches.map(m =>
        m.id === matchId ? { ...m, userOverride: override } : m
      );
      return {
        ...prev,
        analysis: { ...prev.analysis, matches: updatedMatches },
        appliedToScope: false
      };
    });
  }, []);

  const clearScopingNotes = useCallback(() => {
    setScopingNotes(initialScopingNotes);
  }, []);

  const resetSOWImport = useCallback(() => {
    setScopingState(initialScopingState);
    setSOWImport(initialSOWImport);
    setPlanningData(initialPlanningData);
    setCustomSOEs(initialCustomSOEs);
    setExecuteState(initialExecuteState);
    setScopingSubView('scope-client');
    setActiveSubView('sow-import');
    setActiveView('scope');
    setLastSaved(null);
    showNotification('Project cleared. Ready for new implementation.', 'info');
  }, [showNotification]);
  
  // Generate Custom SOE (direct from SOW, no AI)
  const generateCustomSOE = useCallback(async (customWorkItem: { name: string; description?: string; effortDays?: number }) => {
    setCustomSOEs(prev => ({ ...prev, generating: customWorkItem.name, error: null }));

    try {
      const soeId = `CUSTOM-${Date.now()}`;
      const directSOE: CustomSOE = {
        soeId,
        title: customWorkItem.name,
        description: customWorkItem.description || 'No description provided in SOW',
        phase: 'configuration', // FIX v10.4.5: Use lowercase phase ID for JiraService compatibility
        productId: 'custom',
        estimatedHours: (customWorkItem.effortDays || 1) * 8,
        executionSteps: parseDescriptionToSteps(customWorkItem.description || '', customWorkItem.effortDays || 1),
        status: 'approved',  // FIX v10.5.0: Auto-approve SOW-direct custom SOEs
        sourceCustomWork: customWorkItem.name,
        isDirectFromSOW: true,
        confidence: { level: 'sow-direct', score: 100, factors: { fromSOW: true } }
      };

      logger.debug('[generateCustomSOE] Created custom SOE:', directSOE.soeId, directSOE.title, 'with', directSOE.executionSteps.length, 'steps');

      setCustomSOEs(prev => ({
        ...prev,
        generating: null,
        items: {
          ...prev.items,
          [customWorkItem.name]: directSOE
        }
      }));

      setPlanningData(prev => ({
        ...prev,
        selectedSOEs: { ...prev.selectedSOEs, [soeId]: true }
      }));

      showNotification(`Custom work "${customWorkItem.name}" added to plan`, 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      setCustomSOEs(prev => ({ ...prev, generating: null, error: message }));
      showNotification(`Failed to add custom work: ${message}`, 'error');
    }
  }, [showNotification]);
  
  // Approve Custom SOE
  const approveCustomSOE = useCallback((soeId: string) => {
    setCustomSOEs(prev => {
      const itemKey = Object.keys(prev.items).find(k => prev.items[k].soeId === soeId);
      if (!itemKey) return prev;
      return {
        ...prev,
        items: {
          ...prev.items,
          [itemKey]: { ...prev.items[itemKey], status: 'approved' }
        }
      };
    });
    showNotification('Custom SOE approved and added to plan', 'success');
  }, [showNotification]);
  
  // Update Custom SOE (for editing)
  const updateCustomSOE = useCallback((soeId: string, updates: Partial<CustomSOE>) => {
    setCustomSOEs(prev => {
      const itemKey = Object.keys(prev.items).find(k => prev.items[k].soeId === soeId);
      if (!itemKey) {
        logger.warn('[updateCustomSOE] SOE not found:', soeId);
        return prev;
      }
      logger.debug('[updateCustomSOE] Updating SOE:', soeId, updates);
      return {
        ...prev,
        items: {
          ...prev.items,
          [itemKey]: { ...prev.items[itemKey], ...updates }
        }
      };
    });
    showNotification('Custom SOE updated', 'success');
  }, [showNotification]);

  // Immediate save helper (no notification, for use before risky operations)
  // FIX v10.5.0: Prevent data loss during AI operations
  const saveProjectImmediate = useCallback(() => {
    if (!currentProjectId) return;

    const timestamp = new Date().toISOString();
    const updatedProjects = allProjects.map(p =>
      p.id === currentProjectId
        ? { ...p, updatedAt: timestamp, entryPath, scopingState, sowImport, planningData, customSOEs, executeState, sowDocument }
        : p
    );
    saveAllProjects(updatedProjects);
    logger.debug('[AutoSave] Immediate save before AI operation');
  }, [currentProjectId, scopingState, scopingNotes, sowImport, planningData, customSOEs, executeState, sowDocument, allProjects]);

  // Generate ULTIMATE Custom SOE (AI-Powered Multi-Agent Pipeline)
  const generateUltimateSOE = useCallback(async (
    customWorkItem: any,
    onProgress: (progress: GenerationProgress) => void
  ): Promise<CustomSOE> => {
    // FIX v10.5.0: Force save before AI operation to prevent data loss
    saveProjectImmediate();

    // Check for appropriate API key based on model's provider
    const model = AgentService.getModelById(activeModelId);
    const hasKey = model?.provider === 'claude' ? apiKey : openaiApiKey;
    if (!hasKey) {
      throw new Error(`Please set your ${model?.provider === 'claude' ? 'Claude' : 'OpenAI'} API key in Settings first`);
    }

    // Set API keys in agent service (they should already be set, but ensure)
    if (apiKey) AgentService.setClaudeApiKey(apiKey);
    if (openaiApiKey) AgentService.setOpenAIApiKey(openaiApiKey);
    AgentService.setActiveModel(activeModelId);

    try {
      const soe = await AgentService.generateUltimateSOE(customWorkItem, sowImport, onProgress);

      // Save for persistence
      try {
        await saveCustomSOE(soe);
        logger.debug('[LocalDB] Custom SOE saved:', soe.soeId);
      } catch (saveError) {
        logger.warn('[LocalDB] Failed to save custom SOE (continuing):', saveError);
      }
      
      // Add to customSOEs
      setCustomSOEs(prev => ({
        ...prev,
        items: {
          ...prev.items,
          [customWorkItem.name]: soe
        }
      }));
      
      // Pre-select the SOE
      setPlanningData(prev => ({
        ...prev,
        selectedSOEs: { ...prev.selectedSOEs, [soe.soeId]: true }
      }));
      
      showNotification(`ULTIMATE SOE generated: "${soe.title}" with ${soe.executionSteps.length} steps`, 'success');
      return soe;
    } catch (error: any) {
      showNotification(`Generation failed: ${error.message}`, 'error');
      throw error;
    }
  }, [apiKey, openaiApiKey, activeModelId, sowImport, showNotification, saveProjectImmediate]);

  // Generate ULTIMATE SOEs in batch
  const generateUltimateSOEBatch = useCallback(async (
    customWorkItems: any[],
    onProgress: (progress: GenerationProgress) => void
  ): Promise<{ successful: CustomSOE[]; failed: { item: any; error: string }[] }> => {
    // FIX v10.5.0: Force save before AI operation to prevent data loss
    saveProjectImmediate();

    // Check for appropriate API key based on model's provider
    const model = AgentService.getModelById(activeModelId);
    const hasKey = model?.provider === 'claude' ? apiKey : openaiApiKey;
    if (!hasKey) {
      throw new Error(`Please set your ${model?.provider === 'claude' ? 'Claude' : 'OpenAI'} API key in Settings first`);
    }

    // Set API keys in agent service
    if (apiKey) AgentService.setClaudeApiKey(apiKey);
    if (openaiApiKey) AgentService.setOpenAIApiKey(openaiApiKey);
    AgentService.setActiveModel(activeModelId);

    try {
      const results = await AgentService.generateUltimateSOEBatch(customWorkItems, sowImport, onProgress);

      // Add all successful SOEs to customSOEs and save
      if (results.successful.length > 0) {
        // Save each SOE
        for (const soe of results.successful) {
          try {
            await saveCustomSOE(soe);
            logger.debug('[LocalDB] Custom SOE saved:', soe.soeId);
          } catch (saveError) {
            logger.warn('[LocalDB] Failed to save custom SOE (continuing):', saveError);
          }
        }
        
        setCustomSOEs(prev => {
          const newItems = { ...prev.items };
          results.successful.forEach(soe => {
            const key = soe.sourceCustomWork || soe.title;
            newItems[key] = soe;
          });
          return { ...prev, items: newItems };
        });
        
        // Pre-select all generated SOEs
        setPlanningData(prev => {
          const newSelectedSOEs = { ...prev.selectedSOEs };
          results.successful.forEach(soe => {
            newSelectedSOEs[soe.soeId] = true;
          });
          return { ...prev, selectedSOEs: newSelectedSOEs };
        });
        
        showNotification(
          `Batch complete: ${results.successful.length} ULTIMATE SOEs generated${results.failed.length > 0 ? `, ${results.failed.length} failed` : ''}`,
          results.failed.length > 0 ? 'warning' : 'success'
        );
      }
      
      return results;
    } catch (error: any) {
      showNotification(`Batch generation failed: ${error.message}`, 'error');
      throw error;
    }
  }, [apiKey, openaiApiKey, activeModelId, sowImport, showNotification, saveProjectImmediate]);

  // Save current project to the projects list
  const saveProject = useCallback(() => {
    if (saveInProgressRef.current) return; // Prevent collision with auto-save

    if (!currentProjectId) {
      // Create a new project if none exists
      const newId = generateProjectId();
      const timestamp = new Date().toISOString();
      const newProject: Project = {
        id: newId,
        name: planningData.name || scopingState.client.name || 'Untitled Project',
        clientName: sowImport.client?.name || scopingState.client.name || planningData.name || '',
        createdAt: timestamp,
        updatedAt: timestamp,
        entryPath,
        scopingState,
        scopingNotes,
        sowImport,
        planningData,
        customSOEs,
        executeState,
        sowDocument: sowDocument || null
      };
      const updatedProjects = [...allProjects, newProject];
      setAllProjects(updatedProjects);
      saveAllProjects(updatedProjects);
      setCurrentProjectIdState(newId);
      setCurrentProjectId(newId);
      setLastSaved(timestamp);
      setProjectSaved(true);
      showNotification('Project created and saved', 'success');
    } else {
      // Update existing project
      const timestamp = new Date().toISOString();
      const updatedProjects = allProjects.map(p =>
        p.id === currentProjectId
          ? {
              ...p,
              name: planningData.name || scopingState.client.name || p.name || 'Untitled Project',
              clientName: sowImport.client?.name || scopingState.client.name || planningData.name || p.clientName,
              updatedAt: timestamp,
              entryPath,
              scopingState,
              scopingNotes,
              sowImport,
              planningData,
              customSOEs,
              executeState
            }
          : p
      );
      setAllProjects(updatedProjects);
      saveAllProjects(updatedProjects);
      setLastSaved(timestamp);
      setProjectSaved(true);
      showNotification('Project saved successfully', 'success');
    }
    setTimeout(() => setProjectSaved(false), 2000);
  }, [currentProjectId, sowImport, planningData, customSOEs, executeState, sowDocument, allProjects, showNotification]);

  // Create a new project (saves current first if it has data)
  const createNewProject = useCallback(() => {
    // Check if current state has meaningful data worth saving
    const hasData = sowImport.isImported || planningData.name || scopingState.isStarted ||
      Object.keys(planningData.selectedProducts).length > 0;

    const timestamp = new Date().toISOString();
    let projectsToSave = [...allProjects];

    if (hasData) {
      if (currentProjectId) {
        // Update existing project before creating new
        projectsToSave = projectsToSave.map(p =>
          p.id === currentProjectId
            ? { ...p, updatedAt: timestamp, entryPath, scopingState, scopingNotes, sowImport, planningData, customSOEs, executeState, sowDocument, prmState }
            : p
        );
      } else {
        // Save current unsaved work as a new project first
        const unsavedId = generateProjectId();
        const unsavedProject: Project = {
          id: unsavedId,
          name: planningData.name || scopingState.client.name || 'Untitled Project',
          clientName: sowImport.client?.name || scopingState.client.name || planningData.name || '',
          createdAt: timestamp,
          updatedAt: timestamp,
          entryPath,
          scopingState,
          scopingNotes,
          sowImport,
          planningData,
          customSOEs,
          executeState,
          sowDocument: sowDocument || null,
          prmState
        };
        projectsToSave = [...projectsToSave, unsavedProject];
        showNotification('Previous work saved as project', 'info');
      }
    }

    // Create new blank project
    const newId = generateProjectId();
    const newProject: Project = {
      id: newId,
      name: '',
      clientName: '',
      createdAt: timestamp,
      updatedAt: timestamp,
      entryPath: null,
      scopingState: initialScopingState,
      scopingNotes: initialScopingNotes,
      sowImport: initialSOWImport,
      planningData: initialPlanningData,
      customSOEs: initialCustomSOEs,
      executeState: initialExecuteState,
      sowDocument: null,
      prmState: initialPRMState
    };

    projectsToSave = [...projectsToSave, newProject];

    setAllProjects(projectsToSave);
    try {
      saveAllProjects(projectsToSave);
    } catch (err) {
      logger.error('[createNewProject] Failed to save projects:', err);
      showNotification('Warning: Project may not have saved to storage', 'warning');
    }
    setCurrentProjectIdState(newId);
    setCurrentProjectId(newId);

    // Cancel any pending auto-save from the previous project
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    pendingSaveRef.current = false;

    // Reset local state to blank project — navigate to home screen
    setEntryPathState(null);
    setActiveView('home');
    setScopingState(initialScopingState);
    setScopingNotes(initialScopingNotes);
    setSOWImport(initialSOWImport);
    setPlanningData(initialPlanningData);
    setCustomSOEs(initialCustomSOEs);
    setExecuteState(initialExecuteState);
    setSowDocument(null);
    setPRMState(initialPRMState);
    setLastSaved(null);
    setSaveStatus('idle');

    showNotification('New project created', 'success');
  }, [currentProjectId, sowImport, planningData, customSOEs, executeState, sowDocument, scopingNotes, allProjects, showNotification, entryPath, scopingState, prmState]);

  // Switch to a different project
  const switchProject = useCallback((projectId: string) => {
    const project = allProjects.find(p => p.id === projectId);
    if (!project) {
      showNotification('Project not found', 'error');
      return;
    }

    // Save current project first if it has data
    if (currentProjectId) {
      const timestamp = new Date().toISOString();
      const updatedProjects = allProjects.map(p =>
        p.id === currentProjectId
          ? { ...p, updatedAt: timestamp, entryPath, scopingState, scopingNotes, sowImport, planningData, customSOEs, executeState, sowDocument, prmState }
          : p
      );
      setAllProjects(updatedProjects);
      try {
        saveAllProjects(updatedProjects);
      } catch (err) {
        logger.error('[switchProject] Failed to save current project before switch:', err);
        showNotification('Warning: Current project may not have saved', 'warning');
      }
    }

    // Cancel any pending auto-save to avoid overwriting with stale data
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    pendingSaveRef.current = false;

    // Load the selected project
    // Preserve null for projects that haven't selected an entry path yet
    const loadedEntryPath = project.entryPath !== undefined ? project.entryPath : 'scope-first';
    setCurrentProjectIdState(projectId);
    setCurrentProjectId(projectId);
    setEntryPathState(loadedEntryPath);
    setScopingState(project.scopingState || initialScopingState);
    setScopingNotes(project.scopingNotes || initialScopingNotes);
    setSOWImport(project.sowImport || initialSOWImport);
    setPlanningData(project.planningData || initialPlanningData);
    setCustomSOEs(project.customSOEs || initialCustomSOEs);
    setExecuteState(project.executeState || initialExecuteState);
    setSowDocument(project.sowDocument || null);
    setPRMState(project.prmState || initialPRMState);
    setLastSaved(project.updatedAt);
    setSaveStatus('idle');
    if (loadedEntryPath === 'scope-first') {
      setActiveView('scope');
    } else if (loadedEntryPath === 'sow-first') {
      setActiveView('plan');
    } else {
      setActiveView('home');
    }

    showNotification(`Switched to "${project.name || project.clientName || 'Untitled'}"`, 'info');
  }, [currentProjectId, sowImport, planningData, customSOEs, executeState, sowDocument, scopingNotes, allProjects, showNotification, entryPath, scopingState, prmState]);

  // Delete a project
  const deleteProject = useCallback((projectId: string) => {
    const project = allProjects.find(p => p.id === projectId);
    if (!project) return;

    const updatedProjects = allProjects.filter(p => p.id !== projectId);
    setAllProjects(updatedProjects);
    saveAllProjects(updatedProjects);

    // Cancel any pending auto-save for the deleted project
    if (projectId === currentProjectId && saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
      pendingSaveRef.current = false;
    }

    // If we deleted the current project, switch to another or create new
    if (projectId === currentProjectId) {
      if (updatedProjects.length > 0) {
        const nextProject = updatedProjects[0];
        setCurrentProjectIdState(nextProject.id);
        setCurrentProjectId(nextProject.id);
        setEntryPathState(nextProject.entryPath !== undefined ? nextProject.entryPath : 'scope-first');
        setScopingState(nextProject.scopingState || initialScopingState);
        setScopingNotes(nextProject.scopingNotes || initialScopingNotes);
        setSOWImport(nextProject.sowImport || initialSOWImport);
        setPlanningData(nextProject.planningData || initialPlanningData);
        setCustomSOEs(nextProject.customSOEs || initialCustomSOEs);
        setExecuteState(nextProject.executeState || initialExecuteState);
        setSowDocument(nextProject.sowDocument || null);
        setPRMState(nextProject.prmState || initialPRMState);
        setLastSaved(nextProject.updatedAt);
      } else {
        // No projects left, create a blank state
        setCurrentProjectIdState(null);
        setCurrentProjectId(null);
        setEntryPathState(null);
        setScopingState(initialScopingState);
        setScopingNotes(initialScopingNotes);
        setSOWImport(initialSOWImport);
        setPlanningData(initialPlanningData);
        setCustomSOEs(initialCustomSOEs);
        setExecuteState(initialExecuteState);
        setSowDocument(null);
        setPRMState(initialPRMState);
        setLastSaved(null);
      }
      setSaveStatus('idle');
    }

    showNotification(`Project "${project.name || 'Untitled'}" deleted`, 'info');
  }, [currentProjectId, allProjects, showNotification]);
  
  // ─── Crash-safe Auto-save ──────────────────────────────────
  // Uses debounced saves (2s) PLUS:
  // - beforeunload flush: saves immediately when tab closes
  // - saveProjectNow: synchronous save function shared by debounce and flush
  const saveInProgressRef = React.useRef(false);
  const saveTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = React.useRef(false);
  const saveStatusTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ref to break circular dependency: auto-save effect → setAllProjects → re-trigger effect
  const allProjectsRef = React.useRef(allProjects);
  allProjectsRef.current = allProjects;

  // Memoize the "build updated project" logic so both debounce and flush use the same code
  // Uses allProjectsRef instead of allProjects state to avoid circular re-triggers
  const buildProjectSnapshot = useCallback(() => {
    const currentProjects = allProjectsRef.current;
    if (!currentProjectId || !currentProjects.some(p => p.id === currentProjectId)) return null;
    const timestamp = new Date().toISOString();
    const updatedProjects = currentProjects.map(p =>
      p.id === currentProjectId
        ? {
            ...p,
            name: planningData.name || scopingState.client.name || p.name,
            clientName: sowImport.client?.name || scopingState.client.name || planningData.name || p.clientName,
            updatedAt: timestamp,
            entryPath,
            scopingState,
            scopingNotes,
            sowImport,
            planningData,
            customSOEs,
            executeState,
            sowDocument,
            prmState
          }
        : p
    );
    return { updatedProjects, timestamp };
  }, [currentProjectId, planningData, scopingState, scopingNotes, sowImport, entryPath, customSOEs, executeState, sowDocument, prmState]);

  // Synchronous save — used by both debounce timer and beforeunload
  const saveProjectNow = useCallback(() => {
    if (saveInProgressRef.current) return;
    const snapshot = buildProjectSnapshot();
    if (!snapshot) return;

    saveInProgressRef.current = true;
    try {
      setAllProjects(snapshot.updatedProjects);
      saveAllProjects(snapshot.updatedProjects);
      setLastSaved(snapshot.timestamp);
      pendingSaveRef.current = false;
      setSaveStatus('saved');

      // Reset to idle after 2 seconds (with cleanup)
      if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = setTimeout(() => {
        setSaveStatus('idle');
        saveStatusTimerRef.current = null;
      }, 2000);

      const currentProject = snapshot.updatedProjects.find(p => p.id === currentProjectId);
      if (currentProject) {
        saveProjectToFirebase(currentProject).catch(err => {
          logger.warn('[LocalDB] Failed to sync project:', err);
        });
      }
    } catch (err) {
      setSaveStatus('error');
      logger.error('[Save] Failed to save project:', err);
      // Reset error status after 3 seconds (with cleanup)
      if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = setTimeout(() => {
        setSaveStatus('idle');
        saveStatusTimerRef.current = null;
      }, 3000);
    } finally {
      saveInProgressRef.current = false;
    }
  }, [buildProjectSnapshot, currentProjectId]);

  // Debounced auto-save
  useEffect(() => {
    const hasData = sowImport.isImported || planningData.name ||
      Object.keys(planningData.selectedProducts).length > 0 ||
      Object.keys(planningData.selectedSOEs).length > 0 ||
      Object.keys(executeState.soeProgress).length > 0 ||
      scopingState.isStarted ||
      prmState.currentStep !== 'upload';

    if (!hasData || !currentProjectId) return;

    pendingSaveRef.current = true;
    setSaveStatus('saving');

    // Clear any pending save
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(() => {
      saveProjectNow();
      // Safety: if saveProjectNow returned early (no project yet), reset status
      // The save sets 'saved' on success, so if still 'saving' after 500ms it didn't complete
      setTimeout(() => {
        setSaveStatus(prev => prev === 'saving' ? 'idle' : prev);
      }, 500);
    }, 2000);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  // Note: allProjects intentionally excluded to prevent circular dependency
  // (saveProjectNow → setAllProjects → re-trigger). saveProjectNow reads via allProjectsRef.
  }, [sowImport, planningData, customSOEs, executeState, sowDocument, scopingState, scopingNotes, prmState, entryPath, currentProjectId, saveProjectNow]);

  // ─── beforeunload: flush any pending saves when tab closes/crashes ───
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (pendingSaveRef.current) {
        saveProjectNow();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [saveProjectNow]);

  const value: AppContextType = {
    products,
    soeLibrary,
    functionalSpecs,
    refreshFunctionalSpecs,
    scopeDocs,
    getScopeDocForProduct,
    dbStats,
    loading,
    entryPath,
    setEntryPath,
    activeView,
    setActiveView,
    activeSubView,
    setActiveSubView,
    executeSubView,
    setExecuteSubView,
    scopingSubView,
    setScopingSubView,
    // Scoping
    scopingState,
    setScopingState,
    updateScopingClient,
    toggleScopingProduct,
    updateProductScopeConfig,
    updateIntegrations,
    updateGlobalAssumptions,
    addScopingRisk,
    removeScopingRisk,
    initProductScope,
    sendScopeToPlan,
    completeScopingPhase,
    // Scoping Notes
    scopingNotes,
    setScopingNotes,
    handleAnalyzeScopingNotes,
    applyScopingNotesToScope,
    updateNoteMatch,
    clearScopingNotes,
    // PRM Pipeline State
    prmState,
    setPRMState,
    sowImport,
    setSOWImport,
    handleSOWParse,
    saveToSOWLibrary,
    resetSOWImport,
    planningData,
    setPlanningData,
    customSOEs,
    generateCustomSOE,
    approveCustomSOE,
    updateCustomSOE,
    generateUltimateSOE,
    generateUltimateSOEBatch,
    handleEnrichCustomWork,
    enriching,
    saveProject,
    projectSaved,
    lastSaved,
    saveStatus,
    // Multi-project management
    projects,
    currentProjectId,
    createNewProject,
    switchProject,
    deleteProject,
    apiKey,
    setApiKey,
    openaiApiKey,
    setOpenAIApiKey,
    allvueProxyKey,
    setAllvueProxyKey,
    useProxy,
    setUseProxy,
    activeModelId,
    setActiveModel,
    availableModels: AgentService.AI_MODELS,
    notifications,
    showNotification,
    dismissNotification,
    // Execute State
    executeState,
    setExecuteState,
    updateSOEProgress,
    updateStepComment,
    updateSOENote,
    setDetailLevel,
    setViewMode,
    setExecuteFilters,
    setExpandedSOE,
    resetExecuteState,
    // Theme
    theme,
    toggleTheme,
    // AI Cost Optimization
    aiStatus,
    aiService: ai,
    // SOW Builder
    sowDocument,
    initSOWDocument,
    updateSOWDocument,
    addSOWCustomItem,
    removeSOWCustomItem,
    validateSOWSchema,
    transitionSOWStatus,
    exportSOWWord,
    exportSOWPDF: exportSOWPDFHandler,
    exportSOWTruePDF: exportSOWTruePDFHandler,
    exportSOWExecutiveDeck: exportSOWExecutiveDeckHandler,
    // SOW Approval Workflow
    createApprovalRequest,
    submitApprovalDecision,
    recallApprovalRequest,
    addApprovalComment,
    getApproverUsers,
    // Auth
    currentUser,
    login,
    logout,
    isAdmin,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within AppProvider');
  }
  return context;
}

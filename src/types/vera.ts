// ═══════════════════════════════════════════════════════════════
// Vera AI Agent Type Definitions
// ═══════════════════════════════════════════════════════════════

// ─── Chat Message Types ────────────────────────────────────────

export interface VeraChatMessage {
  id: string;
  role: 'user' | 'vera';
  content: string;
  timestamp: number;
  sources?: VeraSource[];
  metrics?: VeraResponseMetrics;
  quickActions?: string[];  // suggested follow-up queries
}

export interface VeraSource {
  type: 'product' | 'soe' | 'integration' | 'scope' | 'bundle' | 'reference';
  id: string;
  label: string;
}

export interface VeraResponseMetrics {
  modelUsed: string;
  confidence: number;
  latency: number;
  tokensUsed: number;
}

// ─── Chat State ────────────────────────────────────────────────

export interface VeraState {
  messages: VeraChatMessage[];
  isLoading: boolean;
  isWidgetOpen: boolean;
  activeTab: 'chat' | 'insights';
  sessionId: string;
}

// ─── Platform Metrics ──────────────────────────────────────────

export interface VeraMetrics {
  totalProducts: number;
  totalSOEs: number;
  totalIntegrations: number;
  averageSOEHours: number;
  scopedProducts: number;
  billableProducts: number;
  nonBillableProducts: number;
}

// ─── Quick Actions ────────────────────────────────────────────

export interface VeraQuickAction {
  id: string;
  label: string;
  query: string;
  icon: string;  // lucide icon name
  category: 'scope' | 'effort' | 'integration' | 'comparison';
}

// ─── Platform Context (aggregated data for AI) ─────────────────

export interface VeraPlatformContext {
  products: VeraProductSummary[];
  integrations: VeraIntegrationSummary[];
  bundles: VeraBundleSummary[];
  currentProject: VeraProjectSummary | null;
  platformStats: VeraMetrics;
}

export interface VeraProductSummary {
  productId: string;
  name: string;
  description: string;
  scopingDays?: string;
  scopingCost?: string;
  soeHoursRange?: string;
  nonBillable?: boolean;
  capabilities?: string[];
}

export interface VeraIntegrationSummary {
  productId: string;
  name: string;
  soeHours?: string;
  nonBillable: boolean;
  components?: { component: string; hours: number }[];
}

export interface VeraBundleSummary {
  name: string;
  products: string[];
  totalScopingDays: string;
  totalSOEHours: string;
}

export interface VeraProjectSummary {
  clientName: string;
  selectedProducts: string[];
  selectedIntegrations: string[];
  totalSOEs: number;
  completionPercentage: number;
}

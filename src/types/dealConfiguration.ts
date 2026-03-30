// ---------------------------------------------------------------------------
// Deal Configuration Types — Phase 2 (DealConfigAgent)
// Covers PD-DEAL-001 through PD-DEAL-005
// ---------------------------------------------------------------------------

import type { ConfigAction, EnvironmentConfigState, ConfigDependency } from './configurationAutomation';

/** Questionnaire responses that drive deal configuration plan generation. */
export interface DealConfigQuestionnaire {
  // --- PD-DEAL-001: Pipeline Stages ---
  /** Pipeline stages to configure (e.g., Origination, Due Diligence, Structuring, Closed) */
  pipelineStages: string[];
  /** Enforce workflow-based transitions between stages */
  enforceStageTransitions: boolean;
  /** Enable role-based permissions per pipeline stage */
  enableStagePermissions: boolean;

  // --- PD-DEAL-002: Deal Workflows ---
  /** Standard deal workflow tabs to enable */
  workflowTabs: string[];
  /** Custom UDF fields to create on deal records */
  customUDFFields: string[];
  /** Enable deal scoring/rating fields */
  enableDealScoring: boolean;

  // --- PD-DEAL-003: Approval Processes ---
  /** Number of approval tiers (1–5) */
  approvalTiers: number;
  /** Approval routing method */
  approvalRouting: 'sequential' | 'parallel';
  /** Require executive/IC approval for deals above threshold */
  requireExecutiveApproval: boolean;
  /** Auto-escalation timeout in days (0 = disabled) */
  escalationTimeoutDays: number;

  // --- PD-DEAL-004: Document Management ---
  /** Standard document categories */
  documentCategories: string[];
  /** Require document upload before stage transition */
  requireDocumentGating: boolean;
  /** Document retention period in years (0 = indefinite) */
  retentionYears: number;

  // --- PD-DEAL-005: Notifications ---
  /** Notification event types to configure */
  notificationEvents: string[];
  /** Delivery channels */
  notificationChannels: ('email' | 'in-app')[];
  /** Enable real-time alerts for blocked/overdue items */
  enableRealtimeAlerts: boolean;
}

/** Persisted state for the Deal Configuration Agent */
export interface DealConfigAgentState {
  agentType: 'deal';
  questionnaire: DealConfigQuestionnaire;
  actions: ConfigAction[];
  environments: EnvironmentConfigState[];
  dependencies: ConfigDependency[];
  initialized: boolean;
  generatedAt: string;
}

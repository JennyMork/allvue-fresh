import type { ProjectSetupState } from './projectSetup';
import type { ConfigurationAutomationState } from './configurationAutomation';
import type { PDEConfigurationState } from './pdeConfiguration';
import type { DealConfigAgentState } from './dealConfiguration';
import type { PortfolioConfigAgentState } from './portfolioConfiguration';
import type { LoanConfigAgentState } from './loanConfiguration';
import type { IAConfigAgentState } from './iaConfiguration';
import type { SOWDocument } from './sowBuilder';

// Phase 2: Core Configuration Agent Types — re-export
export type { DealConfigQuestionnaire, DealConfigAgentState } from './dealConfiguration';
export type { PortfolioConfigQuestionnaire, PortfolioConfigAgentState } from './portfolioConfiguration';
export type { LoanConfigQuestionnaire, LoanConfigAgentState } from './loanConfiguration';
export type { IAConfigQuestionnaire, IAEnvironmentQuestionnaire, IAConfigAgentState } from './iaConfiguration';

// PDE Configuration Questionnaire Types — re-export
export type { PDEConfigurationState, PDEConfigSchema, PDEQuestionnaireAnswers, PDEQuestionnaireProgress } from './pdeConfiguration';

// SOW Builder Types — re-export
export type {
  SOWDocument, SOWFeeConfig, SOWFeeLineItem, SOWScopeItem,
  SOWIntegrationItem, SOWRiskAssumption, SOWEntity, SOWDataFlow,
  SOWCustomScopeItem, SOWBuilderSection, SOWSectionEditorProps,
  FeeStructure, EstimationComplexity, DeliveryModel, SOWStatus,
  SOWSectionType, EntityType,
  SOWVersionEntry, SOWTimelinePhase, SOWTimeline,
  SOWValidationError, SOWValidationResult,
  ApprovalDecision, ApprovalComment, ApproverSlot, SOWApprovalRequest,
} from './sowBuilder';

// Prospect Requirements Matcher Types — re-export
export type {
  PRMPriority, PRMConfidence, PRMAvailability, PRMScopeType, PRMComplexity,
  PRMChangeOrderRisk, PRMSourceType, PRMReviewStatus, PRMPipelineStep, PRMFirmType, PRMLevel1,
  PRMRequirementPhase, PRMNFRCategory,
  PRMDocumentMetadata, PRMProspectContext, PRMRequirement, PRMRequirementsSummary,
  PRMStructuredRequirements, PRMMatchMetadata, PRMProductMatch, PRMProductMatchMatrix,
  PRMBundleProduct, PRMBundleIntegration, PRMRecommendedBundle,
  PRMCustomRequirement, PRMManagedServiceRequirement, PRMCustomRegister,
  PRMCoverageRow, PRMCoverageSummary, PRMProgressStage, PRMProgress, PRMPipelineState,
} from './prospectMatcher';

/** Unified state for all Phase 2 core configuration agents */
export interface CoreConfigurationState {
  agents: {
    deal?: DealConfigAgentState;
    portfolio?: PortfolioConfigAgentState;
    loan?: LoanConfigAgentState;
    ia?: IAConfigAgentState;
  };
  initialized: boolean;
  generatedAt: string;
}

// ─── Scope Document Types ─────────────────────────────

export interface ScopeSummaryRow {
  id: string;              // Component ID (e.g. "PD-01")
  component: string;       // Component name
  category: string;        // Category or phase
  predictability: string;  // Hours/predictability info
}

export interface ScopeComponent {
  id: string;        // Component ID from summary table if available
  name: string;      // Section heading
  items: string[];   // Bullet points under that heading
}

export interface ScopeExclusion {
  category: string;      // Heading text
  description: string;   // Full text under heading
  estimate?: string;     // Hour estimate if present (e.g. "~20-30 hours")
}

export interface ScopeRelationship {
  product: string;       // Related product name
  relationship: string;  // Nature of relationship
}

export interface ScopeDoc {
  id: string;                    // "scope-{productId}"
  productId: string;
  title: string;
  confluencePageId: string;
  lastUpdated: string;
  timeline: string;
  typicalClient: string;

  productScope: {
    criticalContext: string;
    summaryTable: ScopeSummaryRow[];
    components: ScopeComponent[];
    notIncluded: ScopeExclusion[];
  };

  projectScope: {
    standardDeliverables: string[];
    decisionTree: string;
    relationships: ScopeRelationship[];
  };
}

// Product Family Types — matches Confluence Standard Projects page structure
export type ProductFamily =
  | 'credit-fo'        // Credit Segment — Everest Front Office
  | 'credit-acct'      // Credit Segment — Investment Accounting & Compliance
  | 'integrations'     // Credit Segment — Productized Integrations
  | 'equity'           // Equity Segment — Core Products
  | 'firmview'         // Equity Segment — FirmView Platform
  | 'fund-finance'     // Fund Finance
  | 'data-analytics'          // AI, Data & Analytics
  | 'professional-services';  // Professional Services / Project Management

// ─── Product Library Types ──────────────────────────

/** L1/L2 capability mapping — feeds PRM pipeline and scoping notes matching */
export interface ProductCapability {
  level1: string;
  level2: string;
  coverage: 'PROD' | 'PARTIAL' | 'NOT_AVAIL';
  notes: string;
}

/** Integration metadata — links product to productized integrations */
export interface ProductIntegration {
  integrationId: string;
  integrationName: string;
  direction: 'inbound' | 'outbound' | 'two-way';
  scopingDays?: string;
  notes?: string;
}

/** Structured feature list for library detail view */
export interface FunctionalHighlight {
  category: string;
  highlights: string[];
}

// Product Types
export interface Product {
  id: string;
  productId: string;
  name: string;
  icon: string;
  description: string;
  family: ProductFamily;
  platform?: string;
  complexity?: 'Low' | 'Medium' | 'High';
  priority?: 'P1' | 'P2' | 'P3';
  estimatedHours?: string;
  status?: 'completed' | 'in-progress' | 'not-started';
  scopeStatus?: 'Complete' | 'Needs FD' | 'Not Started';
  scopeUrl?: string;
  // ── Product Library fields ──
  displayDescription?: string;
  detailedDescription?: string;
  capabilities?: ProductCapability[];
  functionalHighlights?: FunctionalHighlight[];
  integrations?: ProductIntegration[];
  scopeDocId?: string;
  functionalSpecId?: string;
  scopingDaysRange?: string;
  scopingCostRange?: string;
  // ── SOE Implementation Hours (separate from scoping catalog days/cost) ──
  soeHoursRange?: string;                          // Total SOE hours, e.g. "45" or "100-150"
  soeHoursBreakdown?: { component: string; hours: number }[];  // Hours by sub-component
  nonBillable?: boolean;                            // True if non-billable in scoping catalog
  lastLibraryUpdate?: string;
  typicalClient?: string;
  notIncluded?: string[];
  /** IDs of scoping questions linked to this standard product */
  scopingQuestionIds?: string[];
}

// SOE Types

// Field table entry for detailed configuration steps
export interface FieldTableEntry {
  field: string;    // Field name in the UI
  value: string;    // Value to enter
  notes: string;    // Why this value / where it comes from
}

// Troubleshooting entry for common issues
export interface TroubleshootingEntry {
  issue: string;     // What goes wrong
  cause: string;     // Root cause
  solution: string;  // How to fix it
}

// Reference link to Confluence/external resources
export interface ReferenceLink {
  url: string;       // Full URL
  title: string;     // Display title
}

// Email/document template
export interface SOETemplate {
  content: string;           // Template body (markdown/text)
  name?: string;             // Template name/label
  subject?: string;          // Email subject if applicable
  type?: string;             // Template type (email, checklist, etc.)
}

// Value driver types for business value tracking
export type ValueDriver = 'TIME' | 'COST' | 'AUTO' | 'VIS' | 'RISK' | 'REV' | 'FOUND';

// Value Framework classification from allvue-soe-playbook
export type ValueDriverClassification = 'FOUND' | 'ACCEL' | 'RISK' | 'QUALITY' | 'SCALE';

export interface ValueFrameworkEntry {
  classification: ValueDriverClassification;
  rationale: string;           // Why this classification applies
  clientBenefit: string;       // Specific benefit to the client
  measurableOutcome?: string;  // How success can be measured
}

// Technical design for Allvue configuration
export interface TechnicalDesignEntry {
  approach: string;            // High-level configuration approach
  components: string[];        // Everest components involved (workflows, data sources, panels, etc.)
  sqlObjects?: string[];       // SQL objects needed (stored procs, views, functions)
  configSteps: string[];       // Key configuration steps summary
  integrationPoints?: string[]; // Integration touchpoints with other systems
  estimatedComplexity: 'low' | 'medium' | 'high';
}

export interface ExecutionStep {
  num: number;
  action: string;
  description: string;
  hours: number;
  responsible: string;
  outputs?: string;
  checkpoint?: string;
  prerequisites?: string;
  instructions?: string;
  commonIssues?: string;
  inputsRequired?: string;
  tools?: string;
  criticalNotes?: string;
  aiLevel?: 'HIGH' | 'MEDIUM' | 'LOW';
  references?: string;
  // ULTIMATE Quality Fields (v2.0)
  navigationPath?: string;              // Exact click-by-click path to reach the screen
  fieldTable?: FieldTableEntry[];       // Array of field configurations
  troubleshooting?: TroubleshootingEntry[];  // Array of common issues with solutions
  expectedResult?: string;              // Specific verifiable outcome
  valueDriver?: ValueDriver;            // Business value category
  // Raw data preservation for structured rendering
  _rawFieldTable?: FieldTableEntry[];
  _rawTroubleshooting?: TroubleshootingEntry[];
  // Fields from soes.json seed data
  inputs?: string[];                    // Required inputs for this step
  tips?: string[];                      // Helpful tips / best practices
}

export interface SOE {
  soeId: string;
  title: string;
  description: string;
  phase: string;
  productId: string;
  estimatedHours: number;
  executionSteps: ExecutionStep[];
  predictabilityTier?: number;
  deliveryModel?: string;
  category?: string;
  vendor?: string;
  valueDrivers?: string[];
  dependencies?: string[];
  successCriteria?: string;
  component?: string;  // Maps to Jira component
  useCase?: string;    // Business use case this SOE addresses
  userStories?: string[];  // User stories in "As a... I want... So that..." format
  // ── Fields from soes.json seed data (previously dropped by normalizeSOE) ──
  acceptanceCriteria?: string[];         // Measurable completion criteria (checkbox-style)
  objective?: string;                    // High-level objective / purpose statement
  deliverables?: string[];               // Expected deliverable artifacts
  referenceLinks?: ReferenceLink[];      // Links to Confluence/external docs
  templates?: SOETemplate[];             // Email templates, checklists, etc.
  canStartWhen?: string;                 // Prerequisite condition to begin
  isStandard?: boolean;                  // Whether this is a standard (vs custom) SOE
  isRequired?: boolean;                  // Whether this SOE is mandatory
  owner?: string;                        // Primary owner role
  standardRationale?: string;            // Why this is a standard SOE
  valueDriver?: string;                  // Singular value driver category (e.g., 'FOUND', 'AUTO')
  valueOutcome?: string;                 // Expected value outcome statement
  inputsRequired?: string[];             // Required inputs at SOE level
  predictabilityNotes?: string;          // Notes on predictability variation
  predictabilityScore?: number;          // Granular predictability score (e.g., 2.5)
  source?: string;                       // Source document/playbook
  confluencePageId?: string;             // Confluence page reference
  configQuestion?: string;               // Configuration question for client
  configDefault?: string;                // Default config value
  criticalNote?: string;                 // Critical implementation note
  // Integration SOE fields
  direction?: string;                    // Inbound/Outbound/Two-way
  protocols?: string[];                  // REST API, SFTP, etc.
  serviceModel?: string;                 // Standard Configuration, etc.
  annualPrice?: string;                  // License cost
  annualLicense?: number;                // License amount
  licenseHourBucket?: string;            // Hour allocation
  certificationRequired?: boolean;       // Requires certification
  minimumVersion?: string;               // Minimum product version
  features?: string[];                   // Feature list
  troubleshooting?: TroubleshootingEntry[];  // SOE-level troubleshooting
}

// Jira Types
export interface JiraCustomer {
  id: string;
  value: string;  // Display name
}

// SOW Import Types
export interface SOWClient {
  name: string;
  effectiveDate?: string;
  expirationDate?: string;
}

export interface SOWBudget {
  fixedFee: number;
  tmEstimate: number;
}

export interface MappedProduct {
  sowName: string;
  platformId: string;
  confidence: number;
  matchType: string;
  selected: boolean;
}

export interface MappedIntegration {
  sowName: string;
  soeId: string;
  confidence: number;
  matchType: string;
  selected: boolean;
  thirdParties?: string[];
}

export interface CustomWorkItem {
  name: string;
  description: string;
  priority: number;
  effortDays: number;
  cost: number;
  thirdParties: string[];
  // Per-item context from SOW
  risks?: string[];           // Risks specific to this item
  assumptions?: string[];     // Assumptions specific to this item
  dependencies?: string[];    // Dependencies on other work or external factors
  acceptanceCriteria?: string[];  // Success criteria if specified
  // Enrichment fields (populated by enrichCustomWorkItems)
  valueFramework?: ValueFrameworkEntry;     // Value driver classification
  userStories?: string[];                   // User stories in "As a... I want... So that..." format
  technicalDesign?: TechnicalDesignEntry;   // Allvue technical configuration design
  // Value-based fields (populated when parsingMode === 'value-based')
  businessOutcome?: string;          // What business result this delivers
  clientValueStatement?: string;     // One-line value prop for the client
  successMetrics?: string[];         // Measurable success indicators
  valueCategory?: 'revenue' | 'efficiency' | 'risk-mitigation' | 'compliance' | 'competitive-advantage' | 'operational';
  stakeholderImpact?: { role: string; impact: string }[];  // Who benefits and how
  investmentJustification?: string;  // ROI narrative
}

export interface DataFlow {
  thirdParty: string;
  direction: 'inbound' | 'outbound' | 'two-way';
  frequency: string;
  format: string;
  purpose: string;
}

// SOW Parsing Mode
export type SOWParsingMode = 'traditional' | 'value-based';

export type SOWImportStage = 'reading' | 'sending' | 'extracting' | 'mapping' | 'complete' | 'error';

export interface SOWImportProgress {
  stage: SOWImportStage;
  percent: number;
  message: string;
}

export interface SOWImportState {
  isImported: boolean;
  parsing: boolean;
  parsingMode: SOWParsingMode;
  parsingProgress: SOWImportProgress | null;
  error: string | null;
  client: SOWClient;
  budget: SOWBudget;
  mappedProducts: MappedProduct[];
  mappedIntegrations: MappedIntegration[];
  customWork: CustomWorkItem[];
  outOfScope: string[];
  assumptions: string[];      // Global project assumptions
  globalRisks?: string[];     // Global project risks
  dataFlows: DataFlow[];
  unmatchedProducts: string[];
  unmatchedIntegrations: string[];
  timeline?: {                // Project timeline if specified
    startDate?: string;
    goLiveDate?: string;
    phases?: { name: string; startDate?: string; endDate?: string }[];
  };
  raw?: any;
}

// SOW Coverage Report for discovery document generation
export interface SOWCoverageReport {
  completeness: number;    // 0-100
  warnings: string[];
  fieldCoverage: {
    clientInfo: boolean;
    products: boolean;
    integrations: boolean;
    assumptions: boolean;
    risks: boolean;
    timeline: boolean;
  };
}

// Discovery document type identifiers
export type DiscoveryDocType = 'scope' | 'stakeholders' | 'integration' | 'assumptions' | 'risk' | 'agenda' | 'client-scope';

// Planning Types
export interface PlanningData {
  name: string;
  industry: string;
  aum: string;
  kickoffDate: string;
  goLiveDate: string;
  selectedProducts: Record<string, boolean>;
  selectedSOEs: Record<string, boolean>;
  selectedSteps: Record<string, boolean>;
  sowReference?: {
    fixedBudget: number;
    tmBudget: number;
    outOfScope: string[];
    customWork: CustomWorkItem[];
  };
}

// Custom SOE Types
export interface CustomSOE extends SOE {
  status: 'draft' | 'edited' | 'approved';
  sourceCustomWork: string;
  isDirectFromSOW: boolean;
  confidence: {
    level: string;
    score: number;
    factors: Record<string, boolean | number | undefined>;
    warnings?: string[];
  };
  // Learning system quality assessment
  qualityAssessment?: {
    tier: 'ULTIMATE' | 'DETAILED' | 'STANDARD' | 'DRAFT';
    score: number;
    missingFields: string[];
    suggestions: string[];
  };
  // Metadata for feedback capture and learning
  generationMetadata?: {
    modelUsed: string;
    skillsUsed: string[];
    generatedAt: string;
    preConfidenceScore?: number;
    postQualityScore?: number;
  };
  // SOW context preserved for reference
  sowContext?: {
    risks: string[];           // Risks from SOW for this item
    assumptions: string[];     // Assumptions from SOW for this item
    dependencies: string[];    // Dependencies from SOW
    acceptanceCriteria: string[];  // Acceptance criteria from SOW
    effortDays: number;        // Original effort estimate
    cost: number;              // Original cost estimate
  };
}

export interface CustomSOEState {
  items: Record<string, CustomSOE>;
  generating: string | null;
  error: string | null;
}

// ─── Playbook Builder Types ────────────────────────────

/** A single entry in a playbook — references an SOE by ID plus optional ordering */
export interface PlaybookSOEEntry {
  soeId: string;
  sortOrder: number;
}

/** Saved playbook — a named, reusable collection of SOEs from the library */
export interface Playbook {
  id: string;
  name: string;
  description: string;
  entries: PlaybookSOEEntry[];
  /** Product IDs associated (derived from selected SOEs) */
  productIds: string[];
  /** Total estimated hours (sum of all SOE hours) */
  totalHours: number;
  /** Total execution steps across all SOEs */
  totalSteps: number;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  tags?: string[];
}

// SOW Library — stored imported/approved SOWs for reuse
export type SOWLibrarySource = 'sow-import' | 'prm-match' | 'scope-first' | 'manual';

export interface SOWLibraryEntry {
  id: string;
  /** Client / project name */
  clientName: string;
  /** How this SOW was created */
  source: SOWLibrarySource;
  /** Linked project ID (if applicable) */
  projectId?: string;
  /** Full parsed SOW import state */
  sowImport: SOWImportState;
  /** Original document as base64 (PDF/text), if available */
  originalDocument?: string;
  /** Original filename */
  originalFilename?: string;
  /** MIME type of the original document */
  originalMimeType?: string;
  /** Product IDs matched */
  productIds: string[];
  /** Budget summary */
  fixedFee: number;
  tmEstimate: number;
  /** Total custom work items */
  customWorkCount: number;
  /** Tags for search/filter */
  tags: string[];
  /** Status in the library */
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

// ─── Scoping Question Library Types ──────────────────

/** Field type for scoping questions */
export type ScopingQuestionType = 'text-short' | 'text-long' | 'yes-no' | 'dropdown' | 'number' | 'range';

/** A conditional rule: show a follow-up question based on a trigger answer */
export interface ConditionalRule {
  /** ID of the parent question whose answer triggers this */
  parentQuestionId: string;
  /** The answer value(s) that activate this question (e.g., "Yes", or a dropdown value) */
  triggerValues: string[];
}

/** A single scoping question in the global library */
export interface ScopingQuestion {
  id: string;
  /** Short label shown in forms */
  label: string;
  /** Longer help text / guidance for the analyst */
  helpText: string;
  /** Field type */
  questionType: ScopingQuestionType;
  /** For dropdown: the list of options */
  dropdownOptions?: string[];
  /** For number/range: min bound */
  numberMin?: number;
  /** For number/range: max bound */
  numberMax?: number;
  /** For range: step size */
  numberStep?: number;
  /** Whether an answer is required */
  required: boolean;
  /** Conditional visibility rule (if set, question is hidden until trigger fires) */
  conditional?: ConditionalRule;
  /** Category/section grouping (e.g., "Data Migration", "Integrations", "Compliance") */
  category: string;
  /** Tags for linking to custom items and searching */
  tags: string[];
  /** Display order within a category */
  sortOrder: number;
  /** Standard Product IDs this question is linked to */
  linkedProductIds: string[];
  /** Custom Library Entry IDs this question is linked to */
  linkedCustomItemIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** A filled-in answer to a scoping question for a specific client session */
export interface ScopingQuestionAnswer {
  questionId: string;
  /** The answer value — always string; UI interprets based on questionType */
  value: string;
  /** Optional analyst notes alongside the answer */
  notes: string;
}

/** A completed questionnaire for a specific client / scoping session */
export interface ScopingQuestionnaire {
  id: string;
  /** Client name this questionnaire is for */
  clientName: string;
  /** Associated project ID (if any) */
  projectId?: string;
  /** IDs of custom library items that drove question selection */
  customItemIds: string[];
  /** IDs of standard products that drove question selection */
  productIds: string[];
  /** The question IDs included (preserves order) */
  questionIds: string[];
  /** Filled-in answers keyed by question ID */
  answers: Record<string, ScopingQuestionAnswer>;
  /** Status of the questionnaire */
  status: 'draft' | 'in-progress' | 'completed' | 'exported';
  createdAt: string;
  updatedAt: string;
}

// ─── Custom Library Types ────────────────────────────

/** Type of custom library item */
export type CustomItemType = 'requirement' | 'integration' | 'change-order';

/** How the custom item was created */
export type CustomItemSource = 'manual' | 'sow-import' | 'prm-match' | 'scope-first';

export interface CustomLibraryEntry {
  id: string;
  /** Item title */
  title: string;
  /** Full description */
  description: string;
  /** requirement / integration / change-order */
  type: CustomItemType;
  /** How this item was created */
  source: CustomItemSource;
  /** Client name (from project context) */
  clientName: string;
  /** Associated project ID (if any) */
  projectId?: string;
  /** Estimated hours */
  estimatedHours: number;
  /** Estimated cost */
  estimatedCost: number;
  /** Priority (1 = highest) */
  priority: 1 | 2 | 3;
  /** Current status */
  status: 'draft' | 'active' | 'approved' | 'completed' | 'archived';
  /** Related product IDs */
  productIds: string[];
  /** IDs of scoping questions linked to this item (from global library) */
  scopingQuestionIds: string[];
  /** Tags for search/filter */
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

// DB Stats
export interface DBStats {
  products: number;
  soes: number;
  steps: number;
}

// Notification Types
export type NotificationType = 'success' | 'error' | 'warning' | 'info';

export interface Notification {
  id: string;
  message: string;
  type: NotificationType;
}

// View Types
export type MainView = 'home' | 'scope' | 'plan' | 'execute' | 'monitor' | 'ai' | 'library' | 'guide' | 'my-approvals' | 'prospect-matcher' | 'vera' | 'audit-log' | 'backup';
export type PlanSubView = 'sow-import' | 'sow-review' | 'soe-selection' | 'final-prep';
export type ExecuteSubView = 'generator' | 'review' | 'tracker';
export type ScopingSubView = 'scope-client' | 'scope-notes' | 'scope-products' | 'scope-config' | 'scope-integrations' | 'scope-sow-builder' | 'scope-final-prep';

// Entry path determines which workflow the project follows
// null means the user hasn't chosen yet (new project awaiting selection)
export type EntryPath = 'scope-first' | 'sow-first' | null;

// User & Permissions
export type UserRole = 'admin' | 'user' | 'approver';

export interface AppUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  createdAt: string;
  lastLogin?: string;
  mustChangePassword?: boolean;
}

// ─── Audit Log Types ─────────────────────────────────

export type AuditAction =
  | 'user.login' | 'user.logout' | 'user.login_failed'
  | 'user.created' | 'user.deleted' | 'user.password_changed'
  | 'project.created' | 'project.deleted' | 'project.switched'
  | 'project.saved' | 'project.exported'
  | 'soe.selected' | 'soe.deselected' | 'soe.custom_created' | 'soe.custom_approved'
  | 'product.selected' | 'product.deselected'
  | 'sow.imported' | 'sow.parsed' | 'sow.status_changed'
  | 'approval.requested' | 'approval.approved' | 'approval.rejected' | 'approval.recalled'
  | 'jira.pushed' | 'jira.exported_csv'
  | 'ai.query' | 'ai.settings_changed'
  | 'admin.library_modified' | 'admin.funcspec_extracted';

export interface AuditEntry {
  id?: number;         // Auto-increment
  userId: string;
  userEmail: string;
  userName: string;
  action: AuditAction;
  targetType?: string;  // e.g. 'project', 'soe', 'user'
  targetId?: string;    // The ID of the affected entity
  targetLabel?: string; // Human-readable label (project name, user email, etc.)
  details?: string;     // JSON string with additional context
  timestamp: string;    // ISO 8601
  sessionId?: string;   // Track actions within a single session
}

// Execute Tracker Types
export type SOEStatus = 'not-started' | 'in-progress' | 'complete' | 'blocked';
export type DetailLevel = 'compact' | 'standard' | 'detailed' | 'ai-runbook';
export type ViewMode = 'list' | 'grid' | 'kanban';
export type BlockerType = 'waiting-client' | 'third-party' | 'technical' | 'missing-info' | 'dependency' | 'other';

export interface SOEProgressData {
  status: SOEStatus;
  stepsComplete: number[];
  percentComplete: number;
  blockedReason?: string;
  blockedDate?: string;
  blockedType?: BlockerType;
  expectedResolution?: string;
}

export interface ExecuteFilters {
  phase: string | 'all';
  products: string[];
  statuses: SOEStatus[];
  search: string;
}

export interface ExecuteState {
  soeProgress: Record<string, SOEProgressData>;
  stepComments: Record<string, string>;
  soeNotes: Record<string, string>;
  detailLevel: DetailLevel;
  viewMode: ViewMode;
  filters: ExecuteFilters;
  expandedSOE: string | null;
  projectSetup?: ProjectSetupState;
  /** Phase 1: Everest Front Office configuration (PDE-CONFIG SOEs) */
  configurationAutomation?: ConfigurationAutomationState;
  /** Phase 2: Core configuration agents — Deal, Portfolio, Loan */
  coreConfiguration?: CoreConfigurationState;
  /** PDE Discovery Questionnaire (Confluence Appendix A) */
  pdeConfiguration?: PDEConfigurationState;
  /** OpenAir actuals synced from time entries */
  openAirActuals?: OpenAirActualsData;
}

// ─── External Integration Types ───────────────────────

export interface SalesforceConfig {
  instanceUrl: string;   // e.g. https://myorg.salesforce.com
  accessToken: string;
}

export interface SalesforceOpportunity {
  id: string;
  name: string;
  accountName: string;
  industry: string;
  amount: number;
  stageName: string;
  closeDate: string;
  contactName: string;
  contactEmail: string;
  description: string;
}

export interface OpenAirConfig {
  apiUrl: string;        // e.g. https://sandbox.openair.com/api
  apiKey: string;
  companyId: string;
  userId: string;
}

export interface OpenAirProject {
  id: string;
  name: string;
  customerId: string;
  notes: string;
  startDate: string;
  endDate: string;
  tasks: OpenAirTask[];
}

export interface OpenAirTask {
  id?: string;
  name: string;
  projectId: string;
  plannedHours: number;
  startDate: string;
  endDate: string;
  parentTaskId?: string;
}

export interface OpenAirTimeEntry {
  id: string;
  taskId: string;
  taskName: string;
  projectId: string;
  userId: string;
  userName: string;
  date: string;
  hours: number;
  notes: string;
}

export interface OpenAirActualsData {
  lastSyncedAt: string;
  projectId: string;
  totalActualHours: number;
  bySOE: Record<string, {
    soeId: string;
    actualHours: number;
    entries: OpenAirTimeEntry[];
  }>;
  byPhase: Record<string, {
    phase: string;
    actualHours: number;
    estimatedHours: number;
    variance: number;
  }>;
}

// ─── Scoping Module Types ─────────────────────────────

export type ClientIndustry =
  | 'private-credit'
  | 'private-equity'
  | 'hedge-fund'
  | 'asset-manager'
  | 'insurance'
  | 'bank'
  | 'fund-of-funds'
  | 'family-office'
  | 'other';

export interface ScopingClient {
  name: string;
  industry: ClientIndustry;
  aum: string;
  entityCount: number;
  fundCount: number;
  currentSystems: string[];
  engagementType: 'new' | 'expansion' | 'migration';
  salesContact: string;
  targetKickoff: string;
  targetGoLive: string;
  notes: string;
}

export interface ComponentDecision {
  componentId: string;
  componentName: string;
  predictability: string;
  decision: 'in' | 'out' | 'custom';
  defaultDecision: 'in' | 'out';
  overrideReason?: string;
  customEstimate?: {
    hours: number;
    description: string;
    deliveryModel: 'fixed' | 'tm';
  };
}

export interface ScopeEnvelopeEntry {
  dimension: string;
  standardLimit: string;
  unit: string;
  clientNeed: number | null;
  status: 'within' | 'overage' | 'unknown';
  overageTrigger: string;
  source: string;
  notes?: string;
}

// Service Delivery Parameters — product-specific timing and resource constraints
export interface ServiceDeliveryParameters {
  hoursRange: { min: number; max: number };
  timelineWeeks: { min: number; max: number };
  discoverySessions: number;
  discoveryFormat: string;
  trainingSessions: number;
  trainingTotalHours: number;
  uatDurationWeeks: number;
  hypercareDurationWeeks: number;
  implementationApproach?: string;
}

// Product-specific scope envelope definition (used in scopeEnvelopes.json)
export interface ProductScopeEnvelopeDefinition {
  productId: string;
  source: string;
  lastUpdated?: string;
  dimensions: {
    dimension: string;
    standardLimit: string;
    unit: string;
    overageTrigger: string;
    notes?: string;
  }[];
  serviceDelivery: ServiceDeliveryParameters;
  prerequisites?: string[];
}

export interface ScopingAssumption {
  id: string;
  text: string;
  source: 'standard' | 'product' | 'custom';
  productId?: string;
  isVerified: boolean;
  citation?: string;
}

export interface ClientObligation {
  id: string;
  text: string;
  timing: 'pre-kickoff' | 'during' | 'go-live';
  isStandard: boolean;
  isAcknowledged: boolean;
}

// TOM-specific scoping details — captures Everest asset types, transaction types, and allocation methods
export interface TOMAssetTypeSelection {
  id: string;
  name: string;
  everestAssetTypeId: number | null; // Maps to Asset.AssetType.ID in Everest
  tier: 'core' | 'extended'; // core = PD TOM (Loan/Bond/Equity), extended = Public Credit
  selected: boolean;
  subtypes: { id: string; name: string; selected: boolean }[];
}

export interface TOMTransactionTypeSelection {
  id: string;
  name: string;
  tier: 'standard' | 'extended'; // standard = always included, extended = Public Credit
  selected: boolean;
  description: string;
}

export interface TOMAllocationMethodSelection {
  id: string;
  name: string;
  tier: 'standard' | 'extended';
  selected: boolean;
  description: string;
}

export interface TOMExecutionVenueSelection {
  id: string;
  name: string;
  selected: boolean;
  estimatedHours: number;
  integrationId: string; // e.g., "INT-009"
}

export interface TOMScopeDetails {
  assetTypes: TOMAssetTypeSelection[];
  transactionTypes: TOMTransactionTypeSelection[];
  allocationMethods: TOMAllocationMethodSelection[];
  executionVenues: TOMExecutionVenueSelection[];
  backOfficeTarget: ('wso-web' | 'wso-admin' | 'geneva' | 'allvue-ia' | 'other' | 'none')[];
  requiresPublicCreditLicense: boolean; // auto-computed from selections
}

// IA-specific scoping details — captures instrument types, transaction types, accrual methods, rate indices, and integration mode
export interface IAInstrumentTypeSelection {
  id: string;
  name: string;
  category: 'loan' | 'bond' | 'equity' | 'cash-fx';
  selected: boolean;
  subtypes: { id: string; name: string; selected: boolean }[];
}

export interface IATransactionTypeSelection {
  id: string;
  name: string;
  category: 'standard' | 'servicing' | 'restructuring';
  selected: boolean;
  description: string;
}

export interface IAAccrualMethodSelection {
  id: string;
  name: string;
  selected: boolean;
  description: string;
}

export interface IARateIndexSelection {
  id: string;
  name: string;
  region: 'us' | 'uk' | 'eu' | 'global';
  selected: boolean;
}

export interface IAOptionalModuleSelection {
  id: string;
  name: string;
  selected: boolean;
  description: string;
  estimatedHours: number;
  requiresSeparateSOW: boolean;
}

export interface IAScopeDetails {
  instrumentTypes: IAInstrumentTypeSelection[];
  transactionTypes: IATransactionTypeSelection[];
  accrualMethods: IAAccrualMethodSelection[];
  rateIndices: IARateIndexSelection[];
  integrationMode: 'fo-standard' | 'standalone' | 'fo-custom';
  requiresCBOBridge: boolean;
  optionalModules: IAOptionalModuleSelection[];
  deploymentModel: 'greenfield' | 'k2-migration';
  dataMigrationScope: 'none' | 'positions-only' | 'full-historical';
}

export interface ProductScopeConfig {
  productId: string;
  componentDecisions: ComponentDecision[];
  scopeEnvelope: ScopeEnvelopeEntry[];
  serviceDeliveryParameters?: ServiceDeliveryParameters;
  assumptions: ScopingAssumption[];
  obligations: ClientObligation[];
  notes: string;
  tomDetails?: TOMScopeDetails; // Only present when productId is TOM, PC, PD, or PDE
  iaDetails?: IAScopeDetails;   // Only present when productId is IA
}

export interface IntegrationDecision {
  sourceProductId: string;
  targetProductId: string;
  integrationType: 'standard' | 'productized' | 'custom';
  integrationProductId?: string;
  isInScope: boolean;
  notes?: string;
}

export interface ScopingRisk {
  id: string;
  description: string;
  severity: 'high' | 'medium' | 'low';
  mitigation: string;
  owner: 'allvue' | 'client' | 'shared';
}

export interface ScopeDocSection {
  sectionNumber: number;
  title: string;
  content: string;
  sourceCount: number;
}

export interface SourceCitation {
  id: string;
  text: string;
  sourceType: 'FD' | 'Scoping Catalog' | 'PS Governance' | 'PS Standards' | 'SOE Library' | 'Product Taxonomy';
  verified: boolean;
}

export interface TBDItem {
  section: number;
  claim: string;
  requiredSource: string;
}

export interface GeneratedScopeDoc {
  title: string;
  generatedAt: string;
  version: number;
  sections: ScopeDocSection[];
  sourcesCited: SourceCitation[];
  tbdItems: TBDItem[];
  qualityScore: number;
}

export interface ScopingState {
  isStarted: boolean;
  isComplete: boolean;
  client: ScopingClient;
  selectedProducts: Record<string, boolean>;
  productScopes: Record<string, ProductScopeConfig>;
  integrations: IntegrationDecision[];
  globalAssumptions: string[];
  globalRisks: ScopingRisk[];
  generatedDoc: GeneratedScopeDoc | null;
  versions: GeneratedScopeDoc[];
  lastModified: string;
  version: number;
}

// ─── Scoping Notes Analysis Types ─────────────────────────────

export type NoteInputMode = 'paste' | 'upload';

export type ScopingNotesStage = 'reading' | 'analyzing' | 'matching' | 'validating' | 'complete' | 'error';

export interface ScopingNotesProgress {
  stage: ScopingNotesStage;
  percent: number;
  message: string;
}

export interface ScopingNotesMatch {
  id: string;
  sourceText: string;
  matchType: 'standard' | 'custom' | 'ambiguous';
  confidence: number;

  // Standard match fields
  productId?: string;
  productName?: string;
  componentId?: string;
  componentName?: string;
  soeIds?: string[];
  scopeCategory?: 'included' | 'not-included';

  // Custom requirement fields
  customTitle?: string;
  customDescription?: string;
  estimatedComplexity?: 'low' | 'medium' | 'high';
  estimatedHours?: number;

  // Common
  reasoning: string;
  tags: string[];
  userOverride?: 'standard' | 'custom' | null;
}

export interface ScopingNotesAnalysis {
  clientInsights: {
    inferredIndustry?: ClientIndustry;
    inferredProducts: string[];
    painPoints: string[];
    currentSystems: string[];
    keyStakeholders: string[];
    timeline?: { kickoff?: string; goLive?: string };
  };
  matches: ScopingNotesMatch[];
  assumptions: string[];
  risks: string[];
  openQuestions: string[];
  summary: string;
  analyzedAt: string;
}

export interface ScopingNotesState {
  rawText: string;
  inputMode: NoteInputMode;
  fileName?: string;
  analyzing: boolean;
  analysisProgress: ScopingNotesProgress | null;
  analysis: ScopingNotesAnalysis | null;
  error: string | null;
  appliedToScope: boolean;
}

// Project Types
export interface Project {
  id: string;
  name: string;
  clientName: string;
  createdAt: string;
  updatedAt: string;
  entryPath: EntryPath;
  scopingState: ScopingState;
  sowImport: SOWImportState;
  planningData: PlanningData;
  customSOEs: CustomSOEState;
  executeState: ExecuteState;
  /** Scoping session notes analysis state */
  scopingNotes: ScopingNotesState;
  /** SOW Builder document state — null until initialized */
  sowDocument: SOWDocument | null;
  /** PRM Pipeline state — persisted across navigation */
  // TODO: Extract PRMState to types/index.ts to avoid circular import (currently defined in AppContext)
  prmState?: any; // PRMState from AppContext — serialized to localStorage
}

export interface ProjectSummary {
  id: string;
  name: string;
  clientName: string;
  createdAt: string;
  updatedAt: string;
  progress: number; // 0-100
  soeCount: number;
}

// Functional Specification Types
export interface StandardProjectItem {
  category: string;          // e.g. "Configuration", "Data Migration", "Training"
  item: string;              // e.g. "Standard loan workflow configuration"
  description: string;       // Detail of what's included
  estimatedEffort?: string;  // If mentioned in the spec
}

export interface FunctionalSpec {
  id: string;                          // `fspec-${Date.now()}`
  productId: string;                   // Links to Product
  productName: string;                 // Denormalized for display
  fileName: string;                    // Original PDF filename
  importedAt: string;                  // ISO timestamp
  fullText: string;                    // Complete extracted text from PDF
  standardProjectItems: StandardProjectItem[];  // Extracted "Standard Project" scope
  standardProjectRaw: string;          // Raw text of the Standard Project section
  pdfBase64?: string;                  // Original PDF stored as base64 for viewing
  pdfSizeBytes?: number;               // File size for display
  extractionMetadata: {
    model: string;                     // Claude model used
    tokensUsed?: number;
    confidence: number;                // 0-1 extraction confidence
    warnings: string[];                // Any extraction issues
  };
  // ── Version Management ──────────────────────────────
  version?: string;                    // e.g. "24.4", "25.1", "25.2"
  releaseLabel?: string;               // Human-friendly label, e.g. "Q4 2024 Release"
  versionNotes?: string;               // Free-text change summary for this version
  isLatest?: boolean;                  // True on the most-recently imported version per product
}

// ── Version Diff Types ──────────────────────────────────────────

export type DiffStatus = 'added' | 'removed' | 'changed' | 'unchanged';

export interface DiffedItem {
  status: DiffStatus;
  category: string;
  item: string;
  /** Present for 'unchanged' and 'removed' — the item from the base (older) version */
  base?: StandardProjectItem;
  /** Present for 'unchanged', 'added', and 'changed' — the item from the head (newer) version */
  head?: StandardProjectItem;
  /** Human-readable summary of what changed (for 'changed' items) */
  changeSummary?: string;
}

export interface VersionDiffResult {
  baseVersion: string;
  headVersion: string;
  baseSpecId: string;
  headSpecId: string;
  items: DiffedItem[];
  summary: {
    added: number;
    removed: number;
    changed: number;
    unchanged: number;
  };
}

// AI Skills for ULTIMATE playbook generation
export interface Skill {
  skillId: string;
  name: string;
  description: string;
  category: 'playbook' | 'product' | 'integration' | 'platform' | 'process';
  content: string;  // Full skill instructions (markdown)
  keywords: string[];  // For matching to custom work items
  productIds?: string[];  // Associated products
  priority?: number;  // Higher = more important to include
}

// Extended SOE type with execution tracking fields
export interface TrackedSOE extends SOE {
  status: SOEStatus;
  stepsComplete: number[];
  percentComplete: number;
}

// Project Setup types (Phase 2)
export type {
  ProjectScaffolderProvider,
  FolderConfig,
  FolderNode,
  FolderResult,
  ChecklistItem,
  ChecklistItemStatus,
  EmailDraft,
  CredentialRequestConfig,
  DocRequestConfig,
  ProjectSetupState,
} from './projectSetup';

// Configuration Automation types (Phase 1)
export type {
  ConfigQuestionnaireResponses,
  ConfigActionCategory,
  ConfigAction,
  ConfigEnvironment,
  ConfigActionStatus,
  EnvironmentConfigState,
  ConfigDependency,
  ConfigurationAutomationState,
} from './configurationAutomation';

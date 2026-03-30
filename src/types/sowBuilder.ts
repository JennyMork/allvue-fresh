// ─── SOW Builder Types ──────────────────────────────────────────
// Models the full structure of the Allvue Standard Program Charter v2

/** Fee structure variant matching the SOW template's three table formats */
export type FeeStructure = 'tm-only' | 'fixed-only' | 'mixed';

/** Estimation complexity per the Scoping Catalog / PS Governance */
export type EstimationComplexity = 'Low' | 'Med' | 'High';

/** Delivery model for a line item */
export type DeliveryModel = 'fixed' | 'tm' | 'license-bundled';

/** SOW document lifecycle status */
export type SOWStatus = 'draft' | 'review' | 'final' | 'pending-approval' | 'approved' | 'signed';

/** Which SOW section a scope item belongs to */
export type SOWSectionType =
  | 'standard-config'       // Section 1.1
  | 'additional-config'     // Section 1.2
  | 'standard-integration'  // Section 1.3
  | 'future-phase';         // Section 1.4

/** Entity type for FA/CA entity table */
export type EntityType = 'fund' | 'management-company' | 'corporate' | 'other';

// ─── Fee Configuration ──────────────────────────────────────────

export interface SOWFeeConfig {
  hourlyRate: number;       // Default $300
  feeStructure: FeeStructure;
  implementationCredit?: {
    amount: number;
    description: string;
  };
}

/** A single line in the Implementation Fees table */
export interface SOWFeeLineItem {
  id: string;
  item: string;
  section: 'standard' | 'integration' | 'additional';
  estimationComplexity: EstimationComplexity;
  effortDays: number;
  phase: number;
  cost: number;
  isLicenseBundled: boolean;
  notes: string;
}

// ─── Scope Items ────────────────────────────────────────────────

/** A product scope block in Section 1.1 or 1.2 */
export interface SOWScopeItem {
  id: string;
  productName: string;
  priority: number;
  section: SOWSectionType;
  configRequirements: string[];
  inScopeDetails: string[];
  outOfScopeDetails: string[];
  assumptions: string[];
  isEdited: boolean;
  sourceSOEIds: string[];
}

/** Integration scope detail for Section 1.3 */
export interface SOWIntegrationItem {
  id: string;
  integrationName: string;
  direction: string;
  frequency: string;
  format: string;
  requirementDetails: string[];
  isLicenseBundled: boolean;
  isEdited: boolean;
}

// ─── Risks, Assumptions & Supporting Data ───────────────────────

/** Risk/Assumption organized by category matching the SOW template */
export interface SOWRiskAssumption {
  id: string;
  category: string;
  items: string[];
  isEdited: boolean;
}

/** Entity row for the Entities in Scope table */
export interface SOWEntity {
  id: string;
  entityName: string;
  entityType: EntityType;
  notes: string;
}

/** Third-party data flow for Section 2 */
export interface SOWDataFlow {
  id: string;
  system: string;
  direction: string;
  frequency: string;
  format: string;
  requirementDetails: string;
}

// ─── Custom Scope Items ─────────────────────────────────────────

/** User-added custom scope item with structured in/out-of-scope */
export interface SOWCustomScopeItem {
  id: string;
  name: string;
  description: string;
  section: SOWSectionType;
  priority: number;
  effortDays: number;
  estimationComplexity: EstimationComplexity;
  inScopeDetails: string[];
  outOfScopeDetails: string[];
  assumptions: string[];
  deliveryModel: DeliveryModel;
}

// ─── Version History ────────────────────────────────────────────

/** A single entry in the SOW version history */
export interface SOWVersionEntry {
  versionNum: number;
  timestamp: string;
  author: string;
  status: SOWStatus;
  summary: string;
}

// ─── Timeline ───────────────────────────────────────────────────

/** A phase within the implementation timeline */
export interface SOWTimelinePhase {
  name: string;
  startDate: string;
  endDate: string;
  milestones: string[];
}

/** Implementation timeline for the SOW */
export interface SOWTimeline {
  startDate: string;
  targetGoLive: string;
  phases: SOWTimelinePhase[];
}

// ─── Validation ─────────────────────────────────────────────────

/** A single validation error or warning */
export interface SOWValidationError {
  section: string;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

/** Result of validating a SOW document */
export interface SOWValidationResult {
  isValid: boolean;
  errors: SOWValidationError[];
  completeness: number;
}

// ─── Full SOW Document ──────────────────────────────────────────

/** The complete SOW document state — persisted per project */
export interface SOWDocument {
  // Metadata
  version: number;
  lastModified: string;
  status: SOWStatus;
  createdBy: string;
  approvedBy?: string;
  signedDate?: string;

  // Version history
  versionHistory: SOWVersionEntry[];

  // Timeline
  timeline: SOWTimeline | null;

  // Section I: Cover
  clientLegalName: string;
  effectiveDate: string;
  expirationDate: string;

  // Section II: Fees
  feeConfig: SOWFeeConfig;
  feeLineItems: SOWFeeLineItem[];

  // Section 1.1: Standard Configuration
  standardConfigItems: SOWScopeItem[];

  // Section 1.2: Additional Configuration
  additionalConfigItems: SOWScopeItem[];

  // Section 1.3: Standard Integrations
  standardIntegrations: SOWIntegrationItem[];

  // Section 1.4: Future Phases
  futurePhaseItems: SOWScopeItem[];

  // Section 2: Data & Architecture
  dataFlows: SOWDataFlow[];
  architectureDiagramMermaid: string;
  architectureDiagramLucidUrl: string;
  architectureDiagramLabel: string;
  architectureDiagramNote: string;
  /** Base64-encoded PNG/JPG of the architecture diagram (from upload or published URL) */
  architectureDiagramImageBase64?: string;
  /** MIME type of the diagram image (image/png or image/jpeg) */
  architectureDiagramImageMime?: string;

  // Section 3: Risks & Assumptions
  risksAndAssumptions: SOWRiskAssumption[];

  // Entities in Scope (FA/CA)
  entitiesInScope: SOWEntity[];

  // Custom items added by user
  customItems: SOWCustomScopeItem[];

  // Per-section text overrides (sectionKey → edited content)
  sectionOverrides: Record<string, string>;

  /** Active or most recent approval request */
  currentApproval?: SOWApprovalRequest;
  /** History of all approval requests (including recalled/rejected) */
  approvalHistory: SOWApprovalRequest[];
}

// ─── SOW Builder UI State ───────────────────────────────────────

/** Which section is active in the builder sidebar */
export type SOWBuilderSection =
  | 'cover'
  | 'fees'
  | 'standard-config'
  | 'additional-config'
  | 'integrations'
  | 'future-phases'
  | 'data-architecture'
  | 'risks-assumptions'
  | 'entities'
  | 'version-timeline'
  | 'preview';

/** Props shared by all section editor components */
export interface SOWSectionEditorProps {
  document: SOWDocument;
  onUpdate: (updates: Partial<SOWDocument>) => void;
}

// ─── Approval Workflow ─────────────────────────────────────────

/** Status of a single approver's decision */
export type ApprovalDecision = 'pending' | 'approved' | 'rejected' | 'recalled';

/** A comment left during the approval review */
export interface ApprovalComment {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  /** Optional: ties comment to a specific SOW section */
  sectionRef?: SOWBuilderSection;
  createdAt: string;
  editedAt?: string;
}

/** Tracks one approver's status within an approval request */
export interface ApproverSlot {
  userId: string;
  displayName: string;
  email: string;
  decision: ApprovalDecision;
  decidedAt?: string;
  comments: ApprovalComment[];
}

/** The full approval request attached to a SOW document */
export interface SOWApprovalRequest {
  id: string;
  /** The project ID this approval belongs to */
  projectId: string;
  /** Who initiated the approval request */
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
  /** Message from the requester to approvers */
  requestMessage: string;
  /** The approver slots (1-3) */
  approvers: ApproverSlot[];
  /** Computed from individual decisions */
  overallStatus: 'in-progress' | 'approved' | 'rejected' | 'recalled';
  /** Snapshot of SOW version at time of request */
  sowVersionAtRequest: number;
  /** ISO timestamp when overall status resolved */
  resolvedAt?: string;
}

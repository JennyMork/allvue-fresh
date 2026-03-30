// Prospect Requirements Matcher Types
// Pipeline: Unstructured Input → Structured Requirements → Product Match + Custom Register

// ─── Enums / Literals ─────────────────────────────

export type PRMPriority = 'HIGH' | 'MEDIUM' | 'LOW';
export type PRMConfidence = 'HIGH' | 'MEDIUM' | 'LOW';
export type PRMAvailability = 'PROD' | 'PARTIAL' | 'CONFIG' | 'CUSTOM' | 'ROADMAP' | 'NOT_AVAIL' | 'OTHER';
export type PRMScopeType = 'STANDARD' | 'CUSTOM' | 'INTEGRATION' | 'NOT_ALLVUE';
export type PRMComplexity = 'LOW' | 'MEDIUM' | 'HIGH';
export type PRMChangeOrderRisk = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'N/A';
export type PRMSourceType = 'RFI' | 'Discovery Notes' | 'Transcript' | 'Email' | 'Other';
export type PRMReviewStatus = 'DRAFT' | 'REVIEWED' | 'APPROVED';
export type PRMPipelineStep = 'upload' | 'extract' | 'review' | 'match' | 'results';
export type PRMRequirementPhase = 'PERMANENT' | 'TRANSITION' | 'DECOMMISSION';
export type PRMNFRCategory = 'PERFORMANCE' | 'SECURITY' | 'RELIABILITY' | 'USABILITY' | 'COMPATIBILITY' | 'MAINTAINABILITY' | null;

export type PRMFirmType =
  | 'CLO Manager'
  | 'Private Credit'
  | 'Multi-Strategy Credit'
  | 'PE Fund'
  | 'Fund of Funds'
  | 'LP'
  | 'Real Estate'
  | 'Hedge Fund'
  | 'Other';

// ─── Level 1 Controlled Vocabulary ─────────────────

export type PRMLevel1 =
  | 'Deal Origination'
  | 'Portfolio Management'
  | 'Data Management & Integrations'
  | 'Reporting'
  | 'Cash Management'
  | 'Expense Management'
  | 'Investor Management'
  | 'CLO Management'
  | 'Borrower Servicing'
  | 'Loan Servicing'
  | 'Trade Execution'
  | 'Asset-Backed Lending'
  | 'Valuations'
  | 'Compliance & Risk'
  | 'Accounting'
  | 'Workflows & Operations'
  | 'Managed Services'
  | 'AI & Innovation';

// ─── Core Data Types ──────────────────────────────

export interface PRMDocumentMetadata {
  generated_date: string;
  source_type: PRMSourceType;
  source_description: string;
  generating_agent: string;
  review_status: PRMReviewStatus;
}

export interface PRMProspectContext {
  name: string;
  firm_type: PRMFirmType;
  investment_strategies: string[];
  aum_range: string;
  employee_count: number | null;
  headquarters: string;
  fund_count: number | null;
  clo_count: number | null;
  fund_administrators: string[];
  custodians: string[];
  current_tech_stack: string[];
  integration_partners: string[];
  key_pain_points: string[];
  source_document: string;
  source_date: string;
}

export interface PRMRequirement {
  requirement_id: string;
  level_1: PRMLevel1;
  level_2: string;
  level_3: string;
  priority: PRMPriority;
  confidence: PRMConfidence;
  fit_criterion: string;
  requirement_phase: PRMRequirementPhase;
  nfr_category: PRMNFRCategory;
  source_ref: string;
  notes: string;
}

export interface PRMRequirementsSummary {
  total_requirements: number;
  by_level_1: Record<string, number>;
  by_priority: Record<PRMPriority, number>;
  by_confidence: Record<PRMConfidence, number>;
  by_requirement_phase: Record<PRMRequirementPhase, number>;
  by_nfr_category: Record<string, number>;
}

// Step 1 complete output
export interface PRMStructuredRequirements {
  document_metadata: PRMDocumentMetadata;
  prospect_context: PRMProspectContext;
  requirements: PRMRequirement[];
  summary: PRMRequirementsSummary;
}

// ─── Step 2: Product Match Types ──────────────────

export interface PRMMatchMetadata {
  generated_date: string;
  prospect_name: string;
  total_requirements: number;
  matched_standard: number;
  matched_partial: number;
  needs_customization: number;
  custom_only: number;
  not_available: number;
  roadmap: number;
  other: number;
}

export interface PRMProductMatch {
  requirement_id: string;
  level_1: PRMLevel1;
  level_2: string;
  level_3: string;
  matched_product: string | null;
  matched_sub_product: string | null;
  availability: PRMAvailability;
  availability_notes: string;
  scope_type: PRMScopeType;
  scope_reference: string | null;
  estimated_complexity: PRMComplexity;
  change_order_risk: PRMChangeOrderRisk;
  dependencies: string[];
  fit_criterion: string;
  requirement_phase: PRMRequirementPhase;
  nfr_category: PRMNFRCategory;
  source_ref: string;
}

export interface PRMProductMatchMatrix {
  match_metadata: PRMMatchMetadata;
  matches: PRMProductMatch[];
}

// Bundle recommendation
export interface PRMBundleProduct {
  product: string;
  sub_product?: string;
  scoping_days: string;
  scoping_cost: string;
  requirements_addressed: number;
  justification: string;
}

export interface PRMBundleIntegration {
  product: string;
  int_code: string;
  scoping_days: string;
  requirements_addressed: number;
  justification: string;
}

export interface PRMRecommendedBundle {
  primary_segment: string;
  core_products: PRMBundleProduct[];
  integration_products: PRMBundleIntegration[];
  add_on_products: PRMBundleProduct[];
  total_estimated_days: string;
  total_estimated_cost: string;
  custom_work_items: number;
  managed_services_items: number;
}

// Custom requirements register
export interface PRMCustomRequirement {
  requirement_id: string;
  level_1: PRMLevel1;
  level_2: string;
  level_3: string;
  recommended_approach: string;
  estimated_complexity: PRMComplexity;
  estimated_effort: string;
  dependencies: string[];
  fit_criterion: string;
  requirement_phase: PRMRequirementPhase;
  nfr_category: PRMNFRCategory;
  notes: string;
  source_ref: string;
}

export interface PRMManagedServiceRequirement {
  requirement_id: string;
  level_1: string;
  level_2: string;
  level_3: string;
  recommended_approach: string;
  fit_criterion: string;
  requirement_phase: PRMRequirementPhase;
  nfr_category: PRMNFRCategory;
  notes: string;
  source_ref: string;
}

export interface PRMCustomRegister {
  custom_requirements: PRMCustomRequirement[];
  managed_services_requirements: PRMManagedServiceRequirement[];
  summary: {
    total_custom_items: number;
    total_managed_services_items: number;
    estimated_custom_effort_days: string;
    key_themes: string[];
  };
}

// Coverage summary
export interface PRMCoverageRow {
  classification: string;
  label: string;
  count: number;
  percentage: number;
}

export interface PRMCoverageSummary {
  rows: PRMCoverageRow[];
  key_findings: string[];
  risk_flags: string[];
}

// ─── Pipeline State ───────────────────────────────

export type PRMProgressStage = 'reading' | 'extracting' | 'matching' | 'generating' | 'complete' | 'error';

export interface PRMProgress {
  stage: PRMProgressStage;
  percent: number;
  message: string;
}

export interface PRMPipelineState {
  currentStep: PRMPipelineStep;

  // Input
  sourceFile: File | null;
  sourceText: string;
  sourceType: PRMSourceType;

  // Step 1 output
  structuredRequirements: PRMStructuredRequirements | null;
  extractionProgress: PRMProgress | null;
  extractionError: string | null;

  // Step 2 output
  productMatchMatrix: PRMProductMatchMatrix | null;
  recommendedBundle: PRMRecommendedBundle | null;
  customRegister: PRMCustomRegister | null;
  coverageSummary: PRMCoverageSummary | null;
  matchingProgress: PRMProgress | null;
  matchingError: string | null;
}

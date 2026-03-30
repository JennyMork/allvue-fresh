// Scoping Platform Types — Ported from Python Pydantic models
// Source: allvue-scoping-portal/src/agents/tools.py

export type TierName = 'core' | 'emerging' | 'growth' | 'select'
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type Complexity = 'Low' | 'Med' | 'High'
export type ScopingSessionStatus = 'gathering' | 'analyzed' | 'committed'
export type ScopingMode = 'direct' | 'ai'
export type ProductFamily = 'credit-fo' | 'credit-acct' | 'integrations' | 'equity' | 'firmview' | 'fund-finance' | 'data-analytics'

// Full Product Catalog Scoping (Real Allvue Platform Data)
export interface ProductScopingEntry {
  id: string
  productId: string
  name: string
  family: ProductFamily
  scopingDaysRange: { low: number; high: number }
  scopingCostRange: { low: number; high: number }
  soeHoursRange: { low: number; high: number }
  platform: string
  complexity: Complexity
  nonBillable?: boolean
}

export interface IntegrationScopingEntry {
  intCode: string
  name: string
  scopingDays: number | string
  soeHours: number | string
  nonBillable?: boolean
  capabilityAreas: string[]
}

export interface BundlePattern {
  profileName: string
  firmTypes: string[]
  coreProducts: string[]
  typicalIntegrations: string[]
  optionalProducts: string[]
}

export interface ScopingResult {
  selectedProducts: string[]
  selectedIntegrations: string[]
  totalDaysRange: { low: number; high: number }
  totalCostRange: { low: number; high: number }
  totalSoeHoursRange: { low: number; high: number }
  bundleMatch?: string
  segment: 'Credit' | 'Equity' | 'LP' | 'Mixed'
}

// Tier classification
export interface Range {
  min: number
  max: number
}

export interface TierCriteria {
  name: TierName
  price: number
  aum: Range
  licenses: number
  funds: Range
  investors: Range
  investments: Range
  additionalCoaAccounts: number
  additionalBps: number
  crmCustomFields: number
  investorMailings: string
  customSecurityRoles: boolean
}

export interface EffortRange {
  daysLow: number
  daysHigh: number
}

export interface ProductEffortByTier {
  productId: string
  productName: string
  core: EffortRange
  emerging: EffortRange
  growth: EffortRange
  select: EffortRange
  isNoCharge: boolean
}

export interface TierTotals {
  daysLow: number
  daysHigh: number
  hoursLow: number
  hoursHigh: number
  costAt300Low: number
  costAt300High: number
  noChargeDays: number
}

// Integration spec
export interface IntegrationSpec {
  id: string
  name: string
  complexity: Complexity
  days: number
  costPerDay: number
  totalCost: number
}

// Business process / security / allocation reference
export interface BusinessProcess {
  code: string
  name: string
}

export interface SecurityType {
  typeName: string
  description: string
  trackQuantity: boolean
  multipleLots: boolean
  debtType?: string
}

export interface AllocationRule {
  name: string
  dateType: string
  rounding: number | null
  notes: string
}

// Task-level effort
export interface TaskEffort {
  sortOrder: number
  taskName: string
  category: string
  phase: string
  core: EffortRange
  emerging: EffortRange
  growth: EffortRange
  select: EffortRange
  description: string
  internalNotes: string
}

// ═══ TOOL INPUTS ═══

export interface ClassifyTierInput {
  aum: number
  fundCount: number
  investorCount: number
  investmentCount: number
  fundType: string
  investmentType: string
}

export interface EstimateEffortInput {
  tier: TierName
  includeIntegrations: string[]
}

export interface AssessRiskInput {
  tier: TierName
  fundType: string
  fundCount: number
  integrationCount: number
  hasDataMigration: boolean
  hasLegacySystem: boolean
  isMultiStrategy: boolean
  customRequirementsCount: number
}

export interface PlanTimelineInput {
  tier: TierName
  baseDaysHigh: number
  integrationDays: number
}

// ═══ TOOL OUTPUTS ═══

export interface TierMatch {
  dimension: string
  clientValue: string
  tierMatch: string
  score: number
  weight: number
}

export interface ClassifyTierOutput {
  recommendedTier: TierName
  confidence: number
  price: number
  reasoning: string
  tierScores: Record<string, number>
  matchDetails: TierMatch[]
  outOfScopeFlags: string[]
  essentialsEligible: boolean
}

export interface ProductBreakdown {
  productId: string
  productName: string
  daysLow: number
  daysHigh: number
  hoursLow: number
  hoursHigh: number
  isNoCharge: boolean
}

export interface IntegrationBreakdown {
  integrationId: string
  integrationName: string
  complexity: string
  days: number
  cost: number
}

export interface EstimateEffortOutput {
  tier: string
  tierPrice: number
  products: ProductBreakdown[]
  integrations: IntegrationBreakdown[]
  baseDays: { low: number; high: number }
  baseHours: { low: number; high: number }
  baseCostAtRate: { low: number; high: number }
  integrationTotalDays: number
  integrationTotalCost: number
  grandTotalDays: { low: number; high: number }
  grandTotalCost: { low: number; high: number }
}

export interface RiskDimension {
  name: string
  score: number
  level: RiskLevel
  factors: string[]
}

export interface AssessRiskOutput {
  overallScore: number
  overallLevel: RiskLevel
  dimensions: RiskDimension[]
  mitigations: string[]
  requiresLeadershipReview: boolean
}

export interface TimelinePhase {
  phaseId: string
  phaseName: string
  durationWeeks: number
  weekStart: number
  weekEnd: number
  dependsOn: string[]
}

export interface TimelineMilestone {
  name: string
  week: number
  type: 'gate' | 'deliverable'
}

export interface PlanTimelineOutput {
  totalWeeksLow: number
  totalWeeksHigh: number
  phases: TimelinePhase[]
  criticalPath: string[]
  milestones: TimelineMilestone[]
}

// ═══ SESSION ═══

export interface ScopingChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
  toolCalls?: ToolCallRecord[]
}

export interface ToolCallRecord {
  toolName: string
  input: Record<string, unknown>
  output: Record<string, unknown>
  durationMs: number
  error?: string
}

export interface ClientProfile {
  clientName: string
  aum: number
  fundCount: number
  investorCount: number
  investmentCount: number
  fundType: string
  investmentType: string
  firmType?: string
  strategies?: string[]
  selectedProducts?: string[]
  integrations: string[]
  customRequirements: string[]
  hasDataMigration: boolean
  hasLegacySystem: boolean
  isMultiStrategy: boolean
}

export interface ScopingSession {
  id: string
  projectId: string
  status: ScopingSessionStatus
  mode: ScopingMode
  clientProfile: ClientProfile
  classification: ClassifyTierOutput | null
  estimate: EstimateEffortOutput | null
  risk: AssessRiskOutput | null
  timeline: PlanTimelineOutput | null
  scopingResult: ScopingResult | null
  messages: ScopingChatMessage[]
  toolHistory: ToolCallRecord[]
  createdAt: Date
  updatedAt: Date
}

// Default client profile
export function createDefaultClientProfile(): ClientProfile {
  return {
    clientName: '',
    aum: 0,
    fundCount: 1,
    investorCount: 0,
    investmentCount: 10,
    fundType: 'buyout_vc',
    investmentType: 'equity',
    integrations: [],
    customRequirements: [],
    hasDataMigration: false,
    hasLegacySystem: false,
    isMultiStrategy: false,
  }
}

// Default session
export function createScopingSession(projectId: string, mode: ScopingMode = 'direct'): ScopingSession {
  return {
    id: crypto.randomUUID().slice(0, 12),
    projectId,
    status: 'gathering',
    mode,
    clientProfile: createDefaultClientProfile(),
    classification: null,
    estimate: null,
    risk: null,
    timeline: null,
    scopingResult: null,
    messages: [],
    toolHistory: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

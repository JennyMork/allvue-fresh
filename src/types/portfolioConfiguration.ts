// ---------------------------------------------------------------------------
// Portfolio Configuration Types — Phase 2 (PortfolioSetupAgent)
// Covers PD-FUND-001 through PD-FUND-005
// ---------------------------------------------------------------------------

import type { ConfigAction, EnvironmentConfigState, ConfigDependency } from './configurationAutomation';

/** Questionnaire responses that drive portfolio configuration plan generation. */
export interface PortfolioConfigQuestionnaire {
  // --- PD-FUND-001: Fund Structures ---
  /** Fund structure type */
  fundStructureType: 'open-ended' | 'closed-ended' | 'evergreen' | 'hybrid';
  /** Base currency for NAV calculations */
  baseCurrency: string;
  /** Enable multi-currency fund support */
  enableMultiCurrency: boolean;
  /** Tax regime for fund domicile */
  taxRegime: 'US' | 'EU' | 'Offshore' | 'Mixed';

  // --- PD-FUND-002: Portfolio Hierarchy ---
  /** Portfolio hierarchy depth (2–5 levels) */
  hierarchyDepth: number;
  /** Enable sub-portfolio groupings (e.g., by strategy, vintage, geography) */
  subPortfolioGroupings: string[];
  /** Create cash accounts per portfolio */
  createCashAccounts: boolean;

  // --- PD-FUND-003: Investor Allocations ---
  /** Allocation methodology */
  allocationMethod: 'pro-rata' | 'pari-passu' | 'custom-waterfall' | 'side-pocket';
  /** Enable preferred return calculations */
  enablePreferredReturn: boolean;
  /** Preferred return rate (%) */
  preferredReturnRate: number;
  /** Enable carried interest / promote calculations */
  enableCarriedInterest: boolean;
  /** Carried interest percentage (%) */
  carriedInterestPct: number;

  // --- PD-FUND-004: Facility Types ---
  /** Facility types to configure */
  facilityTypes: string[];
  /** Enable facility tiering (A/B/C tranches) */
  enableFacilityTiering: boolean;
  /** Apply type-specific workflow rules */
  enableTypeWorkflowRules: boolean;

  // --- PD-FUND-005: Fee Structures ---
  /** Fee types to configure */
  feeTypes: string[];
  /** Management fee rate (%) */
  managementFeeRate: number;
  /** Enable performance/incentive fees */
  enablePerformanceFees: boolean;
  /** Performance fee hurdle rate (%) */
  performanceFeeHurdleRate: number;
  /** Fee calculation frequency */
  feeCalcFrequency: 'monthly' | 'quarterly' | 'semi-annual' | 'annual';
}

/** Persisted state for the Portfolio Configuration Agent */
export interface PortfolioConfigAgentState {
  agentType: 'portfolio';
  questionnaire: PortfolioConfigQuestionnaire;
  actions: ConfigAction[];
  environments: EnvironmentConfigState[];
  dependencies: ConfigDependency[];
  initialized: boolean;
  generatedAt: string;
}

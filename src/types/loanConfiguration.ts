// ---------------------------------------------------------------------------
// Loan Configuration Types — Phase 2 (LoanConfigAgent)
// Covers PD-LOAN-001 through PD-LOAN-005
// ---------------------------------------------------------------------------

import type { ConfigAction, EnvironmentConfigState, ConfigDependency } from './configurationAutomation';

/** Questionnaire responses that drive loan configuration plan generation. */
export interface LoanConfigQuestionnaire {
  // --- PD-LOAN-001: Loan Booking ---
  /** Loan booking workflow stages */
  bookingStages: string[];
  /** Enable automatic booking from trade execution */
  enableAutoBooking: boolean;
  /** Require approval before booking settlement */
  requireBookingApproval: boolean;
  /** Enable B2B publishing on booking events */
  enableBookingPublishing: boolean;

  // --- PD-LOAN-002: Interest Calculations ---
  /** Day count conventions to configure */
  dayCountConventions: string[];
  /** Base rate indices to load */
  baseRateIndices: string[];
  /** Default interest calculation method */
  interestCalcMethod: 'simple' | 'compound' | 'accrual';
  /** Enable PIK (Payment in Kind) interest */
  enablePIK: boolean;
  /** Enable floor/ceiling rate constraints */
  enableRateFloorCeiling: boolean;

  // --- PD-LOAN-003: Payment Processing ---
  /** Payment types to configure */
  paymentTypes: string[];
  /** Default payment frequency */
  paymentFrequency: 'monthly' | 'quarterly' | 'semi-annual' | 'annual' | 'custom';
  /** Enable automatic payment allocation */
  enableAutoAllocation: boolean;
  /** Enable late payment tracking with grace period */
  enableLatePaymentTracking: boolean;
  /** Grace period in days */
  gracePeriodDays: number;

  // --- PD-LOAN-004: Amendment Handling ---
  /** Amendment types to support */
  amendmentTypes: string[];
  /** Require documentation upload for amendments */
  requireAmendmentDocs: boolean;
  /** Enable amendment approval workflow */
  enableAmendmentApproval: boolean;
  /** Track amendment audit history */
  enableAmendmentAudit: boolean;

  // --- PD-LOAN-005: Covenant Tracking ---
  /** Covenant types to configure */
  covenantTypes: string[];
  /** Enable automatic covenant monitoring */
  enableAutoMonitoring: boolean;
  /** Enable breach alert notifications */
  enableBreachAlerts: boolean;
  /** Breach escalation method */
  breachEscalation: 'email' | 'workflow' | 'both' | 'none';
  /** Monitoring frequency */
  monitoringFrequency: 'monthly' | 'quarterly' | 'semi-annual';
}

/** Persisted state for the Loan Configuration Agent */
export interface LoanConfigAgentState {
  agentType: 'loan';
  questionnaire: LoanConfigQuestionnaire;
  actions: ConfigAction[];
  environments: EnvironmentConfigState[];
  dependencies: ConfigDependency[];
  initialized: boolean;
  generatedAt: string;
}

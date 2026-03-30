// ---------------------------------------------------------------------------
// Investment Accounting Configuration Types — Phase 2 (IAConfigAgent)
// Covers IA-CONFIG-001 through IA-CONFIG-010
// ---------------------------------------------------------------------------

import type { ConfigAction, EnvironmentConfigState, ConfigDependency } from './configurationAutomation';

/** Questionnaire responses that drive Investment Accounting configuration plan generation.
 *  Groups questions by SOE (IA-CONFIG-001 through IA-CONFIG-010). */
export interface IAConfigQuestionnaire {
  // --- IA-CONFIG-001: Global Settings ---
  /** Default currency code (e.g., 'USD', 'EUR', 'GBP') */
  baseCurrency: string;
  /** Fiscal year end in MM/DD format (e.g., '12/31', '03/31') */
  fiscalYearEnd: string;
  /** Enable multi-currency support */
  multiCurrency: boolean;
  /** Decimal precision for financial calculations (2-8) */
  roundingPrecision: number;
  /** Default UI language ('en', 'fr', 'de', etc.) */
  defaultLanguage: string;

  // --- IA-CONFIG-002: DMT (Data Management Tool) ---
  /** DMT backup schedule frequency */
  dmtBackupSchedule: 'daily' | 'weekly' | 'on-demand';
  /** Enable verification on DMT restore operations */
  verifyOnRestore: boolean;

  // --- IA-CONFIG-003: Base Rates ---
  /** Available rate indices to configure (e.g., ['SOFR', 'SONIA', 'ESTR', 'Prime']) */
  rateIndices: string[];
  /** Primary source for base rates */
  rateSource: 'bloomberg' | 'reuters' | 'manual';
  /** Rate update frequency */
  rateUpdateFrequency: 'daily' | 'weekly' | 'monthly';

  // --- IA-CONFIG-004: Fee Setup ---
  /** Fee types to configure (e.g., ['management', 'performance', 'admin', 'custody']) */
  feeTypes: string[];
  /** Fee calculation basis */
  feeCalcBasis: 'nav' | 'committed-capital' | 'invested-capital';
  /** Fee accrual frequency */
  accrualFrequency: 'daily' | 'monthly' | 'quarterly';

  // --- IA-CONFIG-005: Calendar Configuration ---
  /** Supported calendar regions (e.g., ['US', 'UK', 'EU', 'APAC']) */
  calendarRegions: string[];
  /** Custom holidays to configure (ISO date strings) */
  customHolidays: string[];

  // --- IA-CONFIG-006: Notice Configuration ---
  /** Notice types to configure (e.g., ['capital-call', 'distribution', 'interest-payment', 'maturity']) */
  noticeTypes: string[];
  /** Available delivery channels */
  deliveryChannels: ('email' | 'portal' | 'fax')[];
  /** Number of notice templates to configure */
  templateCount: number;

  // --- IA-CONFIG-007: User Roles & Access ---
  /** Role types to create (e.g., ['admin', 'portfolio-manager', 'analyst', 'operations', 'compliance', 'read-only', 'auditor']) */
  roleTypes: string[];
  /** Enable SSO (Single Sign-On) integration */
  ssoEnabled: boolean;
  /** Require MFA (Multi-Factor Authentication) for all users */
  mfaRequired: boolean;
  /** Enable Active Directory integration */
  adIntegration: boolean;

  // --- IA-CONFIG-008: Excel Add-In ---
  /** Excel Add-In version to deploy */
  excelAddInVersion: string;
  /** Enable template library for Excel integration */
  templateLibrary: boolean;

  // --- IA-CONFIG-009: Data Segregation ---
  /** Enable data segregation/partitioning */
  dataSegEnabled: boolean;
  /** Segregation level (fund, strategy, or entity) */
  segmentationLevel: 'fund' | 'strategy' | 'entity';

  // --- IA-CONFIG-010: Custom Curves ---
  /** Curve types to support (e.g., ['yield', 'discount', 'spread']) */
  curveTypes: string[];
  /** Number of custom curves to configure */
  curveCount: number;
}

/** Environment configuration questionnaire for IA deployments.
 *  Covers infrastructure, Azure/AWS, ADO, SharePoint setup. */
export interface IAEnvironmentQuestionnaire {
  /** Development environment name/identifier */
  devEnvironment: string;
  /** QA environment name/identifier */
  qaEnvironment: string;
  /** UAT cloud provider */
  uatCloudProvider: 'azure' | 'aws' | 'on-prem';
  /** Production cloud provider */
  prodCloudProvider: 'azure' | 'aws' | 'on-prem';
  /** Azure DevOps organization URL */
  adoOrgUrl: string;
  /** Azure DevOps project name */
  adoProjectName: string;
  /** SharePoint site URL for document management */
  sharepointSiteUrl: string;
  /** SharePoint template type (standard vs custom) */
  sharepointTemplate: 'standard' | 'custom';
}

/** Persisted state for the Investment Accounting Configuration Agent.
 *  Unlike Deal/Portfolio/Loan, IA has separate config and environment action sets. */
export interface IAConfigAgentState {
  agentType: 'ia';
  questionnaire: IAConfigQuestionnaire;
  environmentQuestionnaire: IAEnvironmentQuestionnaire;
  configActions: ConfigAction[];  // Actions from IA-CONFIG-001 through IA-CONFIG-010
  environmentActions: ConfigAction[];  // Actions from environment setup SOEs
  environments: EnvironmentConfigState[];
  dependencies: ConfigDependency[];
  initialized: boolean;
  generatedAt: string;
}

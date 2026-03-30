// ---------------------------------------------------------------------------
// Configuration Automation Types — Phase 1
// Covers PDE-CONFIG-001 through PDE-CONFIG-011 (Everest Front Office)
// ---------------------------------------------------------------------------

/** Questionnaire responses that drive configuration plan generation.
 *  Each field maps 1:1 to a PDE-CONFIG SOE setting. */
export interface ConfigQuestionnaireResponses {
  /** ISO-3166 country name — maps to Everest CountryID via COUNTRY_MAP */
  country: string;
  /** True when Private Debt Everest is a mapped product */
  isDirectLending: boolean;
  /** Financial date filter period */
  financialDateFilter: '3m' | '6m' | '12m' | '24m';
  /** Allow multiple credits per issuer */
  allowMultipleCredits: boolean;
  /** Enable client-defined rating scale */
  enableClientRatings: boolean;
  /** Client rating scale labels (e.g. ['A','B','C','D']) */
  clientRatingScale: string[];
  /** Require a reason when killing a trade */
  requireTradeKillReason: boolean;
  /** Oversell tolerance configuration */
  oversellTolerance: { enabled: boolean; percentage?: number };
  /** Financial rollup settings */
  financialRollup: { annual: boolean; quarterly: boolean; ltm: boolean };
  /** Asset types to configure in the system */
  assetTypes: string[];
}

/** Category of configuration change */
export type ConfigActionCategory =
  | 'rule-expression'
  | 'system-setting'
  | 'template'
  | 'workflow'
  | 'list-item'
  | 'mongodb-config'
  | 'postman-api'
  | 'dmt-template'
  | 'cloud-provision';

/** A single configuration action to apply in Everest */
export interface ConfigAction {
  /** Unique action id within the plan */
  id: string;
  /** Parent SOE id (e.g. PDE-CONFIG-001) */
  soeId: string;
  /** Step number within the SOE */
  stepNum: number;
  /** Action category */
  category: ConfigActionCategory;
  /** Target setting/field name in Everest */
  target: string;
  /** Exact click-by-click navigation path */
  navigationPath: string;
  /** Raw value to apply */
  value: string | number | boolean | string[];
  /** Human-readable display value */
  displayValue: string;
  /** Optional XPath expression or SQL script for programmatic application */
  script?: string;
  /** Verification instruction after applying */
  verification: string;
  /** Additional notes for the implementer */
  notes?: string;
}

/** Environment identifier */
export type ConfigEnvironment = 'DEV' | 'QA' | 'UAT' | 'PROD';

/** Per-action tracking status */
export type ConfigActionStatus = 'pending' | 'applied' | 'verified' | 'skipped';

/** Per-environment tracking state */
export interface EnvironmentConfigState {
  environment: ConfigEnvironment;
  actionStatuses: Record<string, ConfigActionStatus>;
  appliedBy?: string;
  appliedAt?: string;
  notes?: string;
}

/** Dependency between two SOE IDs */
export interface ConfigDependency {
  from: string;
  to: string;
}

/** Full persisted state for Configuration Automation */
export interface ConfigurationAutomationState {
  questionnaire: ConfigQuestionnaireResponses;
  actions: ConfigAction[];
  environments: EnvironmentConfigState[];
  dependencies: ConfigDependency[];
  initialized: boolean;
  generatedAt: string;
}

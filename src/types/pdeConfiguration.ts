// ─── PDE Configuration Questionnaire Types ─────────────────────────────
// Supports the Confluence Appendix A Configuration Questionnaire
// as an interactive React form in the Execute View.

/** Supported question input types */
export type PDEQuestionType =
  | 'text'
  | 'select'
  | 'multiselect'
  | 'boolean'
  | 'number'
  | 'textarea'
  | 'table';

/** Option for select/multiselect questions */
export interface PDEQuestionOption {
  value: string;
  label: string;
}

/** Column definition for table-type questions */
export interface PDETableColumn {
  key: string;
  label: string;
  type: 'text' | 'select' | 'boolean';
  options?: PDEQuestionOption[];
  width?: string;
}

/** A single question in the questionnaire */
export interface PDEQuestion {
  /** Unique ID using dot notation: "section.field" (e.g., "general.country") */
  id: string;
  /** Section key this question belongs to */
  section: string;
  /** Display label / question text */
  label: string;
  /** Input type */
  type: PDEQuestionType;
  /** Available options for select/multiselect */
  options?: PDEQuestionOption[];
  /** Column definitions for table-type questions */
  columns?: PDETableColumn[];
  /** Default value */
  defaultValue?: unknown;
  /** Whether the question must be answered */
  required: boolean;
  /** Help text shown as tooltip */
  helpText?: string;
  /** SOE IDs this question configures (e.g., ["PDE-CONFIG-001"]) */
  mappedSOEs: string[];
  /** Maps to existing ConfigQuestionnaireResponses field name (for sync) */
  configField?: string;
  /** Placeholder text for text/textarea inputs */
  placeholder?: string;
  /** Validation: minimum value for number inputs */
  min?: number;
  /** Validation: maximum value for number inputs */
  max?: number;
}

/** A section grouping related questions */
export interface PDEQuestionSection {
  /** Unique section key (e.g., "general") */
  key: string;
  /** Display title (e.g., "General Information") */
  title: string;
  /** Section description */
  description: string;
  /** Ordered list of questions in this section */
  questions: PDEQuestion[];
}

/** The full questionnaire schema (loaded from JSON) */
export interface PDEConfigSchema {
  version: string;
  productId: string;
  title: string;
  description: string;
  sections: PDEQuestionSection[];
}

/** Stored answers: questionId → value */
export type PDEQuestionnaireAnswers = Record<string, unknown>;

/** Table row for table-type questions */
export type PDETableRow = Record<string, string | boolean>;

/** Questionnaire state persisted in ExecuteState */
export interface PDEConfigurationState {
  /** All answers keyed by question ID */
  answers: PDEQuestionnaireAnswers;
  /** Section keys that have been completed */
  completedSections: string[];
  /** ISO timestamp of last update */
  lastUpdated: string;
  /** Overall questionnaire status */
  status: 'not-started' | 'in-progress' | 'complete';
}

/** Progress stats for display */
export interface PDEQuestionnaireProgress {
  totalSections: number;
  completedSections: number;
  totalQuestions: number;
  answeredQuestions: number;
  percentComplete: number;
  sectionProgress: Record<string, { total: number; answered: number }>;
}

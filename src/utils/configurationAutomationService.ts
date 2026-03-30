import * as XLSX from 'xlsx';
import type {
  ConfigQuestionnaireResponses,
  ConfigAction,
  ConfigActionCategory,
  ConfigEnvironment,
  ConfigActionStatus,
  EnvironmentConfigState,
  ConfigDependency,
  ConfigurationAutomationState,
  SOWImportState,
  PlanningData,
} from '@/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const COUNTRY_MAP: Record<string, number> = {
  us: 1, 'united states': 1,
  uk: 2, 'united kingdom': 2, gb: 2, 'great britain': 2,
  ca: 39, canada: 39,
  fr: 74, france: 74,
  de: 81, germany: 81,
  ie: 104, ireland: 104,
  it: 106, italy: 106,
  au: 14, australia: 14,
  jp: 109, japan: 109,
  sg: 196, singapore: 196,
  hk: 97, 'hong kong': 97,
  nl: 152, netherlands: 152,
  ch: 41, switzerland: 41,
  lu: 126, luxembourg: 126,
  br: 31, brazil: 31,
  mx: 142, mexico: 142,
  in: 100, india: 100,
  kr: 116, 'south korea': 116,
  za: 197, 'south africa': 197,
  se: 210, sweden: 210,
  no: 162, norway: 162,
  dk: 57, denmark: 57,
  fi: 72, finland: 72,
  be: 21, belgium: 21,
  es: 67, spain: 67,
  pt: 177, portugal: 177,
  at: 15, austria: 15,
  nz: 153, 'new zealand': 153,
  il: 105, israel: 105,
  ae: 225, uae: 225, 'united arab emirates': 225,
};

const DEFAULT_ASSET_TYPES: string[] = [
  'Loan', 'Bond', 'Revolver', 'Delayed Draw Term Loan', 'Letter of Credit',
];

/** Dependency edges: `from` must complete before `to` can start. */
const CONFIG_DEPENDENCIES: ConfigDependency[] = [
  // 003 depends on 002
  { from: 'PDE-CONFIG-002', to: 'PDE-CONFIG-003' },
  // 004 depends on 003
  { from: 'PDE-CONFIG-003', to: 'PDE-CONFIG-004' },
  // 005–011 each depend on 001
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-005' },
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-006' },
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-007' },
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-008' },
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-009' },
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-010' },
  { from: 'PDE-CONFIG-001', to: 'PDE-CONFIG-011' },
];

const ALL_ENVIRONMENTS: readonly ConfigEnvironment[] = ['DEV', 'QA', 'UAT', 'PROD'];

// ---------------------------------------------------------------------------
// Helpers (private)
// ---------------------------------------------------------------------------

const timestamp = (): string => new Date().toISOString().split('T')[0];

const sanitizeFilename = (name: string): string =>
  (name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');

function lookupCountryId(country: string): number | null {
  const normalized = country.toLowerCase().trim();
  return COUNTRY_MAP[normalized] ?? null;
}

// ---------------------------------------------------------------------------
// A. Derive Questionnaire Defaults from SOW
// ---------------------------------------------------------------------------

function deriveQuestionnaireDefaults(
  sowImport: SOWImportState,
  _planningData: PlanningData,
): ConfigQuestionnaireResponses {
  // Detect country from client name
  let detectedCountry = 'United States';
  if (sowImport.client?.name) {
    const lower = sowImport.client.name.toLowerCase();
    for (const key of Object.keys(COUNTRY_MAP)) {
      if (key.length > 2 && lower.includes(key)) {
        detectedCountry = key.charAt(0).toUpperCase() + key.slice(1);
        break;
      }
    }
  }

  // Detect Direct Lending from mapped products
  const isDirectLending = (sowImport.mappedProducts || []).some(p => {
    const pid = (p.platformId || '').toLowerCase();
    const sn = (p.sowName || '').toLowerCase();
    return pid.includes('pde') || pid.includes('private debt')
      || sn.includes('pde') || sn.includes('private debt');
  });

  return {
    country: detectedCountry,
    isDirectLending,
    financialDateFilter: '12m',
    allowMultipleCredits: true,
    enableClientRatings: false,
    clientRatingScale: [],
    requireTradeKillReason: true,
    oversellTolerance: { enabled: false },
    financialRollup: { annual: true, quarterly: false, ltm: true },
    assetTypes: [...DEFAULT_ASSET_TYPES],
  };
}

// ---------------------------------------------------------------------------
// B. Generate Configuration Plan
// ---------------------------------------------------------------------------

function generateConfigurationPlan(
  questionnaire: ConfigQuestionnaireResponses,
): ConfigAction[] {
  const actions: ConfigAction[] = [];
  const countryId = lookupCountryId(questionnaire.country) ?? 1;

  // PDE-CONFIG-001: Default Country
  actions.push({
    id: 'config-001-1',
    soeId: 'PDE-CONFIG-001',
    stepNum: 1,
    category: 'rule-expression',
    target: 'DefaultCountry',
    navigationPath: 'Tools \u2192 Rule Expressions \u2192 Search "DefaultCountry" \u2192 Edit',
    value: countryId,
    displayValue: `${questionnaire.country} (ID: ${countryId})`,
    script: `bms:getListItemID('Country', '${questionnaire.country}')`,
    verification: 'Create a new company and verify the Country field defaults correctly',
  });

  // PDE-CONFIG-002: Default Financial Template
  const template = questionnaire.isDirectLending ? 'Middle Market' : 'Standard';
  actions.push({
    id: 'config-002-1',
    soeId: 'PDE-CONFIG-002',
    stepNum: 1,
    category: 'template',
    target: 'DefaultFinancialTemplate',
    navigationPath: 'Tools \u2192 Templates \u2192 Financial Templates \u2192 Set Default',
    value: template,
    displayValue: template,
    verification: 'Create a new asset and verify the financial template auto-applies',
    notes: 'Middle Market template includes EBITDA, Revenue, Leverage fields required for Direct Lending',
  });

  // PDE-CONFIG-003: Is Direct Lending Flag
  actions.push({
    id: 'config-003-1',
    soeId: 'PDE-CONFIG-003',
    stepNum: 1,
    category: 'rule-expression',
    target: 'IsDirectLending',
    navigationPath: 'Tools \u2192 Rule Expressions \u2192 Search "IsDirectLending" \u2192 Edit',
    value: questionnaire.isDirectLending,
    displayValue: questionnaire.isDirectLending
      ? 'true() \u2014 Direct Lending enabled'
      : 'false() \u2014 Direct Lending disabled',
    script: questionnaire.isDirectLending ? 'true()' : 'false()',
    verification: 'Verify pipeline and workflow screens show Direct Lending specific fields',
  });

  // PDE-CONFIG-004: Portfolio Type Default
  const portfolioType = questionnaire.isDirectLending ? 'Direct Lending' : 'Syndicated';
  actions.push({
    id: 'config-004-1',
    soeId: 'PDE-CONFIG-004',
    stepNum: 1,
    category: 'workflow',
    target: 'PortfolioTypeDefault',
    navigationPath: 'Tools \u2192 Workflows \u2192 Portfolio Creation \u2192 Default Values tab',
    value: portfolioType,
    displayValue: portfolioType,
    verification: 'Create a new portfolio via workflow and verify the Type field defaults correctly',
  });

  // PDE-CONFIG-005: Financial Date Filter
  actions.push({
    id: 'config-005-1',
    soeId: 'PDE-CONFIG-005',
    stepNum: 1,
    category: 'system-setting',
    target: 'DefaultFinancialDateFilter',
    navigationPath: 'Tools \u2192 System Settings \u2192 Financial \u2192 Date Filter Default',
    value: questionnaire.financialDateFilter,
    displayValue: `${questionnaire.financialDateFilter} rolling period`,
    verification: 'Open a credit financial tab and verify the date filter defaults to the configured period',
  });

  // PDE-CONFIG-006: Multiple Credits Per Issuer
  actions.push({
    id: 'config-006-1',
    soeId: 'PDE-CONFIG-006',
    stepNum: 1,
    category: 'system-setting',
    target: 'AllowMultipleCreditsPerIssuer',
    navigationPath: 'Tools \u2192 System Settings \u2192 Credit \u2192 Allow Multiple Credits',
    value: questionnaire.allowMultipleCredits,
    displayValue: questionnaire.allowMultipleCredits ? 'Enabled' : 'Disabled',
    verification: 'Navigate to an issuer and verify ability to create multiple credit records',
  });

  // PDE-CONFIG-007: Client Ratings (1 or 2 actions)
  actions.push({
    id: 'config-007-1',
    soeId: 'PDE-CONFIG-007',
    stepNum: 1,
    category: 'system-setting',
    target: 'EnableClientRatings',
    navigationPath: 'Tools \u2192 System Settings \u2192 Ratings \u2192 Enable Client Rating Scale',
    value: questionnaire.enableClientRatings,
    displayValue: questionnaire.enableClientRatings ? 'Enabled' : 'Disabled',
    verification: 'Verify the Client Rating field appears on credit and asset detail views',
  });

  if (questionnaire.enableClientRatings && questionnaire.clientRatingScale.length > 0) {
    actions.push({
      id: 'config-007-2',
      soeId: 'PDE-CONFIG-007',
      stepNum: 2,
      category: 'list-item',
      target: 'ClientRatingScale',
      navigationPath: 'Tools \u2192 List Manager \u2192 Ratings \u2192 Client Rating \u2192 Add Items',
      value: questionnaire.clientRatingScale,
      displayValue: questionnaire.clientRatingScale.join(', '),
      verification: 'Open the Client Rating dropdown on a credit and verify all scale items are present',
    });
  }

  // PDE-CONFIG-008: Trade Kill Reason
  actions.push({
    id: 'config-008-1',
    soeId: 'PDE-CONFIG-008',
    stepNum: 1,
    category: 'system-setting',
    target: 'RequireTradeKillReason',
    navigationPath: 'Tools \u2192 System Settings \u2192 Trade \u2192 Require Kill Reason',
    value: questionnaire.requireTradeKillReason,
    displayValue: questionnaire.requireTradeKillReason ? 'Required' : 'Optional',
    verification: 'Kill a trade and verify the reason field is required/optional as configured',
  });

  // PDE-CONFIG-009: Oversell Tolerance
  const oversellPct = questionnaire.oversellTolerance.enabled
    ? (questionnaire.oversellTolerance.percentage ?? 0)
    : 0;
  actions.push({
    id: 'config-009-1',
    soeId: 'PDE-CONFIG-009',
    stepNum: 1,
    category: 'system-setting',
    target: 'OversellTolerance',
    navigationPath: 'Tools \u2192 System Settings \u2192 Trade \u2192 Oversell Tolerance',
    value: oversellPct,
    displayValue: questionnaire.oversellTolerance.enabled
      ? `${oversellPct}% tolerance`
      : 'Disabled (0%)',
    verification: 'Attempt to oversell a position and verify the tolerance threshold is enforced',
  });

  // PDE-CONFIG-010: Financial Rollup (store as display string since value must be primitive/string[])
  const rollupParts = [
    questionnaire.financialRollup.annual ? 'Annual' : null,
    questionnaire.financialRollup.quarterly ? 'Quarterly' : null,
    questionnaire.financialRollup.ltm ? 'LTM' : null,
  ].filter((v): v is string => v !== null);
  actions.push({
    id: 'config-010-1',
    soeId: 'PDE-CONFIG-010',
    stepNum: 1,
    category: 'system-setting',
    target: 'FinancialRollupSettings',
    navigationPath: 'Tools \u2192 System Settings \u2192 Financial \u2192 Rollup Configuration',
    value: rollupParts,
    displayValue: rollupParts.join(', '),
    verification: 'Open a credit with financial data and verify rollup columns match configuration',
  });

  // PDE-CONFIG-011: Asset Types
  actions.push({
    id: 'config-011-1',
    soeId: 'PDE-CONFIG-011',
    stepNum: 1,
    category: 'list-item',
    target: 'AssetTypes',
    navigationPath: 'Tools \u2192 List Manager \u2192 Asset \u2192 Asset Type \u2192 Configure Items',
    value: questionnaire.assetTypes,
    displayValue: questionnaire.assetTypes.join(', '),
    verification: 'Create a new asset and verify all configured asset types appear in the dropdown',
  });

  return actions;
}

// ---------------------------------------------------------------------------
// C. Filtering & Ordering
// ---------------------------------------------------------------------------

function getActionsForSOE(actions: ConfigAction[], soeId: string): ConfigAction[] {
  return actions.filter(a => a.soeId === soeId);
}

function getActionsByCategory(actions: ConfigAction[], category: ConfigActionCategory): ConfigAction[] {
  return actions.filter(a => a.category === category);
}

/** Topological sort via Kahn's algorithm on the SOE dependency DAG. */
function getOrderedActions(
  actions: ConfigAction[],
  dependencies: ConfigDependency[],
): ConfigAction[] {
  const soeIds = new Set(actions.map(a => a.soeId));
  const adjacency: Record<string, string[]> = {};
  const inDegree: Record<string, number> = {};

  for (const id of soeIds) {
    adjacency[id] = [];
    inDegree[id] = 0;
  }

  for (const dep of dependencies) {
    if (soeIds.has(dep.from) && soeIds.has(dep.to)) {
      adjacency[dep.from].push(dep.to);
      inDegree[dep.to]++;
    }
  }

  // Kahn's algorithm
  const queue: string[] = [];
  for (const id of soeIds) {
    if (inDegree[id] === 0) queue.push(id);
  }

  const sorted: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    sorted.push(current);
    for (const neighbor of adjacency[current]) {
      inDegree[neighbor]--;
      if (inDegree[neighbor] === 0) queue.push(neighbor);
    }
  }

  // Cycle detected — return original order
  if (sorted.length !== soeIds.size) return actions;

  // Group actions by SOE, maintain stepNum order within each SOE
  const bySoe: Record<string, ConfigAction[]> = {};
  for (const a of actions) {
    (bySoe[a.soeId] ||= []).push(a);
  }
  for (const id of Object.keys(bySoe)) {
    bySoe[id].sort((a, b) => a.stepNum - b.stepNum);
  }

  const result: ConfigAction[] = [];
  for (const id of sorted) {
    if (bySoe[id]) result.push(...bySoe[id]);
  }
  return result;
}

// ---------------------------------------------------------------------------
// D. Initialize Configuration Automation State
// ---------------------------------------------------------------------------

function initializeConfigurationAutomation(
  sowImport: SOWImportState,
  planningData: PlanningData,
  questionnaire: ConfigQuestionnaireResponses,
): ConfigurationAutomationState {
  const actions = generateConfigurationPlan(questionnaire);

  const pendingStatuses: Record<string, ConfigActionStatus> = {};
  for (const a of actions) {
    pendingStatuses[a.id] = 'pending';
  }

  const environments: EnvironmentConfigState[] = ALL_ENVIRONMENTS.map(env => ({
    environment: env,
    actionStatuses: { ...pendingStatuses },
  }));

  return {
    questionnaire,
    actions,
    environments,
    dependencies: CONFIG_DEPENDENCIES,
    initialized: true,
    generatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// E. Export Configuration Package (XLSX)
// ---------------------------------------------------------------------------

function exportConfigurationPackage(
  state: ConfigurationAutomationState,
  clientName: string,
): void {
  const wb = XLSX.utils.book_new();
  const ts = timestamp();

  // Sheet 1: Configuration Plan
  const planRows: unknown[][] = [
    ['SOE ID', 'TARGET', 'CATEGORY', 'VALUE', 'NAVIGATION PATH', 'VERIFICATION', 'NOTES'],
  ];
  for (const a of state.actions) {
    const val = Array.isArray(a.value) ? a.value.join(', ') : String(a.value);
    planRows.push([a.soeId, a.target, a.category, val, a.navigationPath, a.verification, a.notes || '']);
  }
  const ws1 = XLSX.utils.aoa_to_sheet(planRows);
  ws1['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 30 }, { wch: 50 }, { wch: 50 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, ws1, 'Configuration Plan');

  // Sheet 2: Scripts
  const scriptActions = state.actions.filter(a => a.script);
  const scriptRows: unknown[][] = [
    ['SOE ID', 'TARGET', 'SCRIPT TYPE', 'SCRIPT'],
  ];
  for (const a of scriptActions) {
    scriptRows.push([a.soeId, a.target, a.category, a.script || '']);
  }
  const ws2 = XLSX.utils.aoa_to_sheet(scriptRows);
  ws2['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 18 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(wb, ws2, 'Scripts');

  // Sheet 3: Verification Checklist
  const envHeaders: string[] = [];
  for (const env of ALL_ENVIRONMENTS) {
    envHeaders.push(`${env} STATUS`, `${env} NOTES`);
  }
  const checkRows: unknown[][] = [
    ['SOE ID', 'TARGET', 'VERIFICATION', ...envHeaders],
  ];
  for (const a of state.actions) {
    const envCells: string[] = [];
    for (const envState of state.environments) {
      envCells.push(envState.actionStatuses[a.id] || 'pending');
      envCells.push(envState.notes || '');
    }
    checkRows.push([a.soeId, a.target, a.verification, ...envCells]);
  }
  const ws3 = XLSX.utils.aoa_to_sheet(checkRows);
  XLSX.utils.book_append_sheet(wb, ws3, 'Verification Checklist');

  // Sheet 4: Summary
  const summaryRows: unknown[][] = [
    ['CONFIGURATION AUTOMATION SUMMARY'],
    [''],
    ['Generated Date', ts],
    ['Client Name', clientName],
    [''],
    ['PLAN OVERVIEW'],
    ['Total Actions', state.actions.length],
    ['Rule Expressions', getActionsByCategory(state.actions, 'rule-expression').length],
    ['System Settings', getActionsByCategory(state.actions, 'system-setting').length],
    ['Templates', getActionsByCategory(state.actions, 'template').length],
    ['Workflows', getActionsByCategory(state.actions, 'workflow').length],
    ['List Items', getActionsByCategory(state.actions, 'list-item').length],
    [''],
    ['ENVIRONMENT PROGRESS'],
  ];
  for (const envState of state.environments) {
    const verified = Object.values(envState.actionStatuses).filter(s => s === 'verified').length;
    summaryRows.push([envState.environment, `${verified}/${state.actions.length} verified`]);
  }
  const ws4 = XLSX.utils.aoa_to_sheet(summaryRows);
  ws4['!cols'] = [{ wch: 30 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, ws4, 'Summary');

  const filename = `${sanitizeFilename(clientName)}_Configuration_Plan_${ts}.xlsx`;
  XLSX.writeFile(wb, filename);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const ConfigurationAutomationService = {
  deriveQuestionnaireDefaults,
  generateConfigurationPlan,
  getActionsForSOE,
  getActionsByCategory,
  getOrderedActions,
  initializeConfigurationAutomation,
  exportConfigurationPackage,
};

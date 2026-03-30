// ---------------------------------------------------------------------------
// Core Configuration Service (Phase 2)
// Unified orchestration layer for Deal, Portfolio, and Loan configuration agents
// Covers PD-DEAL-001 through PD-DEAL-005, PD-FUND-001 through PD-FUND-005,
// PD-LOAN-001 through PD-LOAN-005
// ---------------------------------------------------------------------------

import type {
  SOWImportState,
  PlanningData,
  CoreConfigurationState,
  DealConfigQuestionnaire,
  PortfolioConfigQuestionnaire,
  LoanConfigQuestionnaire,
  IAConfigQuestionnaire,
  IAEnvironmentQuestionnaire,
  IAConfigAgentState,
  ConfigAction,
  ConfigDependency,
  ConfigEnvironment,
  EnvironmentConfigState,
} from '@/types';
import {
  deriveDealDefaults,
  generateDealConfigPlan,
  getDealDependencies,
} from './modules/dealConfigModule';
import {
  derivePortfolioDefaults,
  generatePortfolioConfigPlan,
  getPortfolioDependencies,
} from './modules/portfolioConfigModule';
import {
  deriveLoanDefaults,
  generateLoanConfigPlan,
  getLoanDependencies,
} from './modules/loanConfigModule';
import {
  deriveIADefaults,
  deriveIAEnvironmentDefaults,
  generateIAConfigPlan,
  generateIAEnvironmentPlan,
  getIADependencies,
} from './modules/iaConfigModule';
import * as XLSX from 'xlsx';

// ---------------------------------------------------------------------------
// Cross-Agent Dependencies
// These define execution order across agent boundaries
// ---------------------------------------------------------------------------

const CROSS_AGENT_DEPENDENCIES: ConfigDependency[] = [
  // Deal Workflows must be configured before Portfolio Hierarchy
  // (portfolio needs to understand deal structure)
  { from: 'PD-DEAL-002', to: 'PD-FUND-002' },

  // Fund Structures must be configured before Loan Booking
  // (loans are booked against fund structures)
  { from: 'PD-FUND-001', to: 'PD-LOAN-001' },

  // Facility Types must be configured before Interest Calculations
  // (interest calc depends on facility type configuration)
  { from: 'PD-FUND-004', to: 'PD-LOAN-002' },

  // Fund Structures inform IA Global Settings
  { from: 'PD-FUND-001', to: 'IA-CONFIG-001' },

  // Interest Calculations inform IA Base Rates
  { from: 'PD-LOAN-002', to: 'IA-CONFIG-003' },

  // Payment Processing informs IA Fee Setup
  { from: 'PD-LOAN-003', to: 'IA-CONFIG-004' },
];

// ---------------------------------------------------------------------------
// Topological Sort (Kahn's Algorithm)
// Shared utility for resolving dependency order across all agents
// ---------------------------------------------------------------------------

/**
 * Performs topological sort on ConfigAction items using dependency graph.
 * Implements Kahn's algorithm to detect cycles and order actions.
 *
 * @param actions - Array of configuration actions to sort
 * @param dependencies - Array of dependencies defining execution order
 * @returns Sorted ConfigAction array, or original if cycle detected
 */
function getOrderedActions(
  actions: ConfigAction[],
  dependencies: ConfigDependency[]
): ConfigAction[] {
  // Build adjacency list and in-degree map
  const adjacencyList = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  // Initialize all action SOE IDs
  const soeIds = new Set(actions.map((a) => a.soeId));
  soeIds.forEach((soeId) => {
    adjacencyList.set(soeId, []);
    inDegree.set(soeId, 0);
  });

  // Build graph from dependencies
  dependencies.forEach((dep) => {
    if (soeIds.has(dep.from) && soeIds.has(dep.to)) {
      const neighbors = adjacencyList.get(dep.from) || [];
      neighbors.push(dep.to);
      adjacencyList.set(dep.from, neighbors);
      inDegree.set(dep.to, (inDegree.get(dep.to) || 0) + 1);
    }
  });

  // Kahn's algorithm: queue all nodes with in-degree 0
  const queue: string[] = [];
  inDegree.forEach((degree, soeId) => {
    if (degree === 0) {
      queue.push(soeId);
    }
  });

  const sorted: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    sorted.push(current);

    // Decrement in-degree of neighbors
    const neighbors = adjacencyList.get(current) || [];
    neighbors.forEach((neighbor) => {
      inDegree.set(neighbor, (inDegree.get(neighbor) || 0) - 1);
      if (inDegree.get(neighbor) === 0) {
        queue.push(neighbor);
      }
    });
  }

  // Check for cycle: if sorted size < total size, cycle detected
  if (sorted.length < soeIds.size) {
    if (process.env.NODE_ENV === 'development') {
      console.warn(
        'Circular dependency detected in configuration actions. Returning original order.'
      );
    }
    return actions;
  }

  // Group actions by SOE and sort by stepNum within each SOE
  const actionsBySOE = new Map<string, ConfigAction[]>();
  actions.forEach((action) => {
    if (!actionsBySOE.has(action.soeId)) {
      actionsBySOE.set(action.soeId, []);
    }
    actionsBySOE.get(action.soeId)!.push(action);
  });

  // Sort actions within each SOE by stepNum
  actionsBySOE.forEach((soeActions) => {
    soeActions.sort((a, b) => a.stepNum - b.stepNum);
  });

  // Flatten result in sorted order
  const result: ConfigAction[] = [];
  sorted.forEach((soeId) => {
    const soeActions = actionsBySOE.get(soeId) || [];
    result.push(...soeActions);
  });

  return result;
}

// ---------------------------------------------------------------------------
// Environment Initialization
// Creates environment tracking state for all actions
// ---------------------------------------------------------------------------

/**
 * Creates environment configuration states (DEV, QA, UAT, PROD)
 * with all action IDs initialized to 'pending' status.
 *
 * @param actions - Array of configuration actions
 * @returns Array of EnvironmentConfigState for each environment
 */
function createEnvironments(actions: ConfigAction[]): EnvironmentConfigState[] {
  const environments: ConfigEnvironment[] = ['DEV', 'QA', 'UAT', 'PROD'];
  const actionStatuses: Record<string, 'pending'> = {};

  // Initialize all action IDs to pending
  actions.forEach((action) => {
    actionStatuses[action.id] = 'pending';
  });

  return environments.map((environment) => ({
    environment,
    actionStatuses: { ...actionStatuses },
  }));
}

// ---------------------------------------------------------------------------
// Public API Functions
// ---------------------------------------------------------------------------

/**
 * Derives default questionnaires for all three agents (Deal, Portfolio, Loan)
 * from SOW import and planning data.
 *
 * @param sowImport - SOW import state
 * @param planningData - Planning data
 * @returns Object containing default questionnaires for all three agents
 */
function deriveAllDefaults(sowImport: SOWImportState, planningData: PlanningData) {
  return {
    deal: deriveDealDefaults(sowImport, planningData),
    portfolio: derivePortfolioDefaults(sowImport, planningData),
    loan: deriveLoanDefaults(sowImport, planningData),
    ia: deriveIADefaults(sowImport, planningData),
    iaEnvironment: deriveIAEnvironmentDefaults(sowImport, planningData),
  };
}

/**
 * Initializes core configuration state by orchestrating all three agents.
 * Generates configuration plans, merges dependencies, and creates environments.
 *
 * @param sowImport - SOW import state
 * @param planningData - Planning data
 * @param dealQ - Deal configuration questionnaire
 * @param portfolioQ - Portfolio configuration questionnaire
 * @param loanQ - Loan configuration questionnaire
 * @returns Fully initialized CoreConfigurationState
 */
function initializeCoreConfig(
  sowImport: SOWImportState,
  planningData: PlanningData,
  dealQ: DealConfigQuestionnaire,
  portfolioQ: PortfolioConfigQuestionnaire,
  loanQ: LoanConfigQuestionnaire,
  iaQ?: IAConfigQuestionnaire,
  iaEnvQ?: IAEnvironmentQuestionnaire
): CoreConfigurationState {
  // Generate configuration plans for each agent
  const dealActions = generateDealConfigPlan(dealQ);
  const portfolioActions = generatePortfolioConfigPlan(portfolioQ);
  const loanActions = generateLoanConfigPlan(loanQ);

  // Generate IA configuration plans (if questionnaires provided)
  const iaConfigActions = iaQ ? generateIAConfigPlan(iaQ) : [];
  const iaEnvActions = iaEnvQ ? generateIAEnvironmentPlan(iaEnvQ) : [];

  // Collect dependencies: intra-agent + cross-agent
  const allDependencies: ConfigDependency[] = [
    ...getDealDependencies(),
    ...getPortfolioDependencies(),
    ...getLoanDependencies(),
    ...getIADependencies(),
    ...CROSS_AGENT_DEPENDENCIES,
  ];

  // Merge all actions
  const allActions = [...dealActions, ...portfolioActions, ...loanActions, ...iaConfigActions, ...iaEnvActions];

  // Sort actions by dependency order
  const sortedActions = getOrderedActions(allActions, allDependencies);

  // Create environments
  const environments = createEnvironments(sortedActions);

  // Log in dev mode
  if (process.env.NODE_ENV === 'development') {
    console.log('[CoreConfigService] Initialized core configuration:', {
      dealActions: dealActions.length,
      portfolioActions: portfolioActions.length,
      loanActions: loanActions.length,
      iaConfigActions: iaConfigActions.length,
      iaEnvActions: iaEnvActions.length,
      totalActions: sortedActions.length,
      totalDependencies: allDependencies.length,
    });
  }

  return {
    agents: {
      deal: {
        agentType: 'deal',
        questionnaire: dealQ,
        actions: dealActions,
        environments: environments.map((env) => ({
          ...env,
          actionStatuses: Object.fromEntries(
            dealActions.map((a) => [a.id, 'pending' as const])
          ),
        })),
        dependencies: getDealDependencies(),
        initialized: true,
        generatedAt: new Date().toISOString(),
      },
      portfolio: {
        agentType: 'portfolio',
        questionnaire: portfolioQ,
        actions: portfolioActions,
        environments: environments.map((env) => ({
          ...env,
          actionStatuses: Object.fromEntries(
            portfolioActions.map((a) => [a.id, 'pending' as const])
          ),
        })),
        dependencies: getPortfolioDependencies(),
        initialized: true,
        generatedAt: new Date().toISOString(),
      },
      loan: {
        agentType: 'loan',
        questionnaire: loanQ,
        actions: loanActions,
        environments: environments.map((env) => ({
          ...env,
          actionStatuses: Object.fromEntries(
            loanActions.map((a) => [a.id, 'pending' as const])
          ),
        })),
        dependencies: getLoanDependencies(),
        initialized: true,
        generatedAt: new Date().toISOString(),
      },
      ia: iaQ ? {
        agentType: 'ia' as const,
        questionnaire: iaQ,
        environmentQuestionnaire: iaEnvQ || {
          devEnvironment: '',
          qaEnvironment: '',
          uatCloudProvider: 'azure' as const,
          prodCloudProvider: 'azure' as const,
          adoOrgUrl: '',
          adoProjectName: '',
          sharepointSiteUrl: '',
          sharepointTemplate: 'standard' as const,
        },
        configActions: iaConfigActions,
        environmentActions: iaEnvActions,
        environments: environments.map((env) => ({
          ...env,
          actionStatuses: Object.fromEntries(
            [...iaConfigActions, ...iaEnvActions].map((a) => [a.id, 'pending' as const])
          ),
        })),
        dependencies: getIADependencies(),
        initialized: true,
        generatedAt: new Date().toISOString(),
      } : undefined,
    },
    initialized: true,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Returns merged array of all actions across all agents.
 *
 * @param state - Core configuration state
 * @returns Array of all ConfigAction items
 */
function getAllActions(state: CoreConfigurationState): ConfigAction[] {
  const actions: ConfigAction[] = [];
  if (state.agents.deal) actions.push(...state.agents.deal.actions);
  if (state.agents.portfolio) actions.push(...state.agents.portfolio.actions);
  if (state.agents.loan) actions.push(...state.agents.loan.actions);
  if (state.agents.ia) {
    actions.push(...state.agents.ia.configActions);
    actions.push(...state.agents.ia.environmentActions);
  }
  return actions;
}

/**
 * Returns merged array of all dependencies (intra-agent + cross-agent).
 *
 * @returns Array of all ConfigDependency items
 */
function getAllDependencies(): ConfigDependency[] {
  return [
    ...getDealDependencies(),
    ...getPortfolioDependencies(),
    ...getLoanDependencies(),
    ...getIADependencies(),
    ...CROSS_AGENT_DEPENDENCIES,
  ];
}

/**
 * Exports core configuration package as multi-sheet XLSX workbook.
 * Creates sheets for each agent, environment status, and summary metrics.
 *
 * @param state - Core configuration state
 * @param clientName - Client name for file naming
 */
function exportCoreConfigPackage(state: CoreConfigurationState, clientName: string): void {
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Deal Configuration
  if (state.agents.deal) {
    const dealData: any[] = [
      [
        'SOE ID',
        'Step',
        'Category',
        'Target',
        'Navigation Path',
        'Value',
        'Verification',
        'Script',
      ],
    ];

    state.agents.deal.actions.forEach((action) => {
      dealData.push([
        action.soeId,
        action.stepNum,
        action.category,
        action.target,
        action.navigationPath,
        typeof action.value === 'object'
          ? JSON.stringify(action.value)
          : String(action.value),
        action.verification,
        action.script || '',
      ]);
    });

    const dealSheet = XLSX.utils.aoa_to_sheet(dealData);
    XLSX.utils.book_append_sheet(workbook, dealSheet, 'Deal Config');
  }

  // Sheet 2: Portfolio Configuration
  if (state.agents.portfolio) {
    const portfolioData: any[] = [
      [
        'SOE ID',
        'Step',
        'Category',
        'Target',
        'Navigation Path',
        'Value',
        'Verification',
        'Script',
      ],
    ];

    state.agents.portfolio.actions.forEach((action) => {
      portfolioData.push([
        action.soeId,
        action.stepNum,
        action.category,
        action.target,
        action.navigationPath,
        typeof action.value === 'object'
          ? JSON.stringify(action.value)
          : String(action.value),
        action.verification,
        action.script || '',
      ]);
    });

    const portfolioSheet = XLSX.utils.aoa_to_sheet(portfolioData);
    XLSX.utils.book_append_sheet(workbook, portfolioSheet, 'Portfolio Config');
  }

  // Sheet 3: Loan Configuration
  if (state.agents.loan) {
    const loanData: any[] = [
      [
        'SOE ID',
        'Step',
        'Category',
        'Target',
        'Navigation Path',
        'Value',
        'Verification',
        'Script',
      ],
    ];

    state.agents.loan.actions.forEach((action) => {
      loanData.push([
        action.soeId,
        action.stepNum,
        action.category,
        action.target,
        action.navigationPath,
        typeof action.value === 'object'
          ? JSON.stringify(action.value)
          : String(action.value),
        action.verification,
        action.script || '',
      ]);
    });

    const loanSheet = XLSX.utils.aoa_to_sheet(loanData);
    XLSX.utils.book_append_sheet(workbook, loanSheet, 'Loan Config');
  }

  // Sheet 4: IA Configuration
  if (state.agents.ia) {
    const iaData: any[] = [
      [
        'SOE ID',
        'Step',
        'Category',
        'Target',
        'Navigation Path',
        'Value',
        'Verification',
        'Script',
      ],
    ];

    [...state.agents.ia.configActions, ...state.agents.ia.environmentActions].forEach((action) => {
      iaData.push([
        action.soeId,
        action.stepNum,
        action.category,
        action.target,
        action.navigationPath,
        typeof action.value === 'object'
          ? JSON.stringify(action.value)
          : String(action.value),
        action.verification,
        action.script || '',
      ]);
    });

    const iaSheet = XLSX.utils.aoa_to_sheet(iaData);
    XLSX.utils.book_append_sheet(workbook, iaSheet, 'IA Config');
  }

  // Sheet 6: Environment Status (merged across all agents)
  const environmentData: any[] = [
    ['Action ID', 'SOE ID', 'Target', 'DEV Status', 'QA Status', 'UAT Status', 'PROD Status'],
  ];

  const allActions = getAllActions(state);
  allActions.forEach((action) => {
    const row = [action.id, action.soeId, action.target];

    // Get status from each environment
    const environments: ConfigEnvironment[] = ['DEV', 'QA', 'UAT', 'PROD'];
    const allEnvs: EnvironmentConfigState[] = [];

    if (state.agents.deal) allEnvs.push(...state.agents.deal.environments);
    if (state.agents.portfolio) allEnvs.push(...state.agents.portfolio.environments);
    if (state.agents.loan) allEnvs.push(...state.agents.loan.environments);
    if (state.agents.ia) allEnvs.push(...state.agents.ia.environments);

    environments.forEach((env) => {
      const envState = allEnvs.find((e) => e.environment === env);
      row.push(envState?.actionStatuses[action.id] || 'pending');
    });

    environmentData.push(row);
  });

  const environmentSheet = XLSX.utils.aoa_to_sheet(environmentData);
  XLSX.utils.book_append_sheet(workbook, environmentSheet, 'Environment Status');

  // Sheet 7: Summary
  const summaryData: any[] = [
    ['Core Configuration Summary'],
    [],
    ['Agent', 'SOE Count', 'Action Count', 'Categories', 'Status'],
  ];

  const agents = [
    { name: 'Deal', state: state.agents.deal },
    { name: 'Portfolio', state: state.agents.portfolio },
    { name: 'Loan', state: state.agents.loan },
  ];

  let totalSOEs = 0;
  let totalActions = 0;

  agents.forEach(({ name, state: agentState }) => {
    if (agentState) {
      const soeIds = new Set(agentState.actions.map((a) => a.soeId));
      const categoryMap = new Map<string, number>();

      agentState.actions.forEach((action) => {
        const count = categoryMap.get(action.category) || 0;
        categoryMap.set(action.category, count + 1);
      });

      const categories = Array.from(categoryMap.entries())
        .map(([cat, count]) => `${cat} (${count})`)
        .join(', ');

      summaryData.push([
        name,
        soeIds.size,
        agentState.actions.length,
        categories,
        'Initialized',
      ]);

      totalSOEs += soeIds.size;
      totalActions += agentState.actions.length;
    }
  });

  // Add IA manually since it has configActions + environmentActions
  if (state.agents.ia) {
    const iaActions = [...state.agents.ia.configActions, ...state.agents.ia.environmentActions];
    const iaSoeIds = new Set(iaActions.map((a) => a.soeId));
    const iaCategoryMap = new Map<string, number>();
    iaActions.forEach((action) => {
      const count = iaCategoryMap.get(action.category) || 0;
      iaCategoryMap.set(action.category, count + 1);
    });
    const iaCategories = Array.from(iaCategoryMap.entries())
      .map(([cat, count]) => `${cat} (${count})`)
      .join(', ');
    summaryData.push(['IA', iaSoeIds.size, iaActions.length, iaCategories, 'Initialized']);
    totalSOEs += iaSoeIds.size;
    totalActions += iaActions.length;
  }

  summaryData.push([]);
  summaryData.push(['TOTAL', totalSOEs, totalActions, '', 'Ready']);
  summaryData.push([]);
  summaryData.push(['Generated', new Date().toISOString()]);

  const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Generate filename
  const dateStr = new Date().toISOString().split('T')[0];
  const filename = `${clientName}_Core_Configuration_Plan_${dateStr}.xlsx`;

  // Write file
  XLSX.writeFile(workbook, filename);

  if (process.env.NODE_ENV === 'development') {
    console.log(`[CoreConfigService] Exported configuration package: ${filename}`);
  }
}

// ---------------------------------------------------------------------------
// Export Service Object with Namespaced Functions
// ---------------------------------------------------------------------------

export const CoreConfigService = {
  // Shared utilities
  deriveAllDefaults,
  initializeCoreConfig,
  getAllActions,
  getAllDependencies,
  getOrderedActions,
  exportCoreConfigPackage,

  // Deal Agent namespace
  deal: {
    deriveDefaults: deriveDealDefaults,
    generatePlan: generateDealConfigPlan,
    getDependencies: getDealDependencies,
    getActionsForSOE: (actions: ConfigAction[], soeId: string) =>
      actions.filter((a) => a.soeId === soeId),
    getActionsByCategory: (actions: ConfigAction[], category: string) =>
      actions.filter((a) => a.category === category),
  },

  // Portfolio Agent namespace
  portfolio: {
    deriveDefaults: derivePortfolioDefaults,
    generatePlan: generatePortfolioConfigPlan,
    getDependencies: getPortfolioDependencies,
    getActionsForSOE: (actions: ConfigAction[], soeId: string) =>
      actions.filter((a) => a.soeId === soeId),
    getActionsByCategory: (actions: ConfigAction[], category: string) =>
      actions.filter((a) => a.category === category),
  },

  // Loan Agent namespace
  loan: {
    deriveDefaults: deriveLoanDefaults,
    generatePlan: generateLoanConfigPlan,
    getDependencies: getLoanDependencies,
    getActionsForSOE: (actions: ConfigAction[], soeId: string) =>
      actions.filter((a) => a.soeId === soeId),
    getActionsByCategory: (actions: ConfigAction[], category: string) =>
      actions.filter((a) => a.category === category),
  },

  // IA Agent namespace
  ia: {
    deriveDefaults: deriveIADefaults,
    deriveEnvironmentDefaults: deriveIAEnvironmentDefaults,
    generateConfigPlan: generateIAConfigPlan,
    generateEnvironmentPlan: generateIAEnvironmentPlan,
    getDependencies: getIADependencies,
    getActionsForSOE: (actions: ConfigAction[], soeId: string) =>
      actions.filter((a) => a.soeId === soeId),
    getActionsByCategory: (actions: ConfigAction[], category: string) =>
      actions.filter((a) => a.category === category),
  },
};

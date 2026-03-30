/**
 * SOW Assembly Service
 *
 * Auto-assembles a SOWDocument from existing scope state, products, SOE library,
 * and SOW import data. No fabrication — all content sourced from existing app data
 * or manual user input. Unknown values are marked as empty strings for user to fill.
 */

import type { ScopingState, Product, SOE, SOWImportState, ScopeDoc } from '@/types';
import { generateArchitectureDiagram, matchLucidChartTemplate } from '@/utils/architectureDiagramService';
import type {
  SOWDocument,
  SOWFeeConfig,
  SOWFeeLineItem,
  SOWScopeItem,
  SOWIntegrationItem,
  SOWRiskAssumption,
  SOWDataFlow,
  SOWEntity,
  SOWStatus,
  EstimationComplexity,
} from '@/types/sowBuilder';
import sowTemplateDefaults from '@/data/sowTemplateDefaults.json';

// ─── Helpers ────────────────────────────────────────────────────

const genId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;

function addDays(dateStr: string, days: number): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function hoursToEffortDays(hours: number): number {
  return Math.round((hours / 8) * 10) / 10; // round to 1 decimal
}

function estimateComplexity(hours: number): EstimationComplexity {
  if (hours <= 16) return 'Low';
  if (hours <= 80) return 'Med';
  return 'High';
}

// ─── Main Assembly Function ─────────────────────────────────────

export function assembleSOWFromScope(
  scopingState: ScopingState,
  products: Product[],
  soeLibrary: SOE[],
  sowImport: SOWImportState,
  scopeDocs?: ScopeDoc[]
): SOWDocument {
  const now = new Date().toISOString();
  const today = now.split('T')[0];

  // Resolve selected products
  const selectedProductIds = Object.keys(scopingState.selectedProducts)
    .filter(id => scopingState.selectedProducts[id]);
  const selectedProducts = selectedProductIds
    .map(id => products.find(p => p.id === id))
    .filter((p): p is Product => p != null);

  // ── Section I: Cover ──────────────────────────────────────────
  const clientLegalName = scopingState.client.name || '';
  const effectiveDate = scopingState.client.targetKickoff || today;
  const expirationDate = addDays(effectiveDate, sowTemplateDefaults.expirationDays);

  // ── Section II: Fees ──────────────────────────────────────────
  const feeConfig: SOWFeeConfig = {
    hourlyRate: sowTemplateDefaults.defaultHourlyRate,
    feeStructure: sowTemplateDefaults.defaultFeeStructure as SOWFeeConfig['feeStructure'],
  };

  const feeLineItems = assembleFeesFromScope(
    scopingState,
    selectedProducts,
    soeLibrary,
    feeConfig
  );

  // ── Section 1.1: Standard Configuration ───────────────────────
  const standardConfigItems = assembleStandardConfig(
    scopingState,
    selectedProducts,
    soeLibrary
  );

  // ── Section 1.2: Additional Configuration ─────────────────────
  const additionalConfigItems = assembleAdditionalConfig(
    scopingState,
    selectedProducts,
    soeLibrary,
    sowImport
  );

  // ── Section 1.3: Standard Integrations ────────────────────────
  const standardIntegrations = assembleIntegrations(
    scopingState,
    products,
    soeLibrary
  );

  // ── Section 2: Data & Architecture ────────────────────────────
  const dataFlows = assembleDataFlows(sowImport, scopingState, products);

  // Generate Mermaid architecture diagram from integration decisions + data flows
  const architectureDiagramMermaid = generateArchitectureDiagram(
    scopingState,
    products,
    scopeDocs || [],
    undefined,  // sowIntegrations — not needed, we use scopingState.integrations
    dataFlows
  );

  // Match a Lucid Chart template based on selected products + active integrations
  const activeIntegrationIds = scopingState.integrations
    .filter(i => i.isInScope && i.integrationType === 'productized' && i.integrationProductId)
    .map(i => i.integrationProductId!);
  const lucidMatch = matchLucidChartTemplate(selectedProductIds, products, activeIntegrationIds);
  const architectureDiagramLucidUrl = lucidMatch.url;
  const architectureDiagramLabel = lucidMatch.label;

  // ── Section 3: Risks & Assumptions ────────────────────────────
  const risksAndAssumptions = assembleRisksAndAssumptions(
    scopingState,
    selectedProducts,
    standardIntegrations
  );

  // ── Entities in Scope ─────────────────────────────────────────
  const entitiesInScope = assembleEntities(scopingState);

  return {
    version: 1,
    lastModified: now,
    status: 'draft' as SOWStatus,
    createdBy: 'System',

    versionHistory: [{
      versionNum: 1,
      timestamp: now,
      author: 'System',
      status: 'draft' as SOWStatus,
      summary: 'Assembled from scoping workflow',
    }],

    timeline: null,

    clientLegalName,
    effectiveDate,
    expirationDate,

    feeConfig,
    feeLineItems,

    standardConfigItems,
    additionalConfigItems,
    standardIntegrations,
    futurePhaseItems: [],
    dataFlows,
    architectureDiagramMermaid,
    architectureDiagramLucidUrl,
    architectureDiagramLabel,
    architectureDiagramNote: '',
    risksAndAssumptions,
    entitiesInScope,
    customItems: [],
    sectionOverrides: {},
    approvalHistory: [],
  };
}

// ─── Fee Assembly ───────────────────────────────────────────────

function assembleFeesFromScope(
  scopingState: ScopingState,
  selectedProducts: Product[],
  soeLibrary: SOE[],
  feeConfig: SOWFeeConfig
): SOWFeeLineItem[] {
  const items: SOWFeeLineItem[] = [];
  let phase = 1;

  for (const product of selectedProducts) {
    const scope = scopingState.productScopes[product.id];
    if (!scope) continue;

    // Sum hours for 'in' components from SOE library
    const productSOEs = soeLibrary.filter(soe => soe.productId === product.id);
    const totalHours = productSOEs.reduce((sum, soe) => sum + (soe.estimatedHours || 0), 0);
    const effortDays = hoursToEffortDays(totalHours);

    // Determine if this is license-bundled (integration products)
    const isIntegration = (product as Product & { family?: string }).family === 'integrations';

    items.push({
      id: genId('fee'),
      item: product.name,
      section: isIntegration ? 'integration' : 'standard',
      estimationComplexity: estimateComplexity(totalHours),
      effortDays,
      phase,
      cost: isIntegration ? 0 : effortDays * 8 * feeConfig.hourlyRate,
      isLicenseBundled: isIntegration,
      notes: '',
    });

    // Add custom component items as separate fee lines
    const customComponents = scope.componentDecisions?.filter(cd => cd.decision === 'custom') || [];
    for (const cc of customComponents) {
      const customHours = cc.customEstimate?.hours || 0;
      items.push({
        id: genId('fee'),
        item: `${product.name} — ${cc.componentName}`,
        section: 'additional',
        estimationComplexity: estimateComplexity(customHours),
        effortDays: hoursToEffortDays(customHours),
        phase,
        cost: hoursToEffortDays(customHours) * 8 * feeConfig.hourlyRate,
        isLicenseBundled: false,
        notes: cc.customEstimate?.description || '',
      });
    }

    phase++;
  }

  return items;
}

// ─── Standard Config (Section 1.1) ──────────────────────────────

function assembleStandardConfig(
  scopingState: ScopingState,
  selectedProducts: Product[],
  soeLibrary: SOE[]
): SOWScopeItem[] {
  const items: SOWScopeItem[] = [];
  let priority = 1;

  // Access template defaults for product config requirements
  const productConfigs = (sowTemplateDefaults as Record<string, unknown>).productConfigRequirements as Record<string, {
    displayName: string;
    configRequirements: string[];
  }> | undefined;

  for (const product of selectedProducts) {
    const scope = scopingState.productScopes[product.id];
    if (!scope) continue;

    // Only 'in' components go to standard config
    const inComponents = scope.componentDecisions?.filter(cd => cd.decision === 'in') || [];
    if (inComponents.length === 0) continue;

    // Use template defaults if available, otherwise fall back to component names
    let configRequirements: string[];
    const productConfig = productConfigs?.[product.id];
    if (productConfig) {
      configRequirements = productConfig.configRequirements;
    } else {
      configRequirements = inComponents.map(cd => cd.componentName);
    }

    // Pull matching SOE titles for source tracking
    const productSOEs = soeLibrary.filter(soe => soe.productId === product.id);
    const sourceSOEIds = productSOEs.map(soe => soe.soeId);

    // Product-specific assumptions
    const productAssumptions = scope.assumptions?.map(a => a.text) || [];

    // Build rich in-scope details from template defaults or component decisions
    const inScopeDetails: string[] = [
      `Includes configuration and setup of the standard ${product.name} Allvue solution, dashboards, and related data panels.`,
    ];
    if (productConfig) {
      // Use granular config requirements from template as in-scope details
      inScopeDetails.push(...productConfig.configRequirements);
    } else {
      // Fall back to component names
      for (const cd of inComponents) {
        inScopeDetails.push(cd.componentName);
      }
    }

    // Build out-of-scope from excluded components and standard defaults
    const outComponents = scope.componentDecisions?.filter(cd => cd.decision === 'out') || [];
    const outOfScopeDetails: string[] = [];
    if (outComponents.length > 0) {
      for (const cd of outComponents) {
        outOfScopeDetails.push(cd.componentName);
      }
    }
    outOfScopeDetails.push('Data migration from legacy systems');
    outOfScopeDetails.push('Custom development or non-standard configuration beyond the items listed above');
    outOfScopeDetails.push('Any functionality not explicitly listed in this section');

    items.push({
      id: genId('std'),
      productName: product.name,
      priority,
      section: 'standard-config',
      configRequirements,
      inScopeDetails,
      outOfScopeDetails,
      assumptions: productAssumptions,
      isEdited: false,
      sourceSOEIds,
    });

    priority++;
  }

  return items;
}

// ─── Additional Config (Section 1.2) ────────────────────────────

function assembleAdditionalConfig(
  scopingState: ScopingState,
  selectedProducts: Product[],
  soeLibrary: SOE[],
  sowImport: SOWImportState
): SOWScopeItem[] {
  const items: SOWScopeItem[] = [];
  let priority = 1;

  // Access template defaults for additional config definitions
  const addlConfigDefaults = (sowTemplateDefaults as Record<string, unknown>).additionalConfigDefaults as Record<string, {
    displayName: string;
    requirementDetails: string[];
  }> | undefined;

  // From custom component decisions
  for (const product of selectedProducts) {
    const scope = scopingState.productScopes[product.id];
    if (!scope) continue;

    const customComponents = scope.componentDecisions?.filter(cd => cd.decision === 'custom') || [];
    for (const cc of customComponents) {
      // Try to match custom component to known additional config defaults
      let inScopeDetails: string[] = [];
      if (addlConfigDefaults) {
        for (const [key, config] of Object.entries(addlConfigDefaults)) {
          if (cc.componentName.toLowerCase().includes(key.toLowerCase())) {
            inScopeDetails = config.requirementDetails;
            break;
          }
        }
      }

      // If no match found or no defaults, use custom estimate description
      if (inScopeDetails.length === 0 && cc.customEstimate?.description) {
        inScopeDetails = [cc.customEstimate.description];
      }

      items.push({
        id: genId('add'),
        productName: product.name,
        priority,
        section: 'additional-config',
        configRequirements: [cc.componentName],
        inScopeDetails,
        outOfScopeDetails: [],
        assumptions: [],
        isEdited: false,
        sourceSOEIds: [],
      });
      priority++;
    }
  }

  // From SOW import custom work items
  if (sowImport.customWork) {
    for (const cw of sowImport.customWork) {
      // Try to match custom work to known additional config defaults
      let inScopeDetails: string[] = [];
      if (addlConfigDefaults && cw.name) {
        for (const [key, config] of Object.entries(addlConfigDefaults)) {
          if (cw.name.toLowerCase().includes(key.toLowerCase())) {
            inScopeDetails = config.requirementDetails;
            break;
          }
        }
      }

      // If no match found or no defaults, use provided description
      if (inScopeDetails.length === 0 && cw.description) {
        inScopeDetails = [cw.description];
      }

      items.push({
        id: genId('add'),
        productName: cw.name || 'Custom Work',
        priority,
        section: 'additional-config',
        configRequirements: [cw.name],
        inScopeDetails,
        outOfScopeDetails: [],
        assumptions: cw.assumptions || [],
        isEdited: false,
        sourceSOEIds: [],
      });
      priority++;
    }
  }

  return items;
}

// ─── Integrations (Section 1.3) ─────────────────────────────────

function assembleIntegrations(
  scopingState: ScopingState,
  products: Product[],
  _soeLibrary: SOE[]
): SOWIntegrationItem[] {
  const items: SOWIntegrationItem[] = [];
  const intDefaults = (sowTemplateDefaults as Record<string, unknown>).integrationDefaults as Record<string, {
    name: string;
    direction: string;
    frequency: string;
    format: string;
    requirementDetails: string[];
  }> | undefined;

  for (const integration of scopingState.integrations) {
    if (!integration.isInScope) continue;

    const sourceProduct = products.find(p => p.id === integration.sourceProductId);
    const targetProduct = products.find(p => p.id === integration.targetProductId);

    // Handle add-on mode: 'third-party' is a virtual source, not a real product
    const isThirdPartySource = integration.sourceProductId === 'third-party';
    if (!isThirdPartySource && !sourceProduct) continue;
    if (!targetProduct) continue;

    const sourceName = isThirdPartySource ? 'Existing System' : sourceProduct!.name;
    const integrationName = `${sourceName} — ${targetProduct.name}`;

    // Look up defaults by target product ID (integration products like INT-001, INT-004)
    const targetDefaults = intDefaults?.[targetProduct.id] || (sourceProduct ? intDefaults?.[sourceProduct.id] : undefined);

    const direction = targetDefaults?.direction || 'Bi-directional';
    const frequency = targetDefaults?.frequency || 'Nightly';
    const format = targetDefaults?.format || 'Standard Allvue File Spec';
    const requirementDetails = targetDefaults?.requirementDetails
      ? [...targetDefaults.requirementDetails]
      : [`${integration.integrationType === 'standard' ? 'Standard' : 'Custom'} integration between ${sourceName} and ${targetProduct.name}.`];

    items.push({
      id: genId('int'),
      integrationName,
      direction,
      frequency,
      format,
      requirementDetails,
      isLicenseBundled: integration.integrationType === 'standard' || integration.integrationType === 'productized',
      isEdited: false,
    });
  }

  return items;
}

// ─── Data Flows (Section 2) ─────────────────────────────────────

/** Default metadata for third-party integration data flows */
const INT_FLOW_DEFAULTS: Record<string, { direction: string; frequency: string; format: string; details: string }> = {
  'INT-001': { direction: 'Inbound', frequency: 'Daily', format: 'API', details: 'Markit LRD reference data and LoanX pricing feed' },
  'INT-002': { direction: 'Inbound', frequency: 'Daily', format: 'API', details: 'Bloomberg DLWS reference data, pricing, and FX rates' },
  'INT-003': { direction: 'Inbound', frequency: 'Daily', format: 'API', details: 'Virtus security master feed' },
  'INT-004': { direction: 'Two-Way', frequency: 'Daily', format: 'SFTP/CSV', details: 'WSO Web: positions inbound, trades outbound' },
  'INT-005': { direction: 'Two-Way', frequency: 'Daily', format: 'SFTP/CSV', details: 'WSO Admin: positions inbound, trades outbound' },
  'INT-006': { direction: 'Two-Way', frequency: 'Daily', format: 'SFTP/CSV', details: 'Virtus BO: settlement inbound, trade export outbound' },
  'INT-007': { direction: 'Two-Way', frequency: 'Real-time', format: 'API', details: 'ClearPar: trade submit outbound, match status inbound' },
  'INT-008': { direction: 'Two-Way', frequency: 'Real-time', format: 'API', details: 'DTCC CTM: trade submit outbound, match status inbound' },
  'INT-009': { direction: 'Two-Way', frequency: 'Real-time', format: 'FIX', details: 'Bloomberg FIX/EMSX: orders outbound, fills inbound' },
  'INT-010': { direction: 'Two-Way', frequency: 'Real-time', format: 'FIX', details: 'FX Connect: FX orders outbound, fills inbound' },
  'INT-011': { direction: 'Two-Way', frequency: 'Real-time', format: 'API', details: 'MarketAxess: RFQ outbound, execution inbound' },
  'INT-012': { direction: 'Two-Way', frequency: 'Real-time', format: 'API', details: 'Octaura: loan orders outbound, execution inbound' },
  'INT-013': { direction: 'Inbound', frequency: 'On-demand', format: 'API', details: 'Claira AI document ingestion and data extraction' },
};

function assembleDataFlows(sowImport: SOWImportState, scopingState?: ScopingState, products?: Product[]): SOWDataFlow[] {
  const flows: SOWDataFlow[] = [];

  // From imported SOW data
  if (sowImport.dataFlows) {
    for (const df of sowImport.dataFlows) {
      flows.push({
        id: genId('df'),
        system: df.thirdParty || '',
        direction: df.direction || 'One-Way',
        frequency: df.frequency || 'Daily',
        format: df.format || '.csv',
        requirementDetails: df.purpose || '',
      });
    }
  }

  // From scoping integrations (third-party / productized)
  if (scopingState && products) {
    for (const integration of scopingState.integrations) {
      if (!integration.isInScope || integration.integrationType !== 'productized') continue;
      const intProductId = integration.integrationProductId;
      if (!intProductId) continue;

      // Skip if already covered by imported SOW
      const intProduct = products.find(p => p.id === intProductId);
      const systemName = intProduct?.name || intProductId;
      if (flows.some(f => f.system === systemName)) continue;

      const defaults = INT_FLOW_DEFAULTS[intProductId];
      flows.push({
        id: genId('df'),
        system: systemName,
        direction: defaults?.direction || 'Inbound',
        frequency: defaults?.frequency || 'Daily',
        format: defaults?.format || 'CSV',
        requirementDetails: integration.notes || defaults?.details || `Third-party integration with ${systemName}.`,
      });
    }
  }

  return flows;
}

// ─── Risks & Assumptions (Section 3) ────────────────────────────

function assembleRisksAndAssumptions(
  scopingState: ScopingState,
  selectedProducts: Product[],
  standardIntegrations: SOWIntegrationItem[]
): SOWRiskAssumption[] {
  const items: SOWRiskAssumption[] = [];
  const productRA = (sowTemplateDefaults as Record<string, unknown>).productSpecificRA as Record<string, {
    category: string;
    items: string[];
  }> | undefined;

  // Start with standard categories from the template defaults
  for (const cat of sowTemplateDefaults.riskAssumptionCategories) {
    items.push({
      id: genId('ra'),
      category: cat.category,
      items: [...cat.standardItems],
      isEdited: false,
    });
  }

  // Add integration-specific items if integrations are in scope
  if (standardIntegrations.length > 0) {
    const integrationCat = items.find(i => i.category === 'Standard Integrations');
    if (integrationCat) {
      const integrationList = standardIntegrations.map(si => si.integrationName);
      integrationCat.items.push(
        `For this implementation the Customer plans to integrate with: ${integrationList.join(', ')}.`
      );
    }
  }

  // Add global assumptions as a separate category
  if (scopingState.globalAssumptions.length > 0) {
    items.push({
      id: genId('ra'),
      category: 'General Project Assumptions',
      items: [...scopingState.globalAssumptions],
      isEdited: false,
    });
  }

  // Add per-product R&A — only when product-specific defaults exist in the template.
  // User-entered assumptions are already captured in "General Project Assumptions" above,
  // so we do NOT duplicate them into each product category.
  for (const product of selectedProducts) {
    const defaultRA = productRA?.[product.id];

    if (defaultRA) {
      // Use rich product-specific defaults from the template only
      items.push({
        id: genId('ra'),
        category: defaultRA.category,
        items: [...defaultRA.items],
        isEdited: false,
      });
    }
    // Products without template R&A defaults do NOT get a separate R&A row —
    // their assumptions are covered by the "General Project Assumptions" category.
  }

  // Add global risks as a category
  if (scopingState.globalRisks.length > 0) {
    items.push({
      id: genId('ra'),
      category: 'Identified Risks',
      items: scopingState.globalRisks.map(r =>
        `[${r.severity.toUpperCase()}] ${r.description}${r.mitigation ? ` — Mitigation: ${r.mitigation}` : ''}`
      ),
      isEdited: false,
    });
  }

  return items;
}

// ─── Entities (Entities in Scope) ───────────────────────────────

function assembleEntities(scopingState: ScopingState): SOWEntity[] {
  const entities: SOWEntity[] = [];

  const fundCount = scopingState.client.fundCount || 0;
  const entityCount = scopingState.client.entityCount || 0;

  // Create summary rows instead of individual placeholders.
  // The official template expects named entities — users should fill these in.
  // We create one summary row per entity type showing the count.
  if (fundCount > 0) {
    entities.push({
      id: genId('ent'),
      entityName: `[${fundCount} Fund(s) — Names TBD]`,
      entityType: 'fund',
      notes: `${fundCount} fund(s) to be configured. Update with actual fund names during Discovery.`,
    });
  }

  if (entityCount > 0) {
    entities.push({
      id: genId('ent'),
      entityName: `[${entityCount} Management Company/ies — Names TBD]`,
      entityType: 'management-company',
      notes: `${entityCount} management company/ies to be configured. Update with actual entity names during Discovery.`,
    });
  }

  return entities;
}

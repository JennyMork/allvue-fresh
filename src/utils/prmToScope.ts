/**
 * PRM → Scope Bridge
 *
 * Converts Prospect Requirements Matcher output into the SOWImportState
 * and PlanningData shapes consumed by the Plan/Scope workflow.
 *
 * Flow:  PRM Results → this bridge → SOWImportState + PlanningData → SOW Review step
 */

import type {
  PRMStructuredRequirements,
  PRMProductMatchMatrix,
  PRMRecommendedBundle,
  PRMCustomRegister,
  PRMCoverageSummary,
} from '@/types/prospectMatcher';

import type {
  SOWImportState,
  PlanningData,
  MappedProduct,
  MappedIntegration,
  CustomWorkItem,
  SOWClient,
  SOWBudget,
} from '@/types';

import { PRM_PRODUCT_CATALOG, PRM_INTEGRATION_REGISTRY } from '@/data/prmReferenceData';

// ─── Product Name → Platform ID Lookup ───────────

/** Build reverse lookup: productName → productId */
const PRODUCT_NAME_TO_ID = new Map<string, string>();
for (const p of PRM_PRODUCT_CATALOG) {
  PRODUCT_NAME_TO_ID.set(p.productName.toLowerCase(), p.productId);
}

/** Build reverse lookup: intCode → integration entry */
const INTEGRATION_LOOKUP = new Map<string, typeof PRM_INTEGRATION_REGISTRY[0]>();
for (const i of PRM_INTEGRATION_REGISTRY) {
  INTEGRATION_LOOKUP.set(i.intCode, i);
  // Also index by productName for fuzzy matching
  INTEGRATION_LOOKUP.set(i.productName.toLowerCase(), i);
}

/** Known product IDs that may come through as matched_sub_product but aren't in PRM_PRODUCT_CATALOG */
const KNOWN_PRODUCT_IDS = new Set([
  'PD', 'PDE', 'PC', 'IA', 'FA', 'CA', 'IR', 'CRM', 'BI', 'NEX', 'BB', 'FF',
  'CBO', 'CLO-COMP', 'FUND-COMP', 'TOM', 'RM', 'PM',
  'FV-AP', 'FV-AUTO', 'FV-CARRY', 'FV-DOC', 'FV-FA', 'FV-FPA', 'FV-IP', 'FV-PERF', 'FV-PIPE', 'FV-PM', 'FV-TREAS',
  'INT-001', 'INT-002', 'INT-003', 'INT-004', 'INT-005', 'INT-006',
  'INT-007', 'INT-008', 'INT-009', 'INT-010', 'INT-011', 'INT-012', 'INT-013',
]);

/** Common product name → ID mappings not in PRM_PRODUCT_CATALOG */
const EXTENDED_NAME_TO_ID: Record<string, string> = {
  'private debt front office': 'PD',
  'private debt': 'PD',
  'investment accounting': 'IA',
  'investor relations': 'IR',
  'consolidated backoffice': 'CBO',
  'borrowing base': 'BB',
  'portfolio monitoring': 'PM',
  'managed services': 'MANAGED', // Sentinel — not a real product
};

/**
 * Resolve a PRM matched_product string to a platform productId.
 * Checks: sub_product ID → known IDs → PRM catalog → extended names → substring.
 */
function resolveProductId(matchedProduct: string | null, subProduct?: string | null): string | null {
  // 1. If sub_product is already a valid product ID, use it directly
  if (subProduct && KNOWN_PRODUCT_IDS.has(subProduct.toUpperCase())) {
    return subProduct.toUpperCase();
  }

  if (!matchedProduct) return null;
  const lower = matchedProduct.toLowerCase().trim();
  const upper = matchedProduct.toUpperCase().trim();

  // 2. Check if matched_product itself is a known product ID (e.g., "PD", "IA")
  if (KNOWN_PRODUCT_IDS.has(upper)) return upper;

  // 3. PRM catalog exact match
  if (PRODUCT_NAME_TO_ID.has(lower)) return PRODUCT_NAME_TO_ID.get(lower)!;

  // 4. Extended name mappings
  if (EXTENDED_NAME_TO_ID[lower]) {
    const id = EXTENDED_NAME_TO_ID[lower];
    return id === 'MANAGED' ? null : id; // Skip managed services sentinel
  }

  // 5. Substring match against PRM catalog
  for (const [name, id] of PRODUCT_NAME_TO_ID.entries()) {
    if (name.includes(lower) || lower.includes(name)) return id;
  }

  // 6. Substring match against extended names
  for (const [name, id] of Object.entries(EXTENDED_NAME_TO_ID)) {
    if (lower.includes(name) || name.includes(lower)) {
      return id === 'MANAGED' ? null : id;
    }
  }

  return null;
}

/**
 * Resolve an integration product name to an intCode / soeId.
 */
function resolveIntegrationId(productName: string): string | null {
  const lower = productName.toLowerCase().trim();
  const entry = INTEGRATION_LOOKUP.get(lower);
  if (entry) return entry.intCode;

  // Fuzzy match on aliases
  for (const int of PRM_INTEGRATION_REGISTRY) {
    for (const alias of int.thirdPartyAliases) {
      if (lower.includes(alias) || alias.includes(lower)) return int.intCode;
    }
  }
  return null;
}

// ─── Availability → Confidence Score ─────────────

function availabilityToConfidence(avail: string): number {
  switch (avail) {
    case 'PROD': return 0.95;
    case 'PARTIAL': return 0.75;
    case 'CONFIG': return 0.60;
    case 'CUSTOM': return 0.40;
    case 'ROADMAP': return 0.30;
    case 'NOT_AVAIL': return 0.10;
    default: return 0.50;
  }
}

// ─── Main Conversion Function ────────────────────

export interface PRMToScopeResult {
  sowImportPatch: Partial<SOWImportState>;
  planningDataPatch: Partial<PlanningData>;
  stats: {
    productsMatched: number;
    integrationsMatched: number;
    customWorkItems: number;
    unmatchedProducts: string[];
  };
}

export function convertPRMToScope(
  structuredReqs: PRMStructuredRequirements,
  matchMatrix: PRMProductMatchMatrix,
  bundle: PRMRecommendedBundle,
  customRegister: PRMCustomRegister,
  coverageSummary: PRMCoverageSummary,
): PRMToScopeResult {
  const ctx = structuredReqs.prospect_context;

  // ─── Build MappedProducts from unique matched products ───
  const productMap = new Map<string, MappedProduct>();
  const unmatchedProducts: string[] = [];

  for (const m of matchMatrix.matches) {
    if (!m.matched_product || m.matched_product === 'N/A') continue;
    // Skip managed services sentinel
    if (m.matched_product.toLowerCase().includes('managed services')) continue;
    const platformId = resolveProductId(m.matched_product, m.matched_sub_product);
    if (!platformId) {
      if (!unmatchedProducts.includes(m.matched_product)) {
        unmatchedProducts.push(m.matched_product);
      }
      continue;
    }
    if (!productMap.has(platformId)) {
      productMap.set(platformId, {
        sowName: m.matched_product,
        platformId,
        confidence: availabilityToConfidence(m.availability),
        matchType: 'prm-matched',
        selected: true,
      });
    }
  }

  // Also pull from recommended bundle core products
  for (const cp of bundle.core_products) {
    const platformId = resolveProductId(cp.product, cp.sub_product);
    if (platformId && !productMap.has(platformId)) {
      productMap.set(platformId, {
        sowName: cp.product,
        platformId,
        confidence: 0.90,
        matchType: 'prm-bundle',
        selected: true,
      });
    }
  }

  const mappedProducts = Array.from(productMap.values());

  // ─── Build MappedIntegrations from bundle integration products ───
  const integrationMap = new Map<string, MappedIntegration>();

  for (const ip of bundle.integration_products) {
    const intCode = ip.int_code || resolveIntegrationId(ip.product);
    if (intCode) {
      const intEntry = INTEGRATION_LOOKUP.get(intCode);
      integrationMap.set(intCode, {
        sowName: ip.product,
        soeId: intCode,
        confidence: 0.85,
        matchType: 'prm-bundle',
        selected: true,
        thirdParties: intEntry?.thirdPartyAliases?.slice(0, 3),
      });
    }
  }

  const mappedIntegrations = Array.from(integrationMap.values());

  // ─── Build CustomWorkItems from custom register ───
  const customWork: CustomWorkItem[] = customRegister.custom_requirements.map(c => ({
    name: c.level_3 || `Custom: ${c.requirement_id}`,
    description: c.recommended_approach || c.notes || '',
    priority: c.estimated_complexity === 'HIGH' ? 1 : c.estimated_complexity === 'MEDIUM' ? 2 : 3,
    effortDays: parseFloat(c.estimated_effort) || 0,
    cost: 0,
    thirdParties: c.dependencies || [],
    risks: [],
    assumptions: [],
    dependencies: c.dependencies || [],
    acceptanceCriteria: c.fit_criterion && c.fit_criterion !== 'TBD'
      ? [c.fit_criterion]
      : [],
  }));

  // Also add managed services as custom work items
  for (const ms of customRegister.managed_services_requirements) {
    customWork.push({
      name: ms.level_3 || `Managed Service: ${ms.requirement_id}`,
      description: ms.recommended_approach || ms.notes || '',
      priority: 2,
      effortDays: 0,
      cost: 0,
      thirdParties: [],
      risks: [],
      assumptions: [],
      dependencies: [],
      acceptanceCriteria: ms.fit_criterion && ms.fit_criterion !== 'TBD'
        ? [ms.fit_criterion]
        : [],
    });
  }

  // ─── Build client info from prospect context ───
  const client: SOWClient = {
    name: ctx.name || '',
  };

  // ─── Build budget from bundle estimates ───
  // AI often returns cost as a range like "$600,000-$1,080,000". Parse both
  // ends and take the midpoint. Split on dash/hyphen first, then clean each part.
  const rawCost = bundle.total_estimated_cost || '';
  const costParts = rawCost.split(/[-–—]/).map(s => {
    const cleaned = s.replace(/[^0-9.]/g, '');
    return parseFloat(cleaned) || 0;
  }).filter(n => n > 0);
  const totalCost = costParts.length > 0
    ? costParts.reduce((a, b) => a + b, 0) / costParts.length
    : 0;

  const budget: SOWBudget = {
    fixedFee: totalCost,
    tmEstimate: 0,
  };

  // ─── Build selectedProducts and selectedSOEs for PlanningData ───
  const selectedProducts: Record<string, boolean> = {};
  for (const mp of mappedProducts) {
    selectedProducts[mp.platformId] = true;
  }

  // ─── Assemble patches ───
  const sowImportPatch: Partial<SOWImportState> = {
    isImported: true,
    parsing: false,
    error: null,
    client,
    budget,
    mappedProducts,
    mappedIntegrations,
    customWork,
    outOfScope: [],
    assumptions: ctx.key_pain_points || [],
    unmatchedProducts,
    unmatchedIntegrations: [],
  };

  const planningDataPatch: Partial<PlanningData> = {
    name: ctx.name ? `${ctx.name} Implementation` : '',
    industry: ctx.firm_type || '',
    aum: ctx.aum_range || '',
    selectedProducts,
    sowReference: {
      fixedBudget: budget.fixedFee,
      tmBudget: budget.tmEstimate,
      outOfScope: [],
      customWork,
    },
  };

  return {
    sowImportPatch,
    planningDataPatch,
    stats: {
      productsMatched: mappedProducts.length,
      integrationsMatched: mappedIntegrations.length,
      customWorkItems: customWork.length,
      unmatchedProducts,
    },
  };
}

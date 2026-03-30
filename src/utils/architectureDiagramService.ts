/**
 * Architecture Diagram Service
 *
 * Generates Mermaid flowchart markup showing product-to-product data flows
 * and integration types for the SOW Data & Architecture section.
 */

import type { ScopingState, IntegrationDecision, Product, ProductFamily, ScopeDoc } from '@/types';
import type { SOWIntegrationItem, SOWDataFlow } from '@/types/sowBuilder';

// ─── Types ────────────────────────────────────────────────────────

interface DiagramNode {
  id: string;
  label: string;
  family: string;
}

interface DiagramEdge {
  from: string;
  to: string;
  label: string;
  style: 'standard' | 'productized' | 'custom' | 'thirdParty';
  direction: 'inbound' | 'outbound' | 'bidirectional';
}

// ─── Family → Mermaid style class mapping ─────────────────────────

const FAMILY_STYLES: Record<string, string> = {
  'credit-fo': 'creditFO',
  'credit-acct': 'creditAcct',
  'integrations': 'integration',
  'equity': 'equity',
  'firmview': 'firmview',
  'fund-finance': 'fundFinance',
  'data-analytics': 'dataAnalytics',
};

const FAMILY_LABELS: Record<string, string> = {
  'credit-fo': 'Credit Front Office',
  'credit-acct': 'Credit Back Office',
  'integrations': 'Integrations',
  'equity': 'Equity / Back Office',
  'firmview': 'FirmView',
  'fund-finance': 'Fund Finance',
  'data-analytics': 'AI, Data & Analytics',
};

// ─── Main Generator ───────────────────────────────────────────────

/**
 * Generate a Mermaid architecture diagram from scoping state.
 *
 * Uses:
 * - scopingState.integrations for product-to-product edges
 * - SOW integrations and data flows for third-party edges
 * - Product family for visual grouping
 */
export function generateArchitectureDiagram(
  scopingState: ScopingState,
  products: Product[],
  scopeDocs: ScopeDoc[],
  sowIntegrations?: SOWIntegrationItem[],
  sowDataFlows?: SOWDataFlow[]
): string {
  const selectedIds = Object.keys(scopingState.selectedProducts)
    .filter(id => scopingState.selectedProducts[id]);

  if (selectedIds.length === 0) return '';

  const productMap = new Map(products.map(p => [p.id, p]));
  const nodes: DiagramNode[] = [];
  const edges: DiagramEdge[] = [];
  const nodeIds = new Set<string>();

  // 1. Collect selected product nodes
  for (const id of selectedIds) {
    const product = productMap.get(id);
    if (!product) continue;
    const safeId = sanitizeId(id);
    nodes.push({ id: safeId, label: product.name, family: product.family || 'equity' });
    nodeIds.add(safeId);
  }

  // 2. Add edges from integration decisions
  for (const integration of scopingState.integrations) {
    if (!integration.isInScope) continue;

    const source = productMap.get(integration.sourceProductId);
    const target = productMap.get(integration.targetProductId);
    if (!source || !target) continue;

    const sourceId = sanitizeId(integration.sourceProductId);
    const targetId = sanitizeId(integration.targetProductId);

    // Ensure both nodes exist
    if (!nodeIds.has(sourceId)) {
      nodes.push({ id: sourceId, label: source.name, family: source.family || 'integrations' });
      nodeIds.add(sourceId);
    }
    if (!nodeIds.has(targetId)) {
      nodes.push({ id: targetId, label: target.name, family: target.family || 'integrations' });
      nodeIds.add(targetId);
    }

    // Determine direction from integration type or defaults
    const direction = inferDirection(integration, scopeDocs);
    const edgeLabel = buildEdgeLabel(integration, source, target);

    edges.push({
      from: sourceId,
      to: targetId,
      label: edgeLabel,
      style: integration.integrationType,
      direction
    });
  }

  // 3. Add third-party data flow nodes and edges
  if (sowDataFlows && sowDataFlows.length > 0) {
    for (const df of sowDataFlows) {
      if (!df.system) continue;
      const thirdPartyId = sanitizeId(`ext_${df.system}`);
      if (!nodeIds.has(thirdPartyId)) {
        nodes.push({ id: thirdPartyId, label: df.system, family: 'integrations' });
        nodeIds.add(thirdPartyId);
      }

      // Connect to the first selected product (heuristic: third-party flows usually connect to primary product)
      const primaryProduct = selectedIds[0] ? sanitizeId(selectedIds[0]) : null;
      if (primaryProduct) {
        const dir = df.direction === 'One-Way' ? 'inbound'
          : df.direction === 'Outbound' ? 'outbound'
          : 'bidirectional';

        edges.push({
          from: dir === 'outbound' ? primaryProduct : thirdPartyId,
          to: dir === 'outbound' ? thirdPartyId : primaryProduct,
          label: `${df.frequency} · ${df.format}`,
          style: 'thirdParty',
          direction: dir
        });
      }
    }
  }

  // 4. Build Mermaid markup
  return buildMermaid(nodes, edges);
}

// ─── Mermaid Builder ──────────────────────────────────────────────

function buildMermaid(nodes: DiagramNode[], edges: DiagramEdge[]): string {
  const lines: string[] = [];

  lines.push('flowchart LR');
  lines.push('');

  // Group nodes by family into subgraphs
  const families = new Map<string, DiagramNode[]>();
  for (const node of nodes) {
    const family = node.family;
    if (!families.has(family)) families.set(family, []);
    families.get(family)!.push(node);
  }

  for (const [family, familyNodes] of families) {
    const label = FAMILY_LABELS[family] || family;
    const styleClass = FAMILY_STYLES[family] || 'default';

    if (familyNodes.length === 1 && family === 'integrations') {
      // Don't wrap single integration nodes in a subgraph
      for (const node of familyNodes) {
        lines.push(`  ${node.id}[/"${node.label}"/]`);
      }
    } else {
      lines.push(`  subgraph ${sanitizeId(family)}["${label}"]`);
      for (const node of familyNodes) {
        if (family === 'integrations') {
          lines.push(`    ${node.id}[/"${node.label}"/]`);
        } else {
          lines.push(`    ${node.id}["${node.label}"]`);
        }
      }
      lines.push('  end');
    }
    lines.push('');
  }

  // Add edges
  for (const edge of edges) {
    const arrow = getArrow(edge);
    const label = edge.label ? `|"${edge.label}"|` : '';
    lines.push(`  ${edge.from} ${arrow} ${label} ${edge.to}`);
  }

  // Add style definitions
  lines.push('');
  lines.push('  %% Styling');
  lines.push('  classDef creditFO fill:#1e40af,stroke:#3b82f6,color:#fff');
  lines.push('  classDef creditAcct fill:#1e3a5f,stroke:#60a5fa,color:#fff');
  lines.push('  classDef equity fill:#065f46,stroke:#34d399,color:#fff');
  lines.push('  classDef firmview fill:#7c2d12,stroke:#f97316,color:#fff');
  lines.push('  classDef fundFinance fill:#4c1d95,stroke:#a78bfa,color:#fff');
  lines.push('  classDef dataAnalytics fill:#713f12,stroke:#facc15,color:#fff');
  lines.push('  classDef integration fill:#334155,stroke:#94a3b8,color:#fff');

  // Apply styles to nodes
  for (const [family, familyNodes] of families) {
    const styleClass = FAMILY_STYLES[family] || 'integration';
    const ids = familyNodes.map(n => n.id).join(',');
    lines.push(`  class ${ids} ${styleClass}`);
  }

  return lines.join('\n');
}

// ─── Helpers ──────────────────────────────────────────────────────

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9]/g, '_');
}

function getArrow(edge: DiagramEdge): string {
  if (edge.direction === 'bidirectional') {
    return edge.style === 'custom' ? '<-..->' : '<-->';
  }
  return edge.style === 'custom' ? '-.->' : '-->';
}

function inferDirection(
  integration: IntegrationDecision,
  _scopeDocs: ScopeDoc[]
): 'inbound' | 'outbound' | 'bidirectional' {
  // Integration products (INT-*) are typically bidirectional
  if (integration.integrationProductId?.startsWith('INT-')) {
    return 'bidirectional';
  }
  // Standard integrations between Allvue products are bidirectional
  if (integration.integrationType === 'standard') {
    return 'bidirectional';
  }
  return 'bidirectional';
}

function buildEdgeLabel(
  integration: IntegrationDecision,
  _source: Product,
  _target: Product
): string {
  const parts: string[] = [];

  // Integration type badge
  if (integration.integrationType === 'standard') {
    parts.push('Standard');
  } else if (integration.integrationType === 'productized') {
    parts.push('Productized');
  } else {
    parts.push('Custom');
  }

  // Add integration product name if available
  if (integration.integrationProductId) {
    parts.push(`(${integration.integrationProductId})`);
  }

  return parts.join(' ');
}

// ─── Lucid Chart Template Matching ──────────────────────────────

/**
 * Known Lucid Chart architecture diagram templates.
 *
 * Each template maps to a specific product combination. The matcher scores
 * each template against the selected product IDs and returns the best fit.
 * Templates are sourced from the Allvue PS diagram library in Lucid Chart.
 */
interface LucidTemplate {
  label: string;
  url: string;
  /** Product IDs that must be present (all must match) */
  requiredProducts: string[];
  /** Product IDs that optionally boost the match score */
  optionalProducts: string[];
  /** Product families this template is designed for */
  families: ProductFamily[];
  /** Add-on mode: match when these integration categories are present and few/no platform products */
  addOnIntegrationCategories?: ('data' | 'bo' | 'exec' | 'claira')[];
}

// Integration category lookups for add-on template matching
const INT_CATEGORY: Record<string, 'data' | 'bo' | 'exec' | 'claira'> = {
  'INT-001': 'data', 'INT-002': 'data', 'INT-003': 'data',
  'INT-004': 'bo', 'INT-005': 'bo', 'INT-006': 'bo',
  'INT-007': 'exec', 'INT-008': 'exec', 'INT-009': 'exec',
  'INT-010': 'exec', 'INT-011': 'exec', 'INT-012': 'exec',
  'INT-013': 'claira',
};

// ─── TODO: Replace placeholder URLs with real Lucid Chart links after generating templates ───
const PLACEHOLDER = 'https://lucid.app/lucidchart/TODO';

const LUCID_TEMPLATES: LucidTemplate[] = [
  // ── Category A: Credit Front Office ────────────────────
  {
    label: 'Credit FO Standalone',
    url: PLACEHOLDER,
    requiredProducts: [],
    optionalProducts: ['PD', 'PDE', 'PC', 'TOM', 'RM'],
    families: ['credit-fo'],
  },
  {
    label: 'Private Debt Essentials (FO + IA)',
    url: 'https://lucid.app/lucidchart/f5a96567-b7e5-4b1d-9023-8445afb71edc/edit?invitationId=inv_c1ae98c8-91f2-4aba-8766-afaefc5d9e6d',
    requiredProducts: ['IA'],
    optionalProducts: ['CLO-COMP', 'FUND-COMP', 'BB'],
    families: ['credit-fo', 'credit-acct'],
  },
  {
    label: 'Credit FO + IA + Compliance',
    url: PLACEHOLDER,
    requiredProducts: ['IA'],
    optionalProducts: ['CLO-COMP', 'FUND-COMP', 'BB', 'TOM'],
    families: ['credit-fo', 'credit-acct'],
  },
  {
    label: 'Credit FO + IA + Borrowing Base',
    url: PLACEHOLDER,
    requiredProducts: ['IA', 'BB'],
    optionalProducts: ['CLO-COMP', 'FUND-COMP'],
    families: ['credit-fo', 'credit-acct'],
  },
  {
    label: 'Public Credit + IA',
    url: PLACEHOLDER,
    requiredProducts: ['PC', 'IA'],
    optionalProducts: ['TOM'],
    families: ['credit-fo', 'credit-acct'],
  },
  {
    label: 'Full Credit Stack',
    url: PLACEHOLDER,
    requiredProducts: ['IA'],
    optionalProducts: ['PD', 'PDE', 'PC', 'TOM', 'RM', 'CLO-COMP', 'FUND-COMP', 'BB'],
    families: ['credit-fo', 'credit-acct'],
  },
  {
    label: 'Credit FO + TOM',
    url: PLACEHOLDER,
    requiredProducts: ['TOM'],
    optionalProducts: ['PD', 'PDE', 'PC'],
    families: ['credit-fo'],
  },

  // ── Category B: Cross-Product / Bridge ─────────────────
  {
    label: 'CBO (IA + FA + CRM + DWH)',
    url: 'https://lucid.app/lucidchart/6d4d5605-5245-4d53-89f0-456435903f59/edit?invitationId=inv_a8463116-0e23-486a-851d-2679f3ec20af',
    requiredProducts: ['IA', 'FA'],
    optionalProducts: ['CRM', 'CBO', 'BI'],
    families: ['credit-acct', 'equity'],
  },
  {
    label: 'Full Platform (FO + IA + FA + CBO)',
    url: PLACEHOLDER,
    requiredProducts: ['IA', 'FA', 'CBO'],
    optionalProducts: ['PD', 'PDE', 'PC', 'CA', 'BI', 'CRM'],
    families: ['credit-fo', 'credit-acct', 'equity'],
  },
  {
    label: 'Enterprise (FO + IA + FA + Compliance + BI)',
    url: PLACEHOLDER,
    requiredProducts: ['IA', 'FA', 'BI'],
    optionalProducts: ['PD', 'PDE', 'PC', 'CLO-COMP', 'FUND-COMP', 'CBO', 'CRM'],
    families: ['credit-fo', 'credit-acct', 'equity', 'data-analytics'],
  },
  {
    label: 'FO + IA + Nexius',
    url: 'https://lucid.app/lucidchart/64f3f26b-003f-40bc-ab69-10ba98d1dec5/edit?invitationId=inv_a0ebf3fe-c448-420e-b21c-bba15804b2c4',
    requiredProducts: ['IA'],
    optionalProducts: ['CLO-COMP', 'FUND-COMP'],
    families: ['credit-fo', 'credit-acct', 'data-analytics'],
  },

  // ── Category C: Equity / Fund Accounting ───────────────
  {
    label: 'Equity Essentials',
    url: 'https://lucid.app/lucidchart/1d039e07-29de-47f0-b08e-cd0c0f252cc0/edit?invitationId=inv_db81b5c2-1ab4-47a2-9e1e-df1f64a33f9b',
    requiredProducts: ['FA'],
    optionalProducts: ['CA', 'BI', 'CRM'],
    families: ['equity'],
  },
  {
    label: 'Equity Essentials (without FPPM)',
    url: 'https://lucid.app/lucidchart/8460805c-f7b8-484e-ae78-43050698ec0c/edit?invitationId=inv_3fcdbbc0-4362-4deb-bceb-58e0eefbc567',
    requiredProducts: ['FA', 'CA'],
    optionalProducts: ['BI'],
    families: ['equity'],
  },
  {
    label: 'Equity Full Stack',
    url: PLACEHOLDER,
    requiredProducts: ['FA'],
    optionalProducts: ['CA', 'BI', 'CRM', 'IR', 'PM'],
    families: ['equity'],
  },
  {
    label: 'Equity + Portfolio Monitoring',
    url: PLACEHOLDER,
    requiredProducts: ['FA', 'PM'],
    optionalProducts: ['BI'],
    families: ['equity'],
  },

  // ── Category D: FirmView ───────────────────────────────
  {
    label: 'FirmView Core',
    url: PLACEHOLDER,
    requiredProducts: ['FV-FA'],
    optionalProducts: ['FV-PM', 'FV-IP'],
    families: ['firmview'],
  },
  {
    label: 'FirmView Full Suite',
    url: PLACEHOLDER,
    requiredProducts: ['FV-FA'],
    optionalProducts: ['FV-PM', 'FV-IP', 'FV-PIPE', 'FV-PERF', 'FV-CARRY', 'FV-TREAS', 'FV-AP', 'FV-FPA', 'FV-AUTO', 'FV-DOC'],
    families: ['firmview'],
  },
  {
    label: 'FirmView + Credit Bridge',
    url: PLACEHOLDER,
    requiredProducts: ['FV-FA'],
    optionalProducts: ['FV-PM', 'FV-IP', 'IA', 'FA'],
    families: ['firmview', 'credit-acct'],
  },

  // ── Category E: Add-On / Integration-Only ──────────────
  {
    label: 'Add-On: Data Integration',
    url: PLACEHOLDER,
    requiredProducts: [],
    optionalProducts: [],
    families: [],
    addOnIntegrationCategories: ['data'],
  },
  {
    label: 'Add-On: Back Office Integration',
    url: PLACEHOLDER,
    requiredProducts: [],
    optionalProducts: [],
    families: [],
    addOnIntegrationCategories: ['bo'],
  },
  {
    label: 'Add-On: Trade Execution',
    url: PLACEHOLDER,
    requiredProducts: [],
    optionalProducts: [],
    families: [],
    addOnIntegrationCategories: ['exec'],
  },
  {
    label: 'Add-On: Claira Document Ingestion',
    url: PLACEHOLDER,
    requiredProducts: [],
    optionalProducts: [],
    families: [],
    addOnIntegrationCategories: ['claira'],
  },
  {
    label: 'Add-On: Multiple Integrations',
    url: PLACEHOLDER,
    requiredProducts: [],
    optionalProducts: [],
    families: [],
    addOnIntegrationCategories: ['data', 'bo', 'exec', 'claira'],
  },

  // ── Category F: Specialty ──────────────────────────────
  {
    label: 'Nexius Standalone',
    url: PLACEHOLDER,
    requiredProducts: ['NEX'],
    optionalProducts: [],
    families: ['data-analytics'],
  },
  {
    label: 'Fund Finance',
    url: PLACEHOLDER,
    requiredProducts: ['FF'],
    optionalProducts: [],
    families: ['fund-finance'],
  },

  // ── Fallback ───────────────────────────────────────────
  {
    label: 'Product Diagram (General)',
    url: 'https://lucid.app/lucidchart/d2e004a5-467f-495b-b63a-2ea85a775aad/edit?invitationId=inv_7e2271e1-ca30-46c9-9920-f32e3ab7042d',
    requiredProducts: [],
    optionalProducts: [],
    families: [],
  },
];

export interface LucidChartMatch {
  label: string;
  url: string;
  score: number;
}

/**
 * Match selected products to the best Lucid Chart architecture diagram template.
 *
 * Scoring:
 *  - +10 for each required product that matches
 *  - +3  for each optional product that matches
 *  - +2  for each matching family
 *  - -50 for each required product that is MISSING (disqualifies template)
 *
 * Falls back to the "Product Diagram (General)" template if nothing else matches.
 */
export function matchLucidChartTemplate(
  selectedProductIds: string[],
  products: Product[],
  activeIntegrationIds?: string[]
): LucidChartMatch {
  const idSet = new Set(selectedProductIds);
  const productMap = new Map(products.map(p => [p.id, p]));
  const familySet = new Set(
    selectedProductIds
      .map(id => productMap.get(id)?.family)
      .filter((f): f is ProductFamily => !!f)
  );

  // Determine active integration categories for add-on matching
  const activeIntCategories = new Set(
    (activeIntegrationIds || [])
      .map(id => INT_CATEGORY[id])
      .filter(Boolean)
  );
  const isAddOnMode = selectedProductIds.length < 2 && activeIntCategories.size > 0;

  let bestMatch: LucidChartMatch = {
    label: 'Product Diagram (General)',
    url: LUCID_TEMPLATES[LUCID_TEMPLATES.length - 1].url,
    score: 0,
  };

  for (const template of LUCID_TEMPLATES) {
    // Skip the generic fallback during scoring
    if (template.requiredProducts.length === 0 &&
        template.families.length === 0 &&
        !template.addOnIntegrationCategories) continue;

    let score = 0;
    let disqualified = false;

    // ── Add-on template scoring ──
    if (template.addOnIntegrationCategories) {
      // Add-on templates only match in add-on mode
      if (!isAddOnMode) continue;

      // Score based on integration category overlap
      let categoryMatches = 0;
      for (const cat of template.addOnIntegrationCategories) {
        if (activeIntCategories.has(cat)) categoryMatches++;
      }

      if (categoryMatches === 0) continue;

      // Prefer exact category matches: single-category templates win when only that category is active
      if (template.addOnIntegrationCategories.length === 1 && activeIntCategories.size === 1 && categoryMatches === 1) {
        score = 50; // Perfect single-category match
      } else if (template.addOnIntegrationCategories.length > 1 && activeIntCategories.size > 1) {
        score = 30 + categoryMatches * 5; // Multi-category template for multi-category scenario
      } else {
        score = 10 + categoryMatches * 5;
      }
    } else {
      // ── Standard product-based scoring ──
      // In add-on mode, skip product-based templates
      if (isAddOnMode) continue;

      // Required products must all be present
      for (const req of template.requiredProducts) {
        if (idSet.has(req)) {
          score += 10;
        } else {
          score -= 50;
          disqualified = true;
        }
      }

      if (disqualified) continue;

      // Optional products boost score
      for (const opt of template.optionalProducts) {
        if (idSet.has(opt)) score += 3;
      }

      // Family overlap boosts score
      for (const fam of template.families) {
        if (familySet.has(fam)) score += 2;
      }
    }

    if (score > bestMatch.score) {
      bestMatch = { label: template.label, url: template.url, score };
    }
  }

  return bestMatch;
}

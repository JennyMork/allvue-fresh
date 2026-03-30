/**
 * Taxonomy Utilities — Linnaean Classification for SOE Library
 *
 * Builds a hierarchical tree: Product Family → Product → Phase → SOE
 * Provides filtering, searching, and node-based SOE selection.
 */

import type { SOE, Product, ProductFamily } from '@/types';
import { PHASE_ORDER, getPhaseName } from '@/utils/phases';

// ─── Types ───────────────────────────────────────────────────

export type NodeType = 'root' | 'family' | 'product' | 'phase' | 'soe';

export interface TaxonomyNode {
  id: string;          // e.g. "family:credit-fo", "product:PDE", "phase:PDE:configuration"
  type: NodeType;
  label: string;       // Display name
  count: number;       // SOE count at this node
  hours: number;       // Total hours at this node
  icon?: string;       // Lucide icon name (products only)
  children: TaxonomyNode[];
  data?: SOE | Product;
}

export interface ParsedNodeId {
  type: NodeType;
  family?: ProductFamily;
  productId?: string;
  phase?: string;
  soeId?: string;
}

// ─── Family Display Names ────────────────────────────────────

export const FAMILY_NAMES: Record<ProductFamily, string> = {
  'credit-fo':             'Credit — Front Office',
  'credit-acct':           'Credit — Accounting & Compliance',
  'integrations':          'Productized Integrations',
  'equity':                'Equity Segment',
  'firmview':              'FirmView Platform',
  'fund-finance':          'Fund Finance',
  'data-analytics':        'Data & Analytics',
  'professional-services': 'Professional Services',
};

export const FAMILY_ORDER: Record<ProductFamily, number> = {
  'credit-fo':             1,
  'credit-acct':           2,
  'integrations':          3,
  'equity':                4,
  'firmview':              5,
  'fund-finance':          6,
  'data-analytics':        7,
  'professional-services': 8,
};

// ─── Build Tree ──────────────────────────────────────────────

/**
 * Build a complete taxonomy tree from SOEs and Products.
 * Optionally filters by search term (matches SOE ID, title, description).
 */
export function buildTaxonomyTree(
  soes: SOE[],
  products: Product[],
  searchTerm?: string,
): TaxonomyNode[] {
  const term = searchTerm?.toLowerCase().trim() || '';

  // Filter SOEs by search if provided
  const filteredSOEs = term
    ? soes.filter(soe =>
        soe.soeId.toLowerCase().includes(term) ||
        soe.title.toLowerCase().includes(term) ||
        (soe.description && soe.description.toLowerCase().includes(term))
      )
    : soes;

  // Group products by family
  const productsByFamily = new Map<ProductFamily, Product[]>();
  for (const p of products) {
    const list = productsByFamily.get(p.family) || [];
    list.push(p);
    productsByFamily.set(p.family, list);
  }

  // Group SOEs by productId
  const soesByProduct = new Map<string, SOE[]>();
  for (const soe of filteredSOEs) {
    const list = soesByProduct.get(soe.productId) || [];
    list.push(soe);
    soesByProduct.set(soe.productId, list);
  }

  // Build family nodes
  const families: TaxonomyNode[] = [];

  for (const [family, familyProducts] of productsByFamily.entries()) {
    const productNodes: TaxonomyNode[] = [];

    for (const product of familyProducts.sort((a, b) => a.name.localeCompare(b.name))) {
      const productSOEs = soesByProduct.get(product.id) || [];
      if (term && productSOEs.length === 0) continue; // Skip empty products during search

      // Group by phase
      const soesByPhase = new Map<string, SOE[]>();
      for (const soe of productSOEs) {
        const phase = soe.phase || 'other';
        const list = soesByPhase.get(phase) || [];
        list.push(soe);
        soesByPhase.set(phase, list);
      }

      // Build phase nodes
      const phaseNodes: TaxonomyNode[] = [];
      for (const [phase, phaseSOEs] of soesByPhase.entries()) {
        const sortedSOEs = [...phaseSOEs].sort((a, b) => a.soeId.localeCompare(b.soeId));
        phaseNodes.push({
          id: `phase:${product.id}:${phase}`,
          type: 'phase',
          label: getPhaseName(phase),
          count: phaseSOEs.length,
          hours: phaseSOEs.reduce((s, soe) => s + (soe.estimatedHours || 0), 0),
          children: sortedSOEs.map(soe => ({
            id: `soe:${soe.soeId}`,
            type: 'soe' as NodeType,
            label: soe.title,
            count: soe.executionSteps?.length || 0,
            hours: soe.estimatedHours || 0,
            children: [],
            data: soe,
          })),
        });
      }

      // Sort phases by canonical order
      phaseNodes.sort((a, b) => {
        const phaseA = a.id.split(':')[2] || '';
        const phaseB = b.id.split(':')[2] || '';
        return (PHASE_ORDER[phaseA] || 99) - (PHASE_ORDER[phaseB] || 99);
      });

      const totalSOEs = productSOEs.length;
      const totalHours = productSOEs.reduce((s, soe) => s + (soe.estimatedHours || 0), 0);

      productNodes.push({
        id: `product:${product.id}`,
        type: 'product',
        label: product.name,
        count: totalSOEs,
        hours: totalHours,
        icon: product.icon,
        children: phaseNodes,
        data: product,
      });
    }

    if (term && productNodes.length === 0) continue; // Skip empty families during search

    const familyCount = productNodes.reduce((s, n) => s + n.count, 0);
    const familyHours = productNodes.reduce((s, n) => s + n.hours, 0);

    families.push({
      id: `family:${family}`,
      type: 'family',
      label: FAMILY_NAMES[family] || family,
      count: familyCount,
      hours: familyHours,
      children: productNodes,
    });
  }

  // Sort families by canonical order
  families.sort((a, b) => {
    const famA = a.id.replace('family:', '') as ProductFamily;
    const famB = b.id.replace('family:', '') as ProductFamily;
    return (FAMILY_ORDER[famA] || 99) - (FAMILY_ORDER[famB] || 99);
  });

  return families;
}

// ─── Parse Node ID ───────────────────────────────────────────

export function parseNodeId(nodeId: string): ParsedNodeId {
  const parts = nodeId.split(':');
  const type = parts[0] as NodeType;

  switch (type) {
    case 'family':
      return { type, family: parts[1] as ProductFamily };
    case 'product':
      return { type, productId: parts[1] };
    case 'phase':
      return { type, productId: parts[1], phase: parts[2] };
    case 'soe':
      return { type, soeId: parts.slice(1).join(':') };
    default:
      return { type: 'root' };
  }
}

// ─── Filter SOEs by Node ─────────────────────────────────────

export function filterSOEsByNode(
  soes: SOE[],
  products: Product[],
  nodeId: string | null,
): SOE[] {
  if (!nodeId) return soes;

  const parsed = parseNodeId(nodeId);

  switch (parsed.type) {
    case 'family': {
      const familyProductIds = new Set(
        products.filter(p => p.family === parsed.family).map(p => p.id)
      );
      return soes.filter(soe => familyProductIds.has(soe.productId));
    }
    case 'product':
      return soes.filter(soe => soe.productId === parsed.productId);
    case 'phase':
      return soes.filter(
        soe => soe.productId === parsed.productId && soe.phase === parsed.phase
      );
    case 'soe':
      return soes.filter(soe => soe.soeId === parsed.soeId);
    default:
      return soes;
  }
}

// ─── Get Ancestors to Expand ─────────────────────────────────

/**
 * Given a search term and a tree, return the set of node IDs
 * whose ancestors should be expanded to reveal matching SOEs.
 */
export function getAncestorsToExpand(
  tree: TaxonomyNode[],
  _searchTerm: string,
): Set<string> {
  const toExpand = new Set<string>();

  function walk(nodes: TaxonomyNode[], ancestors: string[]): boolean {
    let hasMatch = false;
    for (const node of nodes) {
      if (node.type === 'soe') {
        hasMatch = true;
      } else if (node.children.length > 0) {
        const childMatch = walk(node.children, [...ancestors, node.id]);
        if (childMatch) {
          toExpand.add(node.id);
          hasMatch = true;
        }
      }
    }
    return hasMatch;
  }

  walk(tree, []);
  return toExpand;
}

// ─── Breadcrumb Builder ──────────────────────────────────────

export interface BreadcrumbSegment {
  nodeId: string | null;  // null = root ("All SOEs")
  label: string;
}

export function buildBreadcrumb(
  nodeId: string | null,
  products: Product[],
): BreadcrumbSegment[] {
  const crumbs: BreadcrumbSegment[] = [{ nodeId: null, label: 'All SOEs' }];
  if (!nodeId) return crumbs;

  const parsed = parseNodeId(nodeId);

  if (parsed.family) {
    crumbs.push({
      nodeId: `family:${parsed.family}`,
      label: FAMILY_NAMES[parsed.family] || parsed.family,
    });
  }

  if (parsed.productId) {
    const product = products.find(p => p.id === parsed.productId);
    crumbs.push({
      nodeId: `product:${parsed.productId}`,
      label: product?.name || parsed.productId,
    });

    // Add family crumb if not already there (for phase/soe nodes)
    if (!parsed.family && product) {
      // Insert family crumb at position 1
      crumbs.splice(1, 0, {
        nodeId: `family:${product.family}`,
        label: FAMILY_NAMES[product.family] || product.family,
      });
    }
  }

  if (parsed.phase) {
    crumbs.push({
      nodeId: `phase:${parsed.productId}:${parsed.phase}`,
      label: getPhaseName(parsed.phase),
    });
  }

  return crumbs;
}

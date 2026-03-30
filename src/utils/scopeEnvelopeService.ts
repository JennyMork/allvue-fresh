import scopeEnvelopesData from '@/data/scopeEnvelopes.json';
import scopeDefaultsData from '@/data/scopeDefaults.json';
import type {
  ScopeEnvelopeEntry,
  ServiceDeliveryParameters,
  ProductScopeEnvelopeDefinition
} from '@/types';

// Type the imported JSON
const scopeEnvelopes = scopeEnvelopesData as Record<string, ProductScopeEnvelopeDefinition>;

/**
 * Default service delivery parameters (generic fallback).
 * Used when a product has no specific entry in scopeEnvelopes.json.
 */
const DEFAULT_SERVICE_DELIVERY: ServiceDeliveryParameters = {
  hoursRange: { min: 160, max: 280 },
  timelineWeeks: { min: 8, max: 14 },
  discoverySessions: 3,
  discoveryFormat: 'remote',
  trainingSessions: 3,
  trainingTotalHours: 6,
  uatDurationWeeks: 3,
  hypercareDurationWeeks: 2,
  implementationApproach: 'standard'
};

/**
 * Retrieve the scope envelope dimensions for a specific product.
 * Falls back to generic defaults from scopeDefaults.json if product-specific envelope not found.
 */
export function getProductScopeEnvelopeDimensions(
  productId: string
): ScopeEnvelopeEntry[] {
  const envelope = scopeEnvelopes[productId];

  if (envelope) {
    // Product-specific dimensions found — map to ScopeEnvelopeEntry with defaults for client fields
    return envelope.dimensions.map(d => ({
      dimension: d.dimension,
      standardLimit: d.standardLimit,
      unit: d.unit,
      overageTrigger: d.overageTrigger,
      source: envelope.source,
      notes: d.notes,
      clientNeed: null,
      status: 'unknown' as const
    }));
  }

  // Fallback: use generic scope envelope from scopeDefaults.json
  return (scopeDefaultsData.defaultScopeEnvelope as Array<{
    dimension: string;
    standardLimit: string;
    unit: string;
    overageTrigger: string;
    source: string;
  }>).map(e => ({
    ...e,
    clientNeed: null,
    status: 'unknown' as const
  }));
}

/**
 * Get service delivery parameters for a product.
 * Returns product-specific params or defaults if not available.
 */
export function getServiceDeliveryParameters(
  productId: string
): ServiceDeliveryParameters {
  const envelope = scopeEnvelopes[productId];
  return envelope?.serviceDelivery || DEFAULT_SERVICE_DELIVERY;
}

/**
 * Get prerequisites for a product (if any).
 */
export function getProductPrerequisites(productId: string): string[] {
  const envelope = scopeEnvelopes[productId];
  return envelope?.prerequisites || [];
}

/**
 * Check whether a product has a specific scope envelope defined.
 */
export function hasProductScopeEnvelope(productId: string): boolean {
  return productId in scopeEnvelopes;
}

/**
 * Get all product IDs that have scope envelopes defined.
 */
export function getAllScopeEnvelopeProductIds(): string[] {
  return Object.keys(scopeEnvelopes);
}

/**
 * SOW Schema Validator
 *
 * Validates SOWDocument completeness and enforces status transition rules.
 * Returns structured errors/warnings and a completeness score.
 */

import type { SOWDocument, SOWStatus, SOWValidationError, SOWValidationResult } from '@/types/sowBuilder';

// ─── Status Transition Rules ────────────────────────────────────
// Enforces a forward progression: draft -> review -> final -> pending-approval -> approved -> signed
// Backtracking to previous states is allowed (except from final state to earlier states)
// Signed is the terminal state with no further transitions
const VALID_TRANSITIONS: Record<SOWStatus, SOWStatus[]> = {
  draft: ['review'],
  review: ['draft', 'final'],
  final: ['review', 'pending-approval'],
  'pending-approval': ['final', 'approved'],
  approved: ['final', 'signed'],
  signed: [],
};

export function canTransitionStatus(from: SOWStatus, to: SOWStatus): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getAvailableTransitions(status: SOWStatus): SOWStatus[] {
  return VALID_TRANSITIONS[status] || [];
}

// ─── Validation ─────────────────────────────────────────────────

const SECTION_WEIGHTS: Record<string, number> = {
  cover: 15,
  fees: 15,
  standardConfig: 15,
  additionalConfig: 10,
  integrations: 10,
  dataArchitecture: 10,
  risksAssumptions: 10,
  entities: 5,
  timeline: 10,
};

export function validateSOWDocument(doc: SOWDocument): SOWValidationResult {
  // Guard against null or undefined document
  if (!doc) {
    return {
      isValid: false,
      errors: [{ section: 'document', field: 'document', message: 'Document is null or undefined', severity: 'error' }],
      completeness: 0,
    };
  }

  const errors: SOWValidationError[] = [];
  const sectionScores: Record<string, number> = {};

  // ── Cover ──
  if (!doc.clientLegalName || doc.clientLegalName.trim() === '') {
    errors.push({ section: 'cover', field: 'clientLegalName', message: 'Client legal name is required', severity: 'error' });
    sectionScores['cover'] = 0;
  } else if (!doc.effectiveDate) {
    errors.push({ section: 'cover', field: 'effectiveDate', message: 'Effective date is required', severity: 'error' });
    sectionScores['cover'] = 0.5;
  } else if (!doc.expirationDate) {
    errors.push({ section: 'cover', field: 'expirationDate', message: 'Expiration date is required', severity: 'error' });
    sectionScores['cover'] = 0.5;
  } else {
    sectionScores['cover'] = 1;
  }

  // ── Fees ──
  if (!doc.feeConfig || doc.feeConfig.hourlyRate <= 0) {
    errors.push({ section: 'fees', field: 'feeConfig.hourlyRate', message: 'Hourly rate must be greater than zero', severity: 'error' });
    sectionScores['fees'] = 0;
  } else if (doc.feeLineItems.length === 0) {
    errors.push({ section: 'fees', field: 'feeLineItems', message: 'No fee line items defined', severity: 'warning' });
    sectionScores['fees'] = 0.5;
  } else {
    sectionScores['fees'] = 1;
  }

  // ── Standard Config (1.1) ──
  const hasStandardConfig = doc.standardConfigItems.length > 0;
  const hasAdditionalConfig = doc.additionalConfigItems.length > 0 || doc.customItems.length > 0;
  const hasIntegrations = doc.standardIntegrations.length > 0;

  if (!hasStandardConfig && !hasAdditionalConfig && !hasIntegrations) {
    errors.push({ section: 'standard-config', field: 'scope', message: 'At least one scope section must have items', severity: 'error' });
    sectionScores['standardConfig'] = 0;
  } else {
    sectionScores['standardConfig'] = hasStandardConfig ? 1 : 0;
  }

  // ── Additional Config (1.2) ──
  sectionScores['additionalConfig'] = hasAdditionalConfig ? 1 : 0;

  // ── Integrations (1.3) ──
  sectionScores['integrations'] = hasIntegrations ? 1 : 0;

  // ── Data Architecture ──
  if (hasIntegrations && doc.dataFlows.length === 0) {
    errors.push({ section: 'data-architecture', field: 'dataFlows', message: 'Integrations exist but no data flows documented', severity: 'warning' });
    sectionScores['dataArchitecture'] = 0.3;
  } else if (doc.dataFlows.length > 0 || doc.architectureDiagramLucidUrl) {
    sectionScores['dataArchitecture'] = 1;
  } else {
    sectionScores['dataArchitecture'] = 0;
  }

  // ── Risks & Assumptions ──
  if (doc.risksAndAssumptions.length === 0) {
    errors.push({ section: 'risks-assumptions', field: 'risksAndAssumptions', message: 'No risks or assumptions documented', severity: 'warning' });
    sectionScores['risksAssumptions'] = 0;
  } else {
    sectionScores['risksAssumptions'] = 1;
  }

  // ── Entities ──
  if (doc.entitiesInScope.length === 0) {
    errors.push({ section: 'entities', field: 'entitiesInScope', message: 'No entities in scope', severity: 'warning' });
    sectionScores['entities'] = 0;
  } else {
    sectionScores['entities'] = 1;
  }

  // ── Timeline ──
  if (!doc.timeline) {
    errors.push({ section: 'version-timeline', field: 'timeline', message: 'No timeline defined', severity: 'warning' });
    sectionScores['timeline'] = 0;
  } else if (!doc.timeline.startDate || !doc.timeline.targetGoLive) {
    errors.push({ section: 'version-timeline', field: 'timeline', message: 'Timeline missing start or go-live date', severity: 'warning' });
    sectionScores['timeline'] = 0.3;
  } else {
    sectionScores['timeline'] = 1;
  }

  // ── Calculate completeness ──
  let totalWeight = 0;
  let weightedScore = 0;
  for (const [section, weight] of Object.entries(SECTION_WEIGHTS)) {
    totalWeight += weight;
    weightedScore += (sectionScores[section] || 0) * weight;
  }
  const completeness = totalWeight > 0 ? Math.round((weightedScore / totalWeight) * 100) : 0;

  const hasErrors = errors.some(e => e.severity === 'error');

  return {
    isValid: !hasErrors,
    errors,
    completeness,
  };
}

/** Check if a document is ready for status transitions beyond draft */
export function canPublish(doc: SOWDocument): boolean {
  const result = validateSOWDocument(doc);
  return result.isValid;
}

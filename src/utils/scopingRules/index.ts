/**
 * Scoping Rules Engine — Public API
 *
 * Four pure deterministic functions. Zero LLM dependency.
 * Same input always produces same output.
 *
 * Ported from: allvue-scoping-portal/src/agents/tools.py
 */

export { classifyTier } from './classifyTier'
export { estimateEffort } from './estimateEffort'
export { assessRisk } from './assessRisk'
export { planTimeline } from './planTimeline'

// Re-export data for direct access
export { TIER_CRITERIA, TIER_ORDER, TIER_TOTALS, PRODUCT_EFFORT, ESSENTIALS_PRODUCT_IDS, HOURLY_RATE, HOURS_PER_DAY } from './data/tierDefinitions'
export { INTEGRATIONS, PRODUCT_CATALOG, INTEGRATION_REGISTRY, BUNDLE_PATTERNS, ESSENTIALS_ELIGIBLE_FUND_TYPES, ESSENTIALS_INELIGIBLE_FUND_TYPES, STANDARD_BUSINESS_PROCESSES, STANDARD_SECURITY_TYPES, STANDARD_ALLOCATION_RULES } from './data/referenceData'

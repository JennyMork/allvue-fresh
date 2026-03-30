/**
 * Tool 1: Classify Tier
 *
 * Deterministic tier classification — zero LLM dependency.
 * Same input always produces same output.
 */

import type {
  TierName, ClassifyTierInput, ClassifyTierOutput, TierMatch,
} from '@/types/scoping'
import { TIER_CRITERIA, TIER_ORDER } from './data/tierDefinitions'
import { ESSENTIALS_ELIGIBLE_FUND_TYPES, ESSENTIALS_INELIGIBLE_FUND_TYPES } from './data/referenceData'

function rangeContains(range: { min: number; max: number }, value: number): boolean {
  return value >= range.min && value <= range.max
}

function formatAum(aum: number): string {
  if (aum >= 1_000_000_000) return `$${(aum / 1_000_000_000).toFixed(1)}B`
  return `$${Math.round(aum / 1_000_000)}M`
}

export function classifyTier(input: ClassifyTierInput): ClassifyTierOutput {
  const flags: string[] = []
  let eligible = true

  // Check fund type eligibility
  if (!ESSENTIALS_ELIGIBLE_FUND_TYPES.has(input.fundType)) {
    const reason = ESSENTIALS_INELIGIBLE_FUND_TYPES[input.fundType]
      ?? `Fund type '${input.fundType}' not covered by Equity Essentials`
    flags.push(reason)
    eligible = false
  }

  // Check investment type
  if (!['equity', 'simple_interest_convertible_debt', 'debt'].includes(input.investmentType)) {
    flags.push(`Investment type '${input.investmentType}' may require custom BP configuration`)
  }

  // Score each tier
  const scores: Record<string, number> = {}
  const allMatches: Record<string, TierMatch[]> = {}

  for (const tierName of TIER_ORDER) {
    const criteria = TIER_CRITERIA[tierName]
    const matches: TierMatch[] = []
    let weightedScore = 0
    let totalWeight = 0

    // AUM (weight: 3)
    const aumWeight = 3
    totalWeight += aumWeight
    const aumMatch = rangeContains(criteria.aum, input.aum)
    if (aumMatch) weightedScore += aumWeight
    matches.push({
      dimension: 'aum',
      clientValue: formatAum(input.aum),
      tierMatch: tierName,
      score: aumMatch ? aumWeight : 0,
      weight: aumWeight,
    })

    // Fund count (weight: 3)
    const fundWeight = 3
    totalWeight += fundWeight
    const fundMatch = rangeContains(criteria.funds, input.fundCount)
    if (fundMatch) weightedScore += fundWeight
    matches.push({
      dimension: 'funds',
      clientValue: String(input.fundCount),
      tierMatch: tierName,
      score: fundMatch ? fundWeight : 0,
      weight: fundWeight,
    })

    // Investor count (weight: 2)
    const invWeight = 2
    totalWeight += invWeight
    const invMatch = rangeContains(criteria.investors, input.investorCount)
    if (invMatch) weightedScore += invWeight
    matches.push({
      dimension: 'investors',
      clientValue: String(input.investorCount),
      tierMatch: tierName,
      score: invMatch ? invWeight : 0,
      weight: invWeight,
    })

    const pct = totalWeight > 0 ? (weightedScore / totalWeight) * 100 : 0
    scores[tierName] = pct
    allMatches[tierName] = matches
  }

  // Pick best tier — on tie, pick higher (later in TIER_ORDER)
  let bestTier: TierName = 'core'
  let bestScore = -1
  for (const t of TIER_ORDER) {
    if (scores[t] > bestScore || (scores[t] === bestScore && TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(bestTier))) {
      bestTier = t
      bestScore = scores[t]
    }
  }

  const criteria = TIER_CRITERIA[bestTier]
  const confidence = Math.round(scores[bestTier])

  // Build reasoning
  const parts = [`Recommended: ${bestTier.toUpperCase()} (confidence: ${confidence}%)`]
  parts.push(`AUM ${formatAum(input.aum)} → ${bestTier} range ${formatAum(criteria.aum.min)}–${formatAum(criteria.aum.max)}`)
  parts.push(`${input.fundCount} funds → ${bestTier} range ${criteria.funds.min}–${criteria.funds.max}`)
  parts.push(`${input.investorCount} investors → ${bestTier} max ${criteria.investors.max}`)
  if (!eligible) {
    parts.push('⚠️ NOT eligible for standard Equity Essentials — custom scoping required')
  }

  return {
    recommendedTier: bestTier,
    confidence,
    price: criteria.price,
    reasoning: parts.join('. '),
    tierScores: scores,
    matchDetails: allMatches[bestTier],
    outOfScopeFlags: flags,
    essentialsEligible: eligible,
  }
}

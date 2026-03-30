/**
 * Tool 3: Assess Risk
 *
 * Scores implementation risk across 4 weighted dimensions.
 * Thresholds: LOW < 35, MEDIUM < 55, HIGH < 75, CRITICAL >= 75.
 */

import type { TierName, AssessRiskInput, AssessRiskOutput, RiskDimension, RiskLevel } from '@/types/scoping'
import { ESSENTIALS_ELIGIBLE_FUND_TYPES } from './data/referenceData'

function levelFromScore(score: number): RiskLevel {
  if (score < 35) return 'LOW'
  if (score < 55) return 'MEDIUM'
  if (score < 75) return 'HIGH'
  return 'CRITICAL'
}

export function assessRisk(input: AssessRiskInput): AssessRiskOutput {
  const dimensions: RiskDimension[] = []

  // 1. Data Migration Risk (weight: 30%)
  let dataScore = 15
  const dataFactors: string[] = []
  if (input.hasDataMigration) {
    dataScore += 30
    dataFactors.push('Data migration included in scope')
  }
  if (input.hasLegacySystem) {
    dataScore += 30
    dataFactors.push('Legacy system migration increases mapping complexity')
  }
  if (input.tier === 'growth' || input.tier === 'select') {
    dataScore += 10
    dataFactors.push(`Higher tier (${input.tier}) = more data volume`)
  }
  dataScore = Math.min(dataScore, 100)
  if (dataFactors.length === 0) {
    dataFactors.push('Standard DMT-based migration only')
  }
  dimensions.push({
    name: 'Data Migration', score: dataScore,
    level: levelFromScore(dataScore), factors: dataFactors,
  })

  // 2. Integration Complexity (weight: 25%)
  const intScore = Math.min(input.integrationCount * 22, 100)
  const intFactors: string[] = []
  if (input.integrationCount === 0) {
    intFactors.push('No integrations — standard deployment')
  } else {
    intFactors.push(`${input.integrationCount} integration(s) add deployment complexity`)
    if (input.integrationCount >= 3) {
      intFactors.push('3+ integrations: recommend dedicated integration lead')
    }
  }
  dimensions.push({
    name: 'Integration Complexity', score: intScore,
    level: levelFromScore(intScore), factors: intFactors,
  })

  // 3. Fund Structure Complexity (weight: 25%)
  let structScore = 10
  const structFactors: string[] = []
  if (input.fundCount > 5) {
    structScore += 20
    structFactors.push(`${input.fundCount} funds increases CoA and BP complexity`)
  }
  if (input.fundCount > 8) {
    structScore += 15
    structFactors.push('8+ funds: allocation rule testing is critical path')
  }
  if (input.isMultiStrategy) {
    structScore += 30
    structFactors.push('Multi-strategy requires separate fund structures per strategy')
  }
  if (!ESSENTIALS_ELIGIBLE_FUND_TYPES.has(input.fundType)) {
    structScore += 25
    structFactors.push(`Fund type '${input.fundType}' outside Essentials scope`)
  }
  structScore = Math.min(structScore, 100)
  if (structFactors.length === 0) {
    structFactors.push('Standard buyout/VC fund structure')
  }
  dimensions.push({
    name: 'Fund Structure', score: structScore,
    level: levelFromScore(structScore), factors: structFactors,
  })

  // 4. Custom Requirements (weight: 20%)
  const customScore = Math.min(input.customRequirementsCount * 18, 100)
  const customFactors: string[] = []
  if (input.customRequirementsCount === 0) {
    customFactors.push('No custom requirements — pure Essentials package')
  } else {
    customFactors.push(`${input.customRequirementsCount} custom requirement(s) flagged`)
    if (input.customRequirementsCount >= 3) {
      customFactors.push('3+ custom items: consider T&M overflow SOW')
    }
  }
  dimensions.push({
    name: 'Custom Requirements', score: customScore,
    level: levelFromScore(customScore), factors: customFactors,
  })

  // Weighted average
  const weights = [30, 25, 25, 20]
  const weightedSum = dimensions.reduce((sum, d, i) => sum + d.score * weights[i], 0)
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  const overall = Math.floor(weightedSum / totalWeight)
  const overallLevel = levelFromScore(overall)

  // Mitigations
  const mitigations: string[] = []
  if (dataScore >= 45) mitigations.push('Conduct data mapping assessment before charter signature')
  if (intScore >= 44) mitigations.push('Assign senior TL with integration experience')
  if (structScore >= 40) mitigations.push('Schedule extended discovery phase (2+ weeks)')
  if (customScore >= 36) mitigations.push('Draft T&M overflow SOW for custom requirements')
  if (overall >= 55) mitigations.push('Assign Engagement Lead for PS oversight')
  if (overall >= 70) mitigations.push('MANDATORY: PS Leadership review before charter generation')

  return {
    overallScore: overall,
    overallLevel: overallLevel,
    dimensions,
    mitigations,
    requiresLeadershipReview: overall >= 70,
  }
}

/**
 * Tool 2: Estimate Effort
 *
 * Calculates implementation effort for a given tier + integrations.
 * Uses pre-computed totals from the Excel for the base package.
 */

import type { TierName, EstimateEffortInput, EstimateEffortOutput, ProductBreakdown, IntegrationBreakdown } from '@/types/scoping'
import { TIER_CRITERIA, TIER_TOTALS, PRODUCT_EFFORT, ESSENTIALS_PRODUCT_IDS, HOURS_PER_DAY } from './data/tierDefinitions'
import { INTEGRATIONS } from './data/referenceData'

function getEffortForTier(effort: { core: { daysLow: number; daysHigh: number }; emerging: { daysLow: number; daysHigh: number }; growth: { daysLow: number; daysHigh: number }; select: { daysLow: number; daysHigh: number } }, tier: TierName) {
  return effort[tier]
}

export function estimateEffort(input: EstimateEffortInput): EstimateEffortOutput {
  const totals = TIER_TOTALS[input.tier]
  const tierPrice = TIER_CRITERIA[input.tier].price

  // Product-level breakdown
  const products: ProductBreakdown[] = ESSENTIALS_PRODUCT_IDS.map(pid => {
    const p = PRODUCT_EFFORT[pid]
    const effort = getEffortForTier(p, input.tier)
    return {
      productId: pid,
      productName: p.productName,
      daysLow: effort.daysLow,
      daysHigh: effort.daysHigh,
      hoursLow: effort.daysLow * HOURS_PER_DAY,
      hoursHigh: effort.daysHigh * HOURS_PER_DAY,
      isNoCharge: p.isNoCharge,
    }
  })

  // Integration breakdown
  const integrations: IntegrationBreakdown[] = []
  let intTotalDays = 0
  let intTotalCost = 0

  for (const intId of input.includeIntegrations) {
    const spec = INTEGRATIONS[intId]
    if (spec) {
      integrations.push({
        integrationId: spec.id,
        integrationName: spec.name,
        complexity: spec.complexity,
        days: spec.days,
        cost: spec.totalCost,
      })
      intTotalDays += spec.days
      intTotalCost += spec.totalCost
    }
  }

  return {
    tier: input.tier,
    tierPrice,
    products,
    integrations,
    baseDays: { low: totals.daysLow, high: totals.daysHigh },
    baseHours: { low: totals.hoursLow, high: totals.hoursHigh },
    baseCostAtRate: { low: totals.costAt300Low, high: totals.costAt300High },
    integrationTotalDays: intTotalDays,
    integrationTotalCost: intTotalCost,
    grandTotalDays: {
      low: totals.daysLow + intTotalDays,
      high: totals.daysHigh + intTotalDays,
    },
    grandTotalCost: {
      low: tierPrice + intTotalCost,
      high: totals.costAt300High + intTotalCost,
    },
  }
}

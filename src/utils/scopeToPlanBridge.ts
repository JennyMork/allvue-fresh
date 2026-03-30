/**
 * Scope-to-Plan Bridge
 *
 * Translates scoping output (tier, effort, risk, timeline)
 * into the existing platform data model (products, SOEs, project flags).
 * This is the single point where scoping data enters the implementation pipeline.
 */

import type {
  ScopingSession, ClassifyTierOutput, EstimateEffortOutput,
  AssessRiskOutput, PlanTimelineOutput,
} from '@/types/scoping'
import { PRM_PRODUCT_CATALOG, PRM_INTEGRATION_REGISTRY } from '@/data/prmReferenceData'

export interface BridgedProduct {
  productId: string
  name: string
  icon: string
  description: string
  daysLow: number
  daysHigh: number
  hoursLow: number
  hoursHigh: number
  isNoCharge: boolean
}

export interface BridgedIntegration {
  integrationId: string
  name: string
  days: number
  cost: number
  complexity: string
}

export interface BridgedProjectFlags {
  requiresLeadershipReview: boolean
  riskLevel: string
  riskScore: number
  outOfScopeFlags: string[]
  mitigations: string[]
}

export interface BridgedTimeline {
  totalWeeksLow: number
  totalWeeksHigh: number
  phases: Array<{
    name: string
    durationWeeks: number
    weekStart: number
    weekEnd: number
  }>
  milestones: Array<{
    name: string
    week: number
    type: string
  }>
}

export interface ScopeBridgeResult {
  tierName: string
  tierPrice: number
  confidence: number
  products: BridgedProduct[]
  integrations: BridgedIntegration[]
  grandTotalDays: { low: number; high: number }
  grandTotalCost: { low: number; high: number }
  flags: BridgedProjectFlags
  timeline: BridgedTimeline
  rawSession: ScopingSession
}

export function bridgeScopeToProject(session: ScopingSession): ScopeBridgeResult | null {
  if (!session.classification || !session.estimate || !session.risk || !session.timeline) {
    return null
  }

  const classification = session.classification
  const estimate = session.estimate
  const risk = session.risk
  const timeline = session.timeline

  // Map products using real catalog
  const products: BridgedProduct[] = estimate.products.map(p => {
    const catalogProduct = PRM_PRODUCT_CATALOG.find(cat => cat.productId === p.productId)
    return {
      productId: p.productId,
      name: catalogProduct?.productName ?? p.productName,
      icon: '📦',
      description: catalogProduct?.scopeDocument ? `${catalogProduct.productName} (${catalogProduct.scopingDays} days)` : p.productName,
      daysLow: p.daysLow,
      daysHigh: p.daysHigh,
      hoursLow: p.hoursLow,
      hoursHigh: p.hoursHigh,
      isNoCharge: p.isNoCharge,
    }
  })

  // Map integrations
  const integrations: BridgedIntegration[] = estimate.integrations.map(i => ({
    integrationId: i.integrationId,
    name: i.integrationName,
    days: i.days,
    cost: i.cost,
    complexity: i.complexity,
  }))

  // Build flags
  const flags: BridgedProjectFlags = {
    requiresLeadershipReview: risk.requiresLeadershipReview,
    riskLevel: risk.overallLevel,
    riskScore: risk.overallScore,
    outOfScopeFlags: classification.outOfScopeFlags,
    mitigations: risk.mitigations,
  }

  // Build timeline
  const bridgedTimeline: BridgedTimeline = {
    totalWeeksLow: timeline.totalWeeksLow,
    totalWeeksHigh: timeline.totalWeeksHigh,
    phases: timeline.phases.map(p => ({
      name: p.phaseName,
      durationWeeks: p.durationWeeks,
      weekStart: p.weekStart,
      weekEnd: p.weekEnd,
    })),
    milestones: timeline.milestones.map(m => ({
      name: m.name,
      week: m.week,
      type: m.type,
    })),
  }

  return {
    tierName: classification.recommendedTier,
    tierPrice: classification.price,
    confidence: classification.confidence,
    products,
    integrations,
    grandTotalDays: estimate.grandTotalDays,
    grandTotalCost: estimate.grandTotalCost,
    flags,
    timeline: bridgedTimeline,
    rawSession: session,
  }
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount)
}

export function formatDays(days: number): string {
  return days % 1 === 0 ? String(days) : days.toFixed(1)
}

/**
 * Essentials Package Tier Rules — Source of Truth
 *
 * ALL numbers extracted directly from:
 *   Equity_Essentials_Packages_1_20_26_1.xlsx
 *
 * DO NOT modify without updating the source Excel first.
 */

import type { TierName, TierCriteria, ProductEffortByTier, TierTotals, EffortRange } from '@/types/scoping'

export const HOURLY_RATE = 300
export const HOURS_PER_DAY = 8

// Helper
function er(daysLow: number, daysHigh: number): EffortRange {
  return { daysLow, daysHigh }
}

// ━━━ Tier Qualification Criteria ━━━
// Source: 'Est Essentials Data Org' sheet, rows 4-11

export const TIER_CRITERIA: Record<TierName, TierCriteria> = {
  core: {
    name: 'core',
    price: 47_000,
    aum: { min: 0, max: 500_000_000 },
    licenses: 2,
    funds: { min: 1, max: 1 },
    investors: { min: 0, max: 100 },
    investments: { min: 0, max: 5 },
    additionalCoaAccounts: 0,
    additionalBps: 0,
    crmCustomFields: 0,
    investorMailings: 'Standard Template Only',
    customSecurityRoles: false,
  },
  emerging: {
    name: 'emerging',
    price: 70_000,
    aum: { min: 300_000_000, max: 1_000_000_000 },
    licenses: 3,
    funds: { min: 2, max: 4 },
    investors: { min: 100, max: 200 },
    investments: { min: 5, max: 20 },
    additionalCoaAccounts: 10,
    additionalBps: 2,
    crmCustomFields: 25,
    investorMailings: '3 Custom Mailings (excludes custom SSRS reports)',
    customSecurityRoles: false,
  },
  growth: {
    name: 'growth',
    price: 85_000,
    aum: { min: 1_000_000_000, max: 1_500_000_000 },
    licenses: 4,
    funds: { min: 5, max: 7 },
    investors: { min: 0, max: 200 },
    investments: { min: 0, max: 20 },
    additionalCoaAccounts: 20,
    additionalBps: 5,
    crmCustomFields: 25,
    investorMailings: '3 Custom Mailings (excludes custom SSRS reports)',
    customSecurityRoles: false,
  },
  select: {
    name: 'select',
    price: 155_000,
    aum: { min: 1_500_000_000, max: 5_000_000_000 },
    licenses: 6,
    funds: { min: 8, max: 10 },
    investors: { min: 0, max: 500 },
    investments: { min: 0, max: 50 },
    additionalCoaAccounts: 40,
    additionalBps: 7,
    crmCustomFields: 50,
    investorMailings: '5 Custom Mailings (excludes custom SSRS reports)',
    customSecurityRoles: true,
  },
}

export const TIER_ORDER: TierName[] = ['core', 'emerging', 'growth', 'select']

// ━━━ Product Effort Matrices ━━━
// Source: 'Essentials Standard Projects' sheet, rows 5-12

export const PRODUCT_EFFORT: Record<string, ProductEffortByTier> = {
  fa: {
    productId: 'fa', productName: 'Fund Accounting',
    core: er(14, 14), emerging: er(17, 20), growth: er(21, 25), select: er(23, 29),
    isNoCharge: false,
  },
  crm: {
    productId: 'crm', productName: 'CRM',
    core: er(14, 14), emerging: er(15, 19), growth: er(19, 23), select: er(23, 27),
    isNoCharge: false,
  },
  ip: {
    productId: 'ip', productName: 'Investor Portal',
    core: er(6, 6), emerging: er(6, 6), growth: er(6, 6), select: er(6, 6),
    isNoCharge: false,
  },
  rp: {
    productId: 'rp', productName: 'Reporting Portal',
    core: er(0, 0), emerging: er(0, 0), growth: er(0, 0), select: er(0, 0),
    isNoCharge: false,
  },
  rm: {
    productId: 'rm', productName: 'Report Manager',
    core: er(1, 1), emerging: er(1, 1), growth: er(1, 1), select: er(1, 1),
    isNoCharge: false,
  },
  pbi: {
    productId: 'pbi', productName: 'Power BI Creator',
    core: er(2, 2), emerging: er(2, 2), growth: er(2, 2), select: er(2, 2),
    isNoCharge: false,
  },
  nexius: {
    productId: 'nexius', productName: 'Nexius BI Hub',
    core: er(2, 2), emerging: er(2, 2), growth: er(2, 2), select: er(2, 2),
    isNoCharge: true,
  },
  dmt: {
    productId: 'dmt', productName: 'Data Migration Tool',
    core: er(10, 10), emerging: er(10, 10), growth: er(10, 10), select: er(10, 10),
    isNoCharge: false,
  },
}

export const ESSENTIALS_PRODUCT_IDS = Object.keys(PRODUCT_EFFORT)

// ━━━ Aggregate Totals ━━━
// Source: 'Essentials Standard Projects' sheet, rows 14-17

export const TIER_TOTALS: Record<TierName, TierTotals> = {
  core: {
    daysLow: 49, daysHigh: 49, hoursLow: 376, hoursHigh: 376,
    costAt300Low: 112_800, costAt300High: 112_800, noChargeDays: 2,
  },
  emerging: {
    daysLow: 53, daysHigh: 60, hoursLow: 408, hoursHigh: 464,
    costAt300Low: 122_400, costAt300High: 139_200, noChargeDays: 2,
  },
  growth: {
    daysLow: 61, daysHigh: 69, hoursLow: 472, hoursHigh: 536,
    costAt300Low: 141_600, costAt300High: 160_800, noChargeDays: 2,
  },
  select: {
    daysLow: 67, daysHigh: 77, hoursLow: 520, hoursHigh: 600,
    costAt300Low: 156_000, costAt300High: 180_000, noChargeDays: 2,
  },
}

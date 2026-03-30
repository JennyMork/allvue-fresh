/**
 * Real Allvue Product & Integration Reference Data
 *
 * Data sources:
 * - PRM_PRODUCT_CATALOG from prmReferenceData.ts (scoping catalog)
 * - PRM_INTEGRATION_REGISTRY from prmReferenceData.ts (13 real integrations)
 * - PRM_BUNDLE_PATTERNS from prmReferenceData.ts (multi-product profiles)
 * - Business Processes source: 'FA Business Process Essentials' sheet
 * - Security Types source: 'FA Security Types Essentials' sheet
 * - Allocation Rules source: 'FA Allocation Rules Essentials' sheet
 *
 * WARNING: Do not fabricate data. All entries trace to real source files.
 */

import type { IntegrationSpec, BusinessProcess, SecurityType, AllocationRule, ProductScopingEntry, IntegrationScopingEntry, BundlePattern } from '@/types/scoping'
import { HOURLY_RATE, HOURS_PER_DAY } from './tierDefinitions'

const COST_PER_DAY = HOURLY_RATE * HOURS_PER_DAY  // $2,400

// ─── Helper: Parse range strings (e.g., '17-28' → { low: 17, high: 28 }) ───
function parseRange(rangeStr: string): { low: number; high: number } {
  if (!rangeStr || typeof rangeStr !== 'string') return { low: 0, high: 0 }
  const parts = rangeStr.split('-').map(p => parseInt(p.trim(), 10))
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return { low: parts[0], high: parts[1] }
  }
  const single = parseInt(rangeStr, 10)
  if (!isNaN(single)) return { low: single, high: single }
  return { low: 0, high: 0 }
}

function parseCostRange(costStr: string): { low: number; high: number } {
  if (!costStr || costStr === 'varies') return { low: 0, high: 0 }
  const cleaned = costStr.replace(/[$,]/g, '').replace(/\s/g, '')
  const parts = cleaned.split('-').map(p => parseInt(p.trim(), 10))
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return { low: parts[0], high: parts[1] }
  }
  const single = parseInt(cleaned, 10)
  if (!isNaN(single)) return { low: single, high: single }
  return { low: 0, high: 0 }
}

// ─── Real Product Catalog (from PRM_PRODUCT_CATALOG) ───
export const PRODUCT_CATALOG: ProductScopingEntry[] = [
  {
    id: 'PC', productId: 'PC', name: 'Public Credit Front Office',
    family: 'credit-fo', platform: 'Everest', complexity: 'High',
    scopingDaysRange: parseRange('17-28'),
    scopingCostRange: parseCostRange('$40,800-$67,200'),
    soeHoursRange: parseRange('200-280'),
  },
  {
    id: 'PDE', productId: 'PDE', name: 'Private Debt Essentials Front Office',
    family: 'credit-fo', platform: 'Everest', complexity: 'High',
    scopingDaysRange: parseRange('22-32'),
    scopingCostRange: parseCostRange('$52,800-$76,800'),
    soeHoursRange: parseRange('176-256'),
  },
  {
    id: 'TOM', productId: 'TOM', name: 'Trade Order Management',
    family: 'credit-fo', platform: 'Everest', complexity: 'Med',
    scopingDaysRange: parseRange('13-20'),
    scopingCostRange: parseCostRange('$31,200-$48,000'),
    soeHoursRange: parseRange('104-160'),
  },
  {
    id: 'CLO-COMP', productId: 'CLO-COMP', name: 'CLO Compliance',
    family: 'credit-acct', platform: 'Everest', complexity: 'High',
    scopingDaysRange: parseRange('44-64'),
    scopingCostRange: parseCostRange('$105,600-$153,600'),
    soeHoursRange: parseRange('352-512'),
  },
  {
    id: 'FUND-COMP', productId: 'FUND-COMP', name: 'Fund Compliance',
    family: 'credit-acct', platform: 'Everest', complexity: 'High',
    scopingDaysRange: parseRange('23-40'),
    scopingCostRange: parseCostRange('$55,200-$96,000'),
    soeHoursRange: parseRange('184-320'),
  },
  {
    id: 'BB', productId: 'BB', name: 'Borrowing Base Compliance',
    family: 'credit-acct', platform: 'Everest', complexity: 'High',
    scopingDaysRange: parseRange('40-80'),
    scopingCostRange: parseCostRange('$96,000-$192,000'),
    soeHoursRange: parseRange('320-640'),
  },
  {
    id: 'FF', productId: 'FF', name: 'Subscription Facility Management',
    family: 'fund-finance', platform: 'Everest', complexity: 'Med',
    scopingDaysRange: parseRange('20-35'),
    scopingCostRange: parseCostRange('$48,000-$84,000'),
    soeHoursRange: parseRange('288-368'),
  },
  {
    id: 'RM', productId: 'RM', name: 'Research Management',
    family: 'credit-fo', platform: 'Everest', complexity: 'Med',
    scopingDaysRange: parseRange('18-26'),
    scopingCostRange: parseCostRange('$43,200-$62,400'),
    soeHoursRange: parseRange('144-208'),
  },
  {
    id: 'PERF-ATTR', productId: 'PERF-ATTR', name: 'Performance Attribution',
    family: 'data-analytics', platform: 'Everest', complexity: 'Med',
    scopingDaysRange: parseRange('15-25'),
    scopingCostRange: parseCostRange('$36,000-$60,000'),
    soeHoursRange: parseRange('120-200'),
  },
  {
    id: 'IRR', productId: 'IRR', name: 'IRR',
    family: 'data-analytics', platform: 'Everest', complexity: 'Med',
    scopingDaysRange: parseRange('23-34'),
    scopingCostRange: parseCostRange('$55,200-$81,600'),
    soeHoursRange: parseRange('184-272'),
  },
  {
    id: 'CRM', productId: 'CRM', name: 'CRM',
    family: 'equity', platform: 'Dynamics 365', complexity: 'Med',
    scopingDaysRange: parseRange('17-26'),
    scopingCostRange: parseCostRange('$40,800-$62,400'),
    soeHoursRange: parseRange('136-208'),
  },
  {
    id: 'FA', productId: 'FA', name: 'Fund Accounting',
    family: 'equity', platform: 'Dynamics 365', complexity: 'High',
    scopingDaysRange: parseRange('50-60'),
    scopingCostRange: parseCostRange('$120,000-$144,000'),
    soeHoursRange: parseRange('400-480'),
  },
  {
    id: 'CA', productId: 'CA', name: 'Corporate Accounting',
    family: 'equity', platform: 'Dynamics 365', complexity: 'Med',
    scopingDaysRange: parseRange('25-35'),
    scopingCostRange: parseCostRange('$60,000-$84,000'),
    soeHoursRange: parseRange('200-280'),
  },
  {
    id: 'IP', productId: 'IP', name: 'Investor Portal',
    family: 'equity', platform: 'Dynamics 365', complexity: 'Low',
    scopingDaysRange: parseRange('8-8'),
    scopingCostRange: parseCostRange('$19,200-$19,200'),
    soeHoursRange: parseRange('64-64'),
  },
  {
    id: 'BI', productId: 'BI', name: 'Business Intelligence',
    family: 'data-analytics', platform: 'Dynamics 365', complexity: 'Med',
    scopingDaysRange: parseRange('10-20'),
    scopingCostRange: parseCostRange('$24,000-$48,000'),
    soeHoursRange: parseRange('80-160'),
  },
  {
    id: 'NEX', productId: 'NEX', name: 'Nexius Data Platform',
    family: 'data-analytics', platform: 'Cloud', complexity: 'Low',
    scopingDaysRange: parseRange('2-6'),
    scopingCostRange: { low: 0, high: 0 }, // varies
    soeHoursRange: parseRange('16-48'),
  },
]

// ─── Real Integration Registry (from PRM_INTEGRATION_REGISTRY) ───
export const INTEGRATION_REGISTRY: IntegrationScopingEntry[] = [
  {
    intCode: 'INT-001', name: 'Reference Data - IHSMarkit LRD',
    scopingDays: 3, soeHours: 45, nonBillable: true,
    capabilityAreas: ['Reference Data', 'Market Data Ingestion'],
  },
  {
    intCode: 'INT-002', name: 'Reference & Market Data - Bloomberg',
    scopingDays: 6, soeHours: 61, nonBillable: true,
    capabilityAreas: ['Reference Data', 'Market Data Ingestion'],
  },
  {
    intCode: 'INT-003', name: 'Reference Data - Virtus',
    scopingDays: 3, soeHours: 25, nonBillable: true,
    capabilityAreas: ['Reference Data'],
  },
  {
    intCode: 'INT-004', name: 'Back Office - WSO Web',
    scopingDays: 13, soeHours: 103, nonBillable: true,
    capabilityAreas: ['Back Office Integration', 'Reconciliation'],
  },
  {
    intCode: 'INT-005', name: 'Back Office - WSO Admin',
    scopingDays: 13, soeHours: 103, nonBillable: true,
    capabilityAreas: ['Back Office Integration'],
  },
  {
    intCode: 'INT-006', name: 'Back Office - Virtus',
    scopingDays: 13, soeHours: 100, nonBillable: true,
    capabilityAreas: ['Back Office Integration'],
  },
  {
    intCode: 'INT-007', name: 'Matching/Settlement - ClearPar',
    scopingDays: 19, soeHours: 150, nonBillable: true,
    capabilityAreas: ['Trade Matching'],
  },
  {
    intCode: 'INT-008', name: 'Matching/Settlement - DTCC CTM',
    scopingDays: 13, soeHours: 100, nonBillable: true,
    capabilityAreas: ['Trade Matching'],
  },
  {
    intCode: 'INT-009', name: 'Execution Venue - Bloomberg FIX',
    scopingDays: 13, soeHours: 100, nonBillable: true,
    capabilityAreas: ['Electronic Execution'],
  },
  {
    intCode: 'INT-010', name: 'Execution Venue - FX Connect',
    scopingDays: 10, soeHours: 78, nonBillable: true,
    capabilityAreas: ['Electronic Execution'],
  },
  {
    intCode: 'INT-011', name: 'Execution Venue - MarketAxess',
    scopingDays: 25, soeHours: 195, nonBillable: true,
    capabilityAreas: ['Electronic Execution'],
  },
  {
    intCode: 'INT-012', name: 'Execution Venue - Octaura',
    scopingDays: 'TBD', soeHours: 80, nonBillable: true,
    capabilityAreas: ['Electronic Execution'],
  },
  {
    intCode: 'INT-013', name: 'Claira Document Ingestion',
    scopingDays: 'TBD', soeHours: 136, nonBillable: true,
    capabilityAreas: ['Document Ingestion'],
  },
]

// ─── Bundle Patterns (from PRM_BUNDLE_PATTERNS) ───
export const BUNDLE_PATTERNS: BundlePattern[] = [
  {
    profileName: 'CLO Manager',
    firmTypes: ['CLO Manager', 'Multi-Strategy Credit'],
    coreProducts: ['PC', 'CLO-COMP', 'TOM'],
    typicalIntegrations: ['INT-001', 'INT-007', 'INT-009'],
    optionalProducts: ['BB', 'RM', 'PERF-ATTR'],
  },
  {
    profileName: 'Private Credit / Direct Lending',
    firmTypes: ['Private Credit'],
    coreProducts: ['PDE', 'FUND-COMP'],
    typicalIntegrations: ['INT-001'],
    optionalProducts: ['FF', 'BB'],
  },
  {
    profileName: 'PE Fund',
    firmTypes: ['PE Fund'],
    coreProducts: ['CRM', 'FA', 'CA', 'IP'],
    typicalIntegrations: [],
    optionalProducts: ['BI', 'NEX'],
  },
  {
    profileName: 'Fund of Funds / LP',
    firmTypes: ['Fund of Funds', 'LP'],
    coreProducts: ['CRM', 'IP'],
    typicalIntegrations: [],
    optionalProducts: ['BI', 'NEX'],
  },
]

// ─── Legacy integrations (kept for backward compatibility, use INTEGRATION_REGISTRY instead) ───
function integration(id: string, name: string, complexity: 'Low' | 'Med' | 'High', days: number): IntegrationSpec {
  return { id, name, complexity, days, costPerDay: COST_PER_DAY, totalCost: days * COST_PER_DAY }
}

export const INTEGRATIONS: Record<string, IntegrationSpec> = {
  dealcloud: integration('dealcloud', 'DealCloud Integration', 'Med', 10),
  cash_recon: integration('cash_recon', 'Cash and Position Reconciliation Imports', 'Med', 12),
  active_deal_migration: integration('active_deal_migration', 'Active Deal Data Migration', 'Med', 12),
  geneva_loader: integration('geneva_loader', 'Geneva Loader', 'High', 15),
  wso: integration('wso', 'WSO Integration', 'High', 18),
  bloomberg_sapi: integration('bloomberg_sapi', 'Bloomberg SAPI', 'Med', 10),
  markit_lrd: integration('markit_lrd', 'Markit Loan Reference Data', 'Med', 8),
  marketaxess: integration('marketaxess', 'MarketAxess (FIX)', 'High', 14),
  tradeweb: integration('tradeweb', 'Tradeweb (FIX)', 'High', 14),
  bill_com: integration('bill_com', 'Bill.com Integration', 'Low', 5),
  claira: integration('claira', 'Claira Document Ingestion', 'Med', 8),
}

export const ESSENTIALS_ELIGIBLE_FUND_TYPES = new Set(['buyout_vc'])

export const ESSENTIALS_INELIGIBLE_FUND_TYPES: Record<string, string> = {
  fund_of_funds: 'FoF structures require separate implementation scope',
  real_estate: 'Real Estate funds not covered by Equity Essentials',
  infrastructure: 'Infrastructure funds not covered by Equity Essentials',
  unitized: 'Unitized/Share Class funds require custom configuration',
  credit: 'Credit strategies use Everest platform, not Equity Essentials',
  multi_strategy: 'Multi-strategy may require multiple product families',
}

export const STANDARD_BUSINESS_PROCESSES: BusinessProcess[] = [
  { code: 'INVCMT', name: 'Investor Commitments' },
  { code: 'INVCC', name: 'Investor Capital Call' },
  { code: 'INVDIST', name: 'Investor Cash Distribution' },
  { code: 'SELL', name: 'Sale' },
  { code: 'BUY', name: 'Purchase' },
  { code: 'INVWOFF', name: 'Investment Write Off' },
  { code: 'VALUATION', name: 'Valuation' },
  { code: 'CARRY', name: 'Carry Allocation' },
  { code: 'FUNDOPS', name: 'Fund Operations' },
  { code: 'INVSTKD', name: 'Investor Stock Distribution' },
  { code: 'MGTEXP', name: 'Management Fee Expense' },
  { code: 'CONV', name: 'Security Conversion' },
  { code: 'SS', name: 'Stock Split' },
  { code: 'INVTRANSFR', name: 'Investor Transfer' },
  { code: 'JOURNAL', name: 'General Journal' },
  { code: 'IFCMT', name: 'Investee Commitment' },
  { code: 'INTACC', name: 'Interest Accrual' },
  { code: 'INTPAYMNT', name: 'Interest Payment' },
  { code: 'INVSC', name: 'Investor Sub Close P&L True Up' },
  { code: 'MEMO', name: 'Memo Ledger' },
  { code: 'EPU', name: 'Equity Pickup' },
  { code: 'INVREAL', name: 'Investor Reallocation' },
  { code: 'FXADJ', name: 'Exchange Rate Adjustment' },
]

export const STANDARD_SECURITY_TYPES: SecurityType[] = [
  { typeName: 'Common', description: 'Investment in Common Shares', trackQuantity: true, multipleLots: true },
  { typeName: 'Preferred', description: 'Investment in Preferred Shares', trackQuantity: true, multipleLots: true },
  { typeName: 'Partnership with Units', description: 'Investment in Investee Funds', trackQuantity: true, multipleLots: true },
  { typeName: 'Partnership without Units', description: 'Investment in Investee Funds', trackQuantity: false, multipleLots: false },
  { typeName: 'Escrow', description: 'Escrow', trackQuantity: false, multipleLots: false },
  { typeName: 'Debt', description: 'Debt Investments', trackQuantity: false, multipleLots: false, debtType: 'Loan' },
  { typeName: 'Warrants', description: 'Warrants', trackQuantity: true, multipleLots: true },
  { typeName: 'Options', description: 'Options', trackQuantity: true, multipleLots: false },
  { typeName: 'Internal Debt', description: 'Internal Debt', trackQuantity: false, multipleLots: false },
  { typeName: 'Internal Equity', description: 'Internal Equity', trackQuantity: true, multipleLots: true },
]

export const STANDARD_ALLOCATION_RULES: AllocationRule[] = [
  { name: '80-20 Allocation Rule', dateType: 'By Posting Date', rounding: 0.01, notes: '20% to GP, 80% allocated to all partners based on commitment' },
  { name: 'By Capital Account Balance', dateType: 'By Posting Date', rounding: 0.01, notes: 'Allocation based on capital account balances as of posting date' },
  { name: 'By Commitment', dateType: 'By Posting Date', rounding: 0.01, notes: 'Allocation based on commitments as of posting date' },
  { name: 'By Unfunded Commitment', dateType: 'By Posting Date', rounding: 1, notes: 'Based on unfunded commitments, rounded to nearest dollar' },
  { name: 'Commitment by Date - GP Only', dateType: 'By Posting Date', rounding: 0.01, notes: 'By commitment to GP company investor type only' },
  { name: 'Commitment by Date - LP Only', dateType: 'By Posting Date', rounding: 0.01, notes: 'By commitment to LP company investor type only' },
  { name: 'Commitment Rounded', dateType: 'By Posting Date', rounding: 1, notes: 'Based on commitments, rounded to nearest dollar' },
  { name: 'Historical', dateType: 'N/A', rounding: null, notes: 'System allocation for security conversions, transfers' },
  { name: 'Invested Capital', dateType: 'By Posting Date', rounding: null, notes: 'Based on Invested Capital Account Group' },
  { name: 'Investment Balance by Lot', dateType: 'By Posting Date', rounding: 0.01, notes: 'Based on investment balances by individual lot' },
  { name: 'Investment Balance by Security', dateType: 'By Posting Date', rounding: 0.01, notes: 'Based on investment balances by security' },
  { name: 'Investment Balance by Issuer', dateType: 'By Posting Date', rounding: 0.01, notes: 'Based on investment balances' },
  { name: 'Management Fee - Inv Cap Calls', dateType: 'By Posting Date', rounding: 0.01, notes: 'Investor Management fees based on Investor specific rules' },
  { name: 'Management Fee Expense - Commit', dateType: 'By Posting Date', rounding: 0.01, notes: 'Investment Management fees based on Investee Commitment balances' },
  { name: 'MANUAL', dateType: 'By Posting Date', rounding: 0.01, notes: 'System logic used in system calculated entries' },
  { name: 'Static Proportions', dateType: 'By Posting Date', rounding: 0.01, notes: 'Allocation by static investor portions' },
  { name: 'System Allocation Rule', dateType: 'By Posting Date', rounding: 0.01, notes: 'Used internally (Interest Transfer, Subsequent Close, etc.)' },
  { name: 'User Defined', dateType: 'User Defined', rounding: 0.01, notes: 'Allocation done manually by Investor at time of entry' },
]

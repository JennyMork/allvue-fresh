/**
 * Salesforce Service
 *
 * Provides client/opportunity lookup from Salesforce CRM.
 * Used in Client Profile to import prospect data.
 *
 * Auth: API token stored in localStorage via Settings panel.
 */

import type { SalesforceConfig, SalesforceOpportunity, ClientIndustry } from '@/types';

// ─── localStorage Keys ──────────────────────────────────────

const LS_INSTANCE_URL = 'salesforce-instance-url';
const LS_ACCESS_TOKEN = 'salesforce-access-token';

// ─── Config Helpers ─────────────────────────────────────────

export function getSalesforceConfig(): SalesforceConfig | null {
  const instanceUrl = localStorage.getItem(LS_INSTANCE_URL);
  const accessToken = localStorage.getItem(LS_ACCESS_TOKEN);
  if (!instanceUrl || !accessToken) return null;
  return { instanceUrl: instanceUrl.replace(/\/$/, ''), accessToken };
}

export function saveSalesforceConfig(config: SalesforceConfig): void {
  localStorage.setItem(LS_INSTANCE_URL, config.instanceUrl.replace(/\/$/, ''));
  localStorage.setItem(LS_ACCESS_TOKEN, config.accessToken);
}

export function clearSalesforceConfig(): void {
  localStorage.removeItem(LS_INSTANCE_URL);
  localStorage.removeItem(LS_ACCESS_TOKEN);
}

export function isSalesforceConfigured(): boolean {
  return getSalesforceConfig() !== null;
}

// ─── API Helpers ────────────────────────────────────────────

async function sfFetch(path: string, config: SalesforceConfig): Promise<Response> {
  const url = `${config.instanceUrl}/services/data/v59.0${path}`;
  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json'
    }
  });

  if (response.status === 401) {
    throw new Error('Salesforce session expired. Please update your access token in Settings.');
  }
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Salesforce API error (${response.status}): ${body}`);
  }
  return response;
}

// ─── Test Connection ────────────────────────────────────────

export async function testSalesforceConnection(): Promise<{ success: boolean; message: string; identity?: string }> {
  const config = getSalesforceConfig();
  if (!config) return { success: false, message: 'Salesforce is not configured. Add your instance URL and access token in Settings.' };

  try {
    const response = await sfFetch('/limits', config);
    const data = await response.json();
    const dailyApiCalls = data.DailyApiRequests;
    return {
      success: true,
      message: `Connected. API calls: ${dailyApiCalls?.Remaining ?? '?'}/${dailyApiCalls?.Max ?? '?'} remaining.`,
      identity: config.instanceUrl
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Connection failed'
    };
  }
}

// ─── Search Opportunities ───────────────────────────────────

export async function searchOpportunities(query: string): Promise<SalesforceOpportunity[]> {
  const config = getSalesforceConfig();
  if (!config) throw new Error('Salesforce not configured');

  const soql = `SELECT Id, Name, Account.Name, Account.Industry, Amount, StageName, CloseDate, Description
    FROM Opportunity
    WHERE Name LIKE '%${query.replace(/'/g, "\\'")}%'
    OR Account.Name LIKE '%${query.replace(/'/g, "\\'")}%'
    ORDER BY LastModifiedDate DESC
    LIMIT 20`;

  const response = await sfFetch(`/query?q=${encodeURIComponent(soql)}`, config);
  const data = await response.json();

  return (data.records || []).map((rec: Record<string, unknown>): SalesforceOpportunity => {
    const account = rec.Account as Record<string, unknown> | null;
    return {
      id: rec.Id as string,
      name: rec.Name as string,
      accountName: account?.Name as string || '',
      industry: account?.Industry as string || '',
      amount: (rec.Amount as number) || 0,
      stageName: rec.StageName as string || '',
      closeDate: rec.CloseDate as string || '',
      contactName: '',
      contactEmail: '',
      description: rec.Description as string || ''
    };
  });
}

// ─── Get Opportunity with Contacts ──────────────────────────

export async function getOpportunityDetail(opportunityId: string): Promise<SalesforceOpportunity> {
  const config = getSalesforceConfig();
  if (!config) throw new Error('Salesforce not configured');

  // Get opportunity
  const oppResponse = await sfFetch(`/sobjects/Opportunity/${opportunityId}`, config);
  const opp = await oppResponse.json();

  // Try to get primary contact
  let contactName = '';
  let contactEmail = '';
  try {
    const contactSoql = `SELECT Contact.Name, Contact.Email, Role
      FROM OpportunityContactRole
      WHERE OpportunityId = '${opportunityId}'
      AND IsPrimary = true
      LIMIT 1`;
    const contactRes = await sfFetch(`/query?q=${encodeURIComponent(contactSoql)}`, config);
    const contactData = await contactRes.json();
    if (contactData.records?.length > 0) {
      const contact = contactData.records[0].Contact as Record<string, unknown> | null;
      contactName = contact?.Name as string || '';
      contactEmail = contact?.Email as string || '';
    }
  } catch {
    // Contact lookup is optional
  }

  // Get account industry
  let accountName = '';
  let industry = '';
  if (opp.AccountId) {
    try {
      const acctRes = await sfFetch(`/sobjects/Account/${opp.AccountId}?fields=Name,Industry`, config);
      const acct = await acctRes.json();
      accountName = acct.Name || '';
      industry = acct.Industry || '';
    } catch {
      // Account lookup optional
    }
  }

  return {
    id: opp.Id,
    name: opp.Name,
    accountName,
    industry,
    amount: opp.Amount || 0,
    stageName: opp.StageName || '',
    closeDate: opp.CloseDate || '',
    contactName,
    contactEmail,
    description: opp.Description || ''
  };
}

// ─── Map Salesforce Industry → Allvue ClientIndustry ────────

export function mapSalesforceIndustry(sfIndustry: string): ClientIndustry {
  const lower = (sfIndustry || '').toLowerCase();

  if (lower.includes('credit') || lower.includes('lending') || lower.includes('debt'))
    return 'private-credit';
  if (lower.includes('private equity') || lower.includes('pe ') || lower.includes('buyout'))
    return 'private-equity';
  if (lower.includes('hedge'))
    return 'hedge-fund';
  if (lower.includes('asset manage') || lower.includes('investment manage'))
    return 'asset-manager';
  if (lower.includes('insurance'))
    return 'insurance';
  if (lower.includes('bank'))
    return 'bank';
  if (lower.includes('fund of funds') || lower.includes('fund-of-funds') || lower.includes('fof'))
    return 'fund-of-funds';
  if (lower.includes('family office'))
    return 'family-office';

  return 'other';
}

// ─── Format AUM ─────────────────────────────────────────────

export function formatAUM(amount: number): string {
  if (!amount || amount <= 0) return '';
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(1)}B`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(0)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(0)}K`;
  return `$${amount}`;
}

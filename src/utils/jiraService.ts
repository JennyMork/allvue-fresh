import type { SOE, JiraCustomer } from '@/types';

// Safe helper to process newlines - handles non-string values
const safeReplace = (text: unknown): string => {
  if (typeof text !== 'string') return '';
  return text.replace(/\\n/g, '\n');
};

// ─── Jira Proxy Helper ──────────────────────────────────────────────────────────
// Dev  → /jira-api (Vite middleware intercepts POST server-side, proxy handles GET)
// Prod → Firebase Cloud Function
const FIREBASE_FUNCTION_URL =
  'https://europe-west2-allvue-soe-library.cloudfunctions.net/jiraProxy';

async function jiraFetch(
  method: 'GET' | 'POST',
  path: string,
  auth: string,
  body?: unknown
): Promise<Response> {
  if (import.meta.env.DEV) {
    // Dev — all requests go to /jira-api.
    // GET: handled by Vite proxy → Jira.
    // POST: intercepted by jiraPostMiddleware in vite.config → direct HTTPS to Jira.
    return fetch(`/jira-api${path}`, {
      method,
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  // Production — Firebase Cloud Function proxy
  const envelope = {
    method,
    path,
    headers: { Authorization: `Basic ${auth}` },
    ...(body ? { body } : {}),
  };

  return fetch(FIREBASE_FUNCTION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  });
}

// Valid Jira Components for FOD project
const VALID_COMPONENTS = [
  'Compliance - BB Portfolio Max Advance Rates',
  'QA',
  'PFA',
  'Security Master',
  'Front Office',
  'UDF',
  'Apex',
  'Deal KPIs',
  'Scheduled Action',
  'Compliance - Coverage & Liability Tests',
  'Contracts',
  'User Training',
  'Environment Setup',
  'Amendment Workflow',
  'Credit Review',
  'Warehouse Management',
  'User Roles',
  'Compliance - Waterfall',
  'ESG',
  'Transactions',
  'Compliance - Valuation Adjustment Events',
  'GL Hub',
  'Covenants',
  'Compliance - BB Eligibility Tests',
  'Compliance - Advance Rate & Virtual Tranche',
  'Compliance - Pre-Trade',
  'Performance',
  'Issuer Template',
  'LPPM',
  'Ratings',
  'API Import',
  'Compliance - Hypo',
  'Compliance - Borrowing Base Tests',
  'Data Manager',
  'Cash Recon',
  'Portfolio Management (DL)',
  'Lists',
  'Portfolio Management',
  'Holdings',
  'Portfolio Workflow',
  'Cap Structure',
  'Operations',
  'integration',
  'Security/Roles',
  'Compliance - PCS',
  'Compliance - Notching',
  'Direct Lending Workflow',
  'Financials',
  'Asset Templates',
  'Compliance - CQ Tests',
  'Dashboard',
  'Database',
  'B2B Subscriptions/Publications',
  'Compliance - Concentration Tests',
  'Reports',
  'Credit Workflows',
  'Trade Management',
  'Trade Workflows',
  'Investment',
  'Compliance - Reporting',
  'B2B Data Imports',
  'Compliance - CLO Tests',
  'Allocation Methodology',
  'Analysis'
];

const COMPONENT_FALLBACK = 'Front Office';

import { STANDARD_PHASES as PHASES, getPhaseName, sortByPhase, PHASE_ORDER } from '@/utils/phases';

// Jira teams configuration — `jiraId` is the Jira-managed Team field UUID
export const JIRA_TEAMS = [
  { id: 'Lond1', name: 'Lond1', fullName: 'London Team 1',     jiraId: '9f7f40d2-5d77-46e9-ab9f-49542eaa5a96' },
  { id: 'East1', name: 'East1', fullName: 'East Coast Team 1',  jiraId: '3bf8c2a0-6532-48b6-ac50-89ef4a85a2f5-90' },
  { id: 'West1', name: 'West1', fullName: 'West Coast Team 1',  jiraId: '7fb5784a-5857-4fbd-abab-1471cf698c55' },
  { id: 'Pune1', name: 'Pune1', fullName: 'Pune Team 1',        jiraId: '1861a22e-f447-4e12-a628-67df72c49cdf' },
  { id: 'Comp1', name: 'Comp1', fullName: 'Compliance Team 1',  jiraId: '3bf8c2a0-6532-48b6-ac50-89ef4a85a2f5-80' }
];

// Resolve team name to the Jira Team field UUID (raw string for writes)
function resolveTeamField(teamName: string): string | undefined {
  const team = JIRA_TEAMS.find(t => t.name === teamName);
  return team?.jiraId;
}

// Types
export interface JiraStory {
  type: 'Story' | 'Enabler';
  summary: string;
  description: string;
  hours: number;
  soeId: string;
  soeTitle: string;
  stepNum: number;
  isStandard: boolean;
  needsAIReview?: boolean;
  responsible: string;
  action: string;
  instructions: string;
  prerequisites: string;
  inputsRequired: string;
  tools: string;
  outputs: string;
  checkpoint: string;
  criticalNotes: string;
  commonIssues: string;
  component?: string;  // Jira component for this story
}

export interface JiraEpic {
  type: 'Epic';
  summary: string;
  description: string;
  phase: string;
  isStandard: boolean;
  stories: JiraStory[];
}

export interface JiraHierarchy {
  type: 'Initiative';
  summary: string;
  description: string;
  team: string;
  customer: string;
  customerId: string;  // Jira customer option ID
  epics: JiraEpic[];
}

export interface JiraSettings {
  team: string;
  customer: string;
  customerId: string;  // Jira customer option ID
  apiEmail: string;
  apiToken: string;
}

// Utility functions
const getProductCode = (productId: string): string => {
  const codes: Record<string, string> = {
    'PD': 'PD', 'IA': 'IA', 'PC': 'PC', 'nexius': 'NEX', 'NEX': 'NEX',
    'prod-bi': 'BI', 'PDE': 'PDE', 'PM-PRE': 'PMO', 'prod-integrations': 'INT'
  };
  return codes[productId] || productId.toUpperCase().substring(0, 3);
};

// Validate and map component to Jira
const mapComponentToJira = (component: string | undefined): string => {
  if (!component) return COMPONENT_FALLBACK;
  if (VALID_COMPONENTS.includes(component)) return component;
  // Try case-insensitive match
  const match = VALID_COMPONENTS.find(c => c.toLowerCase() === component.toLowerCase());
  if (match) return match;
  console.warn(`Component "${component}" not found in Jira. Using fallback: ${COMPONENT_FALLBACK}`);
  return COMPONENT_FALLBACK;
};

// Calculate story points from hours (hours / 4, minimum 1)
const calculateStoryPoints = (hours: number): number => {
  return Math.max(1, Math.round(hours / 4));
};

// Format acceptance criteria as markdown checklist
const formatAcceptanceCriteria = (story: JiraStory): string => {
  const criteria: string[] = [];
  if (story.outputs) {
    criteria.push(`- [ ] Deliverables: ${safeReplace(story.outputs)}`);
  }
  if (story.checkpoint) {
    criteria.push(`- [ ] Checkpoint: ${safeReplace(story.checkpoint)}`);
  }
  return criteria.join('\n') || '- [ ] Task completed successfully';
};

const sortSOEsByPhase = (soes: SOE[]): SOE[] => sortByPhase(soes);

// Jira Service
export const JiraService = {
  generateStorySummary: (clientName: string, step: any, productId: string, isEngineering = true): string => {
    const type = isEngineering ? 'ENG' : 'ANALYSIS';
    const productCode = getProductCode(productId);
    return `[${clientName}] - ${type} - ${productCode} - ${step.action}`;
  },

  generateJiraHierarchy: (clientName: string, soes: SOE[], teamId = 'Lond1', customerId = ''): JiraHierarchy => {
    console.log('[JiraService.generateJiraHierarchy] Input SOEs:', soes.length, soes.map(s => ({ id: s.soeId, title: s.title, productId: s.productId, steps: s.executionSteps?.length || 0 })));
    
    const initiative: JiraHierarchy = {
      type: 'Initiative',
      summary: `[${clientName}] Implementation`,
      description: `Implementation project for ${clientName}`,
      team: teamId,
      customer: clientName,
      customerId: customerId,
      epics: []
    };

    const phaseGroups: Record<string, { standard: SOE[]; custom: SOE[] }> = {};
    sortSOEsByPhase(soes).forEach(soe => {
      const phase = soe.phase || 'configuration';
      if (!phaseGroups[phase]) phaseGroups[phase] = { standard: [], custom: [] };
      
      // FIX v10.4.5: Detect custom SOEs by checking for custom SOE properties
      // Custom SOEs have isDirectFromSOW, sourceCustomWork, or productId === 'custom'
      const isCustom = (soe as any).isDirectFromSOW || 
                       (soe as any).sourceCustomWork || 
                       soe.productId === 'custom';
      
      if (isCustom) {
        console.log('[JiraService] Adding custom SOE to custom group:', soe.soeId, soe.title, 'phase:', phase);
        phaseGroups[phase].custom.push(soe);
      } else {
        phaseGroups[phase].standard.push(soe);
      }
    });
    
    console.log('[JiraService] Phase groups:', Object.entries(phaseGroups).map(([phase, groups]) => ({ phase, standard: groups.standard.length, custom: groups.custom.length })));

    Object.entries(phaseGroups).forEach(([phase, groups]) => {
      if (groups.standard.length > 0) {
        const epic: JiraEpic = {
          type: 'Epic',
          summary: `${clientName} - FO Standard - ${getPhaseName(phase)}`,
          description: `Standard implementation tasks for ${phase}`,
          phase: phase,
          isStandard: true,
          stories: []
        };

        groups.standard.forEach(soe => {
          console.log('[JiraService] Processing STANDARD SOE:', soe.soeId, 'executionSteps:', soe.executionSteps?.length || 0);
          if (soe.executionSteps && soe.executionSteps.length > 0) {
            soe.executionSteps.forEach(step => {
              const isBA = (step.responsible || '').toLowerCase().includes('analyst') ||
                (step.action || '').toLowerCase().includes('analysis');
              epic.stories.push({
                type: isBA ? 'Enabler' : 'Story',
                summary: JiraService.generateStorySummary(clientName, step, soe.productId, !isBA),
                description: step.description || '',
                hours: step.hours || 0,
                soeId: soe.soeId,
                soeTitle: soe.title,
                stepNum: step.num,
                isStandard: true,
                responsible: step.responsible || 'Consultant',
                action: step.action || '',
                instructions: step.instructions || '',
                prerequisites: step.prerequisites || '',
                inputsRequired: step.inputsRequired || '',
                tools: step.tools || '',
                outputs: step.outputs || '',
                checkpoint: step.checkpoint || '',
                criticalNotes: step.criticalNotes || '',
                commonIssues: step.commonIssues || '',
                component: mapComponentToJira(soe.component)
              });
            });
          }
        });
        if (epic.stories.length > 0) {
          initiative.epics.push(epic);
        }
      }

      if (groups.custom.length > 0) {
        const epic: JiraEpic = {
          type: 'Epic',
          summary: `${clientName} - FO Custom - ${getPhaseName(phase)}`,
          description: `Custom implementation tasks for ${phase}`,
          phase: phase,
          isStandard: false,
          stories: []
        };

        groups.custom.forEach(soe => {
          if (soe.executionSteps) {
            soe.executionSteps.forEach(step => {
              const isBA = (step.responsible || '').toLowerCase().includes('analyst');
              epic.stories.push({
                type: isBA ? 'Enabler' : 'Story',
                summary: JiraService.generateStorySummary(clientName, step, soe.productId, !isBA),
                description: step.description || '',
                hours: step.hours || 0,
                soeId: soe.soeId,
                soeTitle: soe.title,
                stepNum: step.num,
                isStandard: false,
                needsAIReview: true,
                responsible: step.responsible || 'Consultant',
                action: step.action || '',
                instructions: step.instructions || '',
                prerequisites: step.prerequisites || '',
                inputsRequired: step.inputsRequired || '',
                tools: step.tools || '',
                outputs: step.outputs || '',
                checkpoint: step.checkpoint || '',
                criticalNotes: step.criticalNotes || '',
                commonIssues: step.commonIssues || '',
                component: mapComponentToJira(soe.component)
              });
            });
          }
        });
        if (epic.stories.length > 0) {
          initiative.epics.push(epic);
        }
      }
    });

    return initiative;
  },

  exportToCSV: (hierarchy: JiraHierarchy, selectedStories: Record<string, boolean>, storyEdits?: Record<string, Partial<JiraStory>>): void => {
    // Guard against empty or invalid input
    if (!hierarchy || !selectedStories || Object.keys(selectedStories).length === 0) {
      throw new Error('Cannot export CSV: no hierarchy or no stories selected');
    }

    const rows: string[][] = [['Summary', 'Issue Type', 'Description', 'Parent', 'Labels', 'Original Estimate', 'Team']];
    rows.push([hierarchy.summary, 'Initiative', hierarchy.description, '', 'implementation', '', hierarchy.team]);

    hierarchy.epics.forEach(epic => {
      if (epic.stories.some(s => selectedStories[`${s.soeId}-${s.stepNum}`])) {
        rows.push([epic.summary, 'Epic', epic.description, hierarchy.summary, `implementation,${epic.phase}`, '', hierarchy.team]);

        epic.stories.forEach(story => {
          if (selectedStories[`${story.soeId}-${story.stepNum}`]) {
            // Apply any edits to the story
            const key = `${story.soeId}-${story.stepNum}`;
            const edited = storyEdits?.[key] || {};
            const finalStory = { ...story, ...edited } as JiraStory;

            // Use the full formatted description with all fields
            const formattedDescription = JiraService.formatUserStoryDescription(finalStory, story.soeTitle);

            rows.push([
              finalStory.summary,
              finalStory.type,
              formattedDescription,
              epic.summary,
              `implementation,${epic.phase}`,
              finalStory.hours > 0 ? `${Math.round(finalStory.hours * 10) / 10}h` : '',
              hierarchy.team
            ]);
          }
        });
      }
    });

    const csvContent = rows.map(row => row.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${hierarchy.summary.replace(/[\[\]]/g, '').replace(/\s+/g, '_')}_Jira_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  },

  // Calculate stats for a hierarchy
  calculateStats: (hierarchy: JiraHierarchy | null, selectedStories: Record<string, boolean>) => {
    if (!hierarchy) return { epics: 0, stories: 0, standardStories: 0, customStories: 0, selectedCount: 0, totalHours: 0 };

    let stories = 0, standardStories = 0, customStories = 0, selectedCount = 0, totalHours = 0;
    let activeEpics = 0;

    hierarchy.epics.forEach(epic => {
      let epicHasSelectedStory = false;
      epic.stories.forEach(story => {
        stories++;
        if (story.isStandard) standardStories++;
        else customStories++;
        if (selectedStories[`${story.soeId}-${story.stepNum}`]) {
          selectedCount++;
          totalHours += story.hours || 0;
          epicHasSelectedStory = true;
        }
      });
      if (epicHasSelectedStory) activeEpics++;
    });
    return { epics: activeEpics, stories, standardStories, customStories, selectedCount, totalHours };
  },

  // Jira API Configuration
  JIRA_CONFIG: {
    cloudId: '929f2edd-17d2-49b6-b61f-6f74d15a1eb3',
    baseUrl: 'https://allvuesystems.atlassian.net',
    projectKey: 'FOD',
    issueTypes: {
      Initiative: '10019',
      Epic: '10000',
      Story: '10007',
      Enabler: '10150'
    },
    customFields: {
      customer: 'customfield_10116',
      team: 'customfield_10001',
      storyPoints: 'customfield_10028',
      acceptanceCriteria: 'customfield_10033',
      uatCategory: 'customfield_10383'
    }
  },

  // Convert description to Atlassian Document Format (ADF)
  toADF: (text: string) => {
    const paragraphs = (text || '').split('\n\n').filter(p => p.trim());
    return {
      type: 'doc',
      version: 1,
      content: paragraphs.length > 0 ? paragraphs.map(para => ({
        type: 'paragraph',
        content: [{ type: 'text', text: para }]
      })) : [{ type: 'paragraph', content: [{ type: 'text', text: text || 'No description' }] }]
    };
  },

  // Map responsible role to Allvue persona (per Allvue User Story skill)
  mapToPersona: (responsible: string): string => {
    const role = (responsible || '').toLowerCase();
    if (role.includes('portfolio') || role.includes('pm')) return 'Portfolio Manager';
    if (role.includes('trader') || role.includes('trading')) return 'Trader';
    if (role.includes('analyst') || role.includes('ba')) return 'Business Analyst';
    if (role.includes('admin') || role.includes('administrator')) return 'System Administrator';
    if (role.includes('compliance') || role.includes('cco')) return 'Compliance Officer';
    if (role.includes('operations') || role.includes('ops')) return 'Operations Manager';
    if (role.includes('coo')) return 'COO';
    if (role.includes('cfo')) return 'CFO';
    if (role.includes('lead') || role.includes('tl')) return 'Technical Lead';
    if (role.includes('project manager') || role.includes('pjm')) return 'Project Manager';
    if (role.includes('consultant') || role.includes('engineer') || role.includes('eng')) return 'Implementation Consultant';
    return responsible || 'Implementation Consultant';
  },

  // Derive business value from SOE context (per Allvue User Story skill - WHY must provide real value)
  deriveBusinessValue: (story: JiraStory, soeTitle: string): string => {
    const action = (story.action || '').toLowerCase();
    const soe = (soeTitle || '').toLowerCase();

    if (action.includes('compliance') || soe.includes('compliance')) return 'compliance rules are enforced accurately and audit-ready';
    if (action.includes('import') || action.includes('integration') || soe.includes('b2b')) return 'data flows are automated and reconciled between systems';
    if (action.includes('report') || soe.includes('report')) return 'stakeholders have accurate, timely reporting for decision-making';
    if (action.includes('workflow') || soe.includes('workflow')) return 'trade and operational workflows are streamlined and error-free';
    if (action.includes('security') || action.includes('role') || soe.includes('security')) return 'users have appropriate access controls protecting sensitive data';
    if (action.includes('dashboard') || soe.includes('dashboard') || soe.includes('hub')) return 'users can monitor key metrics and take action from a centralized view';
    if (action.includes('template') || soe.includes('template')) return 'asset data is structured consistently for accurate downstream processing';
    if (action.includes('test') || action.includes('uat') || soe.includes('testing')) return 'the system is validated and defects are caught before go-live';
    if (action.includes('train') || soe.includes('training')) return 'end users are confident and self-sufficient in using the platform';
    if (action.includes('migration') || soe.includes('migration')) return 'historical data is preserved and accessible in the new system';
    if (action.includes('config') || action.includes('setup') || soe.includes('environment')) return 'the platform is configured correctly for the client\u2019s operational needs';
    if (action.includes('portfolio') || soe.includes('portfolio')) return 'portfolio data is accurately structured for position tracking and reporting';
    if (action.includes('trade') || soe.includes('trade')) return 'trade execution and settlement workflows operate accurately';
    return 'the client\u2019s implementation milestone delivers measurable operational value';
  },

  // Generate User Story formatted description following Allvue User Story skill standards
  // Reference: user-story-creation skill — WHO/WHAT/WHY format, Rule/List acceptance criteria,
  // INVEST-aligned, specific personas, and measurable business value
  formatUserStoryDescription: (story: JiraStory, soeTitle: string): string => {
    const lines: string[] = [];

    // Clean up action text for WHAT component
    const cleanAction = (story.action || story.summary || '')
      .replace(/^\[.*?\]\s*-\s*\w+\s*-\s*\w+\s*-\s*/i, '')
      .toLowerCase();

    // WHO / WHAT / WHY — per Allvue User Story skill format
    const persona = JiraService.mapToPersona(story.responsible);
    const businessValue = JiraService.deriveBusinessValue(story, soeTitle);

    lines.push(`*User Story*`);
    lines.push(`As a ${persona},`);
    lines.push(`I want to ${cleanAction},`);
    lines.push(`so that ${businessValue}.`);
    lines.push('');

    // Description
    if (story.description) {
      lines.push(`*Description*`);
      lines.push(safeReplace(story.description));
      lines.push('');
    }

    // Prerequisites
    if (story.prerequisites) {
      lines.push(`*Prerequisites*`);
      lines.push(safeReplace(story.prerequisites));
      lines.push('');
    }

    // Detailed Instructions
    if (story.instructions) {
      lines.push(`*Detailed Instructions*`);
      lines.push(safeReplace(story.instructions));
      lines.push('');
    }

    // Inputs Required
    if (story.inputsRequired) {
      lines.push(`*Inputs Required*`);
      lines.push(safeReplace(story.inputsRequired));
      lines.push('');
    }

    // Tools
    if (story.tools) {
      lines.push(`*Tools*`);
      lines.push(story.tools);
      lines.push('');
    }

    // Acceptance Criteria — Rule/List format per Allvue User Story skill
    lines.push(`*Acceptance Criteria*`);
    if (story.outputs) {
      const outputs = safeReplace(story.outputs);
      // Split deliverables into individual testable criteria
      const items = outputs.split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
      items.forEach(item => {
        lines.push(`• ${item.replace(/^[-•]\s*/, '')}`);
      });
    }
    if (story.checkpoint) {
      lines.push(`• ${safeReplace(story.checkpoint)}`);
    }
    if (!story.outputs && !story.checkpoint) {
      lines.push(`• Task completed and verified successfully`);
    }
    lines.push('');

    // Critical Notes
    if (story.criticalNotes) {
      lines.push(`*Critical Notes*`);
      lines.push(`⚠️ ${safeReplace(story.criticalNotes)}`);
      lines.push('');
    }

    // Common Issues
    if (story.commonIssues) {
      lines.push(`*Common Issues*`);
      lines.push(safeReplace(story.commonIssues));
      lines.push('');
    }

    // Metadata
    lines.push('---');
    lines.push(`*Owner:* ${persona}`);
    if (story.hours > 0) {
      lines.push(`*Estimated Hours:* ${story.hours.toFixed(1)}h`);
    }
    if (story.soeId) {
      lines.push(`*SOE Reference:* ${story.soeId}`);
    }

    return lines.join('\n');
  },

  // Fetch available customers from Jira
  fetchCustomers: async (apiEmail: string, apiToken: string): Promise<JiraCustomer[]> => {
    const auth = btoa(`${apiEmail}:${apiToken}`);
    const config = JiraService.JIRA_CONFIG;

    // Strategy 1: New per-project createmeta endpoint (paginated, returns `values` array)
    const tryNewEndpoint = async (): Promise<JiraCustomer[] | null> => {
      const basePath = `/rest/api/3/issue/createmeta/${config.projectKey}/issuetypes/${config.issueTypes.Story}`;
      let startAt = 0;
      const maxResults = 50;

      while (true) {
        const path = `${basePath}?startAt=${startAt}&maxResults=${maxResults}`;
        const response = await jiraFetch('GET', path, auth);
        if (!response.ok) {
          console.warn('[fetchCustomers] New endpoint returned', response.status);
          return null; // signal to try fallback
        }
        const data = await response.json();
        console.log('[fetchCustomers] New endpoint page:', { startAt, total: data.total, valuesCount: data.values?.length, isLast: data.isLast });

        const fields = data.values || [];
        const customerField = fields.find((f: any) => f.fieldId === config.customFields.customer);
        if (customerField?.allowedValues) {
          console.log('[fetchCustomers] Found customer field with', customerField.allowedValues.length, 'values');
          return customerField.allowedValues.map((v: any) => ({ id: v.id, value: v.value }));
        }
        if (data.isLast !== false || fields.length === 0) return null;
        startAt += fields.length;
      }
    };

    // Strategy 2: Old createmeta endpoint (deprecated but widely accessible)
    const tryOldEndpoint = async (): Promise<JiraCustomer[] | null> => {
      const path = `/rest/api/3/issue/createmeta?projectKeys=${config.projectKey}&issuetypeIds=${config.issueTypes.Story}&expand=projects.issuetypes.fields`;
      const response = await jiraFetch('GET', path, auth);
      if (!response.ok) {
        console.warn('[fetchCustomers] Old endpoint returned', response.status);
        return null;
      }
      const data = await response.json();
      console.log('[fetchCustomers] Old endpoint response keys:', Object.keys(data));

      // Old format: { projects: [{ issuetypes: [{ fields: { customfield_10116: { allowedValues: [...] } } }] }] }
      const fields = data.projects?.[0]?.issuetypes?.[0]?.fields;
      if (fields) {
        const customerField = fields[config.customFields.customer];
        if (customerField?.allowedValues) {
          console.log('[fetchCustomers] Found customer field (old format) with', customerField.allowedValues.length, 'values');
          return customerField.allowedValues.map((v: any) => ({ id: v.id, value: v.value }));
        }
      }
      return null;
    };

    try {
      // Try new endpoint first, fall back to old
      const result = await tryNewEndpoint() ?? await tryOldEndpoint();
      if (result && result.length > 0) return result;
      console.warn('[fetchCustomers] Customer field not found via either endpoint');
      return [];
    } catch (error) {
      console.error('[fetchCustomers] Error:', error);
      return [];
    }
  },

  // Create a single Jira issue via direct API
  createIssue: async (apiEmail: string, apiToken: string, issueData: any): Promise<{ key: string; id: string }> => {
    const auth = btoa(`${apiEmail}:${apiToken}`);
    const response = await jiraFetch('POST', '/rest/api/3/issue', auth, issueData);

    if (!response.ok) {
      // Read raw text first so we can see HTML error pages, then try JSON
      const rawText = await response.text().catch(() => '');
      let errorData: any;
      try {
        errorData = JSON.parse(rawText);
      } catch {
        errorData = { errorMessages: [`Non-JSON response (${rawText.length} chars): ${rawText.substring(0, 500)}`] };
      }

      // Log full error details to console for debugging
      console.error('Jira API Error:', {
        status: response.status,
        statusText: response.statusText,
        rawBody: rawText.substring(0, 1000),
        errorData,
        issueData: { ...issueData, fields: { ...issueData.fields, description: '[truncated]' } }
      });

      // Provide helpful error messages for common status codes
      if (response.status === 401) {
        const error = new Error('Authentication failed (401): Please verify your Jira email and API token are correct. API tokens can be generated at https://id.atlassian.com/manage-profile/security/api-tokens') as any;
        error.statusCode = 401;
        error.details = { hint: 'Check that you are using your Atlassian email and a valid API token (not your password)' };
        throw error;
      }

      if (response.status === 403) {
        const jiraMsg = errorData.errorMessages?.join('; ') || '';
        const jiraFieldErrors = errorData.errors ? Object.entries(errorData.errors).map(([k, v]) => `${k}: ${v}`).join('; ') : '';
        const detail = [jiraMsg, jiraFieldErrors].filter(Boolean).join(' | ');
        const error = new Error(`Access denied (403): ${detail || 'You may not have permission to create issues in this project, or the API token lacks required scopes.'}`) as any;
        error.statusCode = 403;
        error.details = errorData;
        throw error;
      }

      // Extract meaningful error message
      const errorMessage = errorData.errors
        ? Object.entries(errorData.errors).map(([k, v]) => `${k}: ${v}`).join(', ')
        : errorData.errorMessages?.join(', ')
        || JSON.stringify(errorData)
        || 'Failed to create issue';

      // Create error with additional properties
      const error = new Error(`(${response.status}) ${errorMessage}`) as any;
      error.statusCode = response.status;
      error.details = errorData;
      throw error;
    }

    return response.json();
  },

  // Push full hierarchy to Jira
  pushToJira: async (
    apiEmail: string, 
    apiToken: string, 
    hierarchy: JiraHierarchy, 
    selectedStories: Record<string, boolean>, 
    storyEdits: Record<string, Partial<JiraStory>>,
    onProgress?: (progress: { current: number; total: number; message: string }) => void
  ): Promise<PushResults> => {
    const config = JiraService.JIRA_CONFIG;
    const results: PushResults = { initiative: null, epics: [], stories: [], errors: [] };
    
    // Count total items
    let totalItems = 1; // Initiative
    hierarchy.epics.forEach(epic => {
      const epicStories = epic.stories.filter(s => selectedStories[`${s.soeId}-${s.stepNum}`]);
      if (epicStories.length > 0) {
        totalItems += 1 + epicStories.length;
      }
    });
    
    let progress = 0;
    const updateProgress = (message: string) => {
      progress++;
      if (onProgress) onProgress({ current: progress, total: totalItems, message });
    };
    
    try {
      // 1. Create Initiative (standard fields only — team/customer set on Epics & Stories)
      updateProgress('Creating Initiative...');
      const initiativeFields: Record<string, unknown> = {
        project: { key: config.projectKey },
        summary: hierarchy.summary,
        description: JiraService.toADF(hierarchy.description),
        issuetype: { id: config.issueTypes.Initiative },
        labels: ['implementation', 'ai-generated']
      };
      const initiativeData = { fields: initiativeFields };
      console.log('[pushToJira] Initiative payload:', JSON.stringify(initiativeData, null, 2));
      
      const initiative = await JiraService.createIssue(apiEmail, apiToken, initiativeData);
      results.initiative = { key: initiative.key, id: initiative.id, summary: hierarchy.summary };
      
      // 2. Create Epics and Stories
      for (const epic of hierarchy.epics) {
        const epicStories = epic.stories.filter(s => selectedStories[`${s.soeId}-${s.stepNum}`]);
        if (epicStories.length === 0) continue;
        
        updateProgress(`Creating Epic: ${epic.summary.substring(0, 40)}...`);

        const epicFields: Record<string, unknown> = {
          project: { key: config.projectKey },
          summary: epic.summary,
          description: JiraService.toADF(epic.description),
          issuetype: { id: config.issueTypes.Epic },
          labels: ['implementation', epic.phase, epic.isStandard ? 'standard' : 'custom'],
          parent: { key: initiative.key }
        };
        // Team
        const epicTeam = resolveTeamField(hierarchy.team);
        if (epicTeam) {
          epicFields[config.customFields.team] = epicTeam;
        }
        // Customer
        if (hierarchy.customerId) {
          epicFields[config.customFields.customer] = [{ id: hierarchy.customerId }];
        }
        const epicData = { fields: epicFields };
        console.log('[pushToJira] Epic payload:', JSON.stringify(epicData, null, 2));

        try {
          const createdEpic = await JiraService.createIssue(apiEmail, apiToken, epicData);
          results.epics.push({ key: createdEpic.key, id: createdEpic.id, summary: epic.summary });
          
          // 3. Create Stories under this Epic
          for (const story of epicStories) {
            const key = `${story.soeId}-${story.stepNum}`;
            const edited = storyEdits[key] || {};
            const finalStory = { ...story, ...edited } as JiraStory;
            
            updateProgress(`Creating ${finalStory.type}: ${finalStory.summary.substring(0, 30)}...`);
            
            const storyDesc = JiraService.formatUserStoryDescription(finalStory, story.soeTitle);

            // Build story data with all required fields
            const storyFields: Record<string, unknown> = {
              project: { key: config.projectKey },
              summary: finalStory.summary,
              description: JiraService.toADF(storyDesc),
              issuetype: { id: config.issueTypes[finalStory.type] || config.issueTypes.Story },
              components: [{ name: finalStory.component || COMPONENT_FALLBACK }],
              labels: ['implementation', epic.phase, `soe-${story.soeId}`],
              parent: { key: createdEpic.key },
              // Story Points (hours / 4, minimum 1)
              [config.customFields.storyPoints]: calculateStoryPoints(finalStory.hours || 0),
              // Acceptance Criteria
              [config.customFields.acceptanceCriteria]: JiraService.toADF(formatAcceptanceCriteria(finalStory)),
              // Team — Jira-managed Team field requires { id: UUID, name }
              ...(resolveTeamField(hierarchy.team)
                ? { [config.customFields.team]: resolveTeamField(hierarchy.team) }
                : {})
            };

            // Add Customer (required field) - only if customerId is provided
            if (hierarchy.customerId) {
              storyFields[config.customFields.customer] = [{ id: hierarchy.customerId }];
            }

            const storyData = { fields: storyFields };
            console.log('[pushToJira] Story payload:', JSON.stringify({ ...storyData, fields: { ...storyData.fields, description: '[truncated]' } }, null, 2));

            try {
              const createdStory = await JiraService.createIssue(apiEmail, apiToken, storyData);
              results.stories.push({
                key: createdStory.key,
                id: createdStory.id,
                summary: finalStory.summary,
                epicKey: createdEpic.key
              });
            } catch (storyError: unknown) {
              const msg = storyError instanceof Error ? storyError.message : String(storyError);
              const code = (storyError as Record<string, unknown>)?.statusCode as number | undefined;
              const details = (storyError as Record<string, unknown>)?.details as string | undefined;
              results.errors.push({
                type: 'Story',
                summary: finalStory.summary,
                error: msg,
                statusCode: code,
                details
              });
            }
          }
        } catch (epicError: unknown) {
          const msg = epicError instanceof Error ? epicError.message : String(epicError);
          const code = (epicError as Record<string, unknown>)?.statusCode as number | undefined;
          const details = (epicError as Record<string, unknown>)?.details as string | undefined;
          results.errors.push({
            type: 'Epic',
            summary: epic.summary,
            error: msg,
            statusCode: code,
            details
          });
        }
      }

      // Build summary for callers
      const totalItems = 1 + hierarchy.epics.reduce((acc, epic) => {
        const epicStories = epic.stories.filter(s => selectedStories[`${s.soeId}-${s.stepNum}`]);
        return acc + (epicStories.length > 0 ? 1 + epicStories.length : 0);
      }, 0);
      results.summary = {
        total: totalItems,
        created: (results.initiative ? 1 : 0) + results.epics.length + results.stories.length,
        failed: results.errors.length,
        partialFailure: results.errors.length > 0 && (results.initiative !== null || results.epics.length > 0 || results.stories.length > 0)
      };

      return results;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      const code = (error as Record<string, unknown>)?.statusCode as number | undefined;
      const details = (error as Record<string, unknown>)?.details as string | undefined;
      results.errors.push({
        type: 'Initiative',
        summary: hierarchy.summary,
        error: msg,
        statusCode: code,
        details
      });
      throw error;
    }
  }
};

// Types for push results
export interface PushResults {
  initiative: { key: string; id: string; summary: string } | null;
  epics: { key: string; id: string; summary: string }[];
  stories: { key: string; id: string; summary: string; epicKey: string }[];
  errors: { type: string; summary: string; error: string; statusCode?: number; details?: any }[];
  summary?: { total: number; created: number; failed: number; partialFailure: boolean };
}

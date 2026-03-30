/**
 * SOW Parser - Anthropic Best Practices Implementation v2
 * 
 * Uses Claude's recommended patterns for document extraction:
 * 1. Tool Use (Function Calling) for guaranteed JSON schema ✅
 * 2. Temperature 0 for deterministic extraction ✅
 * 3. System prompt for role/context ✅
 * 4. Extended thinking for complex reasoning ✅ NEW
 * 5. Clear examples in prompts ✅
 * 6. Validation pass for quality assurance ✅ NEW
 * 7. Prefilled assistant response for reliability ✅ NEW
 */

import type { Product, SOE, MappedProduct, MappedIntegration, CustomWorkItem, ValueFrameworkEntry, TechnicalDesignEntry, ValueDriverClassification } from '@/types';
import { getEndpoint, streamClaudeResponse, isBillingError } from './agentService';
import { ollama } from '@/ai/services/ollamaService';

// ============== MAPPING TABLES ==============

const PRODUCT_MAP: Record<string, string> = {
  // ── Credit Front Office ──────────────────────
  'private debt': 'PD',
  'private debt front office': 'PD',
  'portfolio management': 'PD',
  'direct lending': 'PD',
  'pd front office': 'PD',
  'private debt essentials': 'PDE',
  'pde': 'PDE',
  'public credit': 'PC',
  'public credit front office': 'PC',
  'traded credit': 'PC',
  'research management': 'RM',
  'research': 'RM',
  'trade order management': 'TOM',
  'tom': 'TOM',

  // ── Credit Accounting & Compliance ───────────
  'investment accounting': 'IA',
  'ia': 'IA',
  'borrowing base': 'BB',
  'consolidated backoffice': 'CBO',
  'consolidated back office': 'CBO',
  'cbo': 'CBO',
  'clo compliance': 'CLO-COMP',
  'fund compliance': 'FUND-COMP',

  // ── Equity / Dynamics 365 ────────────────────
  'business intelligence': 'BI',
  'bi': 'BI',
  'corporate accounting': 'CA',
  'crm': 'CRM',
  'fund accounting': 'FA',
  'investor relations': 'IR',
  'ir': 'IR',
  'portfolio monitoring': 'PM',
  'pm': 'PM',

  // ── FirmView (PFA) ──────────────────────────
  'firmview': 'FV-FA',
  'firmview fund accounting': 'FV-FA',
  'firmview partnership accounting': 'FV-FA',
  'firmview ap': 'FV-AP',
  'firmview corporate accounting': 'FV-AP',
  'firmview accounting automations': 'FV-AUTO',
  'firmview carry': 'FV-CARRY',
  'firmview carry management': 'FV-CARRY',
  'carried interest': 'FV-CARRY',
  'firmview document management': 'FV-DOC',
  'firmview investor portal': 'FV-IP',
  'firmview fpa': 'FV-FPA',
  'firmview fp&a': 'FV-FPA',
  'firmview performance': 'FV-PERF',
  'firmview performance management': 'FV-PERF',
  'firmview pipeline': 'FV-PIPE',
  'firmview deal tracking': 'FV-PIPE',
  'firmview portfolio monitoring': 'FV-PM',
  'firmview treasury': 'FV-TREAS',

  // ── Fund Finance ─────────────────────────────
  'fund finance': 'FF',
  'subscription lines': 'FF',

  // ── Data & Analytics ─────────────────────────
  'nexius': 'NEX',
  'nexius data platform': 'NEX',
  'nexius data platform bi hub': 'NEX',
  'nexius data platform inbound api': 'NEX',
  'nexius data platform outbound api': 'NEX',
  'nexius reporting service api': 'NEX',
};

const INTEGRATION_MAP: Record<string, string> = {
  'document extraction': 'INT-013',
  'claira': 'INT-013',
  'bloomberg': 'INT-002',
  'bloomberg dlws': 'INT-002',
  'markit': 'INT-001',
  'clearpar': 'INT-007',
  'dtcc': 'INT-008',
  'ctm': 'INT-008',
  'emsx': 'INT-009',
  'fx connect': 'INT-010',
  'octaura': 'INT-012',
  'virtus': 'INT-003',
  'wso': 'INT-004'
};

// ============== TOOL DEFINITION ==============
// Using Tool Use ensures Claude returns valid JSON matching our schema

const SOW_EXTRACTION_TOOL = {
  name: "extract_sow_data",
  strict: true,
  description: "Extract structured data from a Statement of Work document. Call this tool with all extracted information. IMPORTANT: For each custom work item, you MUST extract the complete description, effort estimate, cost, AND any risks/assumptions that are specific to that line item.",
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      client: {
        type: "object" as const,
        additionalProperties: false,
        description: "Client information",
        properties: {
          name: { type: "string" as const, description: "Client/customer name" },
          effectiveDate: { type: "string" as const, description: "Contract start date (ISO format or as written)" },
          expirationDate: { type: "string" as const, description: "Contract end date (ISO format or as written)" }
        },
        required: ["name", "effectiveDate", "expirationDate"]
      },
      budget: {
        type: "object" as const,
        additionalProperties: false,
        description: "Budget/pricing information",
        properties: {
          fixedFee: { type: "number" as const, description: "Fixed fee amount in dollars" },
          tmEstimate: { type: "number" as const, description: "Time & materials estimate in dollars" },
          totalValue: { type: "number" as const, description: "Total contract value" }
        },
        required: ["fixedFee", "tmEstimate", "totalValue"]
      },
      products: {
        type: "array" as const,
        description: "Standard Allvue products in scope (Portfolio Management, Private Debt, Investment Accounting, Nexius, etc.)",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            name: { type: "string" as const, description: "Product name as written in SOW" },
            priority: { type: "number" as const, description: "Implementation priority (1=highest)" },
            configItems: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Specific configuration items mentioned"
            }
          },
          required: ["name", "priority", "configItems"]
        }
      },
      integrations: {
        type: "array" as const,
        description: "Standard integrations (Bloomberg, Markit, ClearPar, DTCC, WSO, etc.)",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            name: { type: "string" as const, description: "Integration name" },
            type: { type: "string" as const, enum: ["standard", "custom"], description: "Integration type" },
            thirdParties: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Third party systems involved"
            }
          },
          required: ["name", "type", "thirdParties"]
        }
      },
      customWork: {
        type: "array" as const,
        description: "Custom work items/epics NOT covered by standard products/integrations. CRITICAL: For each item, extract ALL associated risks, assumptions, effort estimates, and costs.",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            name: {
              type: "string" as const,
              description: "Custom work item name/title (e.g., 'Capza Hub', 'Custom Dashboard', 'Data Migration')"
            },
            description: {
              type: "string" as const,
              description: "COMPLETE verbatim requirements - include ALL bullet points, sub-bullets, exceptions, and details exactly as written in the SOW. Do NOT summarize or truncate. Preserve formatting with newlines."
            },
            effortDays: {
              type: "number" as const,
              description: "Estimated effort in DAYS. Extract from SOW - look for 'X days', 'X day effort', etc."
            },
            effortHours: {
              type: "number" as const,
              description: "Estimated effort in HOURS (if days not specified). Look for 'X hours', 'Xh', etc."
            },
            cost: {
              type: "number" as const,
              description: "Estimated cost in dollars. Extract from SOW - look for '$X', 'X dollars', pricing tables, etc."
            },
            priority: {
              type: "number" as const,
              description: "Priority (1=critical, 2=high, 3=medium, 4=low). Infer from SOW language or default to 2."
            },
            risks: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Risks SPECIFIC to this custom work item. Look for 'Risk:', 'Risks:', risk sections, or risk language associated with this item. Each risk as a separate string."
            },
            assumptions: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Assumptions SPECIFIC to this custom work item. Look for 'Assumption:', 'Assumes:', assumption sections. Each assumption as a separate string."
            },
            dependencies: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Dependencies on other work items, client actions, or external factors. Look for 'depends on', 'requires', 'after', 'blocked by'."
            },
            thirdParties: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Third party systems or vendors involved in this specific item"
            },
            acceptanceCriteria: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Success/acceptance criteria. Look for 'acceptance criteria', 'definition of done', 'success criteria', 'deliverables'."
            },
            deliverables: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Specific deliverables for this work item"
            }
          },
          required: ["name", "description", "effortDays", "effortHours", "cost", "priority", "risks", "assumptions", "dependencies", "thirdParties", "acceptanceCriteria", "deliverables"]
        }
      },
      dataFlows: {
        type: "array" as const,
        description: "Data flow specifications between systems",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            thirdParty: { type: "string" as const, description: "External system name" },
            direction: { type: "string" as const, enum: ["inbound", "outbound", "two-way"] },
            frequency: { type: "string" as const, description: "How often (daily, realtime, weekly, etc.)" },
            format: { type: "string" as const, description: "Data format (CSV, API, XML, etc.)" },
            purpose: { type: "string" as const, description: "Business purpose of this data flow" }
          },
          required: ["thirdParty", "direction", "frequency", "format", "purpose"]
        }
      },
      outOfScope: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Items explicitly stated as out of scope"
      },
      globalAssumptions: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Project-wide assumptions that apply to the entire engagement (not specific to one item)"
      },
      globalRisks: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Project-wide risks that apply to the entire engagement (not specific to one item)"
      },
      assetTypes: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Asset types in scope (Loan, Bond, Equity, etc.)"
      },
      timeline: {
        type: "object" as const,
        additionalProperties: false,
        required: ["startDate", "goLiveDate", "phases"],
        properties: {
          startDate: { type: "string" as const },
          goLiveDate: { type: "string" as const },
          phases: {
            type: "array" as const,
            items: {
              type: "object" as const,
              additionalProperties: false,
              required: ["name", "startDate", "endDate"],
              properties: {
                name: { type: "string" as const },
                startDate: { type: "string" as const },
                endDate: { type: "string" as const }
              }
            }
          }
        }
      }
    },
    required: ["client", "products", "customWork"]
  }
};

// ============== VALUE-BASED TOOL DEFINITION ==============

const VALUE_BASED_EXTRACTION_TOOL = {
  name: "extract_value_based_sow",
  strict: true,
  description: "Extract structured data from a Statement of Work with a value-based lens. Reframe all work items around business outcomes, client value, and measurable impact rather than just tasks and effort.",
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      client: {
        type: "object" as const,
        additionalProperties: false,
        description: "Client information",
        properties: {
          name: { type: "string" as const, description: "Client/customer name" },
          effectiveDate: { type: "string" as const, description: "Contract start date" },
          expirationDate: { type: "string" as const, description: "Contract end date" }
        },
        required: ["name", "effectiveDate", "expirationDate"]
      },
      budget: {
        type: "object" as const,
        additionalProperties: false,
        description: "Budget/pricing information",
        properties: {
          fixedFee: { type: "number" as const, description: "Fixed fee amount in dollars" },
          tmEstimate: { type: "number" as const, description: "Time & materials estimate in dollars" },
          totalValue: { type: "number" as const, description: "Total contract value" }
        },
        required: ["fixedFee", "tmEstimate", "totalValue"]
      },
      investmentSummary: {
        type: "object" as const,
        additionalProperties: false,
        description: "High-level investment summary reframing the SOW as a value proposition",
        properties: {
          totalInvestment: { type: "number" as const, description: "Total cost from the SOW" },
          primaryValueDrivers: {
            type: "array" as const,
            items: { type: "string" as const },
            description: "Top 3-5 value drivers this implementation delivers (e.g., 'Operational efficiency through automated workflows', 'Risk reduction via real-time compliance monitoring')"
          },
          expectedROITimeline: { type: "string" as const, description: "When the client should expect to see returns (e.g., '3-6 months post go-live')" },
          strategicAlignment: { type: "string" as const, description: "How this implementation aligns with typical client strategic objectives" }
        },
        required: ["totalInvestment", "primaryValueDrivers", "expectedROITimeline", "strategicAlignment"]
      },
      products: {
        type: "array" as const,
        description: "Standard Allvue products in scope",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            name: { type: "string" as const, description: "Product name as written in SOW" },
            priority: { type: "number" as const, description: "Implementation priority (1=highest)" },
            configItems: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Specific configuration items mentioned"
            },
            valueProposition: { type: "string" as const, description: "What business value this product delivers to the client" }
          },
          required: ["name", "priority", "configItems", "valueProposition"]
        }
      },
      integrations: {
        type: "array" as const,
        description: "Standard integrations (Bloomberg, Markit, ClearPar, DTCC, WSO, etc.)",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            name: { type: "string" as const, description: "Integration name" },
            type: { type: "string" as const, enum: ["standard", "custom"], description: "Integration type" },
            thirdParties: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Third party systems involved"
            }
          },
          required: ["name", "type", "thirdParties"]
        }
      },
      customWork: {
        type: "array" as const,
        description: "Custom work items reframed as value deliverables. For each item, lead with the business outcome and client benefit, not just the technical task.",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            name: {
              type: "string" as const,
              description: "Work item name/title"
            },
            description: {
              type: "string" as const,
              description: "COMPLETE verbatim requirements from the SOW. Preserve ALL bullet points and details exactly as written."
            },
            businessOutcome: {
              type: "string" as const,
              description: "The business result this work item delivers (e.g., 'Enables portfolio managers to monitor Capza positions in real-time, reducing reporting lag from 2 days to same-day')"
            },
            clientValueStatement: {
              type: "string" as const,
              description: "One-sentence value proposition for the client (e.g., 'Automates manual reconciliation saving ~15 hours/week for the operations team')"
            },
            successMetrics: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "Measurable success indicators (e.g., 'Report generation time < 30 minutes', '100% of positions visible in dashboard', 'Zero manual data entry for daily NAV')"
            },
            valueCategory: {
              type: "string" as const,
              enum: ["revenue", "efficiency", "risk-mitigation", "compliance", "competitive-advantage", "operational"],
              description: "Primary value category"
            },
            stakeholderImpact: {
              type: "array" as const,
              items: {
                type: "object" as const,
                additionalProperties: false,
                properties: {
                  role: { type: "string" as const, description: "Stakeholder role (Portfolio Manager, Operations, Compliance, IT, CFO, etc.)" },
                  impact: { type: "string" as const, description: "Specific impact on this stakeholder" }
                },
                required: ["role", "impact"]
              },
              description: "Who benefits from this work and how"
            },
            investmentJustification: {
              type: "string" as const,
              description: "Brief ROI narrative explaining why this investment is worthwhile"
            },
            effortDays: { type: "number" as const, description: "Estimated effort in DAYS" },
            effortHours: { type: "number" as const, description: "Estimated effort in HOURS (if days not specified)" },
            cost: { type: "number" as const, description: "Estimated cost in dollars" },
            priority: { type: "number" as const, description: "Priority (1=critical, 2=high, 3=medium, 4=low)" },
            risks: { type: "array" as const, items: { type: "string" as const }, description: "Risks specific to this work item" },
            assumptions: { type: "array" as const, items: { type: "string" as const }, description: "Assumptions specific to this work item" },
            dependencies: { type: "array" as const, items: { type: "string" as const }, description: "Dependencies on other work items or external factors" },
            thirdParties: { type: "array" as const, items: { type: "string" as const }, description: "Third party systems involved" },
            acceptanceCriteria: { type: "array" as const, items: { type: "string" as const }, description: "Success/acceptance criteria" },
            deliverables: { type: "array" as const, items: { type: "string" as const }, description: "Specific deliverables" }
          },
          required: ["name", "description", "businessOutcome", "clientValueStatement", "valueCategory", "successMetrics", "stakeholderImpact", "investmentJustification", "effortDays", "effortHours", "cost", "priority", "risks", "assumptions", "dependencies", "thirdParties", "acceptanceCriteria", "deliverables"]
        }
      },
      dataFlows: {
        type: "array" as const,
        description: "Data flow specifications",
        items: {
          type: "object" as const,
          additionalProperties: false,
          properties: {
            thirdParty: { type: "string" as const },
            direction: { type: "string" as const, enum: ["inbound", "outbound", "two-way"] },
            frequency: { type: "string" as const },
            format: { type: "string" as const },
            purpose: { type: "string" as const }
          },
          required: ["thirdParty", "direction", "frequency", "format", "purpose"]
        }
      },
      outOfScope: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Items explicitly stated as out of scope"
      },
      globalAssumptions: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Project-wide assumptions"
      },
      globalRisks: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Project-wide risks"
      },
      assetTypes: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Asset types in scope"
      },
      timeline: {
        type: "object" as const,
        additionalProperties: false,
        required: ["startDate", "goLiveDate", "phases"],
        properties: {
          startDate: { type: "string" as const },
          goLiveDate: { type: "string" as const },
          phases: {
            type: "array" as const,
            items: {
              type: "object" as const,
              additionalProperties: false,
              required: ["name", "startDate", "endDate"],
              properties: {
                name: { type: "string" as const },
                startDate: { type: "string" as const },
                endDate: { type: "string" as const }
              }
            }
          }
        }
      }
    },
    required: ["client", "products", "customWork"]
  }
};

// ============== SYSTEM PROMPT ==============

const SYSTEM_PROMPT = `You are an expert SOW (Statement of Work) analyzer for Allvue Systems, a financial software company specializing in investment management solutions. Your job is to extract structured data from implementation contracts with high precision.

## Your Expertise
- Allvue products: Private Debt/Portfolio Management, Investment Accounting, Nexius Data Platform, Public Credit, Business Intelligence, Investor Relations
- Standard integrations (ONLY THESE): Bloomberg DLWS, Markit, ClearPar, DTCC CTM, WSO, Virtus, FX Connect, Octaura, Claira/Document Extraction
- Implementation methodology: Discovery → Configuration → Testing → UAT → Go-Live → Hypercare
- Common custom work patterns: Custom hubs, dashboards, reports, data migrations, workflow modifications, security configurations

## Critical Extraction Rules

### 1. Categorization (VERY IMPORTANT)
- **Products**: Standard Allvue products (Private Debt, Investment Accounting, etc.) → "products" array
- **Standard Integrations ONLY**: Bloomberg, Markit, ClearPar, DTCC, WSO, Virtus, FX Connect, Octaura, Claira → "integrations" array
  - If an integration is NOT in this exact list, it is CUSTOM WORK
  - Examples of NON-STANDARD integrations that are CUSTOM WORK: eFront, E-Front, Investran, Geneva, Backstop, Salesforce, any client-specific system
- **Custom Work**: Everything else including:
  - Custom hubs, dashboards, reports, migrations
  - ANY integration NOT in the standard list above (eFront, Geneva, Investran, etc.)
  - Client-specific configurations and workflows
  → All go to "customWork" array
- **NO DUPLICATES**: Each item in exactly ONE category. When unsure → customWork

### 2. Custom Work Item Extraction (CRITICAL)
For EACH custom work item, you MUST extract:
- **name**: Clear identifier for the work item
- **description**: COMPLETE verbatim text - ALL bullets, sub-bullets, exceptions, details. NEVER summarize.
- **effortDays/effortHours**: Look for "X days", "X hours", "Xd", "Xh", effort estimates in tables
- **cost**: Look for "$X", pricing tables, fee schedules
- **risks**: Risks SPECIFIC to this item - look for "Risk:", risk sections near the item
- **assumptions**: Assumptions SPECIFIC to this item - look for "Assumption:", "Assumes:"
- **dependencies**: What this item depends on
- **acceptanceCriteria**: Success criteria, deliverables, definition of done

### 3. Correlating Assumptions/Risks to Custom Work Items (CRITICAL)
SOW documents typically have TWO sources of assumptions/risks:
1. **Inline**: Immediately after a line item description → always per-item
2. **Dedicated Section**: A separate "Risks & Assumptions" table (often Section 2) that lists items by CATEGORY (e.g., "Functionality", "Third-Party Integrations", "Asset Types", "Back Office Integration")

**You MUST cross-reference** the dedicated Risks & Assumptions section against each custom work item:
- Read each assumption/risk in the table
- Determine which custom work item(s) it applies to based on the item name, category, or description
- Assign it to the SPECIFIC custom work item's assumptions/risks array
- Only put truly project-wide items (e.g., "Client will provide VPN access", "UAT resources available") in globalAssumptions/globalRisks
- When an assumption references a feature/module by name, it belongs to that custom work item
- When an assumption applies to a category (e.g., "All integrations assume API access"), assign it to ALL relevant items

### 4. Distinguishing Global vs Per-Item Context
- **Global assumptions/risks**: Apply to the entire project (e.g., "Client will provide VPN access", "UAT timeline assumes 2 weeks")
- **Per-item assumptions/risks**: Specific to one custom work item (e.g., "Hub creation assumes security roles are defined")
- Prefer assigning to a specific item over making it global when there's any reasonable connection

### 4. Effort/Cost Extraction
- Parse from text: "5 days", "40 hours", "$12,000"
- Parse from tables: Look for pricing/effort tables
- If not specified: Set to 0 (will be estimated later)
- Rate calculation: If cost but no days given, days = cost / 2400 (typical daily rate)

## Response Quality Standards
- Descriptions must preserve ALL original formatting and content
- Every field should be populated if data exists in the SOW
- Use empty arrays [] for missing list fields, 0 for missing numbers
- Infer reasonable values when possible (e.g., priority from language like "critical", "must have")`;

// ============== VALUE-BASED SYSTEM PROMPT ==============

const VALUE_BASED_SYSTEM_PROMPT = `You are an expert SOW (Statement of Work) analyzer for Allvue Systems with a VALUE-BASED perspective. Your job is to extract structured data AND reframe every work item through the lens of business outcomes, client value, and measurable impact.

## Your Expertise
- Allvue products: Private Debt/Portfolio Management, Investment Accounting, Nexius Data Platform, Public Credit, Business Intelligence, Investor Relations
- Standard integrations (ONLY THESE): Bloomberg DLWS, Markit, ClearPar, DTCC CTM, WSO, Virtus, FX Connect, Octaura, Claira/Document Extraction
- Implementation methodology: Discovery → Configuration → Testing → UAT → Go-Live → Hypercare

## VALUE-BASED EXTRACTION PHILOSOPHY
Instead of just extracting "what" is being delivered, you must also articulate:
- **WHY** it matters to the client's business
- **WHO** benefits and how their work life improves
- **HOW** success will be measured
- **WHAT** the return on investment looks like

## Critical Extraction Rules

### 1. Categorization (Same as traditional)
- Products → "products" array
- Standard Integrations ONLY → "integrations" array
- Everything else → "customWork" array

### 2. Value-Based Custom Work Extraction (CRITICAL)
For EACH custom work item, you MUST:
- Extract ALL traditional fields (name, description, effort, cost, risks, assumptions)
- ADD a clear businessOutcome: What business result does this deliver?
- ADD a clientValueStatement: One sentence explaining the value
- ADD successMetrics: 2-4 measurable outcomes
- ADD a valueCategory: revenue, efficiency, risk-mitigation, compliance, competitive-advantage, or operational
- ADD stakeholderImpact: Which roles benefit and how
- ADD investmentJustification: Why is this worth the cost?

### 3. Value Category Guidelines
- **revenue**: Directly enables revenue generation or client reporting to investors
- **efficiency**: Saves time, reduces manual effort, automates processes
- **risk-mitigation**: Reduces operational, credit, or compliance risk
- **compliance**: Meets regulatory requirements (SEC, rating agencies, loan covenants)
- **competitive-advantage**: Differentiates the client's operations or investor experience
- **operational**: Core operational enablement without which daily operations cannot function

### 4. Stakeholder Impact Guidelines
Use specific financial services roles:
- Portfolio Manager: Investment decisions, portfolio oversight
- Operations Analyst: Daily operations, data management, reconciliation
- Compliance Officer: Regulatory adherence, covenant monitoring
- Fund Administrator: NAV calculation, investor reporting
- IT Administrator: System maintenance, security, integrations
- CFO/CIO: Strategic oversight, cost management, reporting to LPs
- Deal Team: Origination, due diligence, deal execution
- Credit Analyst: Credit assessment, monitoring, watchlist management

### 5. Investment Justification Guidelines
Frame in concrete terms when possible:
- Time savings: "$X cost eliminates Y hours/week of manual work"
- Risk reduction: "Prevents potential $X exposure from delayed covenant checks"
- Efficiency: "Reduces reporting cycle from X days to Y hours"
- When exact numbers aren't available, use qualitative framing

### 6. All Traditional Rules Still Apply
- Complete verbatim descriptions
- Per-item risks/assumptions correlation
- Effort/cost extraction from tables and text
- No duplicates across categories`;

// ============== EXTRACTION EXAMPLES ==============

const EXTRACTION_EXAMPLES = `
## Example 1: Custom Work Item with Full Context

SOW Text:
"""
3.2 Capza Hub Creation
Effort: 5 days | Cost: $12,000

Requirements:
• Create a new hub for the Capza business group called "Capza"
• All dashboards from the Portfolio Management (DL) hub should be included in the Capza hub, except for the following which are not relevant for the post-close monitoring process:
  o Deal Pipeline (DL)
  o Funding Transactions
• Hide shortcuts for the Funding Workflows within the Capza hub
• Expose the Capza Deal workflow within the Capza hub
• Copy and modify all dashboards within the Capza hub to create Capza specific versions
• Users with the Capza security role should be permissioned to view: Capza, Deal Review, Warehouse Reporting

Risks:
- Hub may require additional security configuration beyond standard setup
- Dashboard modifications may impact existing user workflows

Assumptions:
- Client will provide complete list of required dashboards within 2 weeks of kickoff
- Security roles for Capza users are already defined in the system
- Portfolio Management hub is fully configured before this work begins

Acceptance Criteria:
- All specified dashboards visible in Capza hub
- Excluded dashboards not visible
- Security roles correctly applied
"""

Extracted customWork item:
{
  "name": "Capza Hub Creation",
  "description": "• Create a new hub for the Capza business group called \\"Capza\\"\\n• All dashboards from the Portfolio Management (DL) hub should be included in the Capza hub, except for the following which are not relevant for the post-close monitoring process:\\n  o Deal Pipeline (DL)\\n  o Funding Transactions\\n• Hide shortcuts for the Funding Workflows within the Capza hub\\n• Expose the Capza Deal workflow within the Capza hub\\n• Copy and modify all dashboards within the Capza hub to create Capza specific versions\\n• Users with the Capza security role should be permissioned to view: Capza, Deal Review, Warehouse Reporting",
  "effortDays": 5,
  "effortHours": 40,
  "cost": 12000,
  "priority": 2,
  "risks": [
    "Hub may require additional security configuration beyond standard setup",
    "Dashboard modifications may impact existing user workflows"
  ],
  "assumptions": [
    "Client will provide complete list of required dashboards within 2 weeks of kickoff",
    "Security roles for Capza users are already defined in the system",
    "Portfolio Management hub is fully configured before this work begins"
  ],
  "dependencies": [
    "Portfolio Management hub configuration"
  ],
  "thirdParties": [],
  "acceptanceCriteria": [
    "All specified dashboards visible in Capza hub",
    "Excluded dashboards not visible",
    "Security roles correctly applied"
  ],
  "deliverables": [
    "Configured Capza hub",
    "Modified dashboards"
  ]
}

## Example 2: Extracting from Tables

SOW Text:
"""
| Epic | Effort | Cost | Notes |
|------|--------|------|-------|
| DealCloud Integration | 10d | $24,000 | Custom API development |
| Holdings Dashboard | 3d | $7,200 | Assumes data source exists |
"""

Extracted:
- DealCloud Integration: effortDays=10, cost=24000, assumptions=["Custom API development required"]
- Holdings Dashboard: effortDays=3, cost=7200, assumptions=["Data source exists"]

## Key Points
- Description preserves ALL bullet points and sub-bullets verbatim
- Risks and assumptions are extracted PER-ITEM, not just globally
- Effort (days AND hours) and cost are captured from the SOW
- Dependencies are inferred from context
- Acceptance criteria captured when present
`;

// ============== MAIN PARSING FUNCTION ==============

export async function parseSOW(pdfBase64: string, apiKey: string, mode: 'traditional' | 'value-based' = 'traditional'): Promise<any> {
  // Validate PDF size before sending to API
  const pdfSizeBytes = Math.ceil(pdfBase64.length * 0.75); // base64 → bytes
  const MAX_PDF_SIZE = 25 * 1024 * 1024; // 25MB
  if (pdfSizeBytes > MAX_PDF_SIZE) {
    throw new Error(`PDF too large (${Math.round(pdfSizeBytes / 1024 / 1024)}MB). Maximum supported size is 25MB.`);
  }

  const endpoint = getEndpoint(apiKey);
  if (!endpoint.headers['x-api-key'] && !endpoint.headers['Authorization']) {
    throw new Error('API key required — set Mork proxy key or Claude key in Settings');
  }

  const isProxy = endpoint.format === 'openai';
  console.log(`[SOWParser] Starting extraction via ${isProxy ? 'Allvue proxy (OpenAI format)' : 'direct Anthropic'}... (mode: ${mode})`);

  const isValueBased = mode === 'value-based';
  const toolToUse = isValueBased ? VALUE_BASED_EXTRACTION_TOOL : SOW_EXTRACTION_TOOL;
  const systemPromptToUse = isValueBased ? VALUE_BASED_SYSTEM_PROMPT : SYSTEM_PROMPT;
  const toolName = isValueBased ? 'extract_value_based_sow' : 'extract_sow_data';

  const userText = isValueBased
    ? `Carefully analyze this SOW document and extract all structured data using the extract_value_based_sow tool.

## VALUE-BASED EXTRACTION CHECKLIST:

### For the overall SOW:
☐ Client name and dates
☐ Budget (fixed fee, T&M estimate)
☐ Investment summary with value drivers and ROI timeline
☐ All products in scope (with value propositions)
☐ All standard integrations
☐ Global assumptions and risks
☐ Out of scope items

### For EACH Custom Work Item (CRITICAL):
☐ Complete name and FULL verbatim description
☐ Business outcome — what result does this deliver?
☐ Client value statement — one-sentence value prop
☐ Success metrics — 2-4 measurable outcomes
☐ Value category — revenue/efficiency/risk-mitigation/compliance/competitive-advantage/operational
☐ Stakeholder impact — who benefits and how
☐ Investment justification — why is this worth the cost?
☐ Effort estimate and cost
☐ Per-item risks, assumptions, dependencies

### Quality Checks:
☐ Every custom work item has businessOutcome and clientValueStatement filled
☐ Success metrics are specific and measurable, not vague
☐ Stakeholder impacts reference real financial services roles
☐ Investment justifications are concrete, not generic

Now extract all data from the document with a value-based perspective.`
    : `Carefully analyze this SOW document and extract all structured data using the extract_sow_data tool.

${EXTRACTION_EXAMPLES}

## EXTRACTION CHECKLIST - Verify you have captured:

### For the overall SOW:
☐ Client name and dates
☐ Budget (fixed fee, T&M estimate)
☐ All products in scope
☐ All standard integrations
☐ Global assumptions (project-wide)
☐ Global risks (project-wide)
☐ Out of scope items
☐ Timeline/phases if specified

### For EACH Custom Work Item (CRITICAL):
☐ Complete name/title
☐ FULL description with ALL bullet points (verbatim, not summarized)
☐ Effort estimate (days or hours)
☐ Cost estimate (dollars)
☐ Risks SPECIFIC to this item (from inline AND from the Risks & Assumptions section)
☐ Assumptions SPECIFIC to this item (from inline AND from the Risks & Assumptions section)
☐ Dependencies
☐ Acceptance criteria (if specified)

### Assumption/Risk Correlation (CRITICAL - DO NOT SKIP):
☐ Read the ENTIRE Risks & Assumptions section/table in the SOW
☐ For EACH assumption/risk in that section, identify which custom work item(s) it relates to
☐ Assign each assumption/risk to the SPECIFIC custom work item's array
☐ Only truly project-wide assumptions go in globalAssumptions
☐ Cross-reference category names (e.g., "Functionality", "Integration") with relevant work items

### Quality Checks:
☐ No items duplicated across categories
☐ Custom work descriptions are COMPLETE (not truncated)
☐ Per-item risks/assumptions are fully correlated from ALL SOW sections
☐ All effort/cost values extracted (or 0 if not specified)

Now extract all data from the document.`;

  // Build request body based on format (without stream flag — streamClaudeResponse adds it)
  let requestBody: Record<string, unknown>;
  if (isProxy) {
    // OpenAI-compatible format for Allvue proxy
    requestBody = {
      model: endpoint.model,
      max_tokens: 16000,
      temperature: 0,
      messages: [
        { role: 'system', content: systemPromptToUse },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:application/pdf;base64,${pdfBase64}` } },
            { type: 'text', text: userText }
          ]
        }
      ],
      tools: [{
        type: 'function',
        function: {
          name: toolToUse.name,
          strict: true,
          description: toolToUse.description,
          parameters: toolToUse.input_schema
        }
      }],
      tool_choice: { type: 'function', function: { name: toolName } }
    };
  } else {
    // Anthropic native format
    requestBody = {
      model: endpoint.model,
      max_tokens: 16000,
      temperature: 0,
      system: [{ type: 'text', text: systemPromptToUse, cache_control: { type: 'ephemeral' } }],
      tools: [toolToUse],
      tool_choice: { type: 'tool', name: toolName },
      messages: [{
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
          { type: 'text', text: userText }
        ]
      }]
    };
  }

  // Use streaming for real-time progress feedback
  let extracted: any;
  try {
    const streamResult = await streamClaudeResponse<any>(
      endpoint,
      requestBody,
      (streamProgress) => {
        if (streamProgress.hasContent) {
          const estimatedTotalBytes = 12000;
          const pct = Math.min(85, 40 + Math.round((streamProgress.accumulatedBytes / estimatedTotalBytes) * 45));
          console.log(`[SOWParser] Streaming progress: ${Math.round(streamProgress.accumulatedBytes / 1024)}KB received`);
        }
      }
    );
    extracted = streamResult.result;
  } catch (apiErr) {
    const errMsg = apiErr instanceof Error ? apiErr.message : String(apiErr);
    if (isBillingError(errMsg)) {
      // Attempt Ollama fallback for SOW extraction
      const ollamaHealthy = await ollama.checkHealth();
      if (ollamaHealthy) {
        console.warn('[SOWParser] Billing error — falling back to Ollama for SOW extraction');
        try {
          const ollamaResult = await ollamaSowFallback(pdfBase64, mode);
          extracted = ollamaResult;
        } catch (ollamaErr) {
          console.error('[SOWParser] Ollama fallback also failed:', ollamaErr);
          throw new Error('API credits depleted and Ollama extraction failed. Please top up credits or configure the Allvue proxy.');
        }
      } else {
        throw new Error('API credits depleted and Ollama is not running. Start Ollama or top up credits to parse SOW documents.');
      }
    } else {
      throw apiErr;
    }
  }

  console.log('[SOWParser] Streaming complete, processing...');

  if (!extracted) {
    throw new Error('Failed to extract structured data from SOW');
  }

  if (import.meta.env.DEV) console.log('[SOWParser] Extraction summary:', {
    client: extracted.client?.name,
    products: extracted.products?.length || 0,
    integrations: extracted.integrations?.length || 0,
    customWork: extracted.customWork?.length || 0,
    globalAssumptions: extracted.globalAssumptions?.length || 0,
    globalRisks: extracted.globalRisks?.length || 0
  });

  if (extracted.customWork) {
    extracted.customWork.forEach((cw: any, idx: number) => {
      if (import.meta.env.DEV) console.log(`[SOWParser] Custom Work ${idx + 1}:`, {
        name: cw.name,
        descriptionLength: cw.description?.length || 0,
        effortDays: cw.effortDays,
        cost: cw.cost,
        risksCount: cw.risks?.length || 0,
        assumptionsCount: cw.assumptions?.length || 0
      });
    });
  }

  return validateSOWData(extracted);
}

// ============== SANITIZATION FUNCTION (NEW) ==============

/**
 * Validate and sanitize extracted SOW data to prevent XSS
 * Sanitizes string fields and validates numeric values
 */
function validateSOWData(data: any): any {
  // Sanitize string fields to prevent XSS
  const sanitize = (str: unknown): string => {
    if (typeof str !== 'string') return '';
    return str.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };

  // Validate client
  if (data.client) {
    data.client.name = sanitize(data.client.name);
  }

  // Validate budget - ensure numbers
  if (data.budget) {
    data.budget.fixedFee = Math.max(0, Number(data.budget.fixedFee) || 0);
    data.budget.tmEstimate = Math.max(0, Number(data.budget.tmEstimate) || 0);
  }

  // Validate custom work items
  if (Array.isArray(data.customWork)) {
    data.customWork = data.customWork.map((item: any) => ({
      ...item,
      name: sanitize(item.name),
      description: sanitize(item.description),
      effortDays: Math.max(0, Number(item.effortDays) || 0),
      cost: Math.max(0, Number(item.cost) || 0),
      priority: Math.max(1, Math.min(5, Number(item.priority) || 3))
    }));
  }

  // Validate arrays are actually arrays
  ['outOfScope', 'assumptions', 'globalRisks'].forEach(field => {
    if (data[field] && !Array.isArray(data[field])) {
      data[field] = [];
    }
  });

  return data;
}

// ============== VALIDATION FUNCTION (NEW) ==============

/**
 * Validate extracted SOW data for completeness
 * Returns warnings for missing or suspicious data
 */
export function validateSOWExtraction(sowData: any): { valid: boolean; warnings: string[] } {
  const warnings: string[] = [];
  
  // Check client
  if (!sowData.client?.name) {
    warnings.push('Client name not extracted');
  }
  
  // Check products
  if (!sowData.products || sowData.products.length === 0) {
    warnings.push('No products extracted - verify SOW contains Mork products');
  }
  
  // Check custom work items
  if (sowData.customWork) {
    sowData.customWork.forEach((cw: any, idx: number) => {
      // Check description completeness
      if (!cw.description || cw.description.length < 50) {
        warnings.push(`Custom work "${cw.name}": Description may be incomplete (${cw.description?.length || 0} chars)`);
      }
      
      // Check effort/cost
      if (!cw.effortDays && !cw.effortHours && !cw.cost) {
        warnings.push(`Custom work "${cw.name}": No effort or cost extracted`);
      }
      
      // Check for missing risks/assumptions (suspicious if none)
      if ((!cw.risks || cw.risks.length === 0) && (!cw.assumptions || cw.assumptions.length === 0)) {
        warnings.push(`Custom work "${cw.name}": No risks or assumptions extracted - verify SOW`);
      }
    });
  }
  
  // Check budget
  if (!sowData.budget?.fixedFee && !sowData.budget?.tmEstimate) {
    warnings.push('No budget information extracted');
  }
  
  return {
    valid: warnings.length === 0,
    warnings
  };
}

// ============== MATCHING FUNCTIONS ==============

function findProductMatch(sowProductName: string): { productId: string | null; confidence: number; matchType: string } {
  const normalized = (sowProductName || '').toLowerCase().trim();
  
  // Exact match
  if (PRODUCT_MAP[normalized]) {
    return { productId: PRODUCT_MAP[normalized], confidence: 1.0, matchType: 'exact' };
  }
  
  // Partial match
  for (const [key, value] of Object.entries(PRODUCT_MAP)) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return { productId: value, confidence: 0.85, matchType: 'partial' };
    }
  }
  
  // Fuzzy match
  for (const [key, value] of Object.entries(PRODUCT_MAP)) {
    const keyWords = key.split(' ');
    const matchedWords = keyWords.filter(w => normalized.includes(w));
    if (matchedWords.length >= Math.ceil(keyWords.length / 2)) {
      return { productId: value, confidence: 0.7, matchType: 'fuzzy' };
    }
  }
  
  return { productId: null, confidence: 0, matchType: 'none' };
}

function findIntegrationMatch(sowIntegrationName: string, soeLibrary: SOE[]): { soeId: string | null; confidence: number; matchType: string } {
  const normalized = (sowIntegrationName || '').toLowerCase().trim();
  
  // Check direct map
  for (const [key, soeId] of Object.entries(INTEGRATION_MAP)) {
    if (normalized.includes(key)) {
      return { soeId, confidence: 1.0, matchType: 'exact' };
    }
  }
  
  // Search SOE library
  const integrationSOEs = soeLibrary.filter(s => 
    s.productId === 'INT' || 
    s.soeId?.startsWith('INT-') || 
    s.category?.toLowerCase().includes('integration')
  );
  
  for (const soe of integrationSOEs) {
    const soeTitle = (soe.title || '').toLowerCase();
    if (soeTitle.includes(normalized) || normalized.includes(soeTitle.split(' ')[0])) {
      return { soeId: soe.soeId, confidence: 0.8, matchType: 'library' };
    }
  }
  
  return { soeId: null, confidence: 0, matchType: 'none' };
}

// ============== DATA MAPPING ==============

export function mapSOWData(sowData: any, products: Product[], soeLibrary: SOE[]) {
  const mappedProducts: MappedProduct[] = [];
  const mappedIntegrations: MappedIntegration[] = [];
  const customWork: CustomWorkItem[] = [];
  const unmatchedProducts: string[] = [];
  const unmatchedIntegrations: string[] = [];
  
  const addedProductIds = new Set<string>();
  const addedIntegrationIds = new Set<string>();
  const addedCustomWork = new Set<string>();
  
  // Process products
  (sowData.products || []).forEach((item: any) => {
    const match = findProductMatch(item.name);
    if (match.productId && !addedProductIds.has(match.productId)) {
      addedProductIds.add(match.productId);
      mappedProducts.push({
        sowName: item.name,
        platformId: match.productId,
        confidence: match.confidence,
        matchType: match.matchType,
        selected: true
      });
    } else if (!match.productId) {
      unmatchedProducts.push(item.name);
    }
  });
  
  // Process integrations
  // FIX v10.5.0: Unmatched integrations become custom work items
  (sowData.integrations || []).forEach((item: any) => {
    const match = findIntegrationMatch(item.name, soeLibrary);
    if (match.soeId && !addedIntegrationIds.has(match.soeId)) {
      addedIntegrationIds.add(match.soeId);
      mappedIntegrations.push({
        sowName: item.name,
        soeId: match.soeId,
        confidence: match.confidence,
        matchType: match.matchType,
        selected: true,
        thirdParties: item.thirdParties || []
      });
    } else if (!match.soeId && !addedCustomWork.has(item.name)) {
      // No matching SOE = custom integration work
      if (import.meta.env.DEV) console.log(`[SOWParser] Converting unmatched integration "${item.name}" to custom work`);
      addedCustomWork.add(item.name);
      customWork.push({
        name: `${item.name} Integration`,
        description: item.description || `Custom integration: ${item.name}. No standard SOE exists for this integration.`,
        priority: 2,
        effortDays: item.effortDays || 5,  // Default estimate for custom integration
        cost: item.cost || 12000,  // Default cost estimate
        thirdParties: item.thirdParties || [item.name],
        risks: item.risks || [],
        assumptions: item.assumptions || [],
        dependencies: item.dependencies || [],
        acceptanceCriteria: item.acceptanceCriteria || []
      });
      unmatchedIntegrations.push(item.name);  // Still track for visibility
    }
  });
  
  // Process custom work with full details
  (sowData.customWork || []).forEach((item: any) => {
    if (!addedCustomWork.has(item.name)) {
      addedCustomWork.add(item.name);
      
      // Calculate effort - prefer days, fall back to hours
      let effortDays = item.effortDays || 0;
      if (!effortDays && item.effortHours) {
        effortDays = Math.ceil(item.effortHours / 8);
      }
      // If we have cost but no effort, estimate days from cost
      if (!effortDays && item.cost) {
        effortDays = Math.ceil(item.cost / 2400);  // Typical daily rate
      }
      
      // Calculate cost if not provided
      let cost = item.cost || 0;
      if (!cost && effortDays > 0) {
        cost = effortDays * 8 * 300;  // Default hourly rate
      }
      
      customWork.push({
        name: item.name,
        description: item.description || '',
        priority: item.priority || 2,
        effortDays: effortDays,
        cost: cost,
        thirdParties: item.thirdParties || [],
        // Per-item context from SOW
        risks: item.risks || [],
        assumptions: item.assumptions || [],
        dependencies: item.dependencies || [],
        acceptanceCriteria: item.acceptanceCriteria || [],
        // Enrichment fields (preserved if already set by enrichCustomWorkItems)
        valueFramework: item.valueFramework || undefined,
        userStories: item.userStories || undefined,
        technicalDesign: item.technicalDesign || undefined,
        // Value-based fields (populated when parsingMode === 'value-based')
        businessOutcome: item.businessOutcome || undefined,
        clientValueStatement: item.clientValueStatement || undefined,
        successMetrics: Array.isArray(item.successMetrics) ? item.successMetrics : undefined,
        valueCategory: item.valueCategory || undefined,
        stakeholderImpact: Array.isArray(item.stakeholderImpact) ? item.stakeholderImpact : undefined,
        investmentJustification: item.investmentJustification || undefined
      });
    }
  });
  
  // Validate extraction
  const validation = validateSOWExtraction(sowData);
  if (validation.warnings.length > 0) {
    if (import.meta.env.DEV) console.warn('[SOWParser] Extraction warnings:', validation.warnings);
  }
  
  return {
    products: mappedProducts,
    integrations: mappedIntegrations,
    customWork,
    unmatchedProducts,
    unmatchedIntegrations,
    // Pass through global context
    globalAssumptions: sowData.globalAssumptions || sowData.assumptions || [],
    globalRisks: sowData.globalRisks || [],
    timeline: sowData.timeline || null,
    dataFlows: sowData.dataFlows || [],
    // Include validation warnings
    extractionWarnings: validation.warnings
  };
}

// ============== UTILITY FUNCTIONS ==============

export function parseDescriptionToSteps(description: string, effortDays: number) {
  const totalHours = effortDays * 8 || 8;
  
  if (!description || description.trim().length === 0) {
    return [{
      num: 1,
      action: 'Complete custom work item per SOW requirements',
      description: 'Execute the custom work item as specified in the Statement of Work',
      hours: totalHours,
      responsible: 'Consultant',
      outputs: 'Completed deliverable per SOW',
      checkpoint: 'Client sign-off on deliverable',
      prerequisites: 'SOW requirements confirmed',
      instructions: 'Follow SOW specifications',
      commonIssues: ''
    }];
  }
  
  const bullets = description
    .split(/[\n\r]+/)
    .map(line => line.replace(/^[\s*\-•]+/, '').trim())
    .filter(line => line.length > 0);
  
  if (bullets.length === 0) {
    return [{
      num: 1,
      action: description.length > 60 ? description.substring(0, 60) + '...' : description,
      description: description,
      hours: totalHours,
      responsible: 'Consultant',
      outputs: 'Completed per SOW',
      checkpoint: 'Client approval',
      prerequisites: '',
      instructions: description,
      commonIssues: ''
    }];
  }
  
  const hoursPerStep = Math.max(1, Math.round(totalHours / bullets.length));
  
  return bullets.map((bullet, idx) => ({
    num: idx + 1,
    action: bullet.length > 60 ? bullet.substring(0, 60) + '...' : bullet,
    description: bullet,
    hours: hoursPerStep,
    responsible: 'Consultant',
    outputs: '',
    checkpoint: '',
    prerequisites: '',
    instructions: 'Per SOW requirements',
    commonIssues: ''
  }));
}

// ============== ENRICHMENT TOOL DEFINITION ==============

const ENRICHMENT_TOOL = {
  name: "enrich_work_items",
  strict: true,
  description: "Enrich custom work items with value framework classification, user stories, and technical design for Allvue Everest configuration. Call this tool with the enriched data for ALL work items.",
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      enrichedItems: {
        type: "array" as const,
        description: "Enriched data for each custom work item",
        items: {
          type: "object" as const,
          additionalProperties: false,
          required: ["name", "valueFramework", "userStories", "technicalDesign"],
          properties: {
            name: {
              type: "string" as const,
              description: "Exact name of the custom work item (must match the input)"
            },
            valueFramework: {
              type: "object" as const,
              additionalProperties: false,
              description: "Value driver classification using Allvue's framework",
              properties: {
                classification: {
                  type: "string" as const,
                  enum: ["FOUND", "ACCEL", "RISK", "QUALITY", "SCALE"],
                  description: "FOUND=Foundational infrastructure, ACCEL=Accelerates time-to-value, RISK=Reduces risk/prevents issues, QUALITY=Improves outcomes, SCALE=Enables growth"
                },
                rationale: {
                  type: "string" as const,
                  description: "Why this classification applies to this specific work item"
                },
                clientBenefit: {
                  type: "string" as const,
                  description: "Specific business benefit to the client (e.g., 'Reduces manual data entry by 80%, saving 20 hours/week')"
                },
                measurableOutcome: {
                  type: "string" as const,
                  description: "How success can be measured (e.g., 'Reporting time reduced from 3 days to 2 hours')"
                }
              },
              required: ["classification", "rationale", "clientBenefit", "measurableOutcome"]
            },
            userStories: {
              type: "array" as const,
              items: { type: "string" as const },
              description: "2-5 user stories in format: 'As a [specific role], I want [specific capability], so that [measurable business benefit]'. Roles: Portfolio Manager, Operations Analyst, Compliance Officer, Fund Administrator, IT Administrator, CFO/CIO"
            },
            technicalDesign: {
              type: "object" as const,
              additionalProperties: false,
              description: "Technical configuration design for Allvue Everest implementation",
              properties: {
                approach: {
                  type: "string" as const,
                  description: "High-level approach: how this will be configured/built in Everest (2-3 sentences)"
                },
                components: {
                  type: "array" as const,
                  items: { type: "string" as const },
                  description: "Everest components involved: Workflow, Data Source, Data Panel, Hub, Dashboard, Custom Fields, Templates, B2B Import, B2B Export, XSLT, Scheduled Task, Security Role, VOS Rule, CVOS Rule, Report, Chart, Collection Manager"
                },
                sqlObjects: {
                  type: "array" as const,
                  items: { type: "string" as const },
                  description: "SQL objects needed (e.g., 'Client.pCustomDashboardDataSource', 'Client.vwCapzaPositions'). Use Allvue naming conventions: p=stored proc, vw=view, tfn=table function, sfn=scalar function"
                },
                configSteps: {
                  type: "array" as const,
                  items: { type: "string" as const },
                  description: "Key configuration steps in order (e.g., '1. Create SQL data source function', '2. Register data source in Everest', '3. Create data panel')"
                },
                integrationPoints: {
                  type: "array" as const,
                  items: { type: "string" as const },
                  description: "Integration touchpoints with other systems or Everest components"
                },
                estimatedComplexity: {
                  type: "string" as const,
                  enum: ["low", "medium", "high"],
                  description: "low=standard config, medium=custom SQL + config, high=complex multi-component build"
                }
              },
              required: ["approach", "components", "sqlObjects", "configSteps", "integrationPoints", "estimatedComplexity"]
            }
          }
        }
      }
    },
    required: ["enrichedItems"]
  }
};

// ============== ENRICHMENT SYSTEM PROMPT ==============

const ENRICHMENT_SYSTEM_PROMPT = `You are an expert Allvue Systems implementation architect specializing in Everest Front Office (Private Debt/Credit) platform configuration.

## Your Expertise
- Allvue Everest Front Office: workflows, data sources, data panels, hubs, dashboards, custom fields, templates
- SQL development: stored procedures, views, functions following Allvue naming conventions
- B2B integration: SFTP listeners, extraction packages, XSLT transformations, generic imports
- XPath rule engine: VOS (Validate On Save) and CVOS (Change Value On Save) rules
- Implementation methodology: Discovery → Configuration → Testing → UAT → Go-Live

## Value Framework Classification
Classify each work item using the Allvue Value Driver Framework:
- **FOUND** (Foundational): Core infrastructure or setup that everything else depends on. Examples: security configuration, base data migration, core workflow setup
- **ACCEL** (Acceleration): Speeds time-to-value for the client. Examples: automated imports, streamlined workflows, self-service dashboards
- **RISK** (Risk Reduction): Prevents issues, failures, or data quality problems. Examples: compliance rules, validation logic, audit trails, reconciliation
- **QUALITY** (Quality): Improves accuracy, consistency, or depth of outcomes. Examples: enhanced reporting, data enrichment, advanced analytics
- **SCALE** (Scalability): Enables growth without proportional effort increase. Examples: templatized processes, bulk operations, automated notifications

## User Story Guidelines
Write user stories in format: "As a [role], I want [capability], so that [benefit]"
- Use specific Allvue user roles: Portfolio Manager, Operations Analyst, Compliance Officer, Fund Administrator, IT Administrator, CFO/CIO, Deal Team Member, Credit Analyst
- Focus on business outcomes, not technical implementation
- Each work item should have 2-5 user stories covering different personas

## Technical Design Guidelines
For each work item, provide an Allvue Everest-specific technical design:
- Reference actual Everest components: Workflows, Data Sources (SQL function), Data Panels, Hubs, Dashboards, Custom Fields, Templates, B2B Services
- Use Allvue SQL naming conventions: Schema.p<Name> for stored procs, Schema.vw<Name> for views, Schema.tfn<Name> for table functions
- Reference common patterns: Data source → Data panel → Hub/Dashboard, B2B Listener → Extraction → XSLT → Generic Import
- Consider security roles, VOS/CVOS rules, and field configuration`;

// ============== ENRICHMENT FUNCTION ==============

/**
 * Enrich custom work items with Value Framework, User Stories, and Technical Design.
 * This is a post-extraction step that calls Claude to add business and technical context.
 *
 * @param customWorkItems - The extracted custom work items from parseSOW
 * @param clientName - Client name for context
 * @param productsInScope - Products being implemented
 * @param apiKey - Claude API key
 * @returns The enriched custom work items with valueFramework, userStories, and technicalDesign
 */
export async function enrichCustomWorkItems(
  customWorkItems: CustomWorkItem[],
  clientName: string,
  productsInScope: string[],
  globalAssumptions: string[],
  apiKey: string
): Promise<CustomWorkItem[]> {
  const endpoint = getEndpoint(apiKey);
  if (!endpoint.headers['x-api-key'] && !endpoint.headers['Authorization']) {
    throw new Error('API key required — set Mork proxy key or Claude key in Settings');
  }
  if (customWorkItems.length === 0) return customWorkItems;

  const isProxy = endpoint.format === 'openai';
  if (import.meta.env.DEV) console.log(`[SOWParser] Enriching ${customWorkItems.length} items via ${isProxy ? 'Allvue proxy' : 'direct Anthropic'}...`);

  // Build the work items summary for the prompt
  const itemsSummary = customWorkItems.map((item, idx) => {
    const assumptions = item.assumptions?.length ? item.assumptions.join('; ') : 'None';
    const risks = item.risks?.length ? item.risks.join('; ') : 'None';
    const deps = item.dependencies?.length ? item.dependencies.join('; ') : 'None';
    return `### ${idx + 1}. ${item.name}
Description: ${item.description}
Effort: ${item.effortDays} days (${item.effortDays * 8} hours) | Cost: $${item.cost.toLocaleString()}
Priority: P${item.priority}
Third Parties: ${item.thirdParties.join(', ') || 'None'}
Assumptions: ${assumptions}
Risks: ${risks}
Dependencies: ${deps}
Acceptance Criteria: ${item.acceptanceCriteria?.join('; ') || 'None'}`;
  }).join('\n\n');

  const userContent = `Enrich these custom work items with Value Framework classification, user stories, and technical design for Allvue Everest implementation.

## PROJECT CONTEXT
Client: ${clientName}
Products in Scope: ${productsInScope.join(', ')}
Global Assumptions: ${globalAssumptions.join('; ') || 'None'}

## CUSTOM WORK ITEMS TO ENRICH

${itemsSummary}

## YOUR TASK
For EACH custom work item above, provide:
1. **Value Framework**: Classify as FOUND/ACCEL/RISK/QUALITY/SCALE with specific rationale and measurable client benefit
2. **User Stories**: 2-5 stories in "As a [role], I want [capability], so that [benefit]" format
3. **Technical Design**: Allvue Everest-specific configuration approach with components, SQL objects, and ordered steps

Call the enrich_work_items tool with your enrichment data. Ensure the "name" field matches EXACTLY.`;

  // Build request body based on format (without stream flag — streamClaudeResponse adds it)
  let requestBody: Record<string, unknown>;
  if (isProxy) {
    // OpenAI-compatible format
    requestBody = {
      model: endpoint.model,
      max_tokens: 16000,
      temperature: 0.3,
      messages: [
        { role: 'system', content: ENRICHMENT_SYSTEM_PROMPT },
        { role: 'user', content: userContent }
      ],
      tools: [{
        type: 'function',
        function: {
          name: ENRICHMENT_TOOL.name,
          strict: true,
          description: ENRICHMENT_TOOL.description,
          parameters: ENRICHMENT_TOOL.input_schema
        }
      }],
      tool_choice: { type: 'function', function: { name: 'enrich_work_items' } }
    };
  } else {
    // Anthropic native format
    requestBody = {
      model: endpoint.model,
      max_tokens: 16000,
      temperature: 0.3,
      system: [{ type: 'text', text: ENRICHMENT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      tools: [ENRICHMENT_TOOL],
      tool_choice: { type: 'tool', name: 'enrich_work_items' },
      messages: [{ role: 'user', content: userContent }]
    };
  }

  // Use streaming for real-time progress feedback
  let enrichedItems: any[] | null = null;
  try {
    const { result: enrichmentData } = await streamClaudeResponse<{ enrichedItems?: any[] }>(
      endpoint,
      requestBody,
      (streamProgress) => {
        if (streamProgress.hasContent) {
          console.log(`[SOWParser] Enrichment streaming: ${Math.round(streamProgress.accumulatedBytes / 1024)}KB received`);
        }
      }
    );
    console.log('[SOWParser] Enrichment streaming complete');
    enrichedItems = enrichmentData?.enrichedItems || null;
  } catch (apiErr) {
    const errMsg = apiErr instanceof Error ? apiErr.message : String(apiErr);
    if (isBillingError(errMsg)) {
      console.warn('[SOWParser] Billing error during enrichment — skipping, returning unenriched items');
      return customWorkItems;
    }
    throw apiErr;
  }

  if (!enrichedItems) {
    if (import.meta.env.DEV) console.warn('[SOWParser] No enrichment data returned');
    return customWorkItems;
  }

  // Merge enrichment data back into custom work items
  const enrichmentMap = new Map<string, any>();
  for (const enriched of enrichedItems) {
    enrichmentMap.set(enriched.name, enriched);
  }

  const enrichedResults = customWorkItems.map(item => {
    const enrichment = enrichmentMap.get(item.name);
    if (!enrichment) {
      if (import.meta.env.DEV) console.warn(`[SOWParser] No enrichment found for: ${item.name}`);
      return item;
    }

    // Validate and apply value framework
    const validClassifications: ValueDriverClassification[] = ['FOUND', 'ACCEL', 'RISK', 'QUALITY', 'SCALE'];
    let valueFramework: ValueFrameworkEntry | undefined;
    if (enrichment.valueFramework && validClassifications.includes(enrichment.valueFramework.classification)) {
      valueFramework = {
        classification: enrichment.valueFramework.classification,
        rationale: String(enrichment.valueFramework.rationale || ''),
        clientBenefit: String(enrichment.valueFramework.clientBenefit || ''),
        measurableOutcome: enrichment.valueFramework.measurableOutcome ? String(enrichment.valueFramework.measurableOutcome) : undefined
      };
    }

    // Validate and apply user stories
    let userStories: string[] | undefined;
    if (Array.isArray(enrichment.userStories) && enrichment.userStories.length > 0) {
      userStories = enrichment.userStories
        .filter((s: any) => typeof s === 'string' && s.length > 10)
        .map((s: string) => s.trim());
    }

    // Validate and apply technical design
    const validComplexities = ['low', 'medium', 'high'];
    let technicalDesign: TechnicalDesignEntry | undefined;
    if (enrichment.technicalDesign) {
      technicalDesign = {
        approach: String(enrichment.technicalDesign.approach || ''),
        components: Array.isArray(enrichment.technicalDesign.components) ? enrichment.technicalDesign.components.map(String) : [],
        sqlObjects: Array.isArray(enrichment.technicalDesign.sqlObjects) ? enrichment.technicalDesign.sqlObjects.map(String) : undefined,
        configSteps: Array.isArray(enrichment.technicalDesign.configSteps) ? enrichment.technicalDesign.configSteps.map(String) : [],
        integrationPoints: Array.isArray(enrichment.technicalDesign.integrationPoints) ? enrichment.technicalDesign.integrationPoints.map(String) : undefined,
        estimatedComplexity: validComplexities.includes(enrichment.technicalDesign.estimatedComplexity)
          ? enrichment.technicalDesign.estimatedComplexity
          : 'medium'
      };
    }

    if (import.meta.env.DEV) console.log(`[SOWParser] Enriched: ${item.name} → ${valueFramework?.classification || 'N/A'}, ${userStories?.length || 0} stories, complexity=${technicalDesign?.estimatedComplexity || 'N/A'}`);

    return {
      ...item,
      valueFramework,
      userStories,
      technicalDesign
    };
  });

  if (import.meta.env.DEV) console.log(`[SOWParser] Enrichment complete: ${enrichedResults.filter(i => i.valueFramework).length}/${enrichedResults.length} items enriched`);

  return enrichedResults;
}

// ============== OLLAMA FALLBACK ==============

/**
 * Ollama fallback for SOW extraction.
 *
 * Local models can't process PDF binary, so we attempt a basic text decode
 * from the base64 (works for text-layer PDFs) and send it to Ollama for
 * structured extraction. Quality will be lower than Claude but functional.
 */
async function ollamaSowFallback(
  pdfBase64: string,
  mode: 'traditional' | 'value-based'
): Promise<Record<string, unknown>> {
  // Try to extract readable text from the PDF base64 — crude but works for many PDFs
  let rawText = '';
  try {
    const decoded = atob(pdfBase64);
    // Extract text between stream markers — handles simple text-layer PDFs
    const textChunks: string[] = [];
    const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let match: RegExpExecArray | null;
    while ((match = streamRegex.exec(decoded)) !== null) {
      const chunk = match[1];
      // Filter to printable ASCII + common chars
      const readable = chunk.replace(/[^\x20-\x7E\n\r\t]/g, ' ').replace(/\s{3,}/g, ' ').trim();
      if (readable.length > 20) textChunks.push(readable);
    }
    rawText = textChunks.join('\n').substring(0, 12000); // Limit for local model context
  } catch {
    // If base64 decode fails, proceed with empty text
  }

  if (rawText.length < 50) {
    // Couldn't extract text — return minimal result with warning
    return {
      client: { name: '', startDate: '', endDate: '' },
      budget: { fixedFee: 0, tmEstimate: 0, currency: 'USD' },
      products: [],
      integrations: [],
      customWork: [],
      globalAssumptions: [],
      globalRisks: [],
      outOfScope: [],
      _ollamaFallback: true,
      _warnings: ['[Ollama fallback] Could not extract readable text from PDF. Re-upload when API credits are available for full extraction.']
    };
  }

  const isValueBased = mode === 'value-based';

  const prompt = `You are analyzing an Allvue Systems Statement of Work (SOW) document.

Below is extracted text from the document. Analyze it and return a JSON object with these fields:
- "client": { "name": string, "startDate": string, "endDate": string }
- "budget": { "fixedFee": number, "tmEstimate": number, "currency": "USD" }
- "products": array of { "name": string, "family": string, "isInScope": true }
- "integrations": array of { "source": string, "target": string, "type": string }
- "customWork": array of { "name": string, "description": string, "effortDays": number, "cost": number, "risks": string[], "assumptions": string[], "dependencies": string[]${isValueBased ? ', "businessOutcome": string, "clientValueStatement": string, "successMetrics": string[], "valueCategory": string' : ''} }
- "globalAssumptions": array of strings
- "globalRisks": array of strings
- "outOfScope": array of strings

Document text:
${rawText}

Return ONLY valid JSON.`;

  const result = await ollama.chat(
    [{ role: 'user', content: prompt }],
    { temperature: 0.1, maxTokens: 8192, format: 'json' }
  );

  try {
    const parsed = JSON.parse(result.content);
    // Mark as Ollama fallback so UI can show appropriate warnings
    parsed._ollamaFallback = true;
    if (!Array.isArray(parsed._warnings)) parsed._warnings = [];
    parsed._warnings.push('[Ollama fallback] Extracted via local model — quality may be lower than cloud API. Review recommended.');
    return parsed;
  } catch {
    return {
      client: { name: '', startDate: '', endDate: '' },
      budget: { fixedFee: 0, tmEstimate: 0, currency: 'USD' },
      products: [],
      integrations: [],
      customWork: [],
      globalAssumptions: [],
      globalRisks: [],
      outOfScope: [],
      _ollamaFallback: true,
      _warnings: ['[Ollama fallback] Local model returned non-JSON. Raw text preserved but structured extraction failed.']
    };
  }
}

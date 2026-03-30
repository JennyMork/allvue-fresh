/**
 * Scoping Notes Parser
 *
 * Analyzes scoping session notes/transcripts using Claude AI to match
 * requirements against Standard Project components and Custom Requirements.
 *
 * Follows the same dual-format (OpenAI/Anthropic) tool-use pattern as sowParser.ts.
 */

import { getEndpoint, streamClaudeResponse } from '@/utils/agentService';
import type {
  Product, ScopeDoc, SOE, ScopingNotesAnalysis,
  ScopingNotesMatch, ScopingNotesProgress, ClientIndustry
} from '@/types';

// ─── Tool Definition ─────────────────────────────────────────────

const ANALYZE_SCOPING_NOTES_TOOL = {
  name: 'analyze_scoping_notes',
  strict: true,
  description: 'Analyze scoping session notes and match each requirement to Standard Project components or Custom Requirements.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['clientInsights', 'matches', 'assumptions', 'risks', 'openQuestions', 'summary'],
    properties: {
      clientInsights: {
        type: 'object' as const,
        additionalProperties: false,
        description: 'Client information inferred from the notes',
        required: ['inferredIndustry', 'inferredProducts', 'painPoints', 'currentSystems', 'keyStakeholders', 'timeline'],
        properties: {
          inferredIndustry: {
            type: 'string' as const,
            enum: ['private-credit', 'private-equity', 'hedge-fund', 'asset-manager', 'insurance', 'bank', 'fund-of-funds', 'family-office', 'other']
          },
          inferredProducts: { type: 'array' as const, items: { type: 'string' as const }, description: 'Product IDs that appear relevant (e.g., PD, IA, CBO)' },
          painPoints: { type: 'array' as const, items: { type: 'string' as const }, description: 'Client pain points or challenges mentioned' },
          currentSystems: { type: 'array' as const, items: { type: 'string' as const }, description: 'Current systems mentioned (e.g., Geneva, Bloomberg, Excel)' },
          keyStakeholders: { type: 'array' as const, items: { type: 'string' as const }, description: 'Stakeholders or roles mentioned (e.g., COO, Portfolio Manager)' },
          timeline: {
            type: 'object' as const,
            additionalProperties: false,
            required: ['kickoff', 'goLive'],
            properties: {
              kickoff: { type: 'string' as const, description: 'Target kickoff date if mentioned' },
              goLive: { type: 'string' as const, description: 'Target go-live date if mentioned' }
            }
          }
        }
      },
      matches: {
        type: 'array' as const,
        description: 'Each identified requirement matched to standard or custom scope',
        items: {
          type: 'object' as const,
          additionalProperties: false,
          required: ['id', 'sourceText', 'matchType', 'confidence', 'reasoning', 'tags'],
          properties: {
            id: { type: 'string' as const, description: 'Unique ID like match-001' },
            sourceText: { type: 'string' as const, description: 'Exact text snippet from the notes that this match references' },
            matchType: { type: 'string' as const, enum: ['standard', 'custom', 'ambiguous'], description: 'standard = in a Standard Project scope, custom = requires custom SOW, ambiguous = unclear' },
            confidence: { type: 'number' as const, description: '0-1 confidence in the match' },
            productId: { type: 'string' as const, description: 'Product ID for standard matches (e.g., PD, IA, BB)' },
            productName: { type: 'string' as const, description: 'Product display name' },
            componentId: { type: 'string' as const, description: 'Scope document component ID if matched (e.g., PD-01)' },
            componentName: { type: 'string' as const, description: 'Scope document component name' },
            soeIds: { type: 'array' as const, items: { type: 'string' as const }, description: 'Related SOE IDs' },
            scopeCategory: { type: 'string' as const, enum: ['included', 'not-included'] },
            customTitle: { type: 'string' as const, description: 'Title for custom requirement' },
            customDescription: { type: 'string' as const, description: 'Description for custom requirement' },
            estimatedComplexity: { type: 'string' as const, enum: ['low', 'medium', 'high'] },
            estimatedHours: { type: 'number' as const, description: 'Estimated hours for custom work' },
            reasoning: { type: 'string' as const, description: 'Why this was classified as standard/custom/ambiguous' },
            tags: { type: 'array' as const, items: { type: 'string' as const }, description: 'Tags like integration, compliance, reporting, configuration' }
          }
        }
      },
      assumptions: { type: 'array' as const, items: { type: 'string' as const }, description: 'Project assumptions inferred from the notes' },
      risks: { type: 'array' as const, items: { type: 'string' as const }, description: 'Project risks identified from the notes' },
      openQuestions: { type: 'array' as const, items: { type: 'string' as const }, description: 'Unresolved items that need follow-up with the client' },
      summary: { type: 'string' as const, description: 'Executive summary paragraph of the scoping session' }
    }
  }
};

// ─── Feature Flag for Multi-Tool Decomposition ──────────────────

/** Enable multi-tool agentic analysis (Phase V). Set to true to use focused tools with agentic loop. */
export const useMultiToolAnalysis = false;

// ─── Decomposed Tool Definitions (Phase V) ──────────────────────

const EXTRACT_CLIENT_PROFILE_TOOL = {
  name: 'extract_client_profile',
  strict: true,
  description: 'Extract client profile information from scoping notes — industry, current systems, pain points, stakeholders, and timeline.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['inferredIndustry', 'inferredProducts', 'painPoints', 'currentSystems', 'keyStakeholders', 'timeline'],
    properties: {
      inferredIndustry: {
        type: 'string' as const,
        enum: ['private-credit', 'private-equity', 'hedge-fund', 'asset-manager', 'insurance', 'bank', 'fund-of-funds', 'family-office', 'other']
      },
      inferredProducts: { type: 'array' as const, items: { type: 'string' as const }, description: 'Product IDs that appear relevant (e.g., PD, IA, CBO)' },
      painPoints: { type: 'array' as const, items: { type: 'string' as const }, description: 'Client pain points or challenges mentioned' },
      currentSystems: { type: 'array' as const, items: { type: 'string' as const }, description: 'Current systems mentioned (e.g., Geneva, Bloomberg, Excel)' },
      keyStakeholders: { type: 'array' as const, items: { type: 'string' as const }, description: 'Stakeholders or roles mentioned (e.g., COO, Portfolio Manager)' },
      timeline: {
        type: 'object' as const,
        additionalProperties: false,
        properties: {
          kickoff: { type: 'string' as const, description: 'Target kickoff date if mentioned' },
          goLive: { type: 'string' as const, description: 'Target go-live date if mentioned' }
        },
        required: ['kickoff', 'goLive']
      }
    }
  }
};

const CLASSIFY_REQUIREMENT_TOOL = {
  name: 'classify_requirement',
  strict: true,
  description: 'Classify a single requirement as standard, custom, or ambiguous and match it to the appropriate product/component.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['id', 'sourceText', 'matchType', 'confidence', 'reasoning', 'tags'],
    properties: {
      id: { type: 'string' as const, description: 'Unique ID like match-001' },
      sourceText: { type: 'string' as const, description: 'Exact text snippet from the notes' },
      matchType: { type: 'string' as const, enum: ['standard', 'custom', 'ambiguous'] },
      confidence: { type: 'number' as const, description: '0-1 confidence in the match' },
      productId: { type: 'string' as const, description: 'Product ID for standard matches (e.g., PD, IA, BB)' },
      productName: { type: 'string' as const, description: 'Product display name' },
      componentId: { type: 'string' as const, description: 'Scope document component ID if matched' },
      componentName: { type: 'string' as const, description: 'Scope document component name' },
      soeIds: { type: 'array' as const, items: { type: 'string' as const }, description: 'Related SOE IDs' },
      scopeCategory: { type: 'string' as const, enum: ['included', 'not-included'] },
      customTitle: { type: 'string' as const, description: 'Title for custom requirement' },
      customDescription: { type: 'string' as const, description: 'Description for custom requirement' },
      estimatedComplexity: { type: 'string' as const, enum: ['low', 'medium', 'high'] },
      estimatedHours: { type: 'number' as const, description: 'Estimated hours for custom work' },
      reasoning: { type: 'string' as const, description: 'Why this was classified as standard/custom/ambiguous' },
      tags: { type: 'array' as const, items: { type: 'string' as const }, description: 'Tags like integration, compliance, reporting, configuration' }
    }
  }
};

const CAPTURE_RISKS_ASSUMPTIONS_TOOL = {
  name: 'capture_risks_assumptions',
  strict: true,
  description: 'Capture project assumptions, risks, and open questions identified from the scoping notes.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['assumptions', 'risks', 'openQuestions'],
    properties: {
      assumptions: { type: 'array' as const, items: { type: 'string' as const }, description: 'Project assumptions inferred from the notes' },
      risks: { type: 'array' as const, items: { type: 'string' as const }, description: 'Project risks identified from the notes' },
      openQuestions: { type: 'array' as const, items: { type: 'string' as const }, description: 'Unresolved items that need follow-up with the client' }
    }
  }
};

const SUMMARIZE_ANALYSIS_TOOL = {
  name: 'summarize_analysis',
  strict: true,
  description: 'Produce an executive summary of the scoping session analysis after all requirements have been classified.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['summary'],
    properties: {
      summary: { type: 'string' as const, description: 'Executive summary paragraph of the scoping session' }
    }
  }
};

// ─── System Prompt Builder ───────────────────────────────────────

function buildSystemPrompt(products: Product[], scopeDocs: ScopeDoc[], soeLibrary: SOE[], compact: boolean = false): string {
  // Build product reference — compact mode omits capabilities to save tokens
  const productRef = products.map(p => {
    let productLine = `${p.productId}: ${p.name} (${p.family}, ${p.platform || 'Everest'})`;

    // Only include capabilities in non-compact mode and limit to 5 per product
    if (!compact && p.capabilities && p.capabilities.length > 0) {
      const capabilityLines = p.capabilities
        .slice(0, 5)
        .map(cap => `  ${cap.level2} [${cap.coverage}]`)
        .join('\n');
      productLine += '\n' + capabilityLines;
    }

    return productLine;
  }).join('\n');

  // Build scope doc reference — compact mode uses minimal detail
  const scopeRef = scopeDocs.map(sd => {
    const included = sd.productScope.components
      .map(c => `  [${c.id}] ${c.name}`)
      .join('\n');
    const excluded = sd.productScope.notIncluded
      .slice(0, compact ? 3 : 10)
      .map(e => `  NOT-INCLUDED: ${e.category}`)
      .join('\n');
    return `### ${sd.productId} — ${sd.title}\nINCLUDED:\n${included}\n${excluded}`;
  }).join('\n\n');

  // Build SOE reference — cap at 100 in compact mode
  const soeLimit = compact ? 100 : 150;
  const soeRef = soeLibrary
    .slice(0, soeLimit)
    .map(s => `${s.soeId} (${s.productId}): ${s.title}`)
    .join('\n');

  return `You are an expert Allvue Systems implementation consultant analyzing scoping requirements.

Your task: Parse notes, transcripts, or structured requirement documents from client scoping sessions and match each identified requirement to either a STANDARD PROJECT component or a CUSTOM REQUIREMENT.

## CRITICAL: PROPORTIONAL OUTPUT RULE

**Your output must be proportional to the input.** This is the most important rule.

- If the input is a brief note (1-3 sentences), produce only 1-3 matches. Do NOT expand a short note into dozens of speculative requirements.
- If the input mentions a SPECIFIC product by name (e.g. "needs Document Ingestion", "wants Bloomberg"), produce a match for THAT product only — do NOT add other products unless they are also explicitly mentioned.
- If the input is a structured requirements document with many numbered items, process all of them.
- The number of matches should roughly correspond to the number of distinct topics/requirements in the input. A one-line note = 1-2 matches max. A 50-line document = up to 50 matches.

## MATCHING RULES (Binary Clarity Principle)

Every requirement MUST be classified as exactly ONE of:
- **standard**: The requirement is covered by a Standard Project scope component (INCLUDED in a scope document)
- **custom**: The requirement needs a separate SOW or T&M engagement (NOT INCLUDED, or requires customization)
- **ambiguous**: Insufficient information to determine — needs follow-up

### Decision Logic:
1. Is it listed in a product's INCLUDED components? → STANDARD (confidence ≥ 0.8)
2. Is it listed as NOT INCLUDED in a product scope? → CUSTOM (confidence ≥ 0.8)
3. Does it involve custom API work, non-standard integrations, or report customization? → CUSTOM
4. Is it standard configuration at LOW complexity? → STANDARD
5. Is it configuration at MEDIUM/HIGH complexity beyond standard scope? → CUSTOM
6. Can't determine from available information? → AMBIGUOUS with an open question

## CRITICAL: EXPLICIT MENTION RULE (DO NOT SPECULATE)

**Only select products and integrations that are EXPLICITLY mentioned or DIRECTLY implied by the notes.**

- **DO NOT speculatively add products.** If the notes don't mention back-office accounting, do NOT add Investment Accounting. If the notes don't mention WSO, Virtus, or a specific back-office system, do NOT add any back-office integration.
- **"Client has Allvue" or "existing Allvue client" does NOT mean you should add every product.** It simply means they are already a customer. Only match products they EXPLICITLY request or describe needs for.
- **Integrations require EXPLICIT mention.** The following integrations exist as standard products, but should ONLY be selected if the client explicitly names them:
  - WSO (Web or Admin) — only if notes say "WSO"
  - Virtus — only if notes say "Virtus"
  - Bloomberg — only if notes mention Bloomberg, pricing data, or market data
  - Markit/IHS Markit — only if notes mention Markit, LRD, or loan reference data
  - ClearPar — only if notes mention ClearPar or trade matching
  - DTCC/CTM — only if notes mention DTCC or trade confirmation
  - FX Connect — only if notes mention FX Connect or FX execution
  - MarketAxess — only if notes mention MarketAxess
  - Octaura — only if notes mention Octaura
  - Claira / Document Ingestion — only if notes mention Claira or document ingestion
- **Back-office system is a client choice.** The client's back-office system (WSO, Virtus, Geneva, or other) is determined by what they USE, not what Allvue offers. Never assume which back-office system a client uses. If the notes mention "back office" generically, flag as AMBIGUOUS with the question "Which back-office system does the client use?"
- **"Investment Accounting" is its own product** — only select it if the client explicitly discusses accounting, NAV, GL, or trial balance needs.
- **When in doubt, leave it out.** It is far better to under-select and let the consultant add products than to over-select and create confusion. The consultant reviewing this output is an expert — trust them to fill gaps.

## PRODUCT CATALOG
${productRef}

## STANDARD PROJECT SCOPE DOCUMENTS
${scopeRef}

## SOE LIBRARY REFERENCE
${soeRef}

## OUTPUT REQUIREMENTS
- Quote the EXACT text from notes for sourceText (keep it concise, 1-2 sentences)
- For standard matches: always provide productId, productName, and componentId/componentName when possible
- For custom matches: always provide customTitle, customDescription, estimatedComplexity, and estimatedHours
- For ambiguous matches: explain what information is missing in the reasoning
- Infer client insights from context clues (industry terms, system names, role mentions)
- Capture open questions for anything that needs clarification
- For structured requirement documents with IDs (e.g. DO-01, DM-03), preserve the original requirement ID in the sourceText
- REMEMBER: Output matches proportional to input size. Short notes = few matches. Long documents = many matches.`;
}

// ─── Chunked Cloud Analysis (for large documents) ────────────────

/** Tool for matches-only chunk calls — simplified schema to avoid API validation issues */
const CHUNK_MATCHES_TOOL = {
  name: 'classify_requirements_batch',
  description: 'Classify a batch of requirements as standard, custom, or ambiguous.',
  input_schema: {
    type: 'object' as const,
    required: ['matches'],
    properties: {
      matches: {
        type: 'array' as const,
        description: 'Each classified requirement',
        items: {
          type: 'object' as const,
          required: ['id', 'sourceText', 'matchType', 'confidence', 'reasoning', 'tags'],
          properties: {
            id: { type: 'string' as const },
            sourceText: { type: 'string' as const, description: 'Brief quote from the requirement' },
            matchType: { type: 'string' as const, enum: ['standard', 'custom', 'ambiguous'] },
            confidence: { type: 'number' as const },
            productId: { type: 'string' as const },
            productName: { type: 'string' as const },
            componentName: { type: 'string' as const },
            customTitle: { type: 'string' as const },
            customDescription: { type: 'string' as const },
            estimatedComplexity: { type: 'string' as const, enum: ['low', 'medium', 'high'] },
            estimatedHours: { type: 'number' as const },
            reasoning: { type: 'string' as const },
            tags: { type: 'array' as const, items: { type: 'string' as const } }
          }
        }
      }
    }
  }
};

/** Tool for the final summary pass after all chunks are classified */
const SUMMARY_PASS_TOOL = {
  name: 'summarize_scoping_session',
  description: 'Provide client insights, assumptions, risks, open questions, and executive summary.',
  input_schema: {
    type: 'object' as const,
    required: ['clientInsights', 'assumptions', 'risks', 'openQuestions', 'summary'],
    properties: {
      clientInsights: {
        type: 'object' as const,
        properties: {
          inferredIndustry: { type: 'string' as const },
          inferredProducts: { type: 'array' as const, items: { type: 'string' as const } },
          painPoints: { type: 'array' as const, items: { type: 'string' as const } },
          currentSystems: { type: 'array' as const, items: { type: 'string' as const } },
          keyStakeholders: { type: 'array' as const, items: { type: 'string' as const } },
          timeline: { type: 'object' as const, properties: { kickoff: { type: 'string' as const }, goLive: { type: 'string' as const } } }
        }
      },
      assumptions: { type: 'array' as const, items: { type: 'string' as const } },
      risks: { type: 'array' as const, items: { type: 'string' as const } },
      openQuestions: { type: 'array' as const, items: { type: 'string' as const } },
      summary: { type: 'string' as const }
    }
  }
};

/** Generalized text splitter — splits into chunks of ~linesPerChunk lines at section boundaries */
function chunkTextForCloud(text: string, targetChunkSize: number = 25): string[] {
  const lines = text.split('\n');
  // Only skip chunking if truly tiny (< 30 lines)
  if (lines.length < 30 && text.length < 3000) return [text];

  // Detect structured patterns
  const idPattern = /^[A-Z]{2,4}-\d{2,3}\b/;
  const headerPattern = /^#{2,3}\s/;
  const numberedPattern = /^\d+\.\d*\s/;
  // Tab-separated hierarchical rows (Level1 \t Level2 \t Level3) — detect non-indented rows as section starts
  const tabSectionPattern = /^[A-Z][^\t]+\t/;

  // Find block boundaries
  const boundaries: number[] = [0];
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (idPattern.test(trimmed) || headerPattern.test(trimmed) || numberedPattern.test(trimmed) || tabSectionPattern.test(lines[i])) {
      boundaries.push(i);
    }
  }

  // If we found enough structured blocks, group them into chunks of ~8 sections each
  if (boundaries.length > 5) {
    const sectionsPerChunk = Math.min(targetChunkSize, Math.max(5, Math.ceil(boundaries.length / 4))); // aim for 3-5 chunks
    const chunks: string[] = [];
    for (let i = 0; i < boundaries.length; i += sectionsPerChunk) {
      const startLine = boundaries[i];
      const endLine = i + sectionsPerChunk < boundaries.length ? boundaries[i + sectionsPerChunk] : lines.length;
      chunks.push(lines.slice(startLine, endLine).join('\n'));
    }
    console.log(`[ChunkTextForCloud] Split ${boundaries.length} blocks into ${chunks.length} chunks (~${sectionsPerChunk} sections each)`);
    return chunks;
  }

  // Fallback: split by line count (~50 lines per chunk)
  const linesPerChunk = Math.max(30, targetChunkSize * 2);
  const chunks: string[] = [];
  for (let i = 0; i < lines.length; i += linesPerChunk) {
    chunks.push(lines.slice(i, i + linesPerChunk).join('\n'));
  }
  console.log(`[ChunkTextForCloud] Fallback: split ${lines.length} lines into ${chunks.length} chunks of ~${linesPerChunk} lines`);
  return chunks;
}

/**
 * Build a capability-aware system prompt for chunk batch calls.
 * All mapping rules are derived from products.json capabilities and scopeDocs.json.
 * Source traceability: each rule references the capability level1 > level2 or scope doc component.
 */
function buildChunkSystemPrompt(products: Product[], scopeDocs: ScopeDoc[]): string {
  // Build product ref with key capabilities so AI knows what each product covers
  const productRef = products.filter(p => !p.nonBillable).map(p => {
    const caps = (p.capabilities || []).slice(0, 6).map(c => c.level2).join(', ');
    return `${p.productId}: ${p.name}${caps ? ' — ' + caps : ''}`;
  }).join('\n');

  // Include scope docs for the most common products (brief component list)
  const scopeRef = scopeDocs.slice(0, 10).map(sd => {
    const included = sd.productScope.components.slice(0, 6).map(c => `  ${c.id}: ${c.name}`).join('\n');
    return `${sd.productId}:\n${included}`;
  }).join('\n');

  return `You are an Allvue Systems consultant classifying implementation requirements.

Classify each requirement as:
- **standard**: Covered by a Standard Project scope component (use productId + componentName)
- **custom**: Requires separate SOW or T&M
- **ambiguous**: Needs clarification

## PRODUCT MAPPING RULES (derived from product capabilities — follow exactly)

PORTFOLIO MANAGEMENT:
- Holdings, positions, funded/unfunded balances, portfolio setup → PD, PDE, or PC
- Deal monitoring, intraday monitoring, post-close monitoring → PD, PDE, PC, PM, or RM
- Risk ratings, watchlist, rating migrations → PD, PDE, or PC
- Asset tagging, GICS coding, custom classification → PD or PC
- Amendments, waivers, deal activities → PD, PDE, or PC
- Loan funding tracking (close vs fund distinction) → PD or PDE
- Internal/interfund transfers → PD or PDE
- Audit trail, history tracking → PD or PC
- Start of day positions (from BO feed) → PD or PC (requires INT product)
- Forecasting, cash/income projections → PC[PARTIAL]
- Collateral management (basic tracking) → PC[PARTIAL]
- Custom reference data, custom fields on assets → PD or PC

DEAL ORIGINATION:
- Deal pipeline, pipeline dashboard → PD or RM
- Fund allocation within trades → PD or PDE
- Loan ticket generation → PD or PDE[PARTIAL]
- Sponsor tracking → RM
- IC approval workflow, vote tracking → PD or RM

TRADE EXECUTION:
- Live blotter, trade dashboard → PD, PC, or TOM
- Electronic execution → PD, PC, or TOM (requires INT-009/010/011/012)
- Trade matching → PD or TOM (requires INT-007 ClearPar or INT-008 DTCC)
- Settlement tracking → PD, PC, or TOM
- Pre-trade compliance → FUND-COMP (NOT part of PD or PC standard)

BORROWER SERVICING:
- Covenant compliance, covenant tracking → PD, PDE[PARTIAL], PM, or RM
- Borrower financials, financial spreading (IS/BS/CF) → PD or RM
- Rate set notices (monthly/quarterly) → PD, PDE, or PC
- Document management (linking/storage) → PC[PARTIAL]

LOAN SERVICING:
- Diverse loan types (term, revolver, DDTL, delayed draw) → PD or PDE
- Invoice management (loan invoicing to borrowers) → CUSTOM
- Default management (legal tracking, recovery) → CUSTOM

ACCOUNTING:
- Investment accounting (book of record, position accounting) → IA
- Reconciliation (positions, cash, payment activity) → IA
- Fund accounting (NAV, investor allocations, capital activity) → FA
- Corporate accounting (GL, AP/AR, bank rec) → CA

REPORTING:
- Excel Add-In (Everest products) → PD, PDE, PC, RM, or TOM (it is a Front Office feature)
- Excel Add-In (Dynamics 365 products) → BI
- Standard/custom reports within Everest → PD, PC, IA, or RM
- Power BI dashboards, BI Hub → BI
- Statement of investments (SOI) → IA
- Performance attribution, IRR/MOIC → PD (add-on) or FV-PERF

CLO MANAGEMENT:
- CLO compliance (OC/IC tests, concentration, WARF, WAL, diversity) → CLO-COMP
- CLO scenario modeling, pro-forma testing → CLO-COMP
- CLO cash flow projection, waterfall modeling → CLO-COMP

ASSET-BACKED LENDING:
- Collateral pledging, eligibility rules → BB
- ABL facility monitoring → BB or FF
- Lender reporting, borrowing base certificates → BB or FF
- Subscription line compliance → FF

CASH MANAGEMENT:
- Liquidity analysis, liquidity reporting → FF[PARTIAL] or FV-TREAS
- Bank integrations (start of day balances, cash activity) → CA[PARTIAL] or FV-TREAS[PARTIAL]
- Cash forecasting → FV-FPA or FV-TREAS

EXPENSE MANAGEMENT:
- Fund expenses → FA
- Deal expenses → CUSTOM (not a standard product feature)

INVESTOR MANAGEMENT:
- Investor portal (self-service) → IR or FV-IP
- Fundraising, capital raising → IR or FV-FA
- Investor communications, document distribution → IR
- Investor dashboard, exposures, returns → IR
- Side letters → IR[PARTIAL]

DATA MANAGEMENT:
- Back-office integration (generic) → IA (via INT-004/005/006)
- Market data ingestion (S&P, Bloomberg) → PC (via INT-002)
- Data quality rules → NEX or PM
- Fund admin integration (positions from admin) → IA or NEX

WORKFLOWS:
- Task assignments, notes with context → PC[PARTIAL] — likely CUSTOM for full task management

AI & INNOVATION:
- AI/Co-Pilot, natural language queries → NEX
- AI data ingestion, AI summarization → CUSTOM (beyond standard NEX scope)

## STANDARD INTEGRATIONS (ONLY select if client explicitly names the system)
INT-001: Markit LRD | INT-002: Bloomberg DLWS | INT-003: Virtus Ref Data
INT-004: WSO Web | INT-005: WSO Admin | INT-006: Virtus Back Office
INT-007: ClearPar | INT-008: DTCC CTM | INT-009: Bloomberg FIX/EMSX
INT-010: FX Connect | INT-011: MarketAxess | INT-012: Octaura | INT-013: Claira

## ALWAYS CUSTOM (no standard product covers these)
- DealCloud integration, Workiva integration, eVestment feeds
- PowerBI custom dashboards (beyond BI standard)
- Custom API development, custom file exports
- Managed services, outsourced operations (loan ops, recon, servicing)
- Invoice management, default management, recovery tracking
- Co-investment tracking and allocation
- Term sheet generation (formatted PDF for borrower)
- AI-driven summaries/thesis/analytics (beyond NEX Co-Pilot)
- Scenario analysis for portfolio impact (interest rate shock, prepayment) → CUSTOM unless CLO-specific

PRODUCTS:\n${productRef}\n\nSCOPE COMPONENTS:\n${scopeRef}\n\nFor each requirement provide: id, sourceText (brief quote), matchType, confidence (0-1), productId (if standard), productName, componentName, customTitle (if custom), customDescription (if custom), estimatedComplexity (low/medium/high), reasoning (brief), tags.`;
}

/**
 * Chunked cloud analysis for large documents.
 * Splits input into batches, classifies each batch separately via streaming,
 * then runs a lightweight summary pass at the end.
 */
async function analyzeChunkedCloud(
  notesText: string,
  products: Product[],
  scopeDocs: ScopeDoc[],
  soeLibrary: SOE[],
  apiKey: string,
  onProgress?: (progress: ScopingNotesProgress) => void
): Promise<ScopingNotesAnalysis> {
  const endpoint = getEndpoint(apiKey);
  const isProxy = endpoint.format === 'openai';
  // Use minimal prompt for batch calls — the full prompt with 100 SOEs causes 500 errors
  const systemPrompt = buildChunkSystemPrompt(products, scopeDocs);

  const chunks = chunkTextForCloud(notesText, 25);
  const totalChunks = chunks.length;
  console.log(`[ChunkedCloud] Splitting into ${totalChunks} chunks`);

  onProgress?.({ stage: 'analyzing', percent: 15, message: `Splitting into ${totalChunks} batches...` });

  const allMatches: ScopingNotesMatch[] = [];
  let matchCounter = 0;
  let consecutiveFailures = 0;

  for (let i = 0; i < totalChunks; i++) {
    const chunkNum = i + 1;
    const progressPercent = 15 + Math.round((i / totalChunks) * 55);
    onProgress?.({ stage: 'analyzing', percent: progressPercent, message: `Batch ${chunkNum}/${totalChunks}: classifying requirements...` });

    const chunkToolName = CHUNK_MATCHES_TOOL.name;
    const userMsg = `Classify EVERY requirement in this batch. Do not skip any.\n\n---\n${chunks[i]}\n---`;

    let requestBody: Record<string, unknown>;
    if (isProxy) {
      requestBody = {
        model: endpoint.model, max_tokens: 8000, temperature: 0,
        messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userMsg }],
        tools: [{ type: 'function', function: { name: chunkToolName, strict: true, description: CHUNK_MATCHES_TOOL.description, parameters: CHUNK_MATCHES_TOOL.input_schema } }],
        tool_choice: { type: 'function', function: { name: chunkToolName } }
      };
    } else {
      requestBody = {
        model: endpoint.model, max_tokens: 8000, temperature: 0,
        system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
        tools: [CHUNK_MATCHES_TOOL], tool_choice: { type: 'tool', name: chunkToolName },
        messages: [{ role: 'user', content: userMsg }]
      };
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 90_000); // 90s per batch
      const { result } = await streamClaudeResponse<{ matches: ScopingNotesMatch[] }>(
        endpoint, requestBody,
        (sp) => {
          if (sp.hasContent) {
            onProgress?.({ stage: 'analyzing', percent: progressPercent + Math.min(10, Math.round(sp.accumulatedBytes / 800)), message: `Batch ${chunkNum}/${totalChunks}: receiving... (${Math.round(sp.accumulatedBytes / 1024)}KB)` });
          }
        },
        controller.signal
      );
      clearTimeout(timeoutId);
      if (result.matches && Array.isArray(result.matches)) {
        for (const m of result.matches) { matchCounter++; m.id = `match-${String(matchCounter).padStart(3, '0')}`; allMatches.push(m); }
        console.log(`[ChunkedCloud] Batch ${chunkNum}: ${result.matches.length} matches (total: ${allMatches.length})`);
        consecutiveFailures = 0; // Reset on success
      } else {
        console.warn(`[ChunkedCloud] Batch ${chunkNum}: result had no matches array`, JSON.stringify(result).substring(0, 200));
      }
    } catch (chunkErr: unknown) {
      consecutiveFailures++;
      const errMsg = chunkErr instanceof Error ? chunkErr.message : String(chunkErr);
      console.error(`[ChunkedCloud] Batch ${chunkNum} FAILED: ${errMsg}`);
      // Surface batch error to user via progress
      onProgress?.({ stage: 'analyzing', percent: progressPercent, message: `Batch ${chunkNum} error: ${errMsg.substring(0, 100)}` });
      // If first 2 batches both fail with API errors (not timeouts), stop early — likely a systematic issue
      if (consecutiveFailures >= 2 && !errMsg.includes('AbortError') && !errMsg.includes('timed out')) {
        console.error('[ChunkedCloud] 2 consecutive failures — aborting remaining batches');
        throw new Error(`Analysis failed: ${errMsg}`);
      }
    }
  }

  if (allMatches.length === 0) {
    throw new Error(`Chunked analysis returned 0 matches across ${totalChunks} batches.`);
  }

  // Summary pass
  onProgress?.({ stage: 'matching', percent: 75, message: `Generating summary for ${allMatches.length} matches...` });

  let clientInsights: ScopingNotesAnalysis['clientInsights'] = { inferredProducts: [], painPoints: [], currentSystems: [], keyStakeholders: [] };
  let assumptions: string[] = [], risks: string[] = [], openQuestions: string[] = [];
  let summary = `Analysis identified ${allMatches.length} requirements across ${totalChunks} batches.`;

  try {
    const summaryToolName = SUMMARY_PASS_TOOL.name;
    const matchSummaryText = allMatches.slice(0, 30).map(m => `${m.id}: [${m.matchType}] ${(m.sourceText || '').substring(0, 60)}`).join('\n');
    const summaryUserMsg = `Based on this scoping document and ${allMatches.length} classified requirements, provide client insights and executive summary.\n\nDocument excerpt:\n${notesText.substring(0, 3000)}\n\nClassified matches:\n${matchSummaryText}`;

    let summaryBody: Record<string, unknown>;
    if (isProxy) {
      summaryBody = {
        model: endpoint.model, max_tokens: 4000, temperature: 0,
        messages: [{ role: 'system', content: 'You are an expert Allvue Systems implementation consultant.' }, { role: 'user', content: summaryUserMsg }],
        tools: [{ type: 'function', function: { name: summaryToolName, strict: true, description: SUMMARY_PASS_TOOL.description, parameters: SUMMARY_PASS_TOOL.input_schema } }],
        tool_choice: { type: 'function', function: { name: summaryToolName } }
      };
    } else {
      summaryBody = {
        model: endpoint.model, max_tokens: 4000, temperature: 0,
        system: 'You are an expert Allvue Systems implementation consultant.',
        tools: [SUMMARY_PASS_TOOL], tool_choice: { type: 'tool', name: summaryToolName },
        messages: [{ role: 'user', content: summaryUserMsg }]
      };
    }

    const sc = new AbortController();
    const st = setTimeout(() => sc.abort(), 60_000);
    const { result: sr } = await streamClaudeResponse<{ clientInsights: ScopingNotesAnalysis['clientInsights']; assumptions: string[]; risks: string[]; openQuestions: string[]; summary: string }>(endpoint, summaryBody, undefined, sc.signal);
    clearTimeout(st);
    if (sr.clientInsights) clientInsights = sr.clientInsights;
    if (sr.assumptions) assumptions = sr.assumptions;
    if (sr.risks) risks = sr.risks;
    if (sr.openQuestions) openQuestions = sr.openQuestions;
    if (sr.summary) summary = sr.summary;
  } catch (summaryErr) {
    console.warn('[ChunkedCloud] Summary pass failed:', summaryErr);
  }

  onProgress?.({ stage: 'validating', percent: 90, message: 'Validating chunked results...' });
  const analysis = validateAndNormalize({ clientInsights, matches: allMatches, assumptions, risks, openQuestions, summary, analyzedAt: new Date().toISOString() }, products);

  console.log(`[ChunkedCloud] Final: ${analysis.matches.length} matches (${analysis.matches.filter(m => m.matchType === 'standard').length} standard, ${analysis.matches.filter(m => m.matchType === 'custom').length} custom)`);
  onProgress?.({ stage: 'complete', percent: 100, message: `Analysis complete — ${analysis.matches.length} matches!` });
  return analysis;
}

// ─── Main Analysis Function ──────────────────────────────────────

export async function analyzeScopingNotes(
  notesText: string,
  products: Product[],
  scopeDocs: ScopeDoc[],
  soeLibrary: SOE[],
  apiKey: string,
  onProgress?: (progress: ScopingNotesProgress) => void
): Promise<ScopingNotesAnalysis> {
  const endpoint = getEndpoint(apiKey);
  if (!endpoint.headers['x-api-key'] && !endpoint.headers['Authorization']) {
    throw new Error('API key required — set Mork proxy key or Claude key in Settings');
  }

  // Detect large inputs — auto-route to chunked analysis
  // Threshold is deliberately low: the system prompt with 42 products + scope docs + SOEs
  // is already massive, so even a ~1-page requirements doc can overload a single call.
  const inputWords = notesText.trim().split(/\s+/).length;
  const inputChars = notesText.length;
  const needsChunking = inputWords > 800 || inputChars > 5000;

  if (needsChunking) {
    console.log(`[ScopingNotesParser] Large input (${inputWords} words, ${inputChars} chars) — routing to chunked cloud analysis`);
    onProgress?.({ stage: 'reading', percent: 5, message: 'Large document detected — splitting into batches...' });
    return analyzeChunkedCloud(notesText, products, scopeDocs, soeLibrary, apiKey, onProgress);
  }

  const isProxy = endpoint.format === 'openai';
  const toolName = ANALYZE_SCOPING_NOTES_TOOL.name;

  // Stage 1: Reading
  onProgress?.({ stage: 'reading', percent: 10, message: 'Preparing notes for analysis...' });

  const isLargeInput = inputWords > 1500 || inputChars > 10000;
  const systemPrompt = buildSystemPrompt(products, scopeDocs, soeLibrary, isLargeInput);
  const maxTokens = isLargeInput ? 16000 : 32000;
  if (isLargeInput) {
    console.log(`[ScopingNotesParser] Medium input (${inputWords} words) — compact mode, max_tokens=${maxTokens}`);
  }

  // Tailor the user prompt based on input length
  const isShortNote = inputWords < 50;
  const shortNoteGuidance = isShortNote
    ? `\n\nIMPORTANT: This is a very brief note (${inputWords} words). Only produce matches for what is EXPLICITLY mentioned. Do NOT expand this into a full requirements list. A short note like this should produce 1-5 matches maximum.`
    : '';

  const userText = `Here are the scoping session notes/transcript to analyze:

---
${notesText}
---

Analyze these notes carefully. For each identified requirement or discussion topic:
1. Match it to a Standard Project component OR classify it as a Custom Requirement
2. Provide the exact source text, confidence level, and reasoning
3. Extract client insights, assumptions, risks, and open questions
4. Write a concise executive summary${shortNoteGuidance}

Use the analyze_scoping_notes tool to return your structured analysis.`;

  // Stage 2: Analyzing
  onProgress?.({ stage: 'analyzing', percent: 30, message: 'Sending to Claude for analysis...' });

  // Build request body based on format (without stream flag — streamClaudeResponse adds it)
  let requestBody: Record<string, unknown>;
  if (isProxy) {
    requestBody = {
      model: endpoint.model,
      max_tokens: maxTokens,
      temperature: 0,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userText }
      ],
      tools: [{
        type: 'function',
        function: {
          name: toolName,
          strict: true,
          description: ANALYZE_SCOPING_NOTES_TOOL.description,
          parameters: ANALYZE_SCOPING_NOTES_TOOL.input_schema
        }
      }],
      tool_choice: { type: 'function', function: { name: toolName } }
    };
  } else {
    requestBody = {
      model: endpoint.model,
      max_tokens: maxTokens,
      temperature: 0,
      system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
      tools: [ANALYZE_SCOPING_NOTES_TOOL],
      tool_choice: { type: 'tool', name: toolName },
      messages: [{
        role: 'user',
        content: userText
      }]
    };
  }

  // Use streaming for real-time progress feedback, with a timeout to prevent indefinite hangs
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 180_000); // 3-minute timeout

  let extracted: ScopingNotesAnalysis;
  try {
    const { result } = await streamClaudeResponse<ScopingNotesAnalysis>(
      endpoint,
      requestBody,
      (streamProgress) => {
        if (streamProgress.hasContent) {
          const estimatedTotalBytes = 8000;
          const streamPercent = Math.min(70, 30 + Math.round((streamProgress.accumulatedBytes / estimatedTotalBytes) * 40));
          onProgress?.({ stage: 'analyzing', percent: streamPercent, message: `Receiving analysis... (${Math.round(streamProgress.accumulatedBytes / 1024)}KB)` });
        }
      },
      controller.signal
    );
    extracted = result;
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error('Analysis timed out after 3 minutes. The input may be too large — try splitting your requirements into smaller batches or use the Prospect Matcher for large documents.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  // Stage 3: Matching
  onProgress?.({ stage: 'matching', percent: 70, message: 'Processing matches against scope library...' });
  console.log('[ScopingNotesParser:Cloud] Extracted matches:', extracted.matches?.length ?? 0, 'summary:', (extracted.summary || '').substring(0, 80));

  // Stage 4: Validating
  onProgress?.({ stage: 'validating', percent: 90, message: 'Validating matches and enriching results...' });

  // Validate and normalize the extracted data
  const analysis = validateAndNormalize(extracted, products);

  if (analysis.matches.length === 0) {
    console.warn('[ScopingNotesParser:Cloud] Analysis returned 0 matches — check API response and system prompt context');
    throw new Error('Analysis returned 0 matches. The AI could not match any requirements. Check that the input contains identifiable requirements.');
  }

  onProgress?.({ stage: 'complete', percent: 100, message: 'Analysis complete!' });

  return analysis;
}

// ─── Multi-Tool Agentic Analysis (Phase V) ──────────────────────

/**
 * Agentic multi-tool analysis that decomposes the analysis into focused steps.
 * Claude decides which tools to call and in what order using tool_choice: 'auto'.
 * The loop continues until Claude stops calling tools (stop_reason !== 'tool_use').
 *
 * Focused tools:
 * 1. extract_client_profile — Client insights
 * 2. classify_requirement — One call per requirement
 * 3. capture_risks_assumptions — Risks, assumptions, open questions
 * 4. summarize_analysis — Executive summary
 */
export async function analyzeScopingNotesMultiTool(
  notesText: string,
  products: Product[],
  scopeDocs: ScopeDoc[],
  soeLibrary: SOE[],
  apiKey: string,
  onProgress?: (progress: ScopingNotesProgress) => void
): Promise<ScopingNotesAnalysis> {
  const endpoint = getEndpoint(apiKey);
  if (!endpoint.headers['x-api-key'] && !endpoint.headers['Authorization']) {
    throw new Error('API key required — set Mork proxy key or Claude key in Settings');
  }

  const isProxy = endpoint.format === 'openai';

  onProgress?.({ stage: 'reading', percent: 5, message: 'Preparing multi-tool analysis...' });

  const systemPrompt = buildSystemPrompt(products, scopeDocs, soeLibrary) + `

## MULTI-TOOL WORKFLOW
You have 4 specialized tools. Use them in this order:
1. **extract_client_profile** — Call ONCE to extract client information
2. **classify_requirement** — Call ONCE for EACH identified requirement
3. **capture_risks_assumptions** — Call ONCE to capture risks, assumptions, and open questions
4. **summarize_analysis** — Call ONCE at the end to provide an executive summary

Call ALL tools needed. Do not stop until you have called summarize_analysis.`;

  // Define all 4 tools
  const allTools = [
    EXTRACT_CLIENT_PROFILE_TOOL,
    CLASSIFY_REQUIREMENT_TOOL,
    CAPTURE_RISKS_ASSUMPTIONS_TOOL,
    SUMMARIZE_ANALYSIS_TOOL
  ];

  const userText = `Here are the scoping session notes/transcript to analyze:

---
${notesText}
---

Analyze these notes using the available tools. Start by extracting the client profile, then classify each requirement individually, capture risks and assumptions, and finally summarize the analysis.`;

  // Build initial messages array
  type MessageContent = string | Array<Record<string, unknown>>;
  const messages: Array<{ role: string; content: MessageContent }> = [
    { role: 'user', content: userText }
  ];

  // Accumulate results from each tool call
  const classifiedMatches: ScopingNotesMatch[] = [];
  let clientInsights: ScopingNotesAnalysis['clientInsights'] = {
    inferredProducts: [], painPoints: [], currentSystems: [], keyStakeholders: []
  };
  let assumptions: string[] = [];
  let risks: string[] = [];
  let openQuestions: string[] = [];
  let summary = '';
  let matchCounter = 0;
  let loopIteration = 0;
  const MAX_ITERATIONS = 150; // Safety limit

  onProgress?.({ stage: 'analyzing', percent: 10, message: 'Starting multi-tool analysis...' });

  // Agentic loop — keep calling until Claude stops using tools
  while (loopIteration < MAX_ITERATIONS) {
    loopIteration++;

    // Build request body — tool_choice: 'auto' lets Claude decide which tools to call
    let requestBody: Record<string, unknown>;
    if (isProxy) {
      requestBody = {
        model: endpoint.model,
        max_tokens: 4096,
        temperature: 0,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages
        ],
        tools: allTools.map(t => ({
          type: 'function',
          function: {
            name: t.name,
            strict: true,
            description: t.description,
            parameters: t.input_schema
          }
        })),
        tool_choice: 'auto'
      };
    } else {
      requestBody = {
        model: endpoint.model,
        max_tokens: 4096,
        temperature: 0,
        system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
        tools: allTools,
        tool_choice: { type: 'auto' },
        messages
      };
    }

    // Make the API call (non-streaming for agentic loop — simpler message handling)
    const body = JSON.stringify(requestBody);
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: endpoint.headers,
      body
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Multi-tool analysis failed (${response.status}): ${errText.substring(0, 300)}`);
    }

    const data = await response.json();

    // Determine stop reason and extract tool calls
    let stopReason: string;
    let toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];
    let assistantContent: MessageContent;

    if (isProxy) {
      const choice = data.choices?.[0];
      stopReason = choice?.finish_reason || 'stop';
      assistantContent = choice?.message?.content || '';
      const rawToolCalls = choice?.message?.tool_calls || [];
      toolCalls = rawToolCalls.map((tc: Record<string, unknown>) => ({
        id: (tc as Record<string, unknown>).id as string,
        name: ((tc as Record<string, unknown>).function as Record<string, unknown>)?.name as string,
        input: JSON.parse(((tc as Record<string, unknown>).function as Record<string, unknown>)?.arguments as string || '{}')
      }));

      // Add assistant message to conversation
      messages.push({ role: 'assistant', content: assistantContent || '' });
    } else {
      stopReason = data.stop_reason || 'end_turn';
      assistantContent = data.content || [];

      // Extract tool_use blocks from Anthropic response
      const contentBlocks = data.content || [];
      toolCalls = contentBlocks
        .filter((b: Record<string, unknown>) => b.type === 'tool_use')
        .map((b: Record<string, unknown>) => ({
          id: b.id as string,
          name: b.name as string,
          input: b.input as Record<string, unknown>
        }));

      // Add assistant message to conversation (include full content array)
      messages.push({ role: 'assistant', content: contentBlocks });
    }

    // Process each tool call result
    for (const tc of toolCalls) {
      switch (tc.name) {
        case 'extract_client_profile':
          clientInsights = {
            inferredIndustry: tc.input.inferredIndustry as ClientIndustry,
            inferredProducts: (tc.input.inferredProducts as string[]) || [],
            painPoints: (tc.input.painPoints as string[]) || [],
            currentSystems: (tc.input.currentSystems as string[]) || [],
            keyStakeholders: (tc.input.keyStakeholders as string[]) || [],
            timeline: tc.input.timeline as { kickoff?: string; goLive?: string }
          };
          console.log(`[MultiTool] Client profile extracted: ${clientInsights.inferredIndustry}`);
          break;

        case 'classify_requirement':
          matchCounter++;
          classifiedMatches.push({
            id: (tc.input.id as string) || `match-${String(matchCounter).padStart(3, '0')}`,
            sourceText: tc.input.sourceText as string || '',
            matchType: tc.input.matchType as 'standard' | 'custom' | 'ambiguous',
            confidence: tc.input.confidence as number || 0.5,
            productId: tc.input.productId as string,
            productName: tc.input.productName as string,
            componentId: tc.input.componentId as string,
            componentName: tc.input.componentName as string,
            soeIds: (tc.input.soeIds as string[]) || [],
            scopeCategory: tc.input.scopeCategory as 'included' | 'not-included',
            customTitle: tc.input.customTitle as string,
            customDescription: tc.input.customDescription as string,
            estimatedComplexity: tc.input.estimatedComplexity as 'low' | 'medium' | 'high',
            estimatedHours: tc.input.estimatedHours as number,
            reasoning: tc.input.reasoning as string || '',
            tags: (tc.input.tags as string[]) || [],
            userOverride: null
          });
          break;

        case 'capture_risks_assumptions':
          assumptions = (tc.input.assumptions as string[]) || [];
          risks = (tc.input.risks as string[]) || [];
          openQuestions = (tc.input.openQuestions as string[]) || [];
          console.log(`[MultiTool] Captured ${assumptions.length} assumptions, ${risks.length} risks, ${openQuestions.length} questions`);
          break;

        case 'summarize_analysis':
          summary = (tc.input.summary as string) || '';
          console.log(`[MultiTool] Summary generated (${summary.length} chars)`);
          break;
      }

      // Add tool_result message for each tool call
      if (isProxy) {
        messages.push({
          role: 'tool',
          content: JSON.stringify({ status: 'ok', tool_call_id: tc.id })
        });
      } else {
        messages.push({
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: tc.id,
            content: 'Received. Continue with the next tool call.'
          }]
        });
      }
    }

    // Update progress
    const progressPercent = Math.min(90, 10 + Math.round((matchCounter / Math.max(1, matchCounter + 5)) * 80));
    onProgress?.({
      stage: 'analyzing',
      percent: progressPercent,
      message: `Multi-tool: ${classifiedMatches.length} requirements classified (iteration ${loopIteration})...`
    });

    // Check if Claude is done (no more tool calls)
    if (isProxy) {
      if (stopReason !== 'tool_calls') break;
    } else {
      if (stopReason !== 'tool_use') break;
    }
  }

  if (loopIteration >= MAX_ITERATIONS) {
    console.warn(`[MultiTool] Hit max iterations (${MAX_ITERATIONS})`);
  }

  console.log(`[MultiTool] Agentic loop complete after ${loopIteration} iterations — ${classifiedMatches.length} matches`);

  // Build the final analysis
  const rawAnalysis: ScopingNotesAnalysis = {
    clientInsights,
    matches: classifiedMatches,
    assumptions,
    risks,
    openQuestions,
    summary: summary || `Multi-tool analysis identified ${classifiedMatches.length} requirements.`,
    analyzedAt: new Date().toISOString()
  };

  onProgress?.({ stage: 'validating', percent: 95, message: 'Validating multi-tool results...' });
  const analysis = validateAndNormalize(rawAnalysis, products);

  if (analysis.matches.length === 0) {
    throw new Error('Multi-tool analysis returned 0 matches. Check input and API response.');
  }

  onProgress?.({ stage: 'complete', percent: 100, message: `Multi-tool analysis complete — ${analysis.matches.length} matches!` });
  return analysis;
}

// ─── Validation & Normalization ──────────────────────────────────

function validateAndNormalize(
  raw: ScopingNotesAnalysis,
  products: Product[]
): ScopingNotesAnalysis {
  const validProductIds = new Set(products.map(p => p.productId));

  // Validate matches
  const validatedMatches: ScopingNotesMatch[] = (raw.matches || []).map((m, idx) => {
    const match: ScopingNotesMatch = {
      id: m.id || `match-${String(idx + 1).padStart(3, '0')}`,
      sourceText: sanitize(m.sourceText || ''),
      matchType: (['standard', 'custom', 'ambiguous'].includes(m.matchType) ? m.matchType : 'ambiguous') as 'standard' | 'custom' | 'ambiguous',
      confidence: typeof m.confidence === 'number' ? Math.min(1, Math.max(0, m.confidence)) : 0.5,
      reasoning: sanitize(m.reasoning || ''),
      tags: Array.isArray(m.tags) ? m.tags.map(sanitize) : [],
      userOverride: null
    };

    // Validate standard match fields
    if (match.matchType === 'standard') {
      if (m.productId && validProductIds.has(m.productId)) {
        match.productId = m.productId;
        match.productName = m.productName || products.find(p => p.productId === m.productId)?.name;
      }
      match.componentId = m.componentId;
      match.componentName = m.componentName;
      match.soeIds = Array.isArray(m.soeIds) ? m.soeIds : [];
      match.scopeCategory = m.scopeCategory === 'not-included' ? 'not-included' : 'included';
    }

    // Validate custom match fields
    if (match.matchType === 'custom') {
      match.customTitle = sanitize(m.customTitle || m.sourceText?.substring(0, 80) || 'Custom Requirement');
      match.customDescription = sanitize(m.customDescription || '');
      match.estimatedComplexity = (['low', 'medium', 'high'].includes(m.estimatedComplexity || '') ? m.estimatedComplexity : 'medium') as 'low' | 'medium' | 'high';
      match.estimatedHours = typeof m.estimatedHours === 'number' && m.estimatedHours > 0 ? m.estimatedHours : undefined;
    }

    return match;
  });

  // Validate client insights
  const insights = raw.clientInsights || {};
  const validIndustries = ['private-credit', 'private-equity', 'hedge-fund', 'asset-manager', 'insurance', 'bank', 'fund-of-funds', 'family-office', 'other'];

  return {
    clientInsights: {
      inferredIndustry: validIndustries.includes(insights.inferredIndustry || '') ? insights.inferredIndustry as ClientIndustry : undefined,
      inferredProducts: Array.isArray(insights.inferredProducts) ? insights.inferredProducts.filter(id => validProductIds.has(id)) : [],
      painPoints: Array.isArray(insights.painPoints) ? insights.painPoints.map(sanitize) : [],
      currentSystems: Array.isArray(insights.currentSystems) ? insights.currentSystems.map(sanitize) : [],
      keyStakeholders: Array.isArray(insights.keyStakeholders) ? insights.keyStakeholders.map(sanitize) : [],
      timeline: insights.timeline
    },
    matches: validatedMatches,
    assumptions: Array.isArray(raw.assumptions) ? raw.assumptions.map(sanitize) : [],
    risks: Array.isArray(raw.risks) ? raw.risks.map(sanitize) : [],
    openQuestions: Array.isArray(raw.openQuestions) ? raw.openQuestions.map(sanitize) : [],
    summary: sanitize(raw.summary || 'No summary generated.'),
    analyzedAt: new Date().toISOString()
  };
}

// ─── Text Extraction Helpers ─────────────────────────────────────

/**
 * Extract text from an uploaded file.
 * - .txt: Direct read
 * - .pdf: Read as base64, send to Claude for text extraction
 * - .md: Direct read
 */
export async function extractTextFromFile(file: File, apiKey?: string): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase();

  if (ext === 'txt' || ext === 'md') {
    return file.text();
  }

  if (ext === 'pdf') {
    if (!apiKey) {
      throw new Error('API key required to extract text from PDF files');
    }
    return extractTextFromPDF(file, apiKey);
  }

  // Try reading as text for other formats
  try {
    return await file.text();
  } catch {
    throw new Error(`Unsupported file type: .${ext}. Use .txt, .md, or .pdf files.`);
  }
}

async function extractTextFromPDF(file: File, apiKey: string): Promise<string> {
  const endpoint = getEndpoint(apiKey);
  const isProxy = endpoint.format === 'openai';

  const arrayBuffer = await file.arrayBuffer();
  const base64 = btoa(
    new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
  );

  const systemMsg = 'Extract ALL text content from this PDF document. Return the complete text with original formatting preserved. Do not summarize or abbreviate.';
  const userMsg = 'Extract the complete text from this PDF document.';

  let body: string;
  if (isProxy) {
    body = JSON.stringify({
      model: endpoint.model,
      max_tokens: 8000,
      temperature: 0,
      messages: [
        { role: 'system', content: systemMsg },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:application/pdf;base64,${base64}` } },
            { type: 'text', text: userMsg }
          ]
        }
      ]
    });
  } else {
    body = JSON.stringify({
      model: endpoint.model,
      max_tokens: 8000,
      temperature: 0,
      system: systemMsg,
      messages: [{
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
          { type: 'text', text: userMsg }
        ]
      }]
    });
  }

  const response = await fetch(endpoint.url, {
    method: 'POST',
    headers: endpoint.headers,
    body
  });

  if (!response.ok) {
    throw new Error(`PDF text extraction failed (${response.status})`);
  }

  const data = await response.json();

  if (isProxy) {
    return data.choices?.[0]?.message?.content || '';
  }
  const textBlock = data.content?.find((b: Record<string, unknown>) => b.type === 'text');
  return (textBlock?.text as string) || '';
}

// ─── Ollama-Powered Local Analysis (Chunked) ────────────────────

/**
 * Split requirements text into chunks of roughly `chunkSize` requirements.
 * Detects structured docs (lines starting with XX-NN pattern) vs free-form text.
 */
function chunkRequirements(notesText: string, chunkSize: number = 12): string[] {
  // Detect structured requirement blocks by ID patterns like DO-01, DM-03, CL-01 etc.
  const reqPattern = /^[A-Z]{2}-\d{2}\b/;
  const lines = notesText.split('\n');

  // Group lines into requirement blocks (each starts with an ID)
  const blocks: string[][] = [];
  let currentBlock: string[] = [];
  let headerLines: string[] = []; // DOMAIN headers, preamble etc.
  let foundFirstReq = false;

  for (const line of lines) {
    if (reqPattern.test(line.trim())) {
      foundFirstReq = true;
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
      }
      currentBlock = [line];
    } else if (!foundFirstReq) {
      headerLines.push(line);
    } else if (line.trim().startsWith('DOMAIN:')) {
      // Domain header — attach to next requirement
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
      }
      currentBlock = [line];
    } else {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  // If we found structured blocks, chunk them
  if (blocks.length > chunkSize) {
    const chunks: string[] = [];
    for (let i = 0; i < blocks.length; i += chunkSize) {
      const slice = blocks.slice(i, i + chunkSize);
      const chunkText = slice.map(b => b.join('\n')).join('\n');
      // Prepend header context to each chunk
      chunks.push(headerLines.join('\n') + '\n' + chunkText);
    }
    console.log(`[ScopingNotesParser:Ollama] Split ${blocks.length} requirements into ${chunks.length} chunks of ~${chunkSize}`);
    return chunks;
  }

  // Small enough or unstructured — single chunk
  return [notesText];
}

export async function analyzeScopingNotesWithOllama(
  notesText: string,
  products: Product[],
  scopeDocs: ScopeDoc[],
  soeLibrary: SOE[],
  onProgress?: (progress: ScopingNotesProgress) => void
): Promise<ScopingNotesAnalysis> {
  const { ollama } = await import('@/ai/services/ollamaService');

  const isHealthy = await ollama.checkHealth();
  if (!isHealthy) {
    throw new Error('Ollama is not running. Start Ollama or configure a cloud API key in Settings.');
  }

  // Auto-select the best available model before analysis
  const selectedModel = await ollama.autoSelectBestModel();
  const isCapable = ollama.isModelCapableForJSON();
  console.log(`[ScopingNotesParser:Ollama] Using model: ${selectedModel} (capable for JSON: ${isCapable})`);

  onProgress?.({ stage: 'reading', percent: 5, message: `Preparing notes for local AI (${selectedModel})...` });

  // Build compact product reference (just IDs and names — keep prompt small for local models)
  const productRef = products.map(p => `${p.productId}: ${p.name} (${p.family})`).join('\n');

  // Build compact scope reference — only include top-level component names to save context
  const scopeRef = scopeDocs.slice(0, 15).map(sd => {
    const included = sd.productScope.components
      .map(c => `  [${c.id}] ${c.name}`).join('\n');
    const excluded = sd.productScope.notIncluded
      .slice(0, 3)
      .map(e => `  NOT-INCLUDED: ${e.category}`).join('\n');
    return `### ${sd.productId} — ${sd.title}\n${included}\n${excluded}`;
  }).join('\n\n');

  // Build prompt sized appropriately for the model capability
  const buildOllamaChunkPrompt = () => {
    // For capable models (7B+), use full mapping rules
    if (isCapable) {
      return `You are an Allvue Systems implementation consultant. Analyze each requirement and classify as standard, custom, or ambiguous.

CRITICAL RULES:
- Only produce matches for what is EXPLICITLY mentioned in the input
- Short input (1-3 sentences) = 1-3 matches. Do NOT over-generate.
- The number of matches should be proportional to distinct requirements in the input

PRODUCT CATALOG (ID: Name):
${productRef}

KEY MAPPINGS:
- Portfolio, holdings, positions, deals → PD (Private Debt) or PC (Public Credit)
- Investment accounting, reconciliation → IA
- Fund accounting, NAV → FA
- Reporting, BI, Power BI → BI
- CLO compliance, OC/IC → CLO-COMP
- Borrowing base, ABL → BB
- Investor portal, fundraising → IR
- Document ingestion, data extraction → NEX
- Covenant monitoring → PM or RM
- Trade execution, blotter → TOM
- Corporate accounting → CA
- Cash management → FF or FV-TREAS
- If it doesn't fit any product, classify as "custom"

Respond ONLY with valid JSON:
{"matches":[{"id":"match-001","sourceText":"brief quote from input","matchType":"standard|custom|ambiguous","confidence":0.8,"productId":"ID","productName":"name","componentName":"what it covers","reasoning":"brief why","tags":["tag1"]}]}`;
    }

    // For small models (3B and under), use minimal prompt
    return `You are a product classifier. Match each requirement to a product from this list:
${productRef}

Rules: Only match what is explicitly mentioned. Short input = few matches.

Respond ONLY with valid JSON:
{"matches":[{"id":"match-001","sourceText":"quote","matchType":"standard","confidence":0.8,"productId":"ID","productName":"name","reasoning":"why","tags":["tag"]}]}`;
  };

  // Split into chunks for local model
  const chunks = chunkRequirements(notesText, 12);
  const totalChunks = chunks.length;
  const allMatches: ScopingNotesMatch[] = [];
  let matchCounter = 0;

  console.log(`[ScopingNotesParser:Ollama] Processing ${totalChunks} chunk(s)`);

  for (let i = 0; i < totalChunks; i++) {
    const chunkNum = i + 1;
    const progressPercent = 10 + Math.round((i / totalChunks) * 70);
    onProgress?.({
      stage: 'analyzing',
      percent: progressPercent,
      message: totalChunks > 1
        ? `Local AI: analyzing batch ${chunkNum}/${totalChunks}...`
        : 'Running local AI analysis (Ollama)...'
    });

    try {
      const response = await ollama.chat(
        [
          { role: 'system', content: buildOllamaChunkPrompt() },
          { role: 'user', content: `Identify the distinct requirements below and classify each one. Only produce matches for what is explicitly stated — do not invent requirements that aren't mentioned:\n\n${chunks[i]}` }
        ],
        { temperature: 0.1, maxTokens: 8192, format: 'json' }
      );

      console.log(`[ScopingNotesParser:Ollama] Chunk ${chunkNum}/${totalChunks}: ${response.content.length} chars`);

      let parsed: { matches?: ScopingNotesMatch[] } | null = null;
      try {
        parsed = JSON.parse(response.content);
      } catch {
        const jsonMatch = response.content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try { parsed = JSON.parse(jsonMatch[0]); } catch { /* skip chunk */ }
        }
      }

      if (parsed?.matches && Array.isArray(parsed.matches)) {
        // Re-number match IDs globally
        for (const m of parsed.matches) {
          matchCounter++;
          m.id = `match-${String(matchCounter).padStart(3, '0')}`;
          allMatches.push(m);
        }
        console.log(`[ScopingNotesParser:Ollama] Chunk ${chunkNum}: ${parsed.matches.length} matches (running total: ${allMatches.length})`);
      } else {
        console.warn(`[ScopingNotesParser:Ollama] Chunk ${chunkNum}: no matches extracted`);
      }

    } catch (chunkErr) {
      console.error(`[ScopingNotesParser:Ollama] Chunk ${chunkNum} failed:`, chunkErr);
      // Continue with remaining chunks
    }
  }

  if (allMatches.length === 0) {
    throw new Error('Local AI returned 0 matches across all batches. Try using a cloud API key (Set API Key) for better results with large documents.');
  }

  // Now run a quick summary pass
  onProgress?.({ stage: 'matching', percent: 85, message: `Generating summary for ${allMatches.length} matches...` });

  let summary = `Analysis identified ${allMatches.length} requirements from the scoping document.`;
  let clientInsights: ScopingNotesAnalysis['clientInsights'] = {
    inferredProducts: [],
    painPoints: [],
    currentSystems: [],
    keyStakeholders: []
  };

  try {
    const summaryResponse = await ollama.chat(
      [
        { role: 'system', content: 'You are a scoping consultant. Respond ONLY with valid JSON.' },
        { role: 'user', content: `Based on this requirements document, provide a brief JSON summary:\n\n${notesText.substring(0, 3000)}\n\nRespond with:\n{"summary": "1-2 sentence executive summary", "inferredIndustry": "private-credit|private-equity|other", "currentSystems": ["systems mentioned"], "painPoints": ["key challenges"]}` }
      ],
      { temperature: 0.1, maxTokens: 1024, format: 'json' }
    );

    const summaryData = JSON.parse(summaryResponse.content);
    if (summaryData.summary) summary = summaryData.summary;
    if (summaryData.inferredIndustry) clientInsights.inferredIndustry = summaryData.inferredIndustry as ClientIndustry;
    if (Array.isArray(summaryData.currentSystems)) clientInsights.currentSystems = summaryData.currentSystems;
    if (Array.isArray(summaryData.painPoints)) clientInsights.painPoints = summaryData.painPoints;
  } catch (summaryErr) {
    console.warn('[ScopingNotesParser:Ollama] Summary pass failed, using default:', summaryErr);
  }

  // Build merged analysis
  const merged: ScopingNotesAnalysis = {
    clientInsights,
    matches: allMatches,
    assumptions: [],
    risks: [],
    openQuestions: [],
    summary,
    analyzedAt: new Date().toISOString()
  };

  onProgress?.({ stage: 'validating', percent: 95, message: 'Validating local analysis...' });
  const analysis = validateAndNormalize(merged, products);

  const stdCount = analysis.matches.filter(m => m.matchType === 'standard').length;
  const custCount = analysis.matches.filter(m => m.matchType === 'custom').length;
  console.log(`[ScopingNotesParser:Ollama] Final: ${analysis.matches.length} matches (${stdCount} standard, ${custCount} custom)`);

  onProgress?.({ stage: 'complete', percent: 100, message: `Analysis complete — ${analysis.matches.length} matches!` });
  return analysis;
}

// ─── Utilities ───────────────────────────────────────────────────

function sanitize(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

// ─── Dry-Run Test Mode ─────────────────────────────────────────
// Exercises the full UI pipeline with realistic pre-built data. Zero API cost.
// All matches traceable to products.json capabilities.

export async function analyzeScopingNotesDryRun(
  notesText: string,
  products: Product[],
  onProgress?: (progress: ScopingNotesProgress) => void
): Promise<ScopingNotesAnalysis> {
  const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

  onProgress?.({ stage: 'reading', percent: 10, message: '[DRY RUN] Reading notes...' });
  await delay(400);
  onProgress?.({ stage: 'analyzing', percent: 40, message: '[DRY RUN] Keyword matching...' });
  await delay(500);

  // ─── Keyword-based matching catalog ───────────────────────
  // Each entry maps keywords to a plausible match result.
  // Only entries whose keywords appear in the input are returned.
  const catalog: Array<{ keywords: string[]; match: ScopingNotesMatch }> = [
    { keywords: ['document', 'ingest', 'ingestion', 'upload', 'pdf', 'parsing', 'ocr'],
      match: { id:'match-001', sourceText: notesText, matchType:'custom', confidence:0.85, customTitle:'Document Ingestion', customDescription:'Automated document parsing and ingestion pipeline', estimatedComplexity:'high', estimatedHours:80, reasoning:'Document ingestion is not a standard Allvue product feature — requires custom build or third-party integration', tags:['integration'], userOverride:null }},
    { keywords: ['dealcloud', 'deal cloud'],
      match: { id:'match-002', sourceText:'DealCloud integration', matchType:'custom', confidence:0.95, customTitle:'DealCloud Integration', customDescription:'Bidirectional DealCloud pipeline integration', estimatedComplexity:'high', estimatedHours:120, reasoning:'DealCloud is not a standard Allvue integration', tags:['integration'], userOverride:null }},
    { keywords: ['fund allocation', 'allocat'],
      match: { id:'match-003', sourceText:'Fund allocation', matchType:'standard', confidence:0.9, productId:'PD', productName:'Private Debt Front Office', componentName:'Fund Allocation', reasoning:'PD: Deal Origination > Fund Allocation [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['loan ticket', 'ticket generation'],
      match: { id:'match-004', sourceText:'Loan ticket generation', matchType:'standard', confidence:0.85, productId:'PD', productName:'Private Debt Front Office', componentName:'Loan Ticket Generation', reasoning:'PD: Deal Origination > Loan Ticket Generation [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['blotter', 'dashboard', 'trade blotter'],
      match: { id:'match-005', sourceText:'Live blotter', matchType:'standard', confidence:0.9, productId:'PD', productName:'Private Debt Front Office', componentName:'Live Blotter', reasoning:'PD: Trade Execution > Live Blotter [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['compliance', 'pre-trade', 'pretrade'],
      match: { id:'match-006', sourceText:'Pre-trade compliance', matchType:'standard', confidence:0.85, productId:'FUND-COMP', productName:'Fund Compliance', componentName:'Pre-Trade Compliance', reasoning:'FUND-COMP: Trade Execution > Pre-Trade Compliance [PROD]', tags:['compliance'], userOverride:null }},
    { keywords: ['reconcil', 'recon', 'fund admin'],
      match: { id:'match-007', sourceText:'Reconciliation', matchType:'standard', confidence:0.9, productId:'IA', productName:'Investment Accounting', componentName:'Reconciliation', reasoning:'IA: Data Management > Reconciliation [PROD]', tags:['integration'], userOverride:null }},
    { keywords: ['report', 'reporting', 'custom report'],
      match: { id:'match-008', sourceText:'Custom reporting', matchType:'standard', confidence:0.85, productId:'PD', productName:'Private Debt Front Office', componentName:'Custom Reporting', reasoning:'PD: Reporting > Custom Reporting [PROD]', tags:['reporting'], userOverride:null }},
    { keywords: ['excel', 'spreadsheet', 'excel add-in'],
      match: { id:'match-009', sourceText:'Excel reporting', matchType:'standard', confidence:0.9, productId:'PD', productName:'Private Debt Front Office', componentName:'Excel Integration', reasoning:'PD: Reporting > Excel Integration [PROD]', tags:['reporting'], userOverride:null }},
    { keywords: ['investor', 'lp report', 'investor report'],
      match: { id:'match-010', sourceText:'Investor reporting', matchType:'standard', confidence:0.85, productId:'IR', productName:'Investor Relations', componentName:'Investor Reporting', reasoning:'IR: Reporting > Investor Reporting [PROD]', tags:['reporting'], userOverride:null }},
    { keywords: ['investor portal', 'portal'],
      match: { id:'match-011', sourceText:'Investor portal', matchType:'standard', confidence:0.9, productId:'IR', productName:'Investor Relations', componentName:'Investor Portal', reasoning:'IR: Investor Management > Investor Portal [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['clo', 'indenture', 'oc/ic', 'overcollateral'],
      match: { id:'match-012', sourceText:'CLO compliance', matchType:'standard', confidence:0.95, productId:'CLO-COMP', productName:'CLO Compliance', componentName:'Compliance Testing', reasoning:'CLO-COMP: CLO Management > Compliance [PROD]', tags:['compliance'], userOverride:null }},
    { keywords: ['bloomberg', 'market data', 'pricing feed', 's&p'],
      match: { id:'match-013', sourceText:'Market data feeds', matchType:'standard', confidence:0.8, productId:'INT-002', productName:'Bloomberg DLWS', componentName:'Pricing Feeds', reasoning:'INT-002: Pricing Feeds [PROD]', tags:['integration'], userOverride:null }},
    { keywords: ['data quality', 'data validation', 'data governance'],
      match: { id:'match-014', sourceText:'Data quality', matchType:'standard', confidence:0.75, productId:'NEX', productName:'Nexius', componentName:'Data Quality', reasoning:'NEX: Data Management > Data Quality [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['covenant', 'borrower financial', 'ebitda'],
      match: { id:'match-015', sourceText:'Covenant compliance', matchType:'standard', confidence:0.9, productId:'PD', productName:'Private Debt Front Office', componentName:'Covenant Compliance', reasoning:'PD: Borrower Servicing > Covenant Compliance [PROD]', tags:['compliance'], userOverride:null }},
    { keywords: ['rate set', 'rate notice', 'paydown'],
      match: { id:'match-016', sourceText:'Rate set notices', matchType:'standard', confidence:0.9, productId:'PD', productName:'Private Debt Front Office', componentName:'Rate Set Notices', reasoning:'PD: Borrower Servicing > Rate Set Notices [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['borrowing base', 'abl', 'collateral', 'pledg'],
      match: { id:'match-017', sourceText:'Borrowing base / ABL', matchType:'standard', confidence:0.9, productId:'BB', productName:'Borrowing Base', componentName:'Collateral Pledging', reasoning:'BB: Asset-Backed Lending > Collateral Pledging [PROD]', tags:['compliance'], userOverride:null }},
    { keywords: ['fund expense', 'expense management'],
      match: { id:'match-018', sourceText:'Fund expenses', matchType:'standard', confidence:0.85, productId:'FA', productName:'Fund Accounting', componentName:'Fund Expenses', reasoning:'FA: Expense Management > Fund Expenses [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['audit', 'audit trail', 'history'],
      match: { id:'match-019', sourceText:'Audit trail', matchType:'standard', confidence:0.9, productId:'PD', productName:'Private Debt Front Office', componentName:'Audit & History', reasoning:'PD: Portfolio Management > Audit & History [PROD]', tags:['configuration'], userOverride:null }},
    { keywords: ['risk', 'risk rating', 'watchlist'],
      match: { id:'match-020', sourceText:'Risk ratings', matchType:'standard', confidence:0.75, productId:'PD', productName:'Private Debt Front Office', componentName:'Risk Ratings', reasoning:'PD: Portfolio Management > Risk Ratings [PROD]', tags:['reporting'], userOverride:null }},
    { keywords: ['integration', 'api', 'connect', 'feed', 'import', 'export'],
      match: { id:'match-021', sourceText:'Back office integration', matchType:'standard', confidence:0.85, productId:'IA', productName:'Investment Accounting', componentName:'Back Office Integration', reasoning:'IA: Data Management > Back Office Integration [PROD]', tags:['integration'], userOverride:null }},
    { keywords: ['ai', 'artificial intelligence', 'machine learning', 'analytics'],
      match: { id:'match-022', sourceText:'AI analytics', matchType:'custom', confidence:0.85, customTitle:'AI Analytics', customDescription:'Beyond standard NEX Co-Pilot capabilities', estimatedComplexity:'high', estimatedHours:80, reasoning:'Beyond NEX standard scope — requires custom scoping', tags:['ai'], userOverride:null }},
    { keywords: ['workflow', 'task', 'automation', 'automate'],
      match: { id:'match-023', sourceText:'Workflow automation', matchType:'custom', confidence:0.8, customTitle:'Workflow Automation', customDescription:'Custom workflow and task automation', estimatedComplexity:'medium', estimatedHours:40, reasoning:'Standard workflows exist but custom automation is project-specific', tags:['configuration'], userOverride:null }},
    { keywords: ['migration', 'data migration', 'convert', 'conversion'],
      match: { id:'match-024', sourceText:'Data migration', matchType:'custom', confidence:0.9, customTitle:'Data Migration', customDescription:'Historical data migration from legacy systems', estimatedComplexity:'high', estimatedHours:100, reasoning:'Data migration is always custom — depends on source system', tags:['migration'], userOverride:null }},
    { keywords: ['training', 'onboard', 'user training'],
      match: { id:'match-025', sourceText:'User training', matchType:'custom', confidence:0.8, customTitle:'User Training', customDescription:'End-user training and onboarding program', estimatedComplexity:'medium', estimatedHours:40, reasoning:'Training scope depends on user count and product set', tags:['training'], userOverride:null }},
  ];

  // ─── Match keywords against user input ───────────────────
  const lower = notesText.toLowerCase();
  const matched: ScopingNotesMatch[] = [];
  let matchIdx = 0;

  for (const entry of catalog) {
    const hit = entry.keywords.some(kw => lower.includes(kw));
    if (hit) {
      matchIdx++;
      matched.push({ ...entry.match, id: `match-${String(matchIdx).padStart(3, '0')}` });
    }
  }

  // If nothing matched at all, provide a single "unrecognized" custom match
  if (matched.length === 0) {
    matched.push({
      id: 'match-001',
      sourceText: notesText,
      matchType: 'custom',
      confidence: 0.6,
      customTitle: 'Unrecognized Requirement',
      customDescription: `"${notesText.substring(0, 100)}" — could not match to a known product or capability`,
      estimatedComplexity: 'medium',
      estimatedHours: 40,
      reasoning: 'No keyword match found in dry-run catalog. Configure Claude API or Ollama for accurate AI-powered analysis.',
      tags: ['needs-review'],
      userOverride: null
    });
  }

  onProgress?.({ stage: 'matching', percent: 70, message: `[DRY RUN] Found ${matched.length} keyword matches...` });
  await delay(400);

  onProgress?.({ stage: 'validating', percent: 90, message: '[DRY RUN] Validating...' });
  await delay(200);

  const std = matched.filter(x => x.matchType === 'standard').length;
  const cust = matched.filter(x => x.matchType === 'custom').length;
  const amb = matched.filter(x => x.matchType === 'ambiguous').length;

  // Infer products from matched results
  const inferredProducts = [...new Set(
    matched.filter(m => m.productId).map(m => m.productId!)
  )];

  const analysis: ScopingNotesAnalysis = {
    clientInsights: {
      inferredIndustry: 'other',
      inferredProducts,
      painPoints: [],
      currentSystems: [],
      keyStakeholders: [],
      timeline: { kickoff: '', goLive: '' }
    },
    matches: matched,
    assumptions: ['[DRY RUN] Keyword-based matching only — results are approximate'],
    risks: ['No AI available — configure Claude API key or start Ollama for accurate analysis'],
    openQuestions: ['Configure an AI provider (Claude API or Ollama) for full SOE-level matching'],
    summary: `[DRY RUN] ${std} standard, ${cust} custom, ${amb} ambiguous across ${matched.length} keyword matches. Configure Claude API or Ollama for accurate analysis.`,
    analyzedAt: new Date().toISOString()
  };

  onProgress?.({ stage: 'complete', percent: 100, message: `[DRY RUN] ${matched.length} keyword matches (limited accuracy — use AI for full analysis)` });
  return validateAndNormalize(analysis, products);
}

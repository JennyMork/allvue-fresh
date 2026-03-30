/**
 * PRM Service — Prospect Requirements Matcher Pipeline
 *
 * Two-step AI pipeline:
 *   Step 1: Unstructured Input → Structured Requirements
 *   Step 2: Structured Requirements → Product Match + Custom Register
 *
 * Uses Claude API for extraction and matching, with static reference data
 * for product catalog lookups.
 */

import type {
  PRMStructuredRequirements,
  PRMProductMatchMatrix,
  PRMRecommendedBundle,
  PRMCustomRegister,
  PRMCoverageSummary,
  PRMCoverageRow,
  PRMProgress,
  PRMSourceType,
  PRMRequirement,
  PRMProductMatch,
  PRMMatchMetadata,
  PRMAvailability,
  PRMRequirementPhase,
  PRMComplexity,
  PRMChangeOrderRisk,
} from '@/types/prospectMatcher';

import {
  PRM_LEVEL1_LEVEL2_TAXONOMY,
  PRM_CAPABILITY_GAPS,
  PRM_BUNDLE_PATTERNS,
  detectPrimarySegment,
} from '@/data/prmReferenceData';

import {
  getCachedProductCatalog,
  getCachedIntegrationRegistry,
} from '@/utils/productLibraryService';

import { getEndpoint, streamClaudeResponse } from '@/utils/agentService';

// ─── Constants ────────────────────────────────────

const MAX_TOKENS_STEP1 = 32000;
const MAX_TOKENS_STEP2 = 32000;

// ─── Step 1: Tool Definition ─────────────────────

const PRM_EXTRACTION_TOOL = {
  name: 'prm_extract_requirements',
  strict: true,
  description: 'Extract structured requirements from unstructured prospect input. Call this tool with the complete requirements document.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['document_metadata', 'prospect_context', 'requirements', 'summary'],
    properties: {
      document_metadata: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['generated_date', 'source_type', 'source_description', 'generating_agent', 'review_status'],
        properties: {
          generated_date: { type: 'string' as const, description: 'Today\'s date in ISO format' },
          source_type: { type: 'string' as const, description: 'Type of source document' },
          source_description: { type: 'string' as const, description: 'Brief description of the source' },
          generating_agent: { type: 'string' as const, description: 'Agent identifier' },
          review_status: { type: 'string' as const, enum: ['DRAFT', 'REVIEWED', 'FINAL'] }
        }
      },
      prospect_context: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['name', 'firm_type', 'investment_strategies', 'aum_range', 'employee_count', 'headquarters', 'fund_count', 'clo_count', 'fund_administrators', 'custodians', 'current_tech_stack', 'integration_partners', 'key_pain_points', 'source_document', 'source_date'],
        properties: {
          name: { type: 'string' as const },
          firm_type: { type: 'string' as const },
          investment_strategies: { type: 'array' as const, items: { type: 'string' as const } },
          aum_range: { type: 'string' as const },
          employee_count: { type: ['number', 'null'] as const },
          headquarters: { type: 'string' as const },
          fund_count: { type: ['number', 'null'] as const },
          clo_count: { type: ['number', 'null'] as const },
          fund_administrators: { type: 'array' as const, items: { type: 'string' as const } },
          custodians: { type: 'array' as const, items: { type: 'string' as const } },
          current_tech_stack: { type: 'array' as const, items: { type: 'string' as const } },
          integration_partners: { type: 'array' as const, items: { type: 'string' as const } },
          key_pain_points: { type: 'array' as const, items: { type: 'string' as const } },
          source_document: { type: 'string' as const },
          source_date: { type: 'string' as const }
        }
      },
      requirements: {
        type: 'array' as const,
        items: {
          type: 'object' as const,
          additionalProperties: false,
          required: ['requirement_id', 'level_1', 'level_2', 'level_3', 'priority', 'confidence', 'fit_criterion', 'requirement_phase', 'nfr_category', 'source_ref', 'notes'],
          properties: {
            requirement_id: { type: 'string' as const, description: 'Unique ID like REQ-001' },
            level_1: { type: 'string' as const, description: 'Level 1 taxonomy category' },
            level_2: { type: 'string' as const, description: 'Level 2 taxonomy category' },
            level_3: { type: 'string' as const, description: 'Requirement description preserving prospect language' },
            priority: { type: 'string' as const, enum: ['HIGH', 'MEDIUM', 'LOW'] },
            confidence: { type: 'string' as const, enum: ['HIGH', 'MEDIUM', 'LOW'] },
            fit_criterion: { type: 'string' as const, description: 'Measurable acceptance condition' },
            requirement_phase: { type: 'string' as const, enum: ['PERMANENT', 'TRANSITION', 'DECOMMISSION'] },
            nfr_category: { type: ['string', 'null'] as const, description: 'NFR category or null if functional' },
            source_ref: { type: 'string' as const, description: 'Reference to source text' },
            notes: { type: 'string' as const }
          }
        }
      },
      summary: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['total_requirements', 'by_level_1', 'by_priority', 'by_confidence', 'by_requirement_phase', 'by_nfr_category'],
        properties: {
          total_requirements: { type: 'number' as const },
          by_level_1: { type: 'array' as const, description: 'Count by level_1 category', items: { type: 'object' as const, additionalProperties: false, required: ['category', 'count'], properties: { category: { type: 'string' as const }, count: { type: 'number' as const } } } },
          by_priority: { type: 'object' as const, additionalProperties: false, required: ['HIGH', 'MEDIUM', 'LOW'], description: 'Count by priority', properties: { HIGH: { type: 'number' as const }, MEDIUM: { type: 'number' as const }, LOW: { type: 'number' as const } } },
          by_confidence: { type: 'object' as const, additionalProperties: false, required: ['HIGH', 'MEDIUM', 'LOW'], description: 'Count by confidence', properties: { HIGH: { type: 'number' as const }, MEDIUM: { type: 'number' as const }, LOW: { type: 'number' as const } } },
          by_requirement_phase: { type: 'object' as const, additionalProperties: false, required: ['PERMANENT', 'TRANSITION', 'DECOMMISSION'], description: 'Count by phase', properties: { PERMANENT: { type: 'number' as const }, TRANSITION: { type: 'number' as const }, DECOMMISSION: { type: 'number' as const } } },
          by_nfr_category: { type: 'array' as const, description: 'Count by NFR category', items: { type: 'object' as const, additionalProperties: false, required: ['category', 'count'], properties: { category: { type: 'string' as const }, count: { type: 'number' as const } } } }
        }
      }
    }
  }
};

// ─── Step 1: System Prompt ───────────────────────

const STEP1_SYSTEM_PROMPT = `You are a Requirements Extraction Agent for Allvue Systems, a financial technology company.

Your job is to convert unstructured prospect input into a standardized requirements document.

## Rules
1. ONE REQUIREMENT PER ROW. Split compound needs.
2. PRESERVE THE PROSPECT'S LANGUAGE in Level 3. Paraphrase only for clarity.
3. MERGE DUPLICATES — one row with multiple source references.
4. FLAG AMBIGUITY — vague requirements get confidence: LOW.
5. EVERY REQUIREMENT MUST HAVE A SOURCE REFERENCE.
6. EXTRACT INTEGRATION PARTNERS — generate requirements in "Data Management & Integrations".
7. DETECT MANAGED SERVICES NEEDS — generate requirements under "Managed Services".
8. GENERATE FIT CRITERIA — For each requirement, write a 1–2 sentence measurable acceptance condition answering "How will we know this is satisfied?" Make it quantifiable where possible (e.g., "System loads reports within 2 seconds", "All 47 required fields populated"). Keep it non-technical when representing client need.
9. CLASSIFY REQUIREMENT PHASE — Determine whether each requirement is: PERMANENT (ongoing capability needed post-go-live, e.g., "Generate monthly reports"), TRANSITION (migration-phase only, e.g., "Migrate legacy data", "Run parallel for 30 days"), or DECOMMISSION (retiring existing systems). Default to PERMANENT unless context clearly indicates temporary or wind-down.
10. TAG NON-FUNCTIONAL REQUIREMENTS — When a requirement expresses quality attributes (not just functional capability), tag nfr_category with one of: PERFORMANCE (response time, throughput, scalability), SECURITY (authentication, encryption, access control, data protection), RELIABILITY (uptime, fault tolerance, recovery), USABILITY (UI/UX, ease of use, training), COMPATIBILITY (system integration, API compatibility), MAINTAINABILITY (documentation, support, operational overhead). Set null if the requirement is purely functional.

## Controlled Vocabulary for Level 1
Use ONLY these values: ${Object.keys(PRM_LEVEL1_LEVEL2_TAXONOMY).join(', ')}

## Level 2 values per Level 1
${Object.entries(PRM_LEVEL1_LEVEL2_TAXONOMY).map(([l1, l2s]) => `${l1}: ${l2s.join(', ')}`).join('\n')}

Use the prm_extract_requirements tool to return all extracted data.`;

export async function extractRequirements(
  inputText: string,
  sourceType: PRMSourceType,
  apiKey: string,
  onProgress?: (p: PRMProgress) => void
): Promise<PRMStructuredRequirements> {
  onProgress?.({ stage: 'extracting', percent: 5, message: 'Reading your document and identifying requirement patterns...' });

  const today = new Date().toISOString().split('T')[0];

  const endpoint = getEndpoint(apiKey);
  if (!endpoint.headers['x-api-key'] && !endpoint.headers['Authorization']) {
    throw new Error('API key required — set Mork proxy key or Claude key in Settings');
  }

  onProgress?.({ stage: 'extracting', percent: 12, message: 'Preparing extraction prompt with Allvue taxonomy and Volere schema...' });

  const isProxy = endpoint.format === 'openai';
  const toolName = PRM_EXTRACTION_TOOL.name;
  const userMessage = `Today's date is ${today}. The source type is "${sourceType}".\n\nExtract structured requirements from the following input:\n\n---\n${inputText}\n---`;

  let requestBody: Record<string, unknown>;
  if (isProxy) {
    requestBody = {
      model: endpoint.model,
      max_tokens: MAX_TOKENS_STEP1,
      messages: [
        { role: 'system', content: STEP1_SYSTEM_PROMPT },
        { role: 'user', content: userMessage }
      ],
      tools: [{
        type: 'function',
        function: {
          name: toolName,
          strict: true,
          description: PRM_EXTRACTION_TOOL.description,
          parameters: PRM_EXTRACTION_TOOL.input_schema
        }
      }],
      tool_choice: { type: 'function', function: { name: toolName } }
    };
  } else {
    requestBody = {
      model: endpoint.model,
      max_tokens: MAX_TOKENS_STEP1,
      system: [{ type: 'text', text: STEP1_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      tools: [PRM_EXTRACTION_TOOL],
      tool_choice: { type: 'tool', name: toolName },
      messages: [{ role: 'user', content: userMessage }],
    };
  }

  onProgress?.({ stage: 'extracting', percent: 20, message: `Sending ${(inputText.length / 1000).toFixed(0)}K characters to AI agent for analysis...` });

  let parsed: PRMStructuredRequirements;
  let stopReason: string;

  try {
    const streamResult = await streamClaudeResponse<PRMStructuredRequirements>(
      endpoint,
      requestBody,
      (streamProgress) => {
        if (streamProgress.hasContent) {
          const estimatedTotalBytes = 12000;
          const streamPercent = Math.min(58, 20 + Math.round((streamProgress.accumulatedBytes / estimatedTotalBytes) * 38));
          onProgress?.({ stage: 'extracting', percent: streamPercent, message: `Receiving requirements... (${Math.round(streamProgress.accumulatedBytes / 1024)}KB)` });
        }
      }
    );
    parsed = streamResult.result;
    stopReason = streamResult.stopReason;
  } catch (apiErr) {
    const errMsg = apiErr instanceof Error ? apiErr.message : String(apiErr);
    // Billing/credit errors: auto-fallback to dry-run at the service level
    if (errMsg.includes('credit balance') || errMsg.includes('billing') || errMsg.includes('402') || (errMsg.includes('(400)') && errMsg.includes('credit'))) {
      console.warn('[PRM:Step1] Billing error detected in service layer, falling back to dry-run:', errMsg.substring(0, 100));
      onProgress?.({ stage: 'extracting', percent: 30, message: '[DRY RUN] API credits depleted — using test data...' });
      return extractRequirementsDryRun(inputText, sourceType, onProgress);
    }
    throw apiErr;
  }

  if (stopReason === 'max_tokens' || stopReason === 'length') {
    console.warn('[PRM:Step1] Response may have been truncated (stop_reason:', stopReason, ')');
  }

  onProgress?.({ stage: 'extracting', percent: 60, message: 'AI agent response received — parsing structured tool output...' });

  onProgress?.({ stage: 'extracting', percent: 78, message: `Extracted ${parsed.requirements?.length || 0} raw requirements — normalizing fields...` });

  // Normalize new fields with backward-compatible defaults
  if (parsed.requirements) {
    parsed.requirements = parsed.requirements.map(req => ({
      ...req,
      fit_criterion: req.fit_criterion || 'TBD',
      requirement_phase: req.requirement_phase || 'PERMANENT',
      nfr_category: req.nfr_category || null,
    }));
  }

  onProgress?.({ stage: 'extracting', percent: 90, message: 'Validating requirement classification and building summary statistics...' });

  // Validate and fix summary
  parsed.summary = buildSummary(parsed.requirements || []);

  const nfrCount = parsed.requirements?.filter(r => r.nfr_category).length || 0;
  const transCount = parsed.requirements?.filter(r => r.requirement_phase === 'TRANSITION').length || 0;
  onProgress?.({ stage: 'complete', percent: 100, message: `Done — ${parsed.requirements?.length || 0} requirements (${nfrCount} NFRs, ${transCount} transitional) ready for review` });
  return parsed;
}

function buildSummary(requirements: PRMRequirement[]): PRMStructuredRequirements['summary'] {
  const by_level_1: Record<string, number> = {};
  const by_priority: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  const by_confidence: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  const by_requirement_phase: Record<PRMRequirementPhase, number> = { PERMANENT: 0, TRANSITION: 0, DECOMMISSION: 0 };
  const by_nfr_category: Record<string, number> = {};

  for (const req of requirements) {
    by_level_1[req.level_1] = (by_level_1[req.level_1] || 0) + 1;
    if (req.priority in by_priority) by_priority[req.priority]++;
    if (req.confidence in by_confidence) by_confidence[req.confidence]++;
    const phase = req.requirement_phase || 'PERMANENT';
    if (phase in by_requirement_phase) by_requirement_phase[phase]++;
    if (req.nfr_category) {
      by_nfr_category[req.nfr_category] = (by_nfr_category[req.nfr_category] || 0) + 1;
    }
  }

  return {
    total_requirements: requirements.length,
    by_level_1,
    by_priority: by_priority as Record<'HIGH' | 'MEDIUM' | 'LOW', number>,
    by_confidence: by_confidence as Record<'HIGH' | 'MEDIUM' | 'LOW', number>,
    by_requirement_phase,
    by_nfr_category,
  };
}

// ─── Step 2: Tool Definition ─────────────────────

const PRM_MATCHING_TOOL = {
  name: 'prm_match_requirements',
  strict: true,
  description: 'Match structured requirements against Allvue product catalog and return match matrix, recommended bundle, and custom register.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['matches', 'recommended_bundle', 'custom_register'],
    properties: {
      matches: {
        type: 'array' as const,
        description: 'Product match for each requirement',
        items: {
          type: 'object' as const,
          additionalProperties: false,
          required: ['requirement_id', 'matched_product', 'matched_sub_product', 'availability', 'availability_notes', 'scope_type', 'scope_reference', 'estimated_complexity', 'change_order_risk', 'dependencies', 'fit_criterion', 'requirement_phase', 'nfr_category', 'source_ref'],
          properties: {
            requirement_id: { type: 'string' as const },
            matched_product: { type: 'string' as const },
            matched_sub_product: { type: ['string', 'null'] as const },
            availability: { type: 'string' as const, enum: ['PROD', 'PARTIAL', 'CONFIG', 'CUSTOM', 'ROADMAP', 'NOT_AVAIL', 'OTHER'] },
            availability_notes: { type: 'string' as const },
            scope_type: { type: 'string' as const, enum: ['STANDARD', 'CUSTOM', 'INTEGRATION'] },
            scope_reference: { type: ['string', 'null'] as const },
            estimated_complexity: { type: 'string' as const, enum: ['LOW', 'MEDIUM', 'HIGH'] },
            change_order_risk: { type: 'string' as const, enum: ['NONE', 'LOW', 'MEDIUM', 'HIGH'] },
            dependencies: { type: 'array' as const, items: { type: 'string' as const } },
            fit_criterion: { type: 'string' as const },
            requirement_phase: { type: 'string' as const, enum: ['PERMANENT', 'TRANSITION', 'DECOMMISSION'] },
            nfr_category: { type: ['string', 'null'] as const },
            source_ref: { type: 'string' as const }
          }
        }
      },
      recommended_bundle: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['primary_segment', 'core_products', 'integration_products', 'add_on_products', 'total_estimated_days', 'total_estimated_cost', 'custom_work_items', 'managed_services_items'],
        description: 'Recommended product bundle',
        properties: {
          primary_segment: { type: 'string' as const },
          core_products: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: false, required: ['product', 'sub_product', 'scoping_days', 'scoping_cost', 'requirements_addressed', 'justification'], properties: { product: { type: 'string' as const }, sub_product: { type: 'string' as const }, scoping_days: { type: 'string' as const }, scoping_cost: { type: 'string' as const }, requirements_addressed: { type: 'number' as const }, justification: { type: 'string' as const } } } },
          integration_products: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: false, required: ['product', 'int_code', 'scoping_days', 'requirements_addressed', 'justification'], properties: { product: { type: 'string' as const }, int_code: { type: 'string' as const }, scoping_days: { type: 'string' as const }, requirements_addressed: { type: 'number' as const }, justification: { type: 'string' as const } } } },
          add_on_products: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: false, required: ['product', 'justification'], properties: { product: { type: 'string' as const }, justification: { type: 'string' as const } } } },
          total_estimated_days: { type: 'string' as const },
          total_estimated_cost: { type: 'string' as const },
          custom_work_items: { type: 'number' as const },
          managed_services_items: { type: 'number' as const }
        }
      },
      custom_register: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['custom_requirements', 'managed_services_requirements', 'summary'],
        description: 'Custom and managed services requirements',
        properties: {
          custom_requirements: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: false, required: ['requirement_id', 'level_3', 'recommended_approach', 'estimated_complexity', 'estimated_effort', 'dependencies', 'fit_criterion', 'requirement_phase', 'nfr_category', 'notes', 'source_ref'], properties: { requirement_id: { type: 'string' as const }, level_3: { type: 'string' as const }, recommended_approach: { type: 'string' as const }, estimated_complexity: { type: 'string' as const }, estimated_effort: { type: 'string' as const }, dependencies: { type: 'array' as const, items: { type: 'string' as const } }, fit_criterion: { type: 'string' as const }, requirement_phase: { type: 'string' as const }, nfr_category: { type: ['string', 'null'] as const }, notes: { type: 'string' as const }, source_ref: { type: 'string' as const } } } },
          managed_services_requirements: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: false, required: ['requirement_id', 'level_3', 'recommended_approach', 'fit_criterion', 'requirement_phase', 'nfr_category', 'notes', 'source_ref'], properties: { requirement_id: { type: 'string' as const }, level_3: { type: 'string' as const }, recommended_approach: { type: 'string' as const }, fit_criterion: { type: 'string' as const }, requirement_phase: { type: 'string' as const }, nfr_category: { type: ['string', 'null'] as const }, notes: { type: 'string' as const }, source_ref: { type: 'string' as const } } } },
          summary: { type: 'object' as const, additionalProperties: false, required: ['total_custom_items', 'total_managed_services_items', 'estimated_custom_effort_days', 'key_themes'], properties: { total_custom_items: { type: 'number' as const }, total_managed_services_items: { type: 'number' as const }, estimated_custom_effort_days: { type: 'string' as const }, key_themes: { type: 'array' as const, items: { type: 'string' as const } } } }
        }
      }
    }
  }
};

// ─── Step 2: Product Matching ─────────────────────

const STEP2_SYSTEM_PROMPT_TEMPLATE = `You are a Product Matching Agent for Allvue Systems. Match structured requirements against Allvue's product catalog.

## Availability Codes
PROD=in production, PARTIAL=partial coverage, CONFIG=needs configuration, CUSTOM=custom dev, ROADMAP=planned, NOT_AVAIL=not available, OTHER=managed services/third-party

## Product Catalog
{PRODUCT_CATALOG_SECTION}

## Integrations
{INTEGRATIONS_SECTION}

## Gaps (→ CUSTOM or NOT_AVAIL)
${PRM_CAPABILITY_GAPS.map(g => `${g.area}: ${g.reason} → ${g.recommendation} (${g.defaultAvailability})`).join('\n')}

## Rules
1. Never fabricate hours — use Scoping Catalog only.
2. If doubt → PARTIAL (not PROD).
3. Carry forward source_ref, requirement_phase, nfr_category from input.
4. Keep availability_notes SHORT (≤15 words). Keep fit_criterion to 1 sentence.
5. For CUSTOM/ROADMAP items, re-evaluate if phase should change.

## Output
Use the prm_match_requirements tool to return all match data. Keep availability_notes SHORT (≤15 words). In "matches", only requirement_id is needed (caller will merge level_1/level_2/level_3). In custom_register, include level_3 only.`;

export async function matchRequirements(
  structuredReqs: PRMStructuredRequirements,
  apiKey: string,
  onProgress?: (p: PRMProgress) => void
): Promise<{
  matchMatrix: PRMProductMatchMatrix;
  bundle: PRMRecommendedBundle;
  customRegister: PRMCustomRegister;
}> {
  onProgress?.({ stage: 'matching', percent: 5, message: `Loading ${structuredReqs.requirements.length} requirements for product matching...` });

  const endpoint = getEndpoint(apiKey);
  if (!endpoint.headers['x-api-key'] && !endpoint.headers['Authorization']) {
    throw new Error('API key required — set Mork proxy key or Claude key in Settings');
  }

  onProgress?.({ stage: 'matching', percent: 12, message: 'Preparing match prompt with product catalog and integration registry...' });

  // Load dynamic product catalog and integration registry
  const productCatalog = await getCachedProductCatalog();
  const integrationRegistry = await getCachedIntegrationRegistry();

  // Build system prompt with dynamic data
  const step2SystemPrompt = STEP2_SYSTEM_PROMPT_TEMPLATE
    .replace('{PRODUCT_CATALOG_SECTION}', productCatalog.map(p => `${p.productId}: ${p.productName} (${p.scopingDays}, ${p.scopingCost})`).join('\n'))
    .replace('{INTEGRATIONS_SECTION}', integrationRegistry.map(i => `${i.intCode}: ${i.productName} (${i.scopingDays})`).join('\n'));

  const isProxy = endpoint.format === 'openai';
  const toolName = PRM_MATCHING_TOOL.name;

  // Send compact requirements — only fields the model needs for matching
  const compactReqs = structuredReqs.requirements.map(r => ({
    id: r.requirement_id,
    l1: r.level_1,
    l2: r.level_2,
    l3: r.level_3,
    pri: r.priority,
    phase: r.requirement_phase || 'PERMANENT',
    nfr: r.nfr_category || null,
    fit: r.fit_criterion || 'TBD',
    src: r.source_ref,
  }));
  const userMessage = `Match ${structuredReqs.requirements.length} requirements for "${structuredReqs.prospect_context.name}" (${structuredReqs.prospect_context.firm_type}, ${structuredReqs.prospect_context.investment_strategies.join(',')}). Fields: id=requirement_id, l1=level_1, l2=level_2, l3=level_3, pri=priority, phase=requirement_phase, nfr=nfr_category, fit=fit_criterion, src=source_ref.\n${JSON.stringify(compactReqs)}`;

  let requestBody: Record<string, unknown>;
  if (isProxy) {
    requestBody = {
      model: endpoint.model,
      max_tokens: MAX_TOKENS_STEP2,
      messages: [
        { role: 'system', content: step2SystemPrompt },
        { role: 'user', content: userMessage }
      ],
      tools: [{
        type: 'function',
        function: {
          name: toolName,
          strict: true,
          description: PRM_MATCHING_TOOL.description,
          parameters: PRM_MATCHING_TOOL.input_schema
        }
      }],
      tool_choice: { type: 'function', function: { name: toolName } }
    };
  } else {
    requestBody = {
      model: endpoint.model,
      max_tokens: MAX_TOKENS_STEP2,
      system: [{ type: 'text', text: step2SystemPrompt, cache_control: { type: 'ephemeral' } }],
      tools: [PRM_MATCHING_TOOL],
      tool_choice: { type: 'tool', name: toolName },
      messages: [{ role: 'user', content: userMessage }],
    };
  }

  onProgress?.({ stage: 'matching', percent: 22, message: `Sending ${structuredReqs.requirements.length} requirements to AI agent for product scoring...` });

  let parsed: { matches: PRMProductMatch[]; recommended_bundle: PRMRecommendedBundle; custom_register: PRMCustomRegister };
  let stopReason: string;

  try {
    const streamResult = await streamClaudeResponse<{ matches: PRMProductMatch[]; recommended_bundle: PRMRecommendedBundle; custom_register: PRMCustomRegister }>(
      endpoint,
      requestBody,
      (streamProgress) => {
        if (streamProgress.hasContent) {
          const estimatedTotalBytes = 15000;
          const streamPercent = Math.min(58, 22 + Math.round((streamProgress.accumulatedBytes / estimatedTotalBytes) * 36));
          onProgress?.({ stage: 'matching', percent: streamPercent, message: `Receiving matches... (${Math.round(streamProgress.accumulatedBytes / 1024)}KB)` });
        }
      }
    );
    parsed = streamResult.result;
    stopReason = streamResult.stopReason;
  } catch (apiErr) {
    const errMsg = apiErr instanceof Error ? apiErr.message : String(apiErr);
    // Billing/credit errors: auto-fallback to dry-run at the service level
    if (errMsg.includes('credit balance') || errMsg.includes('billing') || errMsg.includes('402') || (errMsg.includes('(400)') && errMsg.includes('credit'))) {
      console.warn('[PRM:Step2] Billing error detected in service layer, falling back to dry-run:', errMsg.substring(0, 100));
      onProgress?.({ stage: 'matching', percent: 30, message: '[DRY RUN] API credits depleted — using test data...' });
      return matchRequirementsDryRun(structuredReqs, onProgress);
    }
    throw apiErr; // Re-throw non-billing errors
  }

  if (stopReason === 'max_tokens' || stopReason === 'length') {
    console.warn('[PRM:Step2] Response may have been truncated (stop_reason:', stopReason, ')');
  }

  onProgress?.({ stage: 'matching', percent: 60, message: 'AI agent response received — parsing match matrix...' });
  onProgress?.({ stage: 'matching', percent: 68, message: 'Validating match structure and resolving product references...' });

  onProgress?.({ stage: 'matching', percent: 75, message: `Merging ${(parsed.matches || []).length} matches back with original requirement data...` });

  // Build lookup from original requirements for merging back level_1/level_2/level_3
  const reqLookup = new Map(structuredReqs.requirements.map(r => [r.requirement_id, r]));

  // Normalize and merge back fields the compact output omitted
  const matches = (parsed.matches || []).map(m => {
    const orig = reqLookup.get(m.requirement_id);
    return {
      ...m,
      level_1: m.level_1 || orig?.level_1 || '',
      level_2: m.level_2 || orig?.level_2 || '',
      level_3: m.level_3 || orig?.level_3 || '',
      fit_criterion: m.fit_criterion || orig?.fit_criterion || 'TBD',
      requirement_phase: m.requirement_phase || orig?.requirement_phase || 'PERMANENT' as PRMRequirementPhase,
      nfr_category: m.nfr_category || orig?.nfr_category || null,
      source_ref: m.source_ref || orig?.source_ref || '',
    };
  });

  if (parsed.custom_register?.custom_requirements) {
    parsed.custom_register.custom_requirements = parsed.custom_register.custom_requirements.map(c => {
      const orig = reqLookup.get(c.requirement_id);
      return {
        ...c,
        level_1: c.level_1 || orig?.level_1 || '',
        level_2: c.level_2 || orig?.level_2 || '',
        level_3: c.level_3 || orig?.level_3 || '',
        fit_criterion: c.fit_criterion || 'TBD',
        requirement_phase: c.requirement_phase || orig?.requirement_phase || 'PERMANENT' as PRMRequirementPhase,
        nfr_category: c.nfr_category || orig?.nfr_category || null,
        source_ref: c.source_ref || orig?.source_ref || '',
      };
    });
  }

  if (parsed.custom_register?.managed_services_requirements) {
    parsed.custom_register.managed_services_requirements = parsed.custom_register.managed_services_requirements.map(ms => {
      const orig = reqLookup.get(ms.requirement_id);
      return {
        ...ms,
        level_1: ms.level_1 || orig?.level_1 || '',
        level_2: ms.level_2 || orig?.level_2 || '',
        level_3: ms.level_3 || orig?.level_3 || '',
        fit_criterion: ms.fit_criterion || 'TBD',
        requirement_phase: ms.requirement_phase || orig?.requirement_phase || 'PERMANENT' as PRMRequirementPhase,
        nfr_category: ms.nfr_category || orig?.nfr_category || null,
        source_ref: ms.source_ref || orig?.source_ref || '',
      };
    });
  }

  onProgress?.({ stage: 'matching', percent: 88, message: 'Building recommended bundle and calculating coverage statistics...' });

  // Build match metadata
  const metadata = buildMatchMetadata(structuredReqs.prospect_context.name, matches);

  const prodCount = matches.filter(m => m.availability === 'PROD').length;
  const customCount = parsed.custom_register?.custom_requirements?.length || 0;
  onProgress?.({ stage: 'complete', percent: 100, message: `Done — ${prodCount} product matches, ${customCount} custom items — implementation blueprint ready` });

  return {
    matchMatrix: { match_metadata: metadata, matches },
    bundle: parsed.recommended_bundle,
    customRegister: parsed.custom_register,
  };
}

function buildMatchMetadata(prospectName: string, matches: PRMProductMatch[]): PRMMatchMetadata {
  const counts: Record<PRMAvailability, number> = {
    PROD: 0, PARTIAL: 0, CONFIG: 0, CUSTOM: 0, ROADMAP: 0, NOT_AVAIL: 0, OTHER: 0,
  };
  for (const m of matches) {
    if (m.availability in counts) counts[m.availability]++;
  }
  return {
    generated_date: new Date().toISOString().split('T')[0],
    prospect_name: prospectName,
    total_requirements: matches.length,
    matched_standard: counts.PROD,
    matched_partial: counts.PARTIAL,
    needs_customization: counts.CONFIG,
    custom_only: counts.CUSTOM,
    not_available: counts.NOT_AVAIL,
    roadmap: counts.ROADMAP,
    other: counts.OTHER,
  };
}

// ─── Coverage Summary Generator ───────────────────

export function generateCoverageSummary(
  matchMatrix: PRMProductMatchMatrix,
  bundle: PRMRecommendedBundle,
  customRegister: PRMCustomRegister
): PRMCoverageSummary {
  const meta = matchMatrix.match_metadata;
  const total = meta.total_requirements || 1;

  // ─── Availability breakdown rows ───
  const rows: PRMCoverageRow[] = [
    { classification: 'PROD', label: 'Available — In Production (PROD)', count: meta.matched_standard, percentage: Math.round((meta.matched_standard / total) * 100) },
    { classification: 'PARTIAL', label: 'Available — Partial (PARTIAL)', count: meta.matched_partial, percentage: Math.round((meta.matched_partial / total) * 100) },
    { classification: 'CONFIG', label: 'Available — Needs Customization (CONFIG)', count: meta.needs_customization, percentage: Math.round((meta.needs_customization / total) * 100) },
    { classification: 'CUSTOM', label: 'Custom Development (CUSTOM)', count: meta.custom_only, percentage: Math.round((meta.custom_only / total) * 100) },
    { classification: 'ROADMAP', label: 'On the Roadmap (ROADMAP)', count: meta.roadmap, percentage: Math.round((meta.roadmap / total) * 100) },
    { classification: 'NOT_AVAIL', label: 'Not Available (NOT_AVAIL)', count: meta.not_available, percentage: Math.round((meta.not_available / total) * 100) },
    { classification: 'OTHER', label: 'Other (Managed Services)', count: meta.other, percentage: Math.round((meta.other / total) * 100) },
  ];

  // ─── Phase breakdown rows ───
  const phaseCounts: Record<string, number> = { PERMANENT: 0, TRANSITION: 0, DECOMMISSION: 0 };
  for (const m of matchMatrix.matches) {
    const phase = m.requirement_phase || 'PERMANENT';
    phaseCounts[phase] = (phaseCounts[phase] || 0) + 1;
  }
  rows.push(
    { classification: 'PHASE_PERMANENT', label: 'Permanent (Post-Go-Live)', count: phaseCounts.PERMANENT, percentage: Math.round((phaseCounts.PERMANENT / total) * 100) },
    { classification: 'PHASE_TRANSITION', label: 'Transition (Migration-Phase)', count: phaseCounts.TRANSITION, percentage: Math.round((phaseCounts.TRANSITION / total) * 100) },
    { classification: 'PHASE_DECOMMISSION', label: 'Decommission (System Retirement)', count: phaseCounts.DECOMMISSION, percentage: Math.round((phaseCounts.DECOMMISSION / total) * 100) },
  );

  // ─── NFR breakdown rows ───
  const nfrCounts: Record<string, number> = {};
  for (const m of matchMatrix.matches) {
    if (m.nfr_category) {
      nfrCounts[m.nfr_category] = (nfrCounts[m.nfr_category] || 0) + 1;
    }
  }
  const nfrLabels: Record<string, string> = {
    PERFORMANCE: 'NFR — Performance', SECURITY: 'NFR — Security', RELIABILITY: 'NFR — Reliability',
    USABILITY: 'NFR — Usability', COMPATIBILITY: 'NFR — Compatibility', MAINTAINABILITY: 'NFR — Maintainability',
  };
  for (const [cat, count] of Object.entries(nfrCounts)) {
    rows.push({
      classification: `NFR_${cat}`,
      label: nfrLabels[cat] || `NFR — ${cat}`,
      count,
      percentage: Math.round((count / total) * 100),
    });
  }

  // ─── Key findings ───
  const stdCoverage = meta.matched_standard + meta.matched_partial;
  const stdPct = Math.round((stdCoverage / total) * 100);

  const key_findings: string[] = [
    `${stdPct}% coverage with standard products (PROD + PARTIAL)`,
    `Primary product bundle: ${bundle.core_products.map(p => p.product).join(' + ')}`,
  ];

  const permPct = Math.round((phaseCounts.PERMANENT / total) * 100);
  const transPct = Math.round((phaseCounts.TRANSITION / total) * 100);
  key_findings.push(`${permPct}% permanent post-go-live; ${transPct}% transition-phase only`);

  const totalNfr = Object.values(nfrCounts).reduce((sum, c) => sum + c, 0);
  if (totalNfr > 0) {
    key_findings.push(`${totalNfr} requirements tagged with quality (NFR) constraints`);
  }

  if (customRegister.custom_requirements.length > 0) {
    const topCustom = customRegister.custom_requirements.slice(0, 3).map(c => c.level_2).join(', ');
    key_findings.push(`Top custom work areas: ${topCustom}`);
  }

  if (customRegister.managed_services_requirements.length > 0) {
    key_findings.push(`Managed services opportunity: ${customRegister.managed_services_requirements.length} requirements`);
  }

  // ─── Risk flags ───
  const risk_flags: string[] = [];

  const customThemes = customRegister.summary?.key_themes || [];
  for (const theme of customThemes) {
    risk_flags.push(theme);
  }

  const highCO = matchMatrix.matches.filter(m => m.change_order_risk === 'HIGH');
  if (highCO.length > 0) {
    risk_flags.push(`${highCO.length} requirements with HIGH change order risk`);
  }

  if (transPct > 30) {
    risk_flags.push(`${transPct}% transition-phase requirements — significant migration complexity`);
  }

  if (phaseCounts.DECOMMISSION > 0) {
    risk_flags.push(`${phaseCounts.DECOMMISSION} decommission requirements — system retirement planning needed`);
  }

  const securityNfr = nfrCounts.SECURITY || 0;
  const reliabilityNfr = nfrCounts.RELIABILITY || 0;
  if (securityNfr > 0 || reliabilityNfr > 0) {
    risk_flags.push(`${securityNfr + reliabilityNfr} security/reliability NFRs require explicit validation`);
  }

  return { rows, key_findings, risk_flags };
}

// ─── Read file as text ────────────────────────────

export async function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

// ─── Dry-Run Mode ─────────────────────────────────
// Pre-built realistic data for testing without API credits.
// Based on Willow Tree requirements mapped against products.json capabilities.

export async function extractRequirementsDryRun(
  inputText: string,
  sourceType: PRMSourceType,
  onProgress?: (p: PRMProgress) => void
): Promise<PRMStructuredRequirements> {
  const delay = (ms: number) => new Promise(r => setTimeout(r, ms));
  onProgress?.({ stage: 'extracting', percent: 10, message: '[DRY RUN] Parsing document structure...' });
  await delay(500);
  onProgress?.({ stage: 'extracting', percent: 40, message: '[DRY RUN] Classifying requirements...' });
  await delay(600);
  onProgress?.({ stage: 'extracting', percent: 70, message: '[DRY RUN] Building structured output...' });
  await delay(400);

  const reqs: PRMRequirement[] = [
    { requirement_id:'REQ-001', level_1:'Deal Origination', level_2:'CRM Integration', level_3:'Integration with DealCloud to capture loan transactions', priority:'HIGH', confidence:'HIGH', fit_criterion:'Loans captured in DealCloud appear in Allvue within 1 business day', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Deal Origination section', notes:'Bidirectional sync needed' },
    { requirement_id:'REQ-002', level_1:'Deal Origination', level_2:'Fund Allocation', level_3:'Facilitate fund allocation within the platform', priority:'HIGH', confidence:'HIGH', fit_criterion:'Allocations configurable across all active funds', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Deal Origination section', notes:'' },
    { requirement_id:'REQ-003', level_1:'Deal Origination', level_2:'Loan Ticket Generation', level_3:'Generate formatted loan ticket with allocation splits', priority:'HIGH', confidence:'HIGH', fit_criterion:'Ticket generated with all required fields in under 30 seconds', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Deal Origination section', notes:'' },
    { requirement_id:'REQ-004', level_1:'Trade Execution', level_2:'Live Blotter', level_3:'Dashboard view into all loan trades with recon and ack status', priority:'HIGH', confidence:'HIGH', fit_criterion:'All active trades visible with real-time status updates', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Deal Origination section', notes:'' },
    { requirement_id:'REQ-005', level_1:'Trade Execution', level_2:'Pre-Trade Compliance', level_3:'Run pre-trade compliance checks before execution', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'Compliance check completes and returns pass/fail within 10 seconds', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Deal Origination section', notes:'' },
    { requirement_id:'REQ-006', level_1:'Data Management & Integrations', level_2:'Reconciliation', level_3:'Reconcile positions, cash and payment activity against fund admins', priority:'HIGH', confidence:'HIGH', fit_criterion:'Daily reconciliation with break identification for all accounts', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Data Management section', notes:'State Street, Alter Domus, US Bank' },
    { requirement_id:'REQ-007', level_1:'Data Management & Integrations', level_2:'Fund Admin Integration', level_3:'Ingest positions, transactions, valuations from fund administrators', priority:'HIGH', confidence:'HIGH', fit_criterion:'Automated daily ingestion with validation and error reporting', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Data Management section', notes:'' },
    { requirement_id:'REQ-008', level_1:'Reporting', level_2:'Custom Reporting', level_3:'Create custom reports within the platform without coding', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'Users can build and save custom reports via UI', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Reporting section', notes:'' },
    { requirement_id:'REQ-009', level_1:'Reporting', level_2:'Excel Integration', level_3:'Report out of Excel via Add-In', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'Excel Add-In connects to live data and refreshes on demand', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Reporting section', notes:'FO feature' },
    { requirement_id:'REQ-010', level_1:'Reporting', level_2:'External BI Integration', level_3:'Integration with Workiva for fund and CLO data', priority:'HIGH', confidence:'MEDIUM', fit_criterion:'Scheduled data export to Workiva in agreed format', requirement_phase:'PERMANENT', nfr_category:'COMPATIBILITY', source_ref:'Reporting section', notes:'Custom integration' },
    { requirement_id:'REQ-011', level_1:'Reporting', level_2:'Investor Reporting', level_3:'Produce LP reports in various custom formats', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'Configurable LP report templates with scheduled distribution', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Reporting section', notes:'' },
    { requirement_id:'REQ-012', level_1:'Investor Management', level_2:'Investor Portal', level_3:'Self-service investor portal for documents and reporting', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'LPs can access reports and documents via secure portal', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Investor Management section', notes:'' },
    { requirement_id:'REQ-013', level_1:'CLO Management', level_2:'Compliance', level_3:'Configure and monitor CLO indenture compliance', priority:'HIGH', confidence:'HIGH', fit_criterion:'All active CLO tests configured and running with dashboard visibility', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'CLO Management section', notes:'' },
    { requirement_id:'REQ-014', level_1:'CLO Management', level_2:'Scenario Modeling', level_3:'Run pro-forma tests and simulate rating changes on OC/IC ratios', priority:'HIGH', confidence:'HIGH', fit_criterion:'Scenarios run in under 60 seconds with before/after comparison', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'CLO Management section', notes:'' },
    { requirement_id:'REQ-015', level_1:'Borrower Servicing', level_2:'Covenant Compliance', level_3:'Configure loan covenants with violation blotter', priority:'HIGH', confidence:'HIGH', fit_criterion:'Covenants tracked with automated breach alerts', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Borrower Servicing section', notes:'' },
    { requirement_id:'REQ-016', level_1:'Borrower Servicing', level_2:'Borrower Financials', level_3:'Ingest borrower financial statements for spreading', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'Financial templates populated from uploaded statements', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Borrower Servicing section', notes:'' },
    { requirement_id:'REQ-017', level_1:'Loan Servicing', level_2:'Diverse Loan Types', level_3:'Support term loans, delayed draws, revolvers', priority:'HIGH', confidence:'HIGH', fit_criterion:'All three loan types configurable with correct amortization', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Loan Servicing section', notes:'' },
    { requirement_id:'REQ-018', level_1:'Loan Servicing', level_2:'Invoice Management', level_3:'Produce and deliver loan invoices to borrowers', priority:'MEDIUM', confidence:'MEDIUM', fit_criterion:'Monthly invoices generated and delivered automatically', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Loan Servicing section', notes:'Custom capability' },
    { requirement_id:'REQ-019', level_1:'Asset-Backed Lending', level_2:'Collateral Pledging', level_3:'Facilitate pledging of collateral for ABF with eligibility rules', priority:'HIGH', confidence:'HIGH', fit_criterion:'Collateral pledged per configurable eligibility criteria', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Asset-Backed Lending section', notes:'' },
    { requirement_id:'REQ-020', level_1:'Portfolio Management', level_2:'Holdings & Positions', level_3:'Intraday visibility into portfolios, funded/unfunded holdings', priority:'HIGH', confidence:'HIGH', fit_criterion:'Real-time portfolio view with funded/unfunded breakdown', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Portfolio Management section', notes:'' },
    { requirement_id:'REQ-021', level_1:'Portfolio Management', level_2:'Risk Ratings', level_3:'Watchlist functionality tied to risk ratings with migration tracking', priority:'HIGH', confidence:'HIGH', fit_criterion:'Watchlist auto-updates on rating changes with alert notifications', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Portfolio Management section', notes:'' },
    { requirement_id:'REQ-022', level_1:'Managed Services', level_2:'Outsourced Operations', level_3:'Outsourced Investment Accounting, Loan Operations, Servicing', priority:'MEDIUM', confidence:'HIGH', fit_criterion:'Agreed SLA for outsourced services with monthly reporting', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'Managed Services section', notes:'Separate pricing' },
    { requirement_id:'REQ-023', level_1:'AI & Innovation', level_2:'AI Analytics', level_3:'AI-driven reporting, analytics, and data ingestion', priority:'LOW', confidence:'LOW', fit_criterion:'AI features operational with measurable accuracy metrics', requirement_phase:'PERMANENT', nfr_category:null, source_ref:'General section', notes:'Phase 2 candidate' },
  ];

  const result: PRMStructuredRequirements = {
    document_metadata: { generated_date: new Date().toISOString().split('T')[0], source_type: sourceType, source_description: '[DRY RUN] Willow Tree Credit Partners requirements', generating_agent: 'dry-run', review_status: 'DRAFT' },
    prospect_context: {
      name: 'Willow Tree Credit Partners', firm_type: 'Private Credit',
      investment_strategies: ['Direct Lending', 'CLO Management', 'Asset-Backed Finance'],
      aum_range: 'N/A', employee_count: null, headquarters: '', fund_count: null, clo_count: null,
      fund_administrators: ['State Street', 'Alter Domus'], custodians: ['US Bank'],
      current_tech_stack: ['DealCloud'], integration_partners: ['DealCloud', 'Workiva', 'eVestment', 'Bloomberg'],
      key_pain_points: ['No unified platform', 'Manual reconciliation', 'Multiple fund admins'],
      source_document: 'Willow Tree Requirements', source_date: new Date().toISOString().split('T')[0]
    },
    requirements: reqs,
    summary: buildSummary(reqs)
  };

  onProgress?.({ stage: 'complete', percent: 100, message: `[DRY RUN] ${reqs.length} requirements extracted` });
  return result;
}

export async function matchRequirementsDryRun(
  structuredReqs: PRMStructuredRequirements,
  onProgress?: (p: PRMProgress) => void
): Promise<{ matchMatrix: PRMProductMatchMatrix; bundle: PRMRecommendedBundle; customRegister: PRMCustomRegister }> {
  const delay = (ms: number) => new Promise(r => setTimeout(r, ms));
  onProgress?.({ stage: 'matching', percent: 10, message: '[DRY RUN] Matching requirements to products...' });
  await delay(500);
  onProgress?.({ stage: 'matching', percent: 50, message: '[DRY RUN] Building product bundle...' });
  await delay(500);
  onProgress?.({ stage: 'matching', percent: 80, message: '[DRY RUN] Generating custom register...' });
  await delay(400);

  const reqLookup = new Map(structuredReqs.requirements.map(r => [r.requirement_id, r]));

  // All mappings traced to products.json capabilities
  const matches: PRMProductMatch[] = structuredReqs.requirements.map(r => {
    const mapping = DRY_RUN_MATCH_MAP[r.requirement_id] || { product: 'N/A', avail: 'NOT_AVAIL' as PRMAvailability, scope: 'CUSTOM' as const, notes: 'Unmapped' };
    return {
      requirement_id: r.requirement_id, level_1: r.level_1, level_2: r.level_2, level_3: r.level_3,
      matched_product: mapping.product, matched_sub_product: mapping.sub || null,
      availability: mapping.avail, availability_notes: mapping.notes,
      scope_type: mapping.scope, scope_reference: null,
      estimated_complexity: (mapping.complexity || 'MEDIUM') as PRMComplexity,
      change_order_risk: (mapping.risk || 'LOW') as PRMChangeOrderRisk,
      dependencies: mapping.deps || [],
      fit_criterion: r.fit_criterion || 'TBD', requirement_phase: r.requirement_phase || 'PERMANENT' as PRMRequirementPhase,
      nfr_category: r.nfr_category || null, source_ref: r.source_ref || ''
    };
  });

  const matchMatrix: PRMProductMatchMatrix = {
    match_metadata: buildMatchMetadata(
      structuredReqs.prospect_context?.name || '[DRY RUN] Prospect',
      matches
    ),
    matches
  };

  const customReqs = matches.filter(m => m.availability === 'CUSTOM' || m.availability === 'NOT_AVAIL');
  const bundle: PRMRecommendedBundle = {
    primary_segment: 'Private Credit',
    core_products: [
      { product: 'Private Debt Front Office', sub_product: 'PD', scoping_days: '40-80', scoping_cost: '$96,000-$192,000', requirements_addressed: matches.filter(m => m.matched_product === 'Private Debt Front Office').length, justification: 'Core FO for direct lending — portfolio mgmt, deal pipeline, borrower servicing' },
      { product: 'Investment Accounting', sub_product: 'IA', scoping_days: '40-80', scoping_cost: '$96,000-$192,000', requirements_addressed: matches.filter(m => m.matched_product === 'Investment Accounting').length, justification: 'Book of record — reconciliation, position accounting' },
      { product: 'CLO Compliance', sub_product: 'CLO-COMP', scoping_days: '40-80', scoping_cost: '$96,000-$192,000', requirements_addressed: matches.filter(m => m.matched_product === 'CLO Compliance').length, justification: 'CLO indenture compliance, OC/IC testing, scenario modeling' },
      { product: 'Borrowing Base', sub_product: 'BB', scoping_days: '40-80', scoping_cost: '$96,000-$192,000', requirements_addressed: matches.filter(m => m.matched_product === 'Borrowing Base').length, justification: 'ABL collateral pledging and eligibility rules' },
      { product: 'Investor Relations', sub_product: 'IR', scoping_days: '30-60', scoping_cost: '$72,000-$144,000', requirements_addressed: matches.filter(m => m.matched_product === 'Investor Relations').length, justification: 'Investor portal and LP reporting' },
    ],
    integration_products: [
      { product: 'Bloomberg DLWS', int_code: 'INT-002', scoping_days: '10-15', requirements_addressed: 1, justification: 'Client names Bloomberg for market data' },
    ],
    add_on_products: [
      { product: 'Fund Compliance', scoping_days: '10-20', scoping_cost: '$24,000-$48,000', requirements_addressed: 1, justification: 'Pre-trade compliance (not part of PD standard)' },
      { product: 'Research Management', scoping_days: '10-20', scoping_cost: '$24,000-$48,000', requirements_addressed: 1, justification: 'Sponsor tracking capability' },
    ],
    total_estimated_days: '250-450',
    total_estimated_cost: '$600,000-$1,080,000',
    custom_work_items: customReqs.length,
    managed_services_items: matches.filter(m => m.matched_product === 'Managed Services').length
  };

  const customRegister: PRMCustomRegister = {
    custom_requirements: customReqs.filter(m => m.matched_product !== 'Managed Services').map(m => {
      const orig = reqLookup.get(m.requirement_id);
      return {
        requirement_id: m.requirement_id, level_1: m.level_1 || '', level_2: m.level_2 || '', level_3: m.level_3 || '',
        recommended_approach: m.availability_notes, estimated_complexity: m.estimated_complexity,
        estimated_effort: m.estimated_complexity === 'HIGH' ? '80-120 hours' : '40-60 hours',
        dependencies: m.dependencies, fit_criterion: m.fit_criterion,
        requirement_phase: m.requirement_phase as PRMRequirementPhase, nfr_category: m.nfr_category,
        notes: '', source_ref: m.source_ref
      };
    }),
    managed_services_requirements: customReqs.filter(m => m.matched_product === 'Managed Services').map(m => ({
      requirement_id: m.requirement_id, level_1: m.level_1 || '', level_2: m.level_2 || '', level_3: m.level_3 || '',
      recommended_approach: 'Managed services engagement with SLA', fit_criterion: m.fit_criterion,
      requirement_phase: m.requirement_phase as PRMRequirementPhase, nfr_category: m.nfr_category,
      notes: 'Separate pricing', source_ref: m.source_ref
    })),
    summary: { total_custom_items: customReqs.filter(m => m.matched_product !== 'Managed Services').length, total_managed_services_items: matches.filter(m => m.matched_product === 'Managed Services').length, estimated_custom_effort_days: '30-50', key_themes: ['DealCloud integration', 'Workiva integration', 'Invoice management', 'AI analytics'] }
  };

  onProgress?.({ stage: 'complete', percent: 100, message: `[DRY RUN] ${matches.length} matches, ${bundle.core_products.length} core products` });
  return { matchMatrix, bundle, customRegister };
}

/** Dry-run match map — each entry traces to products.json capability */
const DRY_RUN_MATCH_MAP: Record<string, { product: string; sub?: string; avail: PRMAvailability; scope: 'STANDARD' | 'CUSTOM' | 'INTEGRATION'; notes: string; complexity?: string; risk?: string; deps?: string[] }> = {
  'REQ-001': { product: 'N/A', avail: 'CUSTOM', scope: 'CUSTOM', notes: 'DealCloud is not a standard integration', complexity: 'HIGH', risk: 'HIGH', deps: ['DealCloud API access'] },
  'REQ-002': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Deal Origination > Fund Allocation [PROD]' },
  'REQ-003': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Deal Origination > Loan Ticket Generation [PROD]' },
  'REQ-004': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Trade Execution > Live Blotter [PROD]' },
  'REQ-005': { product: 'Fund Compliance', sub: 'FUND-COMP', avail: 'PROD', scope: 'STANDARD', notes: 'FUND-COMP: Pre-Trade Compliance [PROD]. NOT PD standard.' },
  'REQ-006': { product: 'Investment Accounting', sub: 'IA', avail: 'PROD', scope: 'STANDARD', notes: 'IA: Data Management > Reconciliation [PROD]' },
  'REQ-007': { product: 'Investment Accounting', sub: 'IA', avail: 'PROD', scope: 'STANDARD', notes: 'IA: Data Management > Back Office Integration [PROD]' },
  'REQ-008': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Reporting > Custom Reporting [PROD]' },
  'REQ-009': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Reporting > Excel Integration [PROD] — FO feature' },
  'REQ-010': { product: 'N/A', avail: 'CUSTOM', scope: 'CUSTOM', notes: 'Workiva is not a standard integration', complexity: 'HIGH', risk: 'MEDIUM' },
  'REQ-011': { product: 'Investor Relations', sub: 'IR', avail: 'PROD', scope: 'STANDARD', notes: 'IR: Reporting > Investor Reporting [PROD]' },
  'REQ-012': { product: 'Investor Relations', sub: 'IR', avail: 'PROD', scope: 'STANDARD', notes: 'IR: Investor Management > Investor Portal [PROD]' },
  'REQ-013': { product: 'CLO Compliance', sub: 'CLO-COMP', avail: 'PROD', scope: 'STANDARD', notes: 'CLO-COMP: CLO Management > Compliance [PROD]' },
  'REQ-014': { product: 'CLO Compliance', sub: 'CLO-COMP', avail: 'PROD', scope: 'STANDARD', notes: 'CLO-COMP: CLO Management > Scenario Modeling [PROD]' },
  'REQ-015': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Borrower Servicing > Covenant Compliance [PROD]' },
  'REQ-016': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Borrower Servicing > Borrower Financials [PROD]' },
  'REQ-017': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Loan Servicing > Diverse Loan Types [PROD]' },
  'REQ-018': { product: 'N/A', avail: 'CUSTOM', scope: 'CUSTOM', notes: 'No standard product includes loan invoicing', complexity: 'MEDIUM' },
  'REQ-019': { product: 'Borrowing Base', sub: 'BB', avail: 'PROD', scope: 'STANDARD', notes: 'BB: Asset-Backed Lending > Collateral Pledging [PROD]' },
  'REQ-020': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Portfolio Management > Holdings & Positions [PROD]' },
  'REQ-021': { product: 'Private Debt Front Office', sub: 'PD', avail: 'PROD', scope: 'STANDARD', notes: 'PD: Portfolio Management > Risk Ratings [PROD]' },
  'REQ-022': { product: 'Managed Services', avail: 'OTHER', scope: 'CUSTOM', notes: 'Managed services always custom — separate SLA', complexity: 'HIGH' },
  'REQ-023': { product: 'N/A', avail: 'CUSTOM', scope: 'CUSTOM', notes: 'Beyond standard NEX Co-Pilot scope', complexity: 'HIGH', risk: 'MEDIUM' },
};

export async function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

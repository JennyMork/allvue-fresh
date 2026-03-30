/**
 * Scoping Orchestrator — Claude Tool-Calling for AI Scoping Mode
 *
 * Mirrors the Python orchestrator (allvue-scoping-portal/src/agents/orchestrator.py)
 * but runs entirely in-browser using the platform's existing Claude API proxy.
 *
 * Architecture: User message → Claude → [tool calls executed locally] → response
 */

import type {
  ClassifyTierInput, EstimateEffortInput, AssessRiskInput, PlanTimelineInput,
  ClassifyTierOutput, EstimateEffortOutput, AssessRiskOutput, PlanTimelineOutput,
  ToolCallRecord, ScopingChatMessage,
} from '@/types/scoping'
import { classifyTier, estimateEffort, assessRisk, planTimeline } from '@/utils/scopingRules'

const MODEL = 'claude-sonnet-4-20250514'
const MAX_TOKENS = 4096
const TEMPERATURE = 0.3
const MAX_TOOL_ROUNDS = 5

const SYSTEM_PROMPT = `You are the Allvue Scoping Portal AI — an expert in Allvue Systems' complete product portfolio spanning 43+ products across 7 families (Credit FO, Credit Accounting, Equity, FirmView, Fund Finance, Data & Analytics, and 13 Integrations). Your job is to help Sales and PS professionals scope new client engagements by gathering client information and producing accurate product recommendations, effort estimates, risk assessments, and implementation timelines.

## YOUR TOOLS

You have 4 tools. Use them — never fabricate numbers:

1. **classify_tier** — Maps client AUM, fund count, investor count, and fund type to client complexity tier. Use this to understand the client profile and guide product recommendations.

2. **estimate_effort** — Calculates implementation effort in days, hours, and cost for a given tier plus selected integrations. Call this once you've identified key products.

3. **assess_risk** — Scores implementation risk (0-100) across 4 dimensions: data migration, integration complexity, fund structure, and custom requirements. Call this after estimate_effort.

4. **plan_timeline** — Generates a phased timeline with dependency chain and milestones. Call this after assess_risk using the effort estimate data.

## WORKFLOW

1. Greet the user briefly. Ask them to describe the prospective client.
2. From their description, extract: client name, AUM, fund count, investor count, firm type, strategies, requested products, integrations, and any custom requirements.
3. If you're missing AUM, fund count, OR firm type — ask for them. These three are required.
4. Once you have enough data, recommend product families and bundles based on firm type and strategies.
5. Call all 4 tools in sequence: classify_tier → estimate_effort → assess_risk → plan_timeline.
6. Present the complete scope recommendation with: segment detected, bundle match (if applicable), selected products with scoping days/cost, integrations, grand total, and timeline.

## RULES

- NEVER invent effort numbers, pricing, or timelines. Reference the real product catalog (16 products + 13 integrations).
- If total estimated cost exceeds $200,000 or risk score exceeds 70, explicitly state that PS Leadership review is required.
- Be conversational but precise. Lead with the numbers.
- Equity clients may be eligible for Essentials tier packaging — clarify if they want tier classification vs. custom product selection.

## PRODUCT FAMILIES

- **Credit FO:** PC, PDE, TOM — for credit managers, CLO managers, private credit funds
- **Credit Accounting:** CLO-COMP, FUND-COMP — compliance and accounting for credit products
- **Equity:** CRM, FA, CA, IP — core for PE funds, buyout firms
- **Fund Finance:** FF, BB — subscription lines, asset-backed lending
- **Data & Analytics:** BI, NEX, PERF-ATTR, IRR, RM — reporting, analytics, research
- **Integrations:** INT-001 through INT-013 — reference data, back office, trading venues, document ingestion`

// Tool schemas for Claude API
const TOOL_DEFINITIONS = [
  {
    name: 'classify_tier',
    description: 'Classify a client into a complexity tier based on AUM, fund count, investor count, and firm type. Used to understand client scale and guide product recommendations.',
    input_schema: {
      type: 'object' as const,
      properties: {
        aum: { type: 'number' as const, description: 'Client AUM in dollars' },
        fundCount: { type: 'integer' as const, description: 'Number of funds' },
        investorCount: { type: 'integer' as const, description: 'Total number of LPs/investors' },
        investmentCount: { type: 'integer' as const, description: 'Number of portfolio investments' },
        fundType: { type: 'string' as const, description: 'Firm type: CLO Manager, Private Credit, PE Fund, Fund of Funds, Multi-Strategy Credit, etc.' },
        investmentType: { type: 'string' as const, description: 'Primary investment type: equity, debt, hybrid' },
      },
      required: ['aum', 'fundCount', 'investorCount'],
    },
  },
  {
    name: 'estimate_effort',
    description: 'Calculate implementation effort in days, hours, and cost for a given client tier plus optional integration surcharges.',
    input_schema: {
      type: 'object' as const,
      properties: {
        tier: { type: 'string' as const, enum: ['core', 'emerging', 'growth', 'select'], description: 'Client complexity tier from classify_tier' },
        includeIntegrations: { type: 'array' as const, items: { type: 'string' as const }, description: 'Integration codes (INT-001, INT-002, etc.)' },
      },
      required: ['tier'],
    },
  },
  {
    name: 'assess_risk',
    description: 'Score implementation risk across 4 dimensions: data migration, integration complexity, fund structure, custom requirements.',
    input_schema: {
      type: 'object' as const,
      properties: {
        tier: { type: 'string' as const, enum: ['core', 'emerging', 'growth', 'select'] },
        fundType: { type: 'string' as const, description: 'Firm type' },
        fundCount: { type: 'integer' as const },
        integrationCount: { type: 'integer' as const },
        hasDataMigration: { type: 'boolean' as const },
        hasLegacySystem: { type: 'boolean' as const },
        isMultiStrategy: { type: 'boolean' as const },
        customRequirementsCount: { type: 'integer' as const },
      },
      required: ['tier'],
    },
  },
  {
    name: 'plan_timeline',
    description: 'Generate an implementation timeline with phases, dependencies, critical path, and milestones based on effort estimate.',
    input_schema: {
      type: 'object' as const,
      properties: {
        tier: { type: 'string' as const, enum: ['core', 'emerging', 'growth', 'select'] },
        baseDaysHigh: { type: 'integer' as const, description: 'Base package days (high estimate)' },
        integrationDays: { type: 'integer' as const, description: 'Total integration days' },
      },
      required: ['tier', 'baseDaysHigh'],
    },
  },
]

// Local tool execution
type ToolResult = ClassifyTierOutput | EstimateEffortOutput | AssessRiskOutput | PlanTimelineOutput

function executeToolLocally(toolName: string, toolInput: Record<string, unknown>): { result: ToolResult; record: ToolCallRecord } {
  const start = performance.now()

  try {
    let result: ToolResult

    switch (toolName) {
      case 'classify_tier':
        result = classifyTier({
          aum: (toolInput.aum as number) || 0,
          fundCount: (toolInput.fundCount as number) || 1,
          investorCount: (toolInput.investorCount as number) || 0,
          investmentCount: (toolInput.investmentCount as number) || 10,
          fundType: (toolInput.fundType as string) || 'buyout_vc',
          investmentType: (toolInput.investmentType as string) || 'equity',
        })
        break
      case 'estimate_effort':
        result = estimateEffort({
          tier: (toolInput.tier as 'core' | 'emerging' | 'growth' | 'select') || 'core',
          includeIntegrations: (toolInput.includeIntegrations as string[]) || [],
        })
        break
      case 'assess_risk':
        result = assessRisk({
          tier: (toolInput.tier as 'core' | 'emerging' | 'growth' | 'select') || 'core',
          fundType: (toolInput.fundType as string) || 'buyout_vc',
          fundCount: (toolInput.fundCount as number) || 1,
          integrationCount: (toolInput.integrationCount as number) || 0,
          hasDataMigration: (toolInput.hasDataMigration as boolean) || false,
          hasLegacySystem: (toolInput.hasLegacySystem as boolean) || false,
          isMultiStrategy: (toolInput.isMultiStrategy as boolean) || false,
          customRequirementsCount: (toolInput.customRequirementsCount as number) || 0,
        })
        break
      case 'plan_timeline':
        result = planTimeline({
          tier: (toolInput.tier as 'core' | 'emerging' | 'growth' | 'select') || 'core',
          baseDaysHigh: (toolInput.baseDaysHigh as number) || 49,
          integrationDays: (toolInput.integrationDays as number) || 0,
        })
        break
      default:
        throw new Error(`Unknown tool: ${toolName}`)
    }

    const durationMs = Math.round(performance.now() - start)
    return {
      result,
      record: {
        toolName,
        input: toolInput,
        output: result as unknown as Record<string, unknown>,
        durationMs,
      },
    }
  } catch (err) {
    const durationMs = Math.round(performance.now() - start)
    return {
      result: {} as ToolResult,
      record: {
        toolName,
        input: toolInput,
        output: {},
        durationMs,
        error: err instanceof Error ? err.message : String(err),
      },
    }
  }
}

export interface OrchestratorCallbacks {
  onToolCall?: (record: ToolCallRecord) => void
  onClassification?: (result: ClassifyTierOutput) => void
  onEstimate?: (result: EstimateEffortOutput) => void
  onRisk?: (result: AssessRiskOutput) => void
  onTimeline?: (result: PlanTimelineOutput) => void
}

interface ContentBlock {
  type: string
  text?: string
  id?: string
  name?: string
  input?: Record<string, unknown>
}

interface ApiResponse {
  content: ContentBlock[]
  stop_reason: string
  usage: { input_tokens: number; output_tokens: number }
}

export async function runScopingConversation(
  messages: Array<{ role: string; content: string | ContentBlock[] }>,
  apiKey: string,
  callbacks?: OrchestratorCallbacks,
): Promise<{ text: string; toolCalls: ToolCallRecord[] }> {
  const allToolCalls: ToolCallRecord[] = []
  let rounds = 0

  // Working copy
  const workingMessages = messages.map(m => ({ ...m }))

  while (rounds < MAX_TOOL_ROUNDS) {
    rounds++

    const response = await fetch('/anthropic-api/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
        system: SYSTEM_PROMPT,
        tools: TOOL_DEFINITIONS,
        messages: workingMessages,
      }),
    })

    if (!response.ok) {
      throw new Error(`Claude API error: ${response.status} ${response.statusText}`)
    }

    const data: ApiResponse = await response.json()

    // If done (no tool calls), extract text
    if (data.stop_reason !== 'tool_use') {
      const text = data.content
        .filter((b: ContentBlock) => b.type === 'text')
        .map((b: ContentBlock) => b.text || '')
        .join('\n')
      return { text, toolCalls: allToolCalls }
    }

    // Process tool calls
    const toolResults: Array<{ type: string; tool_use_id: string; content: string; is_error?: boolean }> = []

    for (const block of data.content) {
      if (block.type === 'tool_use' && block.name && block.id) {
        const { result, record } = executeToolLocally(block.name, block.input || {})
        allToolCalls.push(record)
        callbacks?.onToolCall?.(record)

        // Route to specific callbacks
        if (block.name === 'classify_tier' && !record.error) {
          callbacks?.onClassification?.(result as ClassifyTierOutput)
        } else if (block.name === 'estimate_effort' && !record.error) {
          callbacks?.onEstimate?.(result as EstimateEffortOutput)
        } else if (block.name === 'assess_risk' && !record.error) {
          callbacks?.onRisk?.(result as AssessRiskOutput)
        } else if (block.name === 'plan_timeline' && !record.error) {
          callbacks?.onTimeline?.(result as PlanTimelineOutput)
        }

        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: record.error || JSON.stringify(record.output),
          ...(record.error ? { is_error: true } : {}),
        })
      }
    }

    // Append for next round
    workingMessages.push({ role: 'assistant', content: data.content })
    workingMessages.push({ role: 'user', content: toolResults as unknown as string })
  }

  return {
    text: 'Reached maximum tool-calling rounds. Please review the results panel for the scope analysis.',
    toolCalls: allToolCalls,
  }
}

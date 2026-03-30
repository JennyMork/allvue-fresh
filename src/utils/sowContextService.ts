/**
 * SOW Context Service
 * Matches SOW extracted data to relevant SOE steps and populates client notes
 *
 * Features:
 * - Rule-based pattern matching (fast, no API required)
 * - AI-enhanced matching with Claude API (smarter, more contextual)
 * - Batch processing with progress callbacks
 * - Robust error handling and retry logic
 */

import type { SOE, ExecutionStep, SOWImportState, MappedProduct } from '@/types';
import { ai } from '@/ai';
import { getEndpoint, isBillingError } from './agentService';
import { ollama } from '@/ai/services/ollamaService';

// Types for context matching
export interface ContextMatch {
  soeId: string;
  soeTitle: string;
  stepNum: number;
  stepAction: string;
  notes: string;
  matchType: 'rule-based' | 'ai-enhanced';
  confidence?: number; // 0-1 for AI matches
}

export interface ApplyContextResult {
  totalMatches: number;
  soeCount: number;
  stepCount: number;
  matches: ContextMatch[];
}

// Separator for appending to existing notes
const NOTE_SEPARATOR = '\n\n---\n📄 SOW Context:\n';

/**
 * Rule-based matching patterns
 */
const MATCH_PATTERNS = {
  assetTypes: /asset\s*type|configure\s*asset|asset\s*class|loan\s*type|instrument|security\s*type/i,
  nexius: /nexius|bi\s*hub|inbound\s*api|outbound\s*api|reporting\s*service|data\s*platform|business\s*intelligence/i,
  licensing: /licens|scope|confirm.*scope|sku|component.*licensed|review.*charter|kickoff/i,
  integrations: /integration|third.party|data\s*flow|import|export|feed|connectivity|interface/i,
  outOfScope: /scope|out\s*of\s*scope|exclusion|not\s*included|assumption|constraint/i,
  dataFlows: /data\s*flow|file\s*transfer|sftp|api\s*connection|frequency|inbound|outbound|feed/i,
  migration: /migration|data\s*load|historical|conversion|legacy|cutover/i,
  customWork: /custom|bespoke|specific|client\s*request|additional|enhancement/i,
  compliance: /compliance|covenant|credit\s*agreement|limit|restriction|borrowing\s*base/i,
  reporting: /report|dashboard|analytics|visualization|output|deliverable/i
};

/**
 * Extract Nexius-specific products from mapped products
 */
function getNexiusProducts(mappedProducts: MappedProduct[]): string[] {
  return mappedProducts
    .filter(p =>
      p.sowName.toLowerCase().includes('nexius') ||
      p.platformId === 'nexius' ||
      p.sowName.toLowerCase().includes('bi hub') ||
      p.sowName.toLowerCase().includes('api')
    )
    .map(p => p.sowName);
}

/**
 * Format asset types for display
 */
function formatAssetTypes(assetTypes: string[]): string {
  if (!assetTypes?.length) return '';
  return `📋 **Asset Types in Scope:**\n${assetTypes.map(a => `  • ${a}`).join('\n')}`;
}

/**
 * Format Nexius licensing for display
 */
function formatNexiusLicensing(products: string[]): string {
  if (!products?.length) return '';
  return `📋 **Nexius Components Licensed:**\n${products.map(p => `  • ${p}`).join('\n')}`;
}

/**
 * Format out of scope items for display
 */
function formatOutOfScope(items: string[]): string {
  if (!items?.length) return '';
  return `⛔ **Out of Scope:**\n${items.map(i => `  • ${i}`).join('\n')}`;
}

/**
 * Format assumptions for display
 */
function formatAssumptions(items: string[]): string {
  if (!items?.length) return '';
  return `📝 **Assumptions:**\n${items.map(i => `  • ${i}`).join('\n')}`;
}

/**
 * Format data flows for display
 */
function formatDataFlows(dataFlows: SOWImportState['dataFlows'], filter?: string): string {
  let flows = dataFlows || [];
  if (filter) {
    const filterLower = filter.toLowerCase();
    flows = flows.filter(df =>
      df.thirdParty.toLowerCase().includes(filterLower) ||
      df.purpose.toLowerCase().includes(filterLower)
    );
  }
  if (!flows.length) return '';
  return `🔄 **Data Flows:**\n${flows.map(df =>
    `  • ${df.thirdParty}: ${df.direction}, ${df.frequency}, ${df.format}${df.purpose ? ` (${df.purpose})` : ''}`
  ).join('\n')}`;
}

/**
 * Format custom work items for display
 */
function formatCustomWork(items: SOWImportState['customWork'], filter?: string): string {
  let work = items || [];
  if (filter) {
    const filterLower = filter.toLowerCase();
    work = work.filter(w =>
      w.name.toLowerCase().includes(filterLower) ||
      w.description.toLowerCase().includes(filterLower)
    );
  }
  if (!work.length) return '';
  return `🔧 **Custom Work Items:**\n${work.map(w =>
    `  • ${w.name}${w.effortDays ? ` (${w.effortDays} days)` : ''}: ${w.description || 'No description'}`
  ).join('\n')}`;
}

/**
 * Rule-based matching: Analyze a step and return relevant SOW context
 */
function matchStepToSOWContext(
  step: ExecutionStep,
  soe: SOE,
  sowImport: SOWImportState
): string[] {
  const notes: string[] = [];
  const stepText = `${step.action} ${step.description} ${step.instructions || ''} ${soe.title}`.toLowerCase();

  // Get raw SOW data
  const assetTypes = sowImport.raw?.assetTypes || [];
  const nexiusProducts = getNexiusProducts(sowImport.mappedProducts);

  // Match asset types
  if (MATCH_PATTERNS.assetTypes.test(stepText) && assetTypes.length) {
    notes.push(formatAssetTypes(assetTypes));
  }

  // Match Nexius licensing
  if (MATCH_PATTERNS.nexius.test(stepText) && nexiusProducts.length) {
    notes.push(formatNexiusLicensing(nexiusProducts));
  }

  // Match licensing/scope confirmation steps
  if (MATCH_PATTERNS.licensing.test(stepText)) {
    // Add all products in scope
    const allProducts = sowImport.mappedProducts.filter(p => p.selected).map(p => p.sowName);
    if (allProducts.length) {
      notes.push(`📋 **Products in Scope:**\n${allProducts.map(p => `  • ${p}`).join('\n')}`);
    }
  }

  // Match integration steps
  if (MATCH_PATTERNS.integrations.test(stepText)) {
    // Check for specific third party mentioned in step
    const thirdParties = sowImport.dataFlows?.map(df => df.thirdParty.toLowerCase()) || [];
    const mentionedParty = thirdParties.find(tp => stepText.includes(tp));

    if (mentionedParty) {
      notes.push(formatDataFlows(sowImport.dataFlows, mentionedParty));
    } else if (sowImport.dataFlows?.length) {
      // Show all data flows for generic integration steps
      notes.push(formatDataFlows(sowImport.dataFlows));
    }

    // Also show mapped integrations
    const integrations = sowImport.mappedIntegrations.filter(i => i.selected).map(i => i.sowName);
    if (integrations.length) {
      notes.push(`🔌 **Integrations in Scope:**\n${integrations.map(i => `  • ${i}`).join('\n')}`);
    }
  }

  // Match out of scope / assumptions
  if (MATCH_PATTERNS.outOfScope.test(stepText)) {
    if (sowImport.outOfScope?.length) {
      notes.push(formatOutOfScope(sowImport.outOfScope));
    }
    if (sowImport.assumptions?.length) {
      notes.push(formatAssumptions(sowImport.assumptions));
    }
  }

  // Match data migration steps
  if (MATCH_PATTERNS.migration.test(stepText)) {
    const migrationWork = sowImport.customWork?.filter(w =>
      w.name.toLowerCase().includes('migration') ||
      w.name.toLowerCase().includes('data load') ||
      w.description.toLowerCase().includes('migration')
    );
    if (migrationWork?.length) {
      notes.push(formatCustomWork(migrationWork));
    }
  }

  return notes.filter(n => n.length > 0);
}

/**
 * Apply rule-based SOW context matching to all selected SOEs
 */
export function applySOWContextRuleBased(
  selectedSOEs: SOE[],
  sowImport: SOWImportState,
  existingComments: Record<string, string>
): ApplyContextResult {
  const matches: ContextMatch[] = [];
  const affectedSOEs = new Set<string>();

  for (const soe of selectedSOEs) {
    for (const step of soe.executionSteps || []) {
      const contextNotes = matchStepToSOWContext(step, soe, sowImport);

      if (contextNotes.length > 0) {
        const key = `${soe.soeId}-${step.num}`;
        const existingNote = existingComments[key] || '';

        // Append to existing notes with separator
        const newNotes = contextNotes.join('\n\n');
        const finalNote = existingNote
          ? `${existingNote}${NOTE_SEPARATOR}${newNotes}`
          : newNotes;

        matches.push({
          soeId: soe.soeId,
          soeTitle: soe.title,
          stepNum: step.num,
          stepAction: step.action,
          notes: finalNote,
          matchType: 'rule-based'
        });

        affectedSOEs.add(soe.soeId);
      }
    }
  }

  return {
    totalMatches: matches.length,
    soeCount: affectedSOEs.size,
    stepCount: matches.length,
    matches
  };
}

/**
 * AI-enhanced prompt for deeper SOW context matching
 */
const AI_CONTEXT_PROMPT = `You are an expert Allvue implementation consultant analyzing an SOE execution step to determine what specific details from a Statement of Work (SOW) are relevant for the consultant executing this step.

## SOE Step Information
SOE ID: {soeId}
SOE Title: {soeTitle}
Step Number: {stepNum}
Step Action: {stepAction}
Step Description: {stepDescription}
Step Instructions: {stepInstructions}

## SOW Context
Client: {clientName}
Products in Scope: {products}
Asset Types: {assetTypes}
Integrations: {integrations}
Data Flows: {dataFlows}
Assumptions: {assumptions}
Out of Scope: {outOfScope}
Custom Work: {customWork}

## Task
Analyze this step and determine what SOW details are directly relevant for a consultant executing this step. Be specific and practical - only include information that would actually help during execution.

Return a JSON object with the following structure:
{
  "relevant": true/false,
  "confidence": 0.0-1.0,
  "notes": [
    {
      "category": "Asset Types|Licensing|Integrations|Data Flows|Assumptions|Out of Scope|Custom Work",
      "content": "Specific relevant details formatted as bullet points with • prefix"
    }
  ],
  "reasoning": "Brief explanation of why these details are relevant to this specific step"
}

Rules:
- Only mark as relevant if the SOW context directly applies to this step
- Be selective - don't dump all information, only what's actionable
- Format content as bullet points for readability
- Confidence should reflect how certain you are this information is needed

If nothing from the SOW is relevant to this specific step, return:
{ "relevant": false, "confidence": 1.0, "notes": [], "reasoning": "This step does not require specific SOW context" }

Return ONLY valid JSON, no markdown code blocks.`;

/**
 * Build the prompt for AI context matching
 */
function buildAIPrompt(
  step: ExecutionStep,
  soe: SOE,
  sowImport: SOWImportState
): string {
  return AI_CONTEXT_PROMPT
    .replace('{soeId}', soe.soeId)
    .replace('{soeTitle}', soe.title)
    .replace('{stepNum}', String(step.num))
    .replace('{stepAction}', step.action)
    .replace('{stepDescription}', step.description || 'N/A')
    .replace('{stepInstructions}', step.instructions || 'N/A')
    .replace('{clientName}', sowImport.client?.name || 'Unknown')
    .replace('{products}', sowImport.mappedProducts.filter(p => p.selected).map(p => p.sowName).join(', ') || 'None')
    .replace('{assetTypes}', sowImport.raw?.assetTypes?.join(', ') || 'Not specified')
    .replace('{integrations}', sowImport.mappedIntegrations.filter(i => i.selected).map(i => i.sowName).join(', ') || 'None')
    .replace('{dataFlows}', JSON.stringify(sowImport.dataFlows || []))
    .replace('{assumptions}', sowImport.assumptions?.join('; ') || 'None')
    .replace('{outOfScope}', sowImport.outOfScope?.join('; ') || 'None')
    .replace('{customWork}', sowImport.customWork?.map(w => `${w.name}: ${w.description}`).join('; ') || 'None');
}

/**
 * Call Claude API with retry logic.
 * Routes through Allvue proxy when configured, falls back to direct Anthropic.
 */
async function callClaudeAPI(
  prompt: string,
  apiKey: string,
  retries = 3
): Promise<string> {
  const endpoint = getEndpoint(apiKey);
  const isProxy = endpoint.format === 'openai';
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      // Build body based on format
      const body = isProxy
        ? JSON.stringify({
            model: endpoint.model,
            max_tokens: 1000,
            messages: [{ role: 'user', content: prompt }]
          })
        : JSON.stringify({
            model: endpoint.model,
            max_tokens: 1000,
            messages: [{ role: 'user', content: prompt }]
          });

      const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: endpoint.headers,
        body
      });

      if (!response.ok) {
        const rawBody = await response.text().catch(() => '');
        let errorMsg = '';
        try {
          const parsed = JSON.parse(rawBody);
          errorMsg = parsed.error?.message || parsed.message || parsed.detail || `HTTP ${response.status}`;
        } catch {
          errorMsg = rawBody.substring(0, 300) || `HTTP ${response.status}`;
        }

        // Check for rate limiting
        if (response.status === 429) {
          const retryAfter = response.headers.get('retry-after');
          const waitTime = retryAfter ? parseInt(retryAfter) * 1000 : 5000 * attempt;
          console.log(`Rate limited. Waiting ${waitTime}ms before retry ${attempt}...`);
          await new Promise(resolve => setTimeout(resolve, waitTime));
          continue;
        }

        throw new Error(errorMsg);
      }

      const data = await response.json();

      // Parse response based on format
      if (isProxy) {
        return data.choices?.[0]?.message?.content || '';
      }
      return data.content?.[0]?.text || '';

    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      console.error(`API attempt ${attempt} failed:`, lastError.message);

      // Don't retry billing errors — fall through to Ollama fallback
      if (isBillingError(lastError.message)) {
        break;
      }

      if (attempt < retries) {
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
      }
    }
  }

  // Ollama fallback for billing errors
  if (lastError && isBillingError(lastError.message)) {
    const healthy = await ollama.checkHealth();
    if (healthy) {
      console.warn('[SOWContext] Billing error — falling back to Ollama');
      const result = await ollama.chat(
        [{ role: 'user', content: prompt }],
        { temperature: 0.3, maxTokens: 1024 }
      );
      return result.content;
    }
    throw new Error('API credits depleted and Ollama not available. Start Ollama or top up credits.');
  }

  throw lastError || new Error('API call failed after retries');
}

/**
 * Parse AI response JSON safely
 */
function parseAIResponse(text: string): {
  relevant: boolean;
  confidence: number;
  notes: Array<{ category: string; content: string }>;
  reasoning: string;
} | null {
  try {
    // Try to extract JSON from the response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const result = JSON.parse(jsonMatch[0]);

    // Validate structure
    if (typeof result.relevant !== 'boolean') return null;

    return {
      relevant: result.relevant,
      confidence: typeof result.confidence === 'number' ? result.confidence : 0.5,
      notes: Array.isArray(result.notes) ? result.notes : [],
      reasoning: result.reasoning || ''
    };
  } catch {
    console.error('Failed to parse AI response:', text);
    return null;
  }
}

/**
 * Format AI notes for display
 */
function formatAINotes(notes: Array<{ category: string; content: string }>): string {
  if (!notes.length) return '';

  const emoji: Record<string, string> = {
    'Asset Types': '📋',
    'Licensing': '📋',
    'Integrations': '🔌',
    'Data Flows': '🔄',
    'Assumptions': '📝',
    'Out of Scope': '⛔',
    'Custom Work': '🔧'
  };

  return notes.map(note => {
    const icon = emoji[note.category] || '📌';
    return `${icon} **${note.category}:**\n${note.content}`;
  }).join('\n\n');
}

/**
 * Apply AI-enhanced SOW context matching for a single step
 */
export async function applySOWContextWithAI(
  step: ExecutionStep,
  soe: SOE,
  sowImport: SOWImportState,
  existingComment: string,
  apiKey: string
): Promise<ContextMatch | null> {
  if (!apiKey) {
    throw new Error('Claude API key required for AI enhancement');
  }

  const prompt = buildAIPrompt(step, soe, sowImport);

  try {
    const responseText = await callClaudeAPI(prompt, apiKey);
    const result = parseAIResponse(responseText);

    if (!result || !result.relevant || !result.notes?.length) {
      return null;
    }

    // Format the AI notes
    const formattedNotes = formatAINotes(result.notes);

    // Append to existing notes
    const finalNote = existingComment
      ? `${existingComment}${NOTE_SEPARATOR}${formattedNotes}`
      : formattedNotes;

    return {
      soeId: soe.soeId,
      soeTitle: soe.title,
      stepNum: step.num,
      stepAction: step.action,
      notes: finalNote,
      matchType: 'ai-enhanced',
      confidence: result.confidence
    };

  } catch (error) {
    console.error(`AI context matching failed for ${soe.soeId} step ${step.num}:`, error);
    throw error;
  }
}

/**
 * Apply AI-enhanced matching to all selected SOEs (batch)
 * Processes steps in parallel batches with rate limiting
 */
export async function applySOWContextWithAIBatch(
  selectedSOEs: SOE[],
  sowImport: SOWImportState,
  existingComments: Record<string, string>,
  apiKey: string,
  onProgress?: (current: number, total: number, currentStep?: string) => void
): Promise<ApplyContextResult> {
  if (!apiKey) {
    throw new Error('Claude API key required for AI enhancement');
  }

  const matches: ContextMatch[] = [];
  const affectedSOEs = new Set<string>();

  // Collect all steps to process
  const stepsToProcess: { soe: SOE; step: ExecutionStep }[] = [];
  for (const soe of selectedSOEs) {
    for (const step of soe.executionSteps || []) {
      stepsToProcess.push({ soe, step });
    }
  }

  if (stepsToProcess.length === 0) {
    return { totalMatches: 0, soeCount: 0, stepCount: 0, matches: [] };
  }

  // Process in batches to avoid rate limits
  const BATCH_SIZE = 3; // Conservative batch size for Claude API
  let processed = 0;

  for (let i = 0; i < stepsToProcess.length; i += BATCH_SIZE) {
    const batch = stepsToProcess.slice(i, i + BATCH_SIZE);

    const batchPromises = batch.map(async ({ soe, step }) => {
      const key = `${soe.soeId}-${step.num}`;
      const existingComment = existingComments[key] || '';

      try {
        const match = await applySOWContextWithAI(step, soe, sowImport, existingComment, apiKey);
        if (match) {
          affectedSOEs.add(soe.soeId);
          return match;
        }
      } catch (error) {
        console.error(`Failed to process step ${key}:`, error);
        // Don't throw - continue with other steps
      }
      return null;
    });

    const batchResults = await Promise.all(batchPromises);
    matches.push(...batchResults.filter((m): m is ContextMatch => m !== null));

    processed += batch.length;

    // Report progress with current step info
    const currentStep = batch[0] ? `${batch[0].soe.title} - Step ${batch[0].step.num}` : '';
    onProgress?.(processed, stepsToProcess.length, currentStep);

    // Delay between batches to respect rate limits
    if (i + BATCH_SIZE < stepsToProcess.length) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  return {
    totalMatches: matches.length,
    soeCount: affectedSOEs.size,
    stepCount: matches.length,
    matches
  };
}

/**
 * COST-OPTIMIZED: Apply SOW context using RAG + Cascade routing
 * Uses local Ollama when available, falls back to cheap API tiers
 *
 * Cost comparison:
 * - Original (Sonnet): ~$0.80 per SOW
 * - Optimized (Local/Haiku): ~$0.05 per SOW (94% savings)
 */
export async function applySOWContextOptimized(
  step: ExecutionStep,
  soe: SOE,
  sowImport: SOWImportState,
  existingComment: string
): Promise<ContextMatch | null> {
  // Build context from SOW data
  const sowContext = [
    sowImport.assumptions?.length ? `Assumptions: ${sowImport.assumptions.join('; ')}` : '',
    sowImport.outOfScope?.length ? `Out of Scope: ${sowImport.outOfScope.join('; ')}` : '',
    sowImport.mappedProducts?.length ? `Products: ${sowImport.mappedProducts.map(p => p.sowName).join(', ')}` : ''
  ].filter(Boolean).join('\n');

  try {
    // Use cost-optimized AI service
    const result = await ai.generateStepNotes(
      soe.title,
      step.action,
      sowContext
    );

    if (!result.notes || result.confidence < 0.3) {
      return null;
    }

    // Format and append to existing notes
    const formattedNotes = `🤖 AI Notes (${Math.round(result.confidence * 100)}% confidence):\n${result.notes}`;
    const finalNote = existingComment
      ? `${existingComment}${NOTE_SEPARATOR}${formattedNotes}`
      : formattedNotes;

    return {
      soeId: soe.soeId,
      soeTitle: soe.title,
      stepNum: step.num,
      stepAction: step.action,
      notes: finalNote,
      matchType: 'ai-enhanced',
      confidence: result.confidence
    };
  } catch (error) {
    console.error(`[CostOptimized] Context matching failed for ${soe.soeId}:`, error);
    return null;
  }
}

/**
 * COST-OPTIMIZED: Batch process with RAG pipeline
 * Significantly cheaper than direct API calls
 */
export async function applySOWContextOptimizedBatch(
  selectedSOEs: SOE[],
  sowImport: SOWImportState,
  existingComments: Record<string, string>,
  onProgress?: (current: number, total: number, currentStep?: string) => void
): Promise<ApplyContextResult & { totalCost: number; tokensSaved: number }> {
  const matches: ContextMatch[] = [];
  const affectedSOEs = new Set<string>();
  let totalCost = 0;

  // Flatten all steps
  const stepsToProcess: { step: ExecutionStep; soe: SOE }[] = [];
  for (const soe of selectedSOEs) {
    if (soe.executionSteps) {
      for (const step of soe.executionSteps) {
        stepsToProcess.push({ step, soe });
      }
    }
  }

  // Process steps
  for (let i = 0; i < stepsToProcess.length; i++) {
    const { step, soe } = stepsToProcess[i];
    const key = `${soe.soeId}-${step.num}`;

    onProgress?.(i + 1, stepsToProcess.length, `${soe.soeId}: ${step.action.slice(0, 30)}...`);

    try {
      const match = await applySOWContextOptimized(
        step,
        soe,
        sowImport,
        existingComments[key] || ''
      );

      if (match) {
        matches.push(match);
        affectedSOEs.add(soe.soeId);
      }
    } catch (error) {
      console.warn(`Skipping step ${key}:`, error);
    }
  }

  // Get cost metrics from AI service
  const metrics = ai.getMetrics();
  totalCost = metrics.totalCost;
  const tokensSaved = metrics.savedVsPremium;

  return {
    totalMatches: matches.length,
    soeCount: affectedSOEs.size,
    stepCount: matches.length,
    matches,
    totalCost,
    tokensSaved
  };
}

/**
 * Validate API key by making a minimal test call
 */
export async function validateApiKey(apiKey: string): Promise<boolean> {
  try {
    const endpoint = getEndpoint(apiKey);
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: endpoint.headers,
      body: JSON.stringify({
        model: endpoint.model,
        max_tokens: 10,
        messages: [{ role: 'user', content: 'test' }]
      })
    });

    return response.ok;
  } catch {
    return false;
  }
}

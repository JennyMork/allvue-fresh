/**
 * Agent Service
 * 
 * Multi-agent pipeline for generating ULTIMATE-quality Custom SOEs.
 * Supports both Claude (Anthropic) and GPT (OpenAI) models.
 * 
 * 1. RESEARCHER - Analyzes context, finds patterns, identifies requirements
 * 2. DRAFTER - Generates detailed execution steps following ULTIMATE standard
 * 3. REVIEWER - Validates quality, fills gaps, ensures consultant-ready output
 */

import { findRelevantSkills, buildSkillContext, CORE_ULTIMATE_SKILL, type SkillMatch } from './skillService';
import type { CustomWorkItem, SOWImportState, ExecutionStep, CustomSOE } from '@/types';
import { assessGenerationConfidence, assessSOEQuality } from '@/ai/services/confidenceService';
import type { GenerationConfidence, QualityAssessment } from '@/ai/types/learningTypes';
import { ollama } from '@/ai/services/ollamaService';

/** Detect billing/credit errors in API error messages */
export function isBillingError(msg: string): boolean {
  return msg.includes('credit balance') || msg.includes('billing') || msg.includes('402') || (msg.includes('(400)') && msg.includes('credit'));
}

/** Fallback to Ollama for simple text completion when API credits are depleted */
async function ollamaFallback(systemPrompt: string, userPrompt: string, temperature: number): Promise<string> {
  const healthy = await ollama.checkHealth();
  if (!healthy) {
    throw new Error('API credits depleted and Ollama is not running. Start Ollama or top up credits.');
  }
  console.warn('[AgentService] Billing error — falling back to Ollama');
  const result = await ollama.chat(
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    { temperature, maxTokens: 4096 }
  );
  return result.content;
}

// SEC-009: Sanitize user inputs before prompt interpolation
export function sanitizePromptInput(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\[IGNORE[^\]]*\]/gi, '')
    .replace(/\[SYSTEM[^\]]*\]/gi, '')
    .replace(/\[INSTRUCTION[^\]]*\]/gi, '')
    .replace(/<\/?system>/gi, '')
    .replace(/<\/?instruction>/gi, '')
    .replace(/<\/?prompt>/gi, '')
    .trim()
    .substring(0, 5000); // Limit input length
}

/** Retry an async function with exponential backoff */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxRetries?: number; baseDelay?: number; label?: string } = {}
): Promise<T> {
  const { maxRetries = 2, baseDelay = 1000, label = 'API call' } = options;
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      // Don't retry on 4xx errors (client errors like bad API key)
      if (err instanceof Error && err.message.includes('40')) throw err;
      if (attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt);
        console.warn(`[${label}] Attempt ${attempt + 1} failed, retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }
  throw lastError;
}

// API Configuration
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

// Allvue proxy base (no path suffix — each caller appends its own endpoint)
const ALLVUE_PROXY = import.meta.env.DEV
  ? '/allvue-api'
  : 'https://proxy.int.allvue.ai';

// Allvue proxy: OpenAI-compatible chat completions endpoint
const ALLVUE_PROXY_CHAT = `${ALLVUE_PROXY}/v1/chat/completions`;

/**
 * Get the API endpoint config for making Claude API calls.
 *
 * Returns a `format` field so callers know how to structure request bodies:
 * - 'openai'    → /v1/chat/completions, system goes in messages array,
 *                  tools use OpenAI wrapper, response is choices[0].message
 * - 'anthropic' → /v1/messages, system is top-level field,
 *                  tools use input_schema, response is content[]
 *
 * Used by sowParser.ts, sowContextService.ts, and anywhere that needs
 * structured API calls (tool_use, PDF content, etc.).
 */
export function getEndpoint(directApiKey?: string): {
  url: string;
  headers: Record<string, string>;
  model: string;
  format: 'openai' | 'anthropic';
} {
  const activeModel = getActiveModel();
  if (allvueProxyKey && useProxyRouting) {
    return {
      url: ALLVUE_PROXY_CHAT,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${allvueProxyKey}`
      },
      model: normalizeModelString(activeModel.modelString),
      format: 'openai'
    };
  }
  const key = directApiKey || claudeApiKey;
  if (!key || key.trim().length === 0) {
    throw new Error('API key required — set your Claude API key in Settings before making AI calls');
  }
  return {
    url: ANTHROPIC_API_URL,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    model: normalizeModelString(activeModel.modelString),
    format: 'anthropic'
  };
}

/** @deprecated Use getEndpoint() instead */
export function getAnthropicEndpoint(directApiKey?: string) {
  const ep = getEndpoint(directApiKey);
  return { url: ep.url, headers: ep.headers, model: ep.model };
}

// ─── Streaming Support ───────────────────────────────────────────
// SSE streaming for Claude API responses with tool_use support.
// Accumulates input_json_delta events into complete tool call JSON.

export interface StreamEvent {
  type: 'message_start' | 'content_block_start' | 'content_block_delta' | 'content_block_stop' | 'message_delta' | 'message_stop' | 'ping' | 'error';
  data: Record<string, unknown>;
}

export interface StreamProgress {
  /** Bytes of tool JSON accumulated so far */
  accumulatedBytes: number;
  /** Whether the stream has delivered at least one content event */
  hasContent: boolean;
  /** The stop reason when the stream completes */
  stopReason?: string;
}

/**
 * Stream a Claude API response using Server-Sent Events.
 *
 * For tool_use responses, accumulates `input_json_delta` events and returns
 * the final parsed tool input. Calls `onProgress` with byte-level updates
 * so the UI can show a real progress bar instead of fake staged percentages.
 *
 * Works with both Anthropic native format and OpenAI-compatible proxy format.
 */
export async function streamClaudeResponse<T = unknown>(
  endpoint: ReturnType<typeof getEndpoint>,
  requestBody: Record<string, unknown>,
  onProgress?: (progress: StreamProgress) => void,
  signal?: AbortSignal
): Promise<{ result: T; stopReason: string }> {
  const isProxy = endpoint.format === 'openai';

  // Add stream flag
  const body = JSON.stringify({ ...requestBody, stream: true });

  const response = await fetch(endpoint.url, {
    method: 'POST',
    headers: endpoint.headers,
    body,
    signal,
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Claude API error (${response.status}): ${err}`);
  }

  if (!response.body) {
    throw new Error('No response body — streaming not supported by this endpoint');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulatedJson = '';
  let stopReason = '';
  let hasContent = false;

  // For OpenAI proxy format
  let proxyToolArgs = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Parse SSE events from buffer
      const lines = buffer.split('\n');
      buffer = lines.pop() || ''; // Keep incomplete line in buffer

      for (const line of lines) {
        if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;

        const jsonStr = line.slice(6); // Remove 'data: ' prefix
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(jsonStr);
        } catch {
          continue; // Skip malformed events
        }

        if (isProxy) {
          // OpenAI streaming format
          const delta = (event.choices as Array<Record<string, unknown>>)?.[0]?.delta as Record<string, unknown> | undefined;
          const finishReason = (event.choices as Array<Record<string, unknown>>)?.[0]?.finish_reason;

          if (delta?.tool_calls) {
            const toolDelta = (delta.tool_calls as Array<Record<string, unknown>>)?.[0];
            const funcDelta = toolDelta?.function as Record<string, unknown> | undefined;
            if (funcDelta?.arguments && typeof funcDelta.arguments === 'string') {
              proxyToolArgs += funcDelta.arguments;
              hasContent = true;
              onProgress?.({
                accumulatedBytes: proxyToolArgs.length,
                hasContent: true,
              });
            }
          }

          if (finishReason) {
            stopReason = finishReason as string;
          }
        } else {
          // Anthropic native streaming format
          const eventType = event.type as string;

          if (eventType === 'content_block_delta') {
            const delta = event.delta as Record<string, unknown>;
            if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
              accumulatedJson += delta.partial_json;
              hasContent = true;
              onProgress?.({
                accumulatedBytes: accumulatedJson.length,
                hasContent: true,
              });
            }
          } else if (eventType === 'message_delta') {
            const delta = event.delta as Record<string, unknown>;
            if (delta?.stop_reason) {
              stopReason = delta.stop_reason as string;
            }
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  // Parse the accumulated JSON
  const jsonToParse = isProxy ? proxyToolArgs : accumulatedJson;

  if (!jsonToParse) {
    throw new Error('Streaming completed but no tool output was accumulated');
  }

  let result: T;
  try {
    result = JSON.parse(jsonToParse);
  } catch {
    throw new Error(
      `Failed to parse streamed tool output (${jsonToParse.length} bytes). ` +
      (stopReason === 'max_tokens' || stopReason === 'length'
        ? 'Response was truncated — try reducing input size.'
        : 'AI returned malformed output. Try again.')
    );
  }

  onProgress?.({
    accumulatedBytes: jsonToParse.length,
    hasContent: true,
    stopReason,
  });

  return { result, stopReason };
}

// Available AI Models
export interface AIModel {
  id: string;
  name: string;
  provider: 'claude' | 'openai';
  modelString: string;
  description: string;
  costTier: 'budget' | 'standard' | 'premium';
  maxTokens: number;
}

export const AI_MODELS: AIModel[] = [
  // Claude Models
  {
    id: 'claude-opus',
    name: 'Claude Opus 4.5',
    provider: 'claude',
    modelString: 'claude-opus-4-5',
    description: 'Most capable - best for complex SOEs',
    costTier: 'premium',
    maxTokens: 16384
  },
  {
    id: 'claude-sonnet',
    name: 'Claude Sonnet 4.5',
    provider: 'claude',
    modelString: 'claude-sonnet-4-5',
    description: 'Balanced - good quality at lower cost',
    costTier: 'standard',
    maxTokens: 16384
  },
  {
    id: 'claude-haiku',
    name: 'Claude Haiku 4.5',
    provider: 'claude',
    modelString: 'claude-haiku-4-5',
    description: 'Fast & cheap - good for simple SOEs',
    costTier: 'budget',
    maxTokens: 16384  // Increased from 8192 to prevent truncation
  },
  // OpenAI Models
  {
    id: 'gpt-5.2',
    name: 'GPT-5.2',
    provider: 'openai',
    modelString: 'gpt-5.2',
    description: 'Most capable OpenAI model',
    costTier: 'premium',
    maxTokens: 16384
  },
  {
    id: 'gpt-5-mini',
    name: 'GPT-5 Mini',
    provider: 'openai',
    modelString: 'gpt-5-mini',
    description: 'Fast & affordable OpenAI option',
    costTier: 'budget',
    maxTokens: 16384
  }
];

// Get model by ID
export function getModelById(id: string): AIModel | undefined {
  return AI_MODELS.find(m => m.id === id);
}

/**
 * Normalize a model string for proxy compatibility.
 * Strips date suffixes (e.g. -20250929), provider prefixes (e.g. anthropic/),
 * and version suffixes (e.g. -latest) so the string matches whatever the
 * LiteLLM proxy team allowlist expects.
 *
 * Examples:
 *   "claude-sonnet-4-5-20250929"         → "claude-sonnet-4-5"
 *   "claude-haiku-4-5-20251001"          → "claude-haiku-4-5"
 *   "anthropic/claude-3-5-sonnet-20241022" → "claude-3-5-sonnet"
 *   "claude-3-5-sonnet-latest"           → "claude-3-5-sonnet"
 *   "gpt-5.2"                            → "gpt-5.2" (unchanged)
 */
export function normalizeModelString(model: string): string {
  let normalized = model;
  // Strip provider prefix  (e.g. "anthropic/")
  if (normalized.includes('/')) {
    normalized = normalized.split('/').pop()!;
  }
  // Strip date suffix  (e.g. "-20250929")
  normalized = normalized.replace(/-\d{8}$/, '');
  // Strip "-latest" suffix
  normalized = normalized.replace(/-latest$/, '');
  return normalized;
}

// ============================================================================
// MODEL-SPECIFIC TUNING
// ============================================================================

/**
 * Model-specific tuning parameters to optimize output quality
 */
export interface ModelTuning {
  // Temperature adjustments per task type
  temperatures: {
    research: number;    // Researcher agent
    draft: number;       // Drafter agent
    review: number;      // Reviewer agent
  };
  // Prompt modifications
  systemPromptPrefix: string;    // Prepended to system prompts
  systemPromptSuffix: string;    // Appended to system prompts
  jsonInstructions: string;      // Explicit JSON formatting guidance
  // Behavioral hints
  verbosityHint: 'concise' | 'balanced' | 'detailed';
  requiresExplicitJsonReminder: boolean;
}

/**
 * Model tuning configurations
 * Each model has optimized settings based on testing and model characteristics
 */
const MODEL_TUNING: Record<string, ModelTuning> = {
  // CLAUDE OPUS - Most capable, handles complexity well
  'claude-opus': {
    temperatures: {
      research: 0.5,   // Balanced analysis
      draft: 0.7,      // Creative but structured
      review: 0.3      // Consistent refinement
    },
    systemPromptPrefix: '',
    systemPromptSuffix: '',
    jsonInstructions: 'Respond with valid JSON only. No markdown formatting, no code blocks, no preamble.',
    verbosityHint: 'detailed',
    requiresExplicitJsonReminder: false
  },

  // CLAUDE SONNET - Good balance of quality and speed
  'claude-sonnet': {
    temperatures: {
      research: 0.4,   // Slightly more focused
      draft: 0.65,     // Slightly less creative variance
      review: 0.25     // More deterministic
    },
    systemPromptPrefix: '',
    systemPromptSuffix: '\n\nBe thorough but efficient in your analysis.',
    jsonInstructions: 'Respond with valid JSON only. No markdown, no code fences.',
    verbosityHint: 'balanced',
    requiresExplicitJsonReminder: false
  },

  // CLAUDE HAIKU - Fast but needs more guidance
  'claude-haiku': {
    temperatures: {
      research: 0.3,   // More deterministic for faster model
      draft: 0.5,      // Moderate creativity
      review: 0.2      // Very consistent
    },
    systemPromptPrefix: 'You are highly efficient and precise. ',
    systemPromptSuffix: '\n\nBe concise but complete. Every field must have meaningful content. Keep text fields brief to avoid truncation.',
    jsonInstructions: 'IMPORTANT: Respond with raw JSON only. No markdown code blocks. No text before or after the JSON object. Keep string values concise.',
    verbosityHint: 'concise',
    requiresExplicitJsonReminder: true
  },

  // GPT-5.2 - Most capable OpenAI model
  'gpt-5.2': {
    temperatures: {
      research: 0.6,   // GPT benefits from slightly higher temp
      draft: 0.75,     // Good creative range
      review: 0.35     // Consistent but flexible
    },
    systemPromptPrefix: '',
    systemPromptSuffix: '\n\nYou excel at structured output. Apply your full analytical capabilities.',
    jsonInstructions: 'CRITICAL: Output raw JSON only. Do NOT wrap in ```json blocks. Do NOT include any text before or after the JSON. Start directly with { and end with }.',
    verbosityHint: 'detailed',
    requiresExplicitJsonReminder: true  // GPT often adds markdown fencing
  },

  // GPT-5 MINI - Fast, needs explicit structure
  'gpt-5-mini': {
    temperatures: {
      research: 0.4,   // More focused for smaller model
      draft: 0.6,      // Moderate creativity
      review: 0.25     // Very consistent
    },
    systemPromptPrefix: 'You are precise and efficient. Follow instructions exactly. ',
    systemPromptSuffix: '\n\nBe concise. Focus on actionable content. Every JSON field must be populated. Keep text fields brief.',
    jsonInstructions: 'CRITICAL: Output ONLY raw JSON. No markdown, no code fences, no backticks, no explanation text. Start your response with { and end with }. Keep string values concise to avoid truncation.',
    verbosityHint: 'concise',
    requiresExplicitJsonReminder: true
  }
};

// Default tuning for unknown models
const DEFAULT_TUNING: ModelTuning = {
  temperatures: {
    research: 0.5,
    draft: 0.7,
    review: 0.3
  },
  systemPromptPrefix: '',
  systemPromptSuffix: '',
  jsonInstructions: 'Respond with valid JSON only.',
  verbosityHint: 'balanced',
  requiresExplicitJsonReminder: true
};

/**
 * Get tuning parameters for the active model
 */
export function getModelTuning(): ModelTuning {
  const modelId = getActiveModelId();
  return MODEL_TUNING[modelId] || DEFAULT_TUNING;
}

/**
 * Apply model-specific tuning to a system prompt
 */
function tuneSystemPrompt(basePrompt: string, taskType: 'research' | 'draft' | 'review'): string {
  const tuning = getModelTuning();
  const model = getActiveModel();
  
  let prompt = tuning.systemPromptPrefix + basePrompt + tuning.systemPromptSuffix;
  
  // Add verbosity hint based on model
  if (tuning.verbosityHint === 'concise') {
    prompt += '\n\nIMPORTANT: Be concise and focused. Avoid unnecessary elaboration.';
  } else if (tuning.verbosityHint === 'detailed') {
    prompt += '\n\nProvide comprehensive, detailed analysis.';
  }
  
  if (import.meta.env.DEV) console.log(`[AgentService] Tuned system prompt for ${model.name} (${taskType}): verbosity=${tuning.verbosityHint}`);
  return prompt;
}

/**
 * Apply model-specific tuning to a user prompt (mainly for JSON reminders)
 */
function tuneUserPrompt(basePrompt: string): string {
  const tuning = getModelTuning();
  
  if (tuning.requiresExplicitJsonReminder) {
    return basePrompt + `\n\n${tuning.jsonInstructions}`;
  }
  
  return basePrompt;
}

/**
 * Get the appropriate temperature for a task type
 */
function getTaskTemperature(taskType: 'research' | 'draft' | 'review'): number {
  const tuning = getModelTuning();
  const model = getActiveModel();
  const temp = tuning.temperatures[taskType];
  if (import.meta.env.DEV) console.log(`[AgentService] Temperature for ${model.name} (${taskType}): ${temp}`);
  return temp;
}

// ============================================================================
// API KEY MANAGEMENT
// ============================================================================

// API key storage
let claudeApiKey: string | null = null;
let openaiApiKey: string | null = null;
let allvueProxyKey: string | null = null;
let useProxyRouting: boolean = true;  // When true AND proxy key is set, route through proxy
let activeModelId: string = 'claude-opus';  // Default to best model

// Generation progress callback
export type ProgressCallback = (progress: GenerationProgress) => void;

export interface GenerationProgress {
  stage: 'preparing' | 'researching' | 'drafting' | 'reviewing' | 'assessing' | 'complete' | 'error';
  percent: number;
  message: string;
  currentItem?: string;
  totalItems?: number;
  currentIndex?: number;
  // Learning system additions
  confidence?: GenerationConfidence;
  qualityAssessment?: QualityAssessment;
}

// Research output from Agent 1
interface ResearchBrief {
  workItemAnalysis: string;
  suggestedPhase: string;
  keyRisks: string[];
  clientInputsNeeded: string[];
  technicalConsiderations: string;
  assumptionsValidated: string[];
  suggestedStepCount: number;
  hourDistribution: {
    discovery: number;
    configuration: number;
    testing: number;
    documentation: number;
  };
}

// Draft SOE from Agent 2
interface DraftSOE {
  title: string;
  description: string;
  phase: string;
  useCase: string;           // Business use case this SOE addresses
  userStories: string[];     // User stories in "As a... I want... So that..." format
  executionSteps: ExecutionStep[];
  totalHours: number;
}


/**
 * Set the Claude (Anthropic) API key
 */
export function setClaudeApiKey(key: string): void {
  claudeApiKey = key;
  if (import.meta.env.DEV) console.log('[AgentService] Claude API key set');
}

/**
 * Set the OpenAI API key
 */
export function setOpenAIApiKey(key: string): void {
  openaiApiKey = key;
  if (import.meta.env.DEV) console.log('[AgentService] OpenAI API key set');
}

/**
 * Set the Allvue proxy API key.
 * When configured AND useProxy is true, model calls route through proxy.int.allvue.ai.
 */
export function setAllvueProxyKey(key: string): void {
  allvueProxyKey = key || null;
  if (import.meta.env.DEV) console.log('[AgentService] Allvue proxy key', key ? 'set' : 'cleared');
}

/**
 * Toggle whether to route through the Allvue proxy or use direct API keys.
 * When false, calls use the direct Claude/OpenAI keys even if proxy key is stored.
 */
export function setUseProxy(enabled: boolean): void {
  useProxyRouting = enabled;
  if (import.meta.env.DEV) console.log('[AgentService] Proxy routing', enabled ? 'enabled' : 'disabled (using direct keys)');
}

/**
 * Check current proxy routing preference
 */
export function getUseProxy(): boolean {
  return useProxyRouting;
}

/**
 * Check if Allvue proxy is configured and ACTIVE (key set + routing enabled)
 */
export function hasAllvueProxy(): boolean {
  return !!allvueProxyKey && useProxyRouting;
}

/**
 * Discover which models the Allvue proxy exposes.
 * Calls GET /v1/models (OpenAI-compatible endpoint).
 * Returns array of model IDs or an error message.
 */
export async function discoverProxyModels(): Promise<{ models: string[]; raw: unknown } | { error: string }> {
  if (!allvueProxyKey) return { error: 'No proxy key configured' };

  const baseUrl = import.meta.env.DEV ? '/allvue-api' : 'https://proxy.int.allvue.ai';

  try {
    const response = await fetch(`${baseUrl}/v1/models`, {
      headers: { 'Authorization': `Bearer ${allvueProxyKey}` }
    });
    const text = await response.text();

    if (!response.ok) {
      return { error: `${response.status}: ${text.substring(0, 500)}` };
    }

    try {
      const json = JSON.parse(text);
      const models: string[] = (json.data || json.models || [])
        .map((m: { id?: string }) => m.id)
        .filter(Boolean);
      return { models, raw: json };
    } catch {
      return { error: `Non-JSON response: ${text.substring(0, 300)}` };
    }
  } catch (err) {
    return { error: `Network error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * ProbeResult — outcome of a single diagnostic test against the proxy.
 */
export interface ProbeResult {
  test: string;
  status: number | 'network-error';
  ok: boolean;
  body: string;
  headers?: Record<string, string>;
}

/**
 * Comprehensive diagnostic probe for the Allvue proxy.
 *
 * Systematically tests URL paths, auth formats, model strings, and minimal
 * payloads so we can determine what the proxy actually expects.  Each probe
 * logs full details and the aggregate result is returned to the UI.
 */
export async function probeProxy(): Promise<ProbeResult[]> {
  if (!allvueProxyKey) return [{ test: 'pre-check', status: 0, ok: false, body: 'No proxy key configured' }];

  const base = import.meta.env.DEV ? '/allvue-api' : 'https://proxy.int.allvue.ai';
  const results: ProbeResult[] = [];

  // Helper: run one probe and capture everything
  async function probe(
    testName: string,
    url: string,
    init: RequestInit
  ): Promise<ProbeResult> {
    try {
      const res = await fetch(url, init);
      const body = await res.text().catch(() => '');
      const hdrs: Record<string, string> = {};
      res.headers.forEach((v, k) => { hdrs[k] = v; });
      const result: ProbeResult = { test: testName, status: res.status, ok: res.ok, body: body.substring(0, 1000), headers: hdrs };
      console.log(`[Probe] ${testName}  →  ${res.status} ${res.ok ? 'OK' : 'FAIL'}  body: ${body.substring(0, 200)}`);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`[Probe] ${testName}  →  NETWORK ERROR: ${msg}`);
      return { test: testName, status: 'network-error', ok: false, body: msg };
    }
  }

  // 1. Health / root endpoint discovery
  results.push(await probe('GET /', `${base}/`, { headers: { 'Authorization': `Bearer ${allvueProxyKey}` } }));
  results.push(await probe('GET /health', `${base}/health`, { headers: { 'Authorization': `Bearer ${allvueProxyKey}` } }));
  results.push(await probe('GET /v1', `${base}/v1`, { headers: { 'Authorization': `Bearer ${allvueProxyKey}` } }));

  // 2. Model listing — different paths
  results.push(await probe('GET /v1/models (Bearer)', `${base}/v1/models`, {
    headers: { 'Authorization': `Bearer ${allvueProxyKey}` }
  }));
  results.push(await probe('GET /v1/models (api-key)', `${base}/v1/models`, {
    headers: { 'api-key': allvueProxyKey }
  }));
  results.push(await probe('GET /models', `${base}/models`, {
    headers: { 'Authorization': `Bearer ${allvueProxyKey}` }
  }));

  // 3. Chat completions — try common model string formats
  const modelVariants = [
    'claude-sonnet-4-5',
    'claude-haiku-4-5',
    'Claude',
  ];

  const minimalPayload = (model: string) => JSON.stringify({
    model,
    max_tokens: 50,
    temperature: 0,
    messages: [{ role: 'user', content: 'Say hello' }]
  });

  // Bearer auth chat completions
  for (const m of modelVariants) {
    results.push(await probe(`POST /v1/chat/completions model=${m}`, `${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${allvueProxyKey}` },
      body: minimalPayload(m)
    }));
    // Stop probing more models if we get a 200
    if (results[results.length - 1].ok) break;
  }

  // 4. Try api-key header instead of Bearer for one model
  if (!results.some(r => r.ok && r.test.includes('chat/completions'))) {
    results.push(await probe('POST /v1/chat/completions (api-key header)', `${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': allvueProxyKey },
      body: minimalPayload('claude-sonnet-4-5')
    }));
  }

  // 5. Azure-style path
  if (!results.some(r => r.ok && r.test.includes('chat/completions'))) {
    results.push(await probe('POST /openai/deployments/gpt-4o/chat/completions (Azure-style)', `${base}/openai/deployments/gpt-4o/chat/completions?api-version=2024-02-15-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': allvueProxyKey },
      body: minimalPayload('gpt-4o')
    }));
  }

  // 6. Anthropic native format through the proxy
  if (!results.some(r => r.ok && r.test.includes('chat/completions'))) {
    results.push(await probe('POST /v1/messages (Anthropic native)', `${base}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': allvueProxyKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-5',
        max_tokens: 50,
        messages: [{ role: 'user', content: 'Say hello' }]
      })
    }));
  }

  console.log('[Probe] === FULL RESULTS ===', JSON.stringify(results, null, 2));
  return results;
}

/**
 * Set the active AI model by ID
 */
export function setActiveModel(modelId: string): void {
  const model = getModelById(modelId);
  if (model) {
    activeModelId = modelId;
    if (import.meta.env.DEV) console.log('[AgentService] Active model set to:', model.name);
  } else {
    if (import.meta.env.DEV) console.warn('[AgentService] Unknown model ID:', modelId);
  }
}

/**
 * Get the active AI model ID
 */
export function getActiveModelId(): string {
  return activeModelId;
}

/**
 * Get the active AI model
 */
export function getActiveModel(): AIModel {
  return getModelById(activeModelId) || AI_MODELS[0];
}

/**
 * Check if the active model's provider has an API key configured.
 * Allvue proxy key satisfies all providers when proxy routing is enabled.
 */
export function hasActiveApiKey(): boolean {
  if (allvueProxyKey && useProxyRouting) return true;
  const model = getActiveModel();
  if (model.provider === 'claude') {
    return !!claudeApiKey;
  }
  return !!openaiApiKey;
}

// Legacy exports for backward compatibility
export type AIProvider = 'claude' | 'openai';

export function setAIProvider(provider: AIProvider): void {
  // Find the first model of this provider and set it
  const model = AI_MODELS.find(m => m.provider === provider);
  if (model) {
    setActiveModel(model.id);
  }
}

export function getAIProvider(): AIProvider {
  return getActiveModel().provider;
}

/**
 * Call Claude API
 */
async function callClaude(
  systemPrompt: string,
  userPrompt: string,
  temperature: number = 0.7,
  model?: AIModel
): Promise<string> {
  // Fall through to proxy if direct key missing but proxy is available and enabled
  if (!claudeApiKey && allvueProxyKey && useProxyRouting) {
    return callAllvueProxy(systemPrompt, userPrompt, temperature, model);
  }
  if (!claudeApiKey) {
    throw new Error('Claude API key not configured. Please set it in Settings.');
  }

  const activeModel = model || getActiveModel();
  
  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': claudeApiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: normalizeModelString(activeModel.modelString),
      max_tokens: activeModel.maxTokens,
      temperature,
      system: systemPrompt,
      messages: [
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: { message: 'Unknown error' } }));
    throw new Error(`Claude API Error (${response.status}): ${error.error?.message || JSON.stringify(error)}`);
  }

  const data = await response.json();
  return data.content[0]?.text || '';
}

/**
 * Call OpenAI API
 */
async function callOpenAI(
  systemPrompt: string,
  userPrompt: string,
  temperature: number = 0.7,
  model?: AIModel
): Promise<string> {
  // Fall through to proxy if direct key missing but proxy is available and enabled
  if (!openaiApiKey && allvueProxyKey && useProxyRouting) {
    return callAllvueProxy(systemPrompt, userPrompt, temperature, model);
  }
  if (!openaiApiKey) {
    throw new Error('OpenAI API key not configured. Please set it in Settings.');
  }

  const activeModel = model || getActiveModel();

  const response = await fetch(OPENAI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${openaiApiKey}`
    },
    body: JSON.stringify({
      model: normalizeModelString(activeModel.modelString),
      max_tokens: activeModel.maxTokens,
      temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: { message: 'Unknown error' } }));
    throw new Error(`OpenAI API Error (${response.status}): ${error.error?.message || JSON.stringify(error)}`);
  }

  const data = await response.json();
  return data.choices[0]?.message?.content || '';
}

/**
 * Call Allvue Proxy (OpenAI-compatible format for ALL models).
 * The proxy at proxy.int.allvue.ai handles routing to Claude/GPT backends.
 */
async function callAllvueProxy(
  systemPrompt: string,
  userPrompt: string,
  temperature: number = 0.7,
  model?: AIModel
): Promise<string> {
  if (!allvueProxyKey) {
    throw new Error('Mork proxy key not configured.');
  }

  const activeModel = model || getActiveModel();

  const payload = {
    model: normalizeModelString(activeModel.modelString),
    max_tokens: activeModel.maxTokens,
    temperature,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]
  };

  if (import.meta.env.DEV) {
    console.log(`[AgentService] Allvue proxy request → model: ${payload.model}, max_tokens: ${payload.max_tokens}, url: ${ALLVUE_PROXY_CHAT}`);
  }

  const response = await fetch(ALLVUE_PROXY_CHAT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${allvueProxyKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    // Read raw text first — proxy may return HTML, plain text, or JSON
    const rawBody = await response.text().catch(() => '');
    let message = '';
    try {
      const parsed = JSON.parse(rawBody);
      message = parsed.error?.message || parsed.message || parsed.detail || JSON.stringify(parsed);
    } catch {
      message = rawBody.substring(0, 500) || `HTTP ${response.status}`;
    }
    throw new Error(`Mork Proxy Error (${response.status}): ${message}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}

/**
 * Unified AI call - routes to active model's provider.
 * When Allvue proxy is configured, ALL calls route through it.
 */
async function callAI(
  systemPrompt: string,
  userPrompt: string,
  temperature: number = 0.7
): Promise<string> {
  const model = getActiveModel();

  try {
    // Allvue proxy takes priority when enabled — single endpoint for all models
    if (allvueProxyKey && useProxyRouting) {
      if (import.meta.env.DEV) console.log(`[AgentService] Calling ${model.name} via Allvue proxy...`);
      return await callAllvueProxy(systemPrompt, userPrompt, temperature, model);
    }

    if (import.meta.env.DEV) console.log(`[AgentService] Calling ${model.name} (${model.provider}) direct...`);

    if (model.provider === 'openai') {
      return await callOpenAI(systemPrompt, userPrompt, temperature, model);
    }
    return await callClaude(systemPrompt, userPrompt, temperature, model);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isBillingError(msg)) {
      return ollamaFallback(systemPrompt, userPrompt, temperature);
    }
    throw err;
  }
}

/**
 * Extract JSON from AI response (handles markdown code blocks, repairs common issues, recovers from truncation)
 */
function extractJSON<T>(text: string): T {
  if (import.meta.env.DEV) {
    console.log('[AgentService] Raw response length:', text.length);
    console.log('[AgentService] Response preview:', text.substring(0, 300));
  }

  let jsonStr = '';

  // Strategy 1: Try to find JSON in code blocks first
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlockMatch) {
    jsonStr = codeBlockMatch[1].trim();
    if (import.meta.env.DEV) console.log('[AgentService] Found JSON in code block');
  } else {
    // Strategy 2: Find raw JSON object - look for first { and try to find matching }
    const startIdx = text.indexOf('{');
    if (startIdx !== -1) {
      jsonStr = text.substring(startIdx);
      if (import.meta.env.DEV) console.log('[AgentService] Found raw JSON starting at index', startIdx);
    }
  }
  
  if (!jsonStr) {
    if (import.meta.env.DEV) console.error('[AgentService] No JSON found in response:', text.substring(0, 500));
    throw new Error('No valid JSON found in response');
  }
  
  // Try parsing as-is first
  try {
    return JSON.parse(jsonStr);
  } catch (firstError) {
    if (import.meta.env.DEV) {
      console.log('[AgentService] First parse failed, attempting repairs...');
      console.log('[AgentService] Parse error:', firstError instanceof Error ? firstError.message : 'Unknown');
    }
  }
  
  // ============ REPAIR PIPELINE ============
  
  // Repair Step 1: Remove any trailing text after the JSON (common with GPT)
  // Find the last } that could be the end of our JSON
  let braceCount = 0;
  let lastValidEnd = -1;
  for (let i = 0; i < jsonStr.length; i++) {
    if (jsonStr[i] === '{') braceCount++;
    if (jsonStr[i] === '}') {
      braceCount--;
      if (braceCount === 0) {
        lastValidEnd = i + 1;
      }
    }
  }
  if (lastValidEnd > 0 && lastValidEnd < jsonStr.length) {
    if (import.meta.env.DEV) console.log('[AgentService] Trimming trailing content after position', lastValidEnd);
    jsonStr = jsonStr.substring(0, lastValidEnd);
  }
  
  // Try parsing after trim
  try {
    return JSON.parse(jsonStr);
  } catch (e) {
    // Continue with more repairs
  }
  
  // Repair Step 2: Remove trailing commas before ] or }
  jsonStr = jsonStr.replace(/,\s*([\]\}])/g, '$1');
  
  // Repair Step 3: Count and balance brackets for truncated responses
  const openBraces = (jsonStr.match(/\{/g) || []).length;
  const closeBraces = (jsonStr.match(/\}/g) || []).length;
  const openBrackets = (jsonStr.match(/\[/g) || []).length;
  const closeBrackets = (jsonStr.match(/\]/g) || []).length;
  
  if (import.meta.env.DEV) console.log(`[AgentService] Bracket count: { ${openBraces}/${closeBraces} } [ ${openBrackets}/${closeBrackets} ]`);

  // If unbalanced, response was likely truncated
  if (openBrackets > closeBrackets || openBraces > closeBraces) {
    if (import.meta.env.DEV) console.log('[AgentService] Detected truncation, attempting recovery...');
    
    // Remove incomplete last element (likely truncated mid-string)
    // Look for last complete object in an array
    jsonStr = jsonStr.replace(/,\s*\{[^}]*$/g, '');  // Remove incomplete object at end
    jsonStr = jsonStr.replace(/,\s*"[^"]*$/g, '');    // Remove incomplete string at end
    jsonStr = jsonStr.replace(/,\s*$/g, '');          // Remove trailing comma
    
    // Close open brackets
    const newOpenBrackets = (jsonStr.match(/\[/g) || []).length;
    const newCloseBrackets = (jsonStr.match(/\]/g) || []).length;
    const newOpenBraces = (jsonStr.match(/\{/g) || []).length;
    const newCloseBraces = (jsonStr.match(/\}/g) || []).length;
    
    for (let i = 0; i < newOpenBrackets - newCloseBrackets; i++) {
      jsonStr += ']';
    }
    for (let i = 0; i < newOpenBraces - newCloseBraces; i++) {
      jsonStr += '}';
    }
  }
  
  // Repair Step 4: Final trailing comma cleanup
  jsonStr = jsonStr.replace(/,\s*([\]\}])/g, '$1');
  
  // Try parsing again
  try {
    const result = JSON.parse(jsonStr);
    if (import.meta.env.DEV) console.log('[AgentService] Repair successful!');
    return result;
  } catch (secondError) {
    if (import.meta.env.DEV) {
      console.error('[AgentService] Second parse failed after repairs');
      console.error('[AgentService] Repaired JSON (first 500 chars):', jsonStr.substring(0, 500));
      console.error('[AgentService] Repaired JSON (last 300 chars):', jsonStr.substring(Math.max(0, jsonStr.length - 300)));
    }
  }
  
  // ============ PARTIAL RECOVERY ============
  // Try to extract just executionSteps array if present
  if (import.meta.env.DEV) console.log('[AgentService] Attempting partial recovery...');
  
  const titleMatch = jsonStr.match(/"title"\s*:\s*"([^"]+)"/);
  const descMatch = jsonStr.match(/"description"\s*:\s*"([^"]+)"/);
  const phaseMatch = jsonStr.match(/"phase"\s*:\s*"([^"]+)"/);
  const hoursMatch = jsonStr.match(/"totalHours"\s*:\s*(\d+)/);
  
  // Try to extract executionSteps
  const stepsStartMatch = jsonStr.match(/"executionSteps"\s*:\s*\[/);
  if (stepsStartMatch) {
    const stepsStart = jsonStr.indexOf(stepsStartMatch[0]) + stepsStartMatch[0].length;
    const stepsContent = jsonStr.substring(stepsStart);
    
    // Find complete step objects
    const steps: unknown[] = [];
    let depth = 0;
    let stepStart = -1;
    
    for (let i = 0; i < stepsContent.length; i++) {
      if (stepsContent[i] === '{') {
        if (depth === 0) stepStart = i;
        depth++;
      } else if (stepsContent[i] === '}') {
        depth--;
        if (depth === 0 && stepStart !== -1) {
          try {
            const stepStr = stepsContent.substring(stepStart, i + 1);
            const step = JSON.parse(stepStr);
            steps.push(step);
          } catch (e) {
            // Skip malformed step
          }
          stepStart = -1;
        }
      }
    }
    
    if (steps.length > 0) {
      if (import.meta.env.DEV) console.log(`[AgentService] Partial recovery: extracted ${steps.length} steps`);
      return {
        title: titleMatch?.[1] || 'Recovered SOE',
        description: descMatch?.[1] || 'Partially recovered from truncated response',
        phase: phaseMatch?.[1] || 'configuration',
        useCase: '',
        userStories: [],
        executionSteps: steps,
        totalHours: hoursMatch ? parseInt(hoursMatch[1]) : steps.reduce((sum: number, s: any) => sum + (s.hours || 2), 0)
      } as T;
    }
  }
  
  throw new Error(`JSON Parse error: Response may have been truncated. Try using a more capable model (Sonnet or Opus).`);
}

/**
 * AGENT 1: Researcher
 * Analyzes the custom work item and context to create a research brief
 */
async function runResearcher(
  workItem: CustomWorkItem,
  sowContext: SOWImportState,
  skills: SkillMatch[],
  onProgress: ProgressCallback
): Promise<ResearchBrief> {
  onProgress({
    stage: 'researching',
    percent: 15,
    message: 'Analyzing work item and gathering context...'
  });

  const skillContext = buildSkillContext(skills);
  
  const baseSystemPrompt = `You are an Expert Implementation Researcher at Allvue Systems.
Your job is to analyze custom work items and create a research brief that will guide the drafting of an ULTIMATE-quality implementation playbook.

You have deep knowledge of:
- Allvue products (Private Debt, Investment Accounting, Public Credit, Nexius)
- Implementation methodology and best practices
- Common client requirements and challenges
- Technical architecture and integrations

${skillContext}`;

  // Apply model-specific tuning
  const systemPrompt = tuneSystemPrompt(baseSystemPrompt, 'research');

  // Build per-item context from SOW extraction
  const itemRisks = workItem.risks?.length ? workItem.risks.map(sanitizePromptInput).join('\n- ') : 'None specified in SOW';
  const itemAssumptions = workItem.assumptions?.length ? workItem.assumptions.map(sanitizePromptInput).join('\n- ') : 'None specified in SOW';
  const itemDependencies = workItem.dependencies?.length ? workItem.dependencies.map(sanitizePromptInput).join('\n- ') : 'None specified';
  const itemAcceptanceCriteria = workItem.acceptanceCriteria?.length ? workItem.acceptanceCriteria.map(sanitizePromptInput).join('\n- ') : 'None specified';

  const userPrompt = `Analyze this custom work item and create a research brief:

## CUSTOM WORK ITEM
Name: ${sanitizePromptInput(workItem.name)}
Description: ${sanitizePromptInput(workItem.description)}
Effort Estimate: ${workItem.effortDays} days (${workItem.effortDays * 8} hours)
Cost: ${workItem.cost?.toLocaleString() || '0'}
Priority: ${workItem.priority}
Third Parties: ${workItem.thirdParties.map(sanitizePromptInput).join(', ') || 'None specified'}

## PER-ITEM CONTEXT FROM SOW (CRITICAL - Use this information)
Risks Specific to This Item:
- ${itemRisks}

Assumptions Specific to This Item:
- ${itemAssumptions}

Dependencies:
- ${itemDependencies}

Acceptance Criteria:
- ${itemAcceptanceCriteria}

## PROJECT CONTEXT
Client: ${sowContext.client.name}
Products in Scope: ${sowContext.mappedProducts.filter(p => p.selected).map(p => p.sowName).join(', ')}
Integrations: ${sowContext.mappedIntegrations.filter(i => i.selected).map(i => i.sowName).join(', ')}
Out of Scope: ${sowContext.outOfScope.join('; ') || 'None specified'}
Global Assumptions: ${sowContext.assumptions.join('; ') || 'None specified'}
Global Risks: ${sowContext.globalRisks?.join('; ') || 'None specified'}

## DATA FLOWS
${sowContext.dataFlows.map(df => `- ${df.thirdParty}: ${df.direction} (${df.frequency}) - ${df.purpose}`).join('\n') || 'None specified'}

## YOUR TASK
Create a research brief that will guide the Drafter agent. Respond with JSON only:

{
  "workItemAnalysis": "Clear description of what this work item entails and its business purpose",
  "suggestedPhase": "discovery|environment|configuration|data-migration|integration|testing|uat|training|go-live|hypercare",
  "keyRisks": ["risk1", "risk2", "risk3"],
  "clientInputsNeeded": ["input1", "input2"],
  "technicalConsiderations": "Technical factors to consider during implementation",
  "assumptionsValidated": ["Which SOW assumptions apply to this work item"],
  "suggestedStepCount": 5,
  "hourDistribution": {
    "discovery": 20,
    "configuration": 50,
    "testing": 20,
    "documentation": 10
  }
}`;

  // Apply model-specific tuning to user prompt and get tuned temperature
  const tunedUserPrompt = tuneUserPrompt(userPrompt);
  const temperature = getTaskTemperature('research');
  
  const response = await callAI(systemPrompt, tunedUserPrompt, temperature);
  return extractJSON<ResearchBrief>(response);
}

/**
 * AGENT 2: Drafter
 * Creates detailed execution steps based on research brief
 * UPDATED: v2.0 with ULTIMATE quality requirements, gold standard example, and expanded schema
 */
async function runDrafter(
  workItem: CustomWorkItem,
  researchBrief: ResearchBrief,
  sowContext: SOWImportState,
  skills: SkillMatch[],
  onProgress: ProgressCallback
): Promise<DraftSOE> {
  onProgress({
    stage: 'drafting',
    percent: 45,
    message: 'Generating detailed execution steps...'
  });

  const skillContext = buildSkillContext(skills);
  const totalHours = workItem.effortDays * 8;

  const baseSystemPrompt = `You are an Expert Implementation Drafter at Allvue Systems with deep expertise in:
- Allvue products: Private Debt/Everest Front Office, Investment Accounting, Public Credit, Nexius Data Platform
- B2B integration architecture: SFTP listeners, extraction packages, CSV/XML handlers, XSLT transformations, generic imports
- Everest database schema: Asset, Portfolio, Trade, Credit, Company tables; DataObjectBizIdentifier for cross-system matching
- Workflow engine: VOS/CVOS validation rules, XPath expressions, workflow step configuration
- Data sources: SQL function data sources, composite data sources, caching, API roles
- UI configuration: Data panels, hub management, dashboard widgets, chart views

Your job is to create ULTIMATE-quality execution steps that a consultant can follow without asking clarifying questions.

${CORE_ULTIMATE_SKILL}

${skillContext}`;

  // Apply model-specific tuning
  const systemPrompt = tuneSystemPrompt(baseSystemPrompt, 'draft');

  // Gold standard example step showing the EXACT level of detail required
  const goldStandardExample = `
## GOLD STANDARD — Every Step Must Match This Quality Level

Here is ONE complete step showing the EXACT level of detail required for EVERY step you generate:

{
  "num": 1,
  "action": "Configure SFTP Listener for Data Feed",
  "description": "Set up B2B SFTP listener to connect to the third-party SFTP server for automated daily file retrieval.",
  "hours": 4,
  "responsible": "TL",
  "valueDriver": "AUTO",
  "navigationPath": "Everest Thick Client → Tools → B2B Activities → Configuration → Listeners Manager",
  "tools": "Everest Thick Client, SFTP client (WinSCP) for connectivity testing",
  "prerequisites": "SFTP credentials received from client; Network connectivity confirmed from Everest app server to SFTP endpoint on port 22; B2B Windows Service (BMS.LTD.B2B.Services.Windows) running on app server",
  "instructions": "1. Navigate to Everest Thick Client → Tools → B2B Activities → Configuration → Listeners Manager\\n2. Click Add New Listener (+ icon)\\n3. Complete all fields per the field table below\\n4. Click Save (disk icon)\\n5. Click Test Connection to verify SFTP connectivity\\n6. If test passes, click Reload B2B Settings to activate the listener\\n7. Verify listener appears in B2B Activity Monitor with Connected status",
  "fieldTable": [
    {"field": "Name", "value": "[Source]_SFTP_Listener", "notes": "Convention: [Source]_SFTP_Listener"},
    {"field": "CodeName", "value": "[Source]_SFTP_Listener", "notes": "Must match Name field exactly"},
    {"field": "Type", "value": "SFTP", "notes": "Select SFTP from dropdown — not FTP or FTPS"},
    {"field": "Host", "value": "[From client]", "notes": "Exact hostname from third party — confirm with client"},
    {"field": "Port", "value": "22", "notes": "Standard SFTP port"},
    {"field": "PollingInterval", "value": "300", "notes": "300 seconds (5 min) — balances timeliness vs server load"}
  ],
  "expectedResult": "Listener appears in Listeners Manager with green Connected status. Test Connection returns success. B2B Activity Monitor shows the listener polling during the configured window.",
  "outputs": "Configured and tested SFTP listener; Listener name documented for extraction package reference",
  "checkpoint": "1. Listener shows Connected in B2B Activity Monitor\\n2. Test Connection succeeds\\n3. SQL verification:\\nSELECT ID, Name, CodeName, Type, UserId, PollingInterval FROM B2B.Listener WHERE CodeName = '[Source]_SFTP_Listener'",
  "troubleshooting": [
    {"issue": "Connection refused on Test Connection", "cause": "Firewall blocking outbound port 22 from Everest app server", "solution": "Request client IT to whitelist SFTP hostname and port 22 in outbound firewall rules from Everest app server IP"},
    {"issue": "Authentication failed", "cause": "Incorrect credentials or IP not whitelisted at third party", "solution": "Verify credentials with client; some vendors require IP whitelisting — confirm Everest server public IP is registered"},
    {"issue": "Listener shows Disconnected after save", "cause": "B2B Windows Service not running or not reloaded", "solution": "Check Windows Services for BMS.LTD.B2B.Services.Windows — must be Running. Click Reload B2B Settings. If still disconnected, restart the B2B service."}
  ]
}

EVERY step you generate must have this level of detail. Steps missing fieldTable, troubleshooting, or navigationPath are NOT acceptable.`;

  const userPrompt = `Create ULTIMATE-quality detailed execution steps for this custom work item:

## WORK ITEM
Name: ${sanitizePromptInput(workItem.name)}
Description: ${sanitizePromptInput(workItem.description)}
Total Hours: ${totalHours}h (${workItem.effortDays} days)

## RESEARCH BRIEF
Analysis: ${sanitizePromptInput(researchBrief.workItemAnalysis)}
Phase: ${researchBrief.suggestedPhase}
Key Risks: ${researchBrief.keyRisks.map(sanitizePromptInput).join(', ')}
Client Inputs Needed: ${researchBrief.clientInputsNeeded.map(sanitizePromptInput).join(', ')}
Technical Considerations: ${sanitizePromptInput(researchBrief.technicalConsiderations)}
Suggested Steps: ${researchBrief.suggestedStepCount}

Hour Distribution Target:
- Discovery/Analysis: ${researchBrief.hourDistribution.discovery}%
- Configuration/Build: ${researchBrief.hourDistribution.configuration}%
- Testing: ${researchBrief.hourDistribution.testing}%
- Documentation: ${researchBrief.hourDistribution.documentation}%

## PROJECT CONTEXT
Client: ${sanitizePromptInput(sowContext.client.name)}
Global Assumptions: ${sowContext.assumptions.map(sanitizePromptInput).join('; ')}

## SOW-SPECIFIED CONTEXT FOR THIS ITEM
Risks from SOW: ${workItem.risks?.map(sanitizePromptInput).join('; ') || 'None'}
Assumptions from SOW: ${workItem.assumptions?.map(sanitizePromptInput).join('; ') || 'None'}
Dependencies: ${workItem.dependencies?.map(sanitizePromptInput).join('; ') || 'None'}
Acceptance Criteria: ${workItem.acceptanceCriteria?.map(sanitizePromptInput).join('; ') || 'None'}

${goldStandardExample}

## YOUR TASK
Create ${researchBrief.suggestedStepCount} detailed execution steps. Total hours MUST equal ${totalHours}.
Each step MUST have ALL fields populated with real, actionable content including:
- navigationPath (exact click path)
- fieldTable (array of 3+ field configurations)
- troubleshooting (array of 3+ issues with causes and solutions)
- expectedResult (specific verifiable outcome)
- valueDriver (TIME|COST|AUTO|VIS|RISK|REV|FOUND)

Respond with JSON only (no markdown fences):
{
  "title": "SOE title based on work item",
  "description": "Comprehensive description of what this SOE accomplishes",
  "phase": "${researchBrief.suggestedPhase}",
  "useCase": "Business use case: Describe the business problem this solves and the value it delivers",
  "userStories": [
    "As a [Portfolio Manager], I want [specific capability], so that [business benefit]",
    "As a [Operations User], I want [specific capability], so that [business benefit]"
  ],
  "executionSteps": [
    {
      "num": 1,
      "action": "Clear actionable task name (verb + object)",
      "description": "Detailed explanation of what this step accomplishes",
      "hours": X.X,
      "responsible": "TL|Consultant|PM|Client|DBA",
      "valueDriver": "TIME|COST|AUTO|VIS|RISK|REV|FOUND",
      "navigationPath": "Exact → Click → Path → To → Screen",
      "tools": "Specific tools and systems used",
      "prerequisites": "What must be done before THIS step",
      "instructions": "Numbered sub-steps with specific field names and actions",
      "fieldTable": [
        {"field": "Field Name", "value": "Exact Value", "notes": "Why this value / where it comes from"}
      ],
      "expectedResult": "Specific verifiable outcome with SQL or UI verification",
      "outputs": "Deliverables produced by this step",
      "checkpoint": "Verification method including SQL queries where applicable",
      "troubleshooting": [
        {"issue": "What goes wrong", "cause": "Root cause", "solution": "Exact fix"}
      ],
      "criticalNotes": "Warnings, gotchas, or special considerations",
      "commonIssues": "Summary of known problems (also detailed in troubleshooting array)"
    }
  ],
  "totalHours": ${totalHours}
}

CRITICAL RULES:
- Generate ${researchBrief.suggestedStepCount} steps covering the full implementation lifecycle
- Step hours MUST sum to ${totalHours} total hours — distribute proportionally
- EVERY step MUST have navigationPath, fieldTable (3+ entries), troubleshooting (3+ entries), expectedResult, and valueDriver
- Use TL (Technical Lead) as default responsible unless step requires client input or specific role
- NEVER use placeholder text like "TBD", "See notes", "As needed", or "Configure as required"`;

  // Apply model-specific tuning to user prompt and get tuned temperature
  const tunedUserPrompt = tuneUserPrompt(userPrompt);
  const temperature = getTaskTemperature('draft');
  
  const response = await callAI(systemPrompt, tunedUserPrompt, temperature);
  return extractJSON<DraftSOE>(response);
}

/**
 * AGENT 3: Reviewer
 * Validates and improves the draft SOE to meet ULTIMATE quality standards
 * UPDATED: v2.0 with explicit ULTIMATE quality validation checklist
 */
async function runReviewer(
  workItem: CustomWorkItem,
  draftSOE: DraftSOE,
  researchBrief: ResearchBrief,
  onProgress: ProgressCallback
): Promise<DraftSOE> {
  onProgress({
    stage: 'reviewing',
    percent: 75,
    message: 'Reviewing and polishing output...'
  });

  const totalHours = workItem.effortDays * 8;

  const baseSystemPrompt = `You are an Expert Implementation Reviewer at Allvue Systems.
Your job is to review draft SOEs and ensure they meet ULTIMATE quality standards.

${CORE_ULTIMATE_SKILL}

## ULTIMATE QUALITY CHECKLIST (ALL Required)

### For Every Step — Verify These Fields Exist and Have Meaningful Content:
1. ✓ navigationPath - Exact click-by-click path (not "Open the tool")
2. ✓ fieldTable - Array with 3+ field/value/notes objects (not empty or generic)
3. ✓ troubleshooting - Array with 3+ issue/cause/solution objects
4. ✓ expectedResult - Specific verifiable outcome with SQL or UI verification
5. ✓ valueDriver - One of TIME|COST|AUTO|VIS|RISK|REV|FOUND
6. ✓ prerequisites - Specific, verifiable conditions (not "Previous step complete")
7. ✓ instructions - Numbered sub-steps with field names (not "Configure as needed")
8. ✓ checkpoint - How to verify, including SQL queries where applicable

### Overall SOE:
9. ✓ Hours sum to target (±10% acceptable)
10. ✓ useCase - Business problem and value delivered
11. ✓ userStories - At least 2 in "As a... I want... So that..." format
12. ✓ No placeholder text (TBD, See notes, As needed, Per requirements)
13. ✓ Professional, consultant-ready language

## CORRECTION RULES
- If fieldTable is missing or has <3 entries: ADD specific field configurations
- If troubleshooting is missing or has <3 entries: ADD common issues consultants face
- If navigationPath is vague: REPLACE with exact Menu → Submenu → Tab → Button path
- If instructions say "Configure settings": EXPAND with specific field names and values
- If checkpoint says "Verify completion": ADD SQL query or specific UI verification`;

  // Apply model-specific tuning
  const systemPrompt = tuneSystemPrompt(baseSystemPrompt, 'review');

  const userPrompt = `Review and improve this draft SOE to meet ULTIMATE quality standards:

## TARGET
Work Item: ${sanitizePromptInput(workItem.name)}
Target Hours: ${totalHours}h
Suggested Phase: ${researchBrief.suggestedPhase}

## DRAFT SOE
${JSON.stringify(draftSOE, null, 2)}

## YOUR TASK
Review EVERY step against the ULTIMATE quality checklist and fix issues:

1. **navigationPath**: If missing or vague, add exact click path
2. **fieldTable**: If missing or <3 entries, add specific field configurations
3. **troubleshooting**: If missing or <3 entries, add common issues with causes and solutions
4. **expectedResult**: If missing or vague, add specific verifiable outcome
5. **valueDriver**: If missing, add appropriate value (TIME|COST|AUTO|VIS|RISK|REV|FOUND)
6. **Hours**: Adjust if total doesn't match target (${totalHours}h)
7. **Instructions**: Expand vague language into numbered sub-steps with field names
8. **Checkpoints**: Add SQL verification queries where database changes occur

Return the improved SOE as JSON (same structure as input).
If a step is missing critical fields, ADD them — do not leave gaps.

Respond with JSON only (no markdown fences).`;

  // Apply model-specific tuning to user prompt and get tuned temperature
  const tunedUserPrompt = tuneUserPrompt(userPrompt);
  const temperature = getTaskTemperature('review');
  
  const response = await callAI(systemPrompt, tunedUserPrompt, temperature);
  return extractJSON<DraftSOE>(response);
}

/**
 * Generate a single ULTIMATE-quality Custom SOE
 * Enhanced with Learning System integration (confidence scoring + quality assessment)
 */
export async function generateUltimateSOE(
  workItem: CustomWorkItem,
  sowContext: SOWImportState,
  onProgress: ProgressCallback
): Promise<CustomSOE> {
  try {
    // 1. Prepare - Load relevant skills
    onProgress({
      stage: 'preparing',
      percent: 5,
      message: 'Loading relevant skills...'
    });

    const productsInScope = sowContext.mappedProducts
      .filter(p => p.selected)
      .map(p => p.platformId);

    const skills = await findRelevantSkills(
      workItem.name,
      workItem.description,
      productsInScope,
      10  // Include more skills for comprehensive context
    );

    // 1b. Assess generation confidence BEFORE generating
    const model = getActiveModel();
    let preGenerationConfidence: GenerationConfidence | undefined;
    try {
      preGenerationConfidence = await assessGenerationConfidence(
        workItem,
        sowContext,
        skills,
        model.modelString
      );
      if (import.meta.env.DEV) console.log('[AgentService] Pre-generation confidence:', preGenerationConfidence.overall, preGenerationConfidence.score);

      // Report confidence to progress callback
      onProgress({
        stage: 'preparing',
        percent: 10,
        message: `Confidence: ${preGenerationConfidence.overall} (${preGenerationConfidence.score}%)`,
        confidence: preGenerationConfidence
      });

      // Log warnings if confidence is low
      if (preGenerationConfidence.warnings.length > 0) {
        if (import.meta.env.DEV) console.log('[AgentService] Confidence warnings:', preGenerationConfidence.warnings);
      }
    } catch (confError) {
      if (import.meta.env.DEV) console.warn('[AgentService] Confidence assessment failed:', confError);
    }

    // 2. Research
    const researchBrief = await runResearcher(workItem, sowContext, skills, onProgress);
    if (import.meta.env.DEV) console.log('[AgentService] Research brief:', researchBrief);

    // 3. Draft
    const draftSOE = await runDrafter(workItem, researchBrief, sowContext, skills, onProgress);
    if (import.meta.env.DEV) console.log('[AgentService] Draft SOE:', draftSOE.title, draftSOE.executionSteps.length, 'steps');

    // 4. Review
    const finalSOE = await runReviewer(workItem, draftSOE, researchBrief, onProgress);
    if (import.meta.env.DEV) console.log('[AgentService] Final SOE:', finalSOE.title, finalSOE.executionSteps.length, 'steps');

    // 5. Assess quality of the generated SOE
    onProgress({
      stage: 'assessing',
      percent: 90,
      message: 'Assessing output quality...'
    });

    let qualityAssessment: QualityAssessment | undefined;
    try {
      // Create a minimal CustomSOE-compatible object for quality assessment
      const tempSOE = {
        soeId: 'temp',
        title: finalSOE.title,
        description: finalSOE.description,
        phase: finalSOE.phase,
        productId: 'custom',
        estimatedHours: finalSOE.totalHours || workItem.effortDays * 8,
        executionSteps: finalSOE.executionSteps,
        status: 'draft' as const,
        sourceCustomWork: workItem.name,
        isDirectFromSOW: true,
        confidence: { level: 'AI-GENERATED', score: 0.85, factors: {} }
      };
      qualityAssessment = assessSOEQuality(tempSOE as CustomSOE);
      if (import.meta.env.DEV) console.log('[AgentService] Quality assessment:', qualityAssessment.overallTier, qualityAssessment.score);

      // Report quality to progress callback
      onProgress({
        stage: 'assessing',
        percent: 95,
        message: `Quality: ${qualityAssessment.overallTier} (${qualityAssessment.score}%)`,
        qualityAssessment
      });
    } catch (qualError) {
      if (import.meta.env.DEV) console.warn('[AgentService] Quality assessment failed:', qualError);
    }

    // 6. Build CustomSOE object
    onProgress({
      stage: 'complete',
      percent: 100,
      message: 'Generation complete!',
      confidence: preGenerationConfidence,
      qualityAssessment
    });

    const soeId = `CUSTOM-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    // Calculate confidence score from learning system or fallback
    const confidenceScore = preGenerationConfidence?.score
      ? preGenerationConfidence.score / 100
      : 0.85;

    const confidenceLevel = preGenerationConfidence?.overall === 'high'
      ? 'AI-HIGH-CONFIDENCE'
      : preGenerationConfidence?.overall === 'medium'
        ? 'AI-GENERATED'
        : 'AI-LOW-CONFIDENCE';

    return {
      soeId,
      title: finalSOE.title,
      description: finalSOE.description,
      phase: finalSOE.phase,
      productId: 'custom',
      estimatedHours: finalSOE.totalHours || workItem.effortDays * 8,
      useCase: finalSOE.useCase || '',
      userStories: finalSOE.userStories || [],
      executionSteps: finalSOE.executionSteps.map((step, idx) => ({
        ...step,
        num: idx + 1,
        hours: step.hours || 2,
        responsible: step.responsible || 'Consultant'
      })),
      predictabilityTier: 3,  // Custom = lower predictability
      status: 'approved',  // FIX v10.5.0: Auto-approve AI-generated SOEs
      sourceCustomWork: workItem.name,
      isDirectFromSOW: true,
      confidence: {
        level: confidenceLevel,
        score: confidenceScore,
        factors: {
          skillsAvailable: skills.length > 0,
          contextRich: !!workItem.description,
          hoursRealistic: finalSOE.totalHours === workItem.effortDays * 8,
          // Learning system factors
          skillCoverage: preGenerationConfidence?.factors.skillCoverage,
          historicalAccuracy: preGenerationConfidence?.factors.historicalAccuracy,
          exampleSimilarity: preGenerationConfidence?.factors.exampleSimilarity
        },
        warnings: preGenerationConfidence?.warnings || []
      },
      // Quality assessment from learning system
      qualityAssessment: qualityAssessment ? {
        tier: qualityAssessment.overallTier,
        score: qualityAssessment.score,
        missingFields: qualityAssessment.stepAssessments.flatMap(s => s.missingFields),
        suggestions: qualityAssessment.suggestions
      } : undefined,
      // Metadata for feedback capture
      generationMetadata: {
        modelUsed: model.modelString,
        skillsUsed: skills.map(s => s.skill.id),
        generatedAt: new Date().toISOString(),
        preConfidenceScore: preGenerationConfidence?.score,
        postQualityScore: qualityAssessment?.score
      },
      // Preserve SOW context for reference and traceability
      sowContext: {
        risks: workItem.risks || [],
        assumptions: workItem.assumptions || [],
        dependencies: workItem.dependencies || [],
        acceptanceCriteria: workItem.acceptanceCriteria || [],
        effortDays: workItem.effortDays,
        cost: workItem.cost || 0
      }
    };
  } catch (error) {
    onProgress({
      stage: 'error',
      percent: 0,
      message: `Generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    });
    throw error;
  }
}

/**
 * Generate ULTIMATE SOEs for multiple work items (batch mode)
 */
export async function generateUltimateSOEBatch(
  workItems: CustomWorkItem[],
  sowContext: SOWImportState,
  onProgress: ProgressCallback
): Promise<{ successful: CustomSOE[]; failed: { item: CustomWorkItem; error: string }[] }> {
  const successful: CustomSOE[] = [];
  const failed: { item: CustomWorkItem; error: string }[] = [];

  for (let i = 0; i < workItems.length; i++) {
    const workItem = workItems[i];
    
    onProgress({
      stage: 'preparing',
      percent: Math.round((i / workItems.length) * 100),
      message: `Processing item ${i + 1} of ${workItems.length}`,
      currentItem: workItem.name,
      totalItems: workItems.length,
      currentIndex: i
    });

    try {
      const soe = await generateUltimateSOE(
        workItem,
        sowContext,
        // Wrap progress to add batch context
        (progress) => {
          onProgress({
            ...progress,
            currentItem: workItem.name,
            totalItems: workItems.length,
            currentIndex: i,
            percent: Math.round(((i + progress.percent / 100) / workItems.length) * 100)
          });
        }
      );
      successful.push(soe);
    } catch (error) {
      failed.push({
        item: workItem,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }

    // Small delay between items to avoid rate limiting
    if (i < workItems.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  onProgress({
    stage: 'complete',
    percent: 100,
    message: `Batch complete: ${successful.length} succeeded, ${failed.length} failed`,
    totalItems: workItems.length
  });

  return { successful, failed };
}

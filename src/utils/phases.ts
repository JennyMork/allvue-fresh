/**
 * Canonical Phase Definitions
 *
 * Single source of truth for implementation phases across the platform.
 * Every SOE must use one of these phase IDs. All UI components, exports,
 * and services import from here — no hardcoded phase lists elsewhere.
 */

export interface Phase {
  id: string;       // Lowercase kebab-case key stored on SOE records
  name: string;     // Display name used in UI, exports, Jira
  order: number;    // Sort order (1 = first)
}

export const STANDARD_PHASES: Phase[] = [
  { id: 'project-initiation', name: 'Project Initiation',  order: 1 },
  { id: 'discovery',          name: 'Discovery',           order: 2 },
  { id: 'environment',        name: 'Environment Setup',   order: 3 },
  { id: 'configuration',      name: 'Configuration',       order: 4 },
  { id: 'data-migration',     name: 'Data Migration',      order: 5 },
  { id: 'integration',        name: 'Integration',         order: 6 },
  { id: 'testing',            name: 'Testing',             order: 7 },
  { id: 'uat',                name: 'UAT',                 order: 8 },
  { id: 'training',           name: 'Training',            order: 9 },
  { id: 'go-live',            name: 'Go-Live',             order: 10 },
  { id: 'hypercare',          name: 'Hypercare',           order: 11 },
];

/** Quick lookup: phase ID → Phase object */
export const PHASE_MAP: Record<string, Phase> = Object.fromEntries(
  STANDARD_PHASES.map(p => [p.id, p])
);

/** Quick lookup: phase ID → sort order (unknown phases sort last) */
export const PHASE_ORDER: Record<string, number> = Object.fromEntries(
  STANDARD_PHASES.map(p => [p.id, p.order])
);

/** Get display name for a phase ID, falling back to the raw ID */
export function getPhaseName(phaseId: string): string {
  return PHASE_MAP[phaseId]?.name || phaseId;
}

/** Sort SOEs by phase order */
export function sortByPhase<T extends { phase: string }>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    (PHASE_ORDER[a.phase] || 99) - (PHASE_ORDER[b.phase] || 99)
  );
}

/**
 * Normalize a raw phase string from legacy data to a standard phase ID.
 * Handles case variations, numbered prefixes, and product-specific names.
 */
export function normalizePhaseId(raw: string): string {
  if (!raw) return 'configuration';
  const lower = raw.toLowerCase().trim();

  // Already a standard ID
  if (PHASE_MAP[lower]) return lower;

  // Strip numbered prefix: "1 - Discovery" → "discovery"
  const stripped = lower.replace(/^\d+\s*[-–—]\s*/, '');
  if (PHASE_MAP[stripped]) return stripped;

  // Keyword mapping (order matters — more specific first)
  if (stripped.includes('project initiation') || stripped.includes('project init')) return 'project-initiation';
  if (stripped.includes('project closure') || stripped.includes('wrap up') || stripped.includes('wrap-up')) return 'hypercare';
  if (stripped.includes('phase gate')) return 'uat';
  if (stripped.includes('discovery') || stripped.includes('pre-')) return 'discovery';
  if (stripped.includes('environment') || stripped.includes('env')) return 'environment';
  if (stripped.includes('generic setup') || stripped.includes('user roles') || stripped.includes('security')) return 'configuration';
  if (stripped.includes('back office') || stripped.includes('backoffice')) return 'configuration';
  if (stripped.includes('platform configuration') || stripped.includes('config')) return 'configuration';
  if (stripped.includes('portfolio management') || stripped.includes('research management') || stripped.includes('trade order')) return 'configuration';
  if (stripped.includes('accounting job') || stripped.includes('reconcil')) return 'configuration';
  if (stripped.includes('data warehouse') || stripped.includes('data feed')) return 'integration';
  if (stripped.includes('data migr') || stripped.includes('data-migr') || stripped.includes('migration')) return 'data-migration';
  if (stripped.includes('integration') || stripped.includes('ongoing')) return 'integration';
  if (stripped.includes('qa') || stripped.includes('testing') || stripped.includes('test')) return 'testing';
  if (stripped.includes('uat deploy') || stripped.includes('uat &') || stripped.includes('uat')) return 'uat';
  if (stripped.includes('training') || stripped.includes('trn')) return 'training';
  if (stripped.includes('go-live') || stripped.includes('go live') || stripped.includes('golive')) return 'go-live';
  if (stripped.includes('hypercare') || stripped.includes('hyper-care')) return 'hypercare';
  if (stripped === 'implementation') return 'configuration';

  // Fallback
  return 'configuration';
}

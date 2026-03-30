/**
 * Skill Service
 *
 * Loads implementation skills from local database for AI-augmented SOE generation.
 * Skills contain best practices, templates, and domain knowledge that help
 * the AI agents generate ULTIMATE-quality playbooks.
 */

import { db } from './dataLayer';

// Skill structure in local database
export interface Skill {
  id: string;
  name: string;
  description: string;
  content: string;           // The actual skill instructions/knowledge
  category: 'playbook' | 'product' | 'technical' | 'process' | 'integration';
  tags: string[];            // For matching skills to work items (also handles 'keywords')
  productIds?: string[];     // Products this skill applies to
  priority?: number;         // Higher = more important
  version: string;
  lastUpdated: string;
}

// Skill matching result
export interface SkillMatch {
  skill: Skill;
  relevance: 'high' | 'medium' | 'low';
  matchedOn: string[];       // Which tags/keywords matched
}

// Cache for loaded skills
let skillCache: Skill[] | null = null;
let cacheTimestamp: number = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Load all skills from local database
 */
export async function loadAllSkills(): Promise<Skill[]> {
  // Return cache if valid
  if (skillCache && Date.now() - cacheTimestamp < CACHE_TTL) {
    console.log('[SkillService] Returning cached skills:', skillCache.length);
    return skillCache;
  }

  try {
    console.log('[SkillService] Loading skills from local DB...');
    const allSkills = await db.skills.toArray();

    const skills: Skill[] = allSkills.map((data: any) => ({
      id: String(data.skillId || ''),
      name: String(data.name || data.skillId || ''),
      description: String(data.description || ''),
      content: String(data.content || ''),
      category: String(data.category || 'technical') as Skill['category'],
      tags: (Array.isArray(data.tags) ? data.tags : Array.isArray(data.keywords) ? data.keywords : []) as string[],
      productIds: (Array.isArray(data.productIds) ? data.productIds : []) as string[],
      priority: typeof data.priority === 'number' ? data.priority : 5,
      version: String(data.version || '1.0'),
      lastUpdated: String(data.updatedAt || data.lastUpdated || new Date().toISOString())
    }));

    console.log('[SkillService] Loaded', skills.length, 'skills:', skills.map(s => s.id).join(', '));
    
    // Update cache
    skillCache = skills;
    cacheTimestamp = Date.now();
    
    return skills;
  } catch (error) {
    console.error('[SkillService] Failed to load skills:', error);
    return [];
  }
}

/**
 * Load a specific skill by ID
 */
export async function loadSkill(skillId: string): Promise<Skill | null> {
  try {
    // Check cache first
    if (skillCache) {
      const cached = skillCache.find(s => s.id === skillId);
      if (cached) return cached;
    }

    const data = await db.skills.get(skillId) as Record<string, unknown> | undefined;

    if (!data) {
      console.warn('[SkillService] Skill not found:', skillId);
      return null;
    }

    return {
      id: String(data.skillId || skillId),
      name: String(data.name || skillId),
      description: String(data.description || ''),
      content: String(data.content || ''),
      category: String(data.category || 'technical') as Skill['category'],
      tags: (Array.isArray(data.tags) ? data.tags : Array.isArray(data.keywords) ? data.keywords : []) as string[],
      productIds: (Array.isArray(data.productIds) ? data.productIds : []) as string[],
      priority: typeof data.priority === 'number' ? data.priority : 5,
      version: String(data.version || '1.0'),
      lastUpdated: String(data.updatedAt || data.lastUpdated || new Date().toISOString())
    };
  } catch (error) {
    console.error('[SkillService] Failed to load skill:', skillId, error);
    return null;
  }
}

/**
 * Find relevant skills for a custom work item based on keywords and context
 */
export async function findRelevantSkills(
  workItemName: string,
  workItemDescription: string,
  productsInScope: string[],
  maxSkills: number = 10  // Increased from 5
): Promise<SkillMatch[]> {
  const skills = await loadAllSkills();
  if (skills.length === 0) return [];

  // Extract keywords from work item
  const keywords = extractKeywords(workItemName + ' ' + workItemDescription);
  const productKeywords = productsInScope.flatMap(p => extractKeywords(p));
  
  // Check if Everest/Private Debt is in scope
  const isEverestProject = productsInScope.some(p => 
    p.toLowerCase().includes('private') || 
    p.toLowerCase().includes('debt') || 
    p.toLowerCase().includes('everest')
  ) || keywords.some(kw => 
    kw.includes('everest') || 
    kw.includes('private') || 
    kw.includes('debt') ||
    kw.includes('loan') ||
    kw.includes('credit')
  );

  console.log('[SkillService] Everest project detected:', isEverestProject);
  console.log('[SkillService] Keywords:', keywords.slice(0, 15).join(', '));
  
  // Score each skill
  const scored: (SkillMatch & { _score: number })[] = skills.map(skill => {
    const matchedOn: string[] = [];
    let score = 0;

    // Base priority score
    score += (skill.priority || 5);

    // Check tag matches
    skill.tags.forEach(tag => {
      const tagLower = tag.toLowerCase();
      if (keywords.some(kw => tagLower.includes(kw) || kw.includes(tagLower))) {
        score += 10;
        matchedOn.push(`tag:${tag}`);
      }
      if (productKeywords.some(pk => tagLower.includes(pk) || pk.includes(tagLower))) {
        score += 5;
        matchedOn.push(`product:${tag}`);
      }
    });

    // Check productId matches
    if (skill.productIds && skill.productIds.length > 0) {
      const hasProductMatch = skill.productIds.some(pid => 
        productsInScope.some(p => p.toLowerCase().includes(pid.toLowerCase()))
      );
      if (hasProductMatch) {
        score += 8;
        matchedOn.push('productId-match');
      }
    }

    // Check name/description matches
    const skillText = (skill.name + ' ' + skill.description + ' ' + skill.id).toLowerCase();
    keywords.forEach(kw => {
      if (skillText.includes(kw)) {
        score += 3;
        if (!matchedOn.includes(`content:${kw}`)) {
          matchedOn.push(`content:${kw}`);
        }
      }
    });

    // Always include core skills
    if (skill.id === 'ultimate-playbook' || skill.name.includes('ULTIMATE')) {
      score += 25;
      matchedOn.push('core:ultimate-playbook');
    }
    if (skill.id === 'allvue-product-taxonomy') {
      score += 10;
      matchedOn.push('core:taxonomy');
    }
    if (skill.id === 'allvue-soe-playbook') {
      score += 15;
      matchedOn.push('core:soe-playbook');
    }

    // Boost Everest skills for Private Debt projects
    if (isEverestProject && skill.id.startsWith('everest-')) {
      score += 12;
      matchedOn.push('everest-project-boost');
      
      // Extra boost for configuration skills
      if (skill.id.includes('config') || skill.id.includes('workflow') || skill.id.includes('data-source')) {
        score += 5;
        matchedOn.push('everest-config-boost');
      }
    }

    // Determine relevance tier
    let relevance: 'high' | 'medium' | 'low' = 'low';
    if (score >= 20) relevance = 'high';
    else if (score >= 10) relevance = 'medium';

    return { skill, relevance, matchedOn, _score: score };
  });

  // Sort by score and take top N
  const sorted = scored
    .filter(s => s._score > 0)
    .sort((a, b) => b._score - a._score)
    .slice(0, maxSkills);

  console.log('[SkillService] Matched skills for:', workItemName);
  sorted.forEach(s => console.log(`  - ${s.skill.id} (${s.relevance}, score=${s._score}): ${s.matchedOn.slice(0, 3).join(', ')}`));

  return sorted;
}

/**
 * Extract keywords from text for matching
 */
function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
    'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
    'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need',
    'this', 'that', 'these', 'those', 'it', 'its', 'they', 'them', 'their',
    'custom', 'work', 'item', 'client', 'project', 'implementation'
  ]);

  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 2 && !stopWords.has(word));
}

/**
 * Build a combined skill context string for agent prompts
 */
export function buildSkillContext(skills: SkillMatch[]): string {
  if (skills.length === 0) {
    return 'No specific skills loaded. Use general implementation best practices.';
  }

  const sections: string[] = [];
  
  // Group by relevance
  const highRelevance = skills.filter(s => s.relevance === 'high');
  const mediumRelevance = skills.filter(s => s.relevance === 'medium');

  if (highRelevance.length > 0) {
    sections.push('=== HIGHLY RELEVANT SKILLS (Follow Closely) ===\n');
    highRelevance.forEach(s => {
      sections.push(`### ${s.skill.name}\n${s.skill.content}\n`);
    });
  }

  if (mediumRelevance.length > 0) {
    sections.push('\n=== REFERENCE SKILLS (Use As Needed) ===\n');
    mediumRelevance.forEach(s => {
      // Only include first 500 chars for medium relevance to save tokens
      const content = s.skill.content.length > 500 
        ? s.skill.content.substring(0, 500) + '...' 
        : s.skill.content;
      sections.push(`### ${s.skill.name}\n${content}\n`);
    });
  }

  return sections.join('\n');
}

/**
 * Core skill content for when local database skills aren't available
 * This ensures the system works even without configured skills in the database
 *
 * UPDATED: v2.0 ULTIMATE Quality Standard with detailed field requirements
 */
export const CORE_ULTIMATE_SKILL = `
# ULTIMATE Playbook Standard v2.0

## What Makes ULTIMATE Quality
ULTIMATE quality means EVERY execution step MUST include ALL of the following — no exceptions:

### REQUIRED FIELDS (Every Step)

1. **num**: Sequential step number (1, 2, 3...)
2. **action**: Clear, actionable task name (verb + object, max 60 chars)
3. **description**: Detailed explanation of what this step accomplishes
4. **hours**: Realistic time estimate (can be decimal: 0.5, 1.5, etc.)
5. **responsible**: Role (TL, Consultant, PM, Client, DBA)
6. **valueDriver**: One of TIME|COST|AUTO|VIS|RISK|REV|FOUND per step

### NAVIGATION & CONTEXT

7. **navigationPath**: Exact click-by-click path to reach the relevant screen
   - CORRECT: "Everest Thick Client → Tools → B2B Activities → Configuration → Listeners Manager"
   - WRONG: "Open the Listeners Manager" or "Navigate to the configuration screen"

8. **tools**: Specific software, systems, or resources used (not generic)
   - CORRECT: "Everest Thick Client v5.4+, SFTP client (WinSCP) for connectivity testing"
   - WRONG: "Everest" or "Client system"

### PREREQUISITES & INSTRUCTIONS

9. **prerequisites**: What must be complete before starting this step (specific, verifiable)
   - CORRECT: "SFTP credentials received from client; Network connectivity confirmed from Everest app server to SFTP endpoint on port 22; B2B Windows Service running"
   - WRONG: "Previous step complete" or "Access granted"

10. **instructions**: Numbered sub-steps with specific actions and field names
    - CORRECT: "1. Navigate to Tools → B2B Activities → Configuration\\n2. Click Add New Listener (+ icon)\\n3. Set Name field to '[Source]_SFTP_Listener'\\n4. Set Type dropdown to 'SFTP'..."
    - WRONG: "Configure the listener settings as needed"

### FIELD-LEVEL DETAIL

11. **fieldTable**: Array of 3+ field configurations with exact values
    - Format: [{"field": "Name", "value": "Markit_SFTP_Listener", "notes": "Convention: [Source]_SFTP_Listener"}]
    - EVERY configuration step MUST have a fieldTable showing exact settings
    - Include WHY for each value (not just WHAT)

### VERIFICATION & TROUBLESHOOTING

12. **expectedResult**: Specific verifiable outcome with SQL or UI verification
    - CORRECT: "Listener appears in Listeners Manager with green 'Connected' status. SQL: SELECT ID, Name, Status FROM B2B.Listener WHERE CodeName = 'Markit_SFTP_Listener'"
    - WRONG: "Verify the listener is working"

13. **outputs**: Deliverables or artifacts produced by this step

14. **checkpoint**: How to verify successful completion (include SQL queries where applicable)
    - CORRECT: "1. Listener shows Connected in B2B Activity Monitor\\n2. Test Connection succeeds\\n3. SQL verification: SELECT COUNT(*) FROM B2B.Listener WHERE CodeName = 'X'"
    - WRONG: "Confirm completion with client"

15. **troubleshooting**: Array of 3+ common issues with root causes and solutions
    - Format: [{"issue": "Connection refused", "cause": "Firewall blocking port 22", "solution": "Request client IT whitelist..."}]
    - EVERY step MUST have 3+ troubleshooting entries
    - Include ACTUAL problems consultants encounter

### WRITING RULES (CRITICAL)

- NEVER write "Configure the settings" — ALWAYS list every field name, value, and why
- NEVER write "Open the tool" — ALWAYS give exact navigation: Menu → Submenu → Tab → Button
- NEVER write "Verify it works" — ALWAYS specify SQL query, expected row count, or UI verification path
- NEVER omit troubleshooting — ALWAYS include 3+ common issues with root causes and fixes
- NEVER use placeholder text like "TBD", "See notes", "As needed", or "Per requirements"

### HOUR DISTRIBUTION

- Step hours MUST sum to within 10% of the allocated effort
- Distribute proportionally: Discovery 20% | Configuration 50% | Testing 20% | Documentation 10%
- Minimum step: 0.5 hours | Maximum step: 8 hours | Typical: 2-4 hours
- Target: 5-10 steps per SOE depending on complexity

### QUALITY TIERS

- **ULTIMATE**: 100% of steps have navigationPath, fieldTable (3+), troubleshooting (3+), expectedResult, valueDriver
- **DETAILED**: 80%+ of steps have these fields
- **STANDARD**: 50%+ of steps have these fields
- **DRAFT**: Below 50% — needs revision
`;

/**
 * Clear the skill cache (useful for testing or forcing refresh)
 */
export function clearSkillCache(): void {
  skillCache = null;
  cacheTimestamp = 0;
  console.log('[SkillService] Cache cleared');
}

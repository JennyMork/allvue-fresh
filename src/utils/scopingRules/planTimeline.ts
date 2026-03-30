/**
 * Tool 4: Plan Timeline
 *
 * Generates implementation timeline with dependency chain.
 * Hard dependency chain (from CBO playbook):
 * Environment → Fund Setup → CoA → Posting Groups → Securities →
 * BPs → Allocation Rules → Data Migration → UAT → Go-Live
 */

import type { TierName, PlanTimelineInput, PlanTimelineOutput, TimelinePhase, TimelineMilestone } from '@/types/scoping'

export function planTimeline(input: PlanTimelineInput): PlanTimelineOutput {
  // Phase durations scale with tier
  const discoveryWeeks = (input.tier === 'core' || input.tier === 'emerging') ? 2 : 3
  const configWeeks = Math.max(2, Math.floor((input.baseDaysHigh - 20) / 5) + 1)
  const dataWeeks = (input.tier === 'growth' || input.tier === 'select') ? 3 : 2
  const intWeeks = input.integrationDays > 0 ? Math.max(1, Math.floor(input.integrationDays / 5)) : 0

  type PhaseDef = [string, string, number, string[]]
  const phaseDefs: PhaseDef[] = [
    ['discovery', 'Discovery & Design', discoveryWeeks, []],
    ['infra', 'Infrastructure & Deployment', 1, ['discovery']],
    ['config', 'System Configuration', configWeeks, ['infra']],
    ['data', 'Data Migration & Loading', dataWeeks, ['config']],
  ]

  if (intWeeks > 0) {
    phaseDefs.push(['integration', 'Integration Configuration', intWeeks, ['config']])
  }

  const uatDeps = ['data']
  if (intWeeks > 0) uatDeps.push('integration')

  phaseDefs.push(['uat', 'UAT & Validation', 2, uatDeps])
  phaseDefs.push(['golive', 'Production Go-Live & Hypercare', 2, ['uat']])

  // Calculate week positions
  const phases: TimelinePhase[] = []
  const weekPos: Record<string, { start: number; end: number }> = {}

  for (const [pid, pname, duration, deps] of phaseDefs) {
    const start = deps.length > 0
      ? Math.max(...deps.map(dep => weekPos[dep].end))
      : 0
    const end = start + duration
    weekPos[pid] = { start, end }
    phases.push({
      phaseId: pid,
      phaseName: pname,
      durationWeeks: duration,
      weekStart: start,
      weekEnd: end,
      dependsOn: deps,
    })
  }

  const totalEnd = Math.max(...phases.map(p => p.weekEnd))
  const critical = ['discovery', 'infra', 'config', 'data', 'uat', 'golive']

  const milestones: TimelineMilestone[] = [
    { name: 'Project Kickoff', week: 0, type: 'gate' },
    { name: 'Design Sign-Off', week: discoveryWeeks, type: 'gate' },
    { name: 'Environment Ready', week: discoveryWeeks + 1, type: 'deliverable' },
    { name: 'Configuration Complete', week: weekPos['config'].end, type: 'deliverable' },
    { name: 'UAT Start', week: weekPos['uat'].start, type: 'gate' },
    { name: 'Go-Live', week: totalEnd - 2, type: 'gate' },
    { name: 'Hypercare Complete', week: totalEnd, type: 'deliverable' },
  ]

  return {
    totalWeeksLow: totalEnd - 2,
    totalWeeksHigh: totalEnd + 2,
    phases,
    criticalPath: critical,
    milestones,
  }
}

import * as XLSX from 'xlsx';
import type { SOE, CustomWorkItem, SOEProgressData } from '@/types';
import { STANDARD_PHASES as PHASES, sortByPhase, PHASE_ORDER } from '@/utils/phases';
import { generateStandardPlaybookExcel, generateValuePlaybookExcel, type ProgressMap } from '@/utils/excelExport';

const sortSOEsByPhase = (soes: SOE[]): SOE[] => sortByPhase(soes);

export interface ClientInfo {
  name: string;
  industry?: string;
  aum?: string;
  products?: string[];
  kickoffDate?: string;
  goLiveDate?: string;
}

// Escape HTML entities in user-supplied data for safe HTML rendering
const escHtml = (str: string | undefined | null): string => {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export const ExportService = {
  getAILevel: (step: any): string => {
    const action = (step.action || '').toLowerCase();
    if (action.includes('document') || action.includes('create') || action.includes('prepare')) return 'HIGH';
    if (action.includes('configure') || action.includes('review')) return 'MEDIUM';
    return 'LOW';
  },

  generateValueBasedPlaybook: (client: ClientInfo, soes: SOE[], stepComments: Record<string, string> = {}, sowRisks: string[] = [], customWorkItems: CustomWorkItem[] = [], soeProgress: ProgressMap = {}): void => {
    // Use ExcelJS-based ULTIMATE export with full formatting
    generateValuePlaybookExcel(client, soes, stepComments, sowRisks, customWorkItems, soeProgress).catch(err => {
      console.error('ExcelJS export failed, falling back to basic export:', err);
      ExportService._legacyValuePlaybook(client, soes, stepComments, sowRisks, customWorkItems);
    });
  },

  /** @deprecated Legacy SheetJS fallback — no formatting */
  _legacyValuePlaybook: (client: ClientInfo, soes: SOE[], stepComments: Record<string, string> = {}, sowRisks: string[] = [], customWorkItems: CustomWorkItem[] = []): void => {
    const wb = XLSX.utils.book_new();
    const ts = new Date().toISOString().split('T')[0];

    // Sheet 1: Executive Summary
    const summary = [
      ['ALLVUE IMPLEMENTATION PLAYBOOK - VALUE-BASED'], [''],
      ['Client Information'],
      ['Client Name', client.name],
      ['Industry', client.industry || ''],
      ['AUM', client.aum || ''],
      ['Products', Array.isArray(client.products) ? client.products.join(', ') : ''],
      ['Kickoff', client.kickoffDate || ''],
      ['Go-Live', client.goLiveDate || ''],
      [''],
      ['Scope Summary'],
      ['Total SOEs', soes.length],
      ['Total Hours', soes.reduce((sum, s) => sum + (s.estimatedHours || 0), 0)],
      ['Total Steps', soes.reduce((sum, s) => sum + (s.executionSteps?.length || 0), 0)],
      ['Generated', ts],
      ['Version', '10.3.0']
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Executive Summary');

    // Sheet 2: SOE Master List - Enhanced with all fields
    const soeMaster: any[][] = [['SOE ID', 'Title', 'Phase', 'Category', 'Hours', 'Steps', 'Required', 'Status', 'Description', 'Delivery Model', 'Vendor', 'Value Drivers', 'Dependencies', 'Success Criteria', 'Component', 'Use Case', 'User Stories']];
    sortSOEsByPhase(soes).forEach(soe => soeMaster.push([
      soe.soeId, soe.title, soe.phase, soe.category || '', soe.estimatedHours || 0,
      soe.executionSteps?.length || 0, 'Yes', 'Not Started', soe.description || '',
      soe.deliveryModel || '', soe.vendor || '',
      Array.isArray(soe.valueDrivers) ? soe.valueDrivers.join('; ') : '',
      Array.isArray(soe.dependencies) ? soe.dependencies.join('; ') : '',
      Array.isArray(soe.successCriteria) ? soe.successCriteria.join('; ') : '',
      soe.component || '', soe.useCase || '',
      Array.isArray(soe.userStories) ? soe.userStories.join('; ') : ''
    ]));
    const ws2 = XLSX.utils.aoa_to_sheet(soeMaster);
    ws2['!cols'] = [{ wch: 15 }, { wch: 40 }, { wch: 15 }, { wch: 18 }, { wch: 8 }, { wch: 6 }, { wch: 10 }, { wch: 12 }, { wch: 50 }, { wch: 18 }, { wch: 15 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'SOE Master');

    // Sheet 3: ALL Execution Steps - Enhanced with all fields
    const allSteps: any[][] = [['SOE ID', 'SOE Title', 'Phase', 'Step #', 'Action', 'Description', 'Hours', 'Responsible', 'Tools', 'Prerequisites', 'Outputs', 'Checkpoint', 'Instructions', 'Common Issues', 'Inputs Required', 'Critical Notes', 'Navigation Path', 'Expected Result', 'Value Driver', 'References', 'AI Level', 'Client Notes']];
    sortSOEsByPhase(soes).forEach(soe => {
      if (soe.executionSteps && soe.executionSteps.length > 0) {
        soe.executionSteps.forEach(step => {
          const commentKey = `${soe.soeId}-${step.num}`;
          allSteps.push([
            soe.soeId, soe.title, soe.phase, step.num, step.action, step.description || '',
            step.hours || 0, step.responsible || '', step.tools || '', step.prerequisites || '', step.outputs || '',
            step.checkpoint || '', step.instructions || '', step.commonIssues || '', step.inputsRequired || '',
            step.criticalNotes || '', step.navigationPath || '', step.expectedResult || '',
            step.valueDriver || '', step.references || '', ExportService.getAILevel(step), stepComments[commentKey] || ''
          ]);
        });
      }
    });
    const ws3 = XLSX.utils.aoa_to_sheet(allSteps);
    ws3['!cols'] = [{ wch: 15 }, { wch: 35 }, { wch: 12 }, { wch: 6 }, { wch: 30 }, { wch: 45 }, { wch: 6 }, { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 30 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 20 }, { wch: 8 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'ALL Execution Steps');

    // Sheet 4: ULTIMATE Details - Field Table and Troubleshooting Arrays
    const ultimateDetails: any[][] = [['SOE ID', 'SOE Title', 'Step #', 'Type', 'Field/Issue', 'Value/Cause', 'Notes/Solution']];
    sortSOEsByPhase(soes).forEach(soe => {
      if (soe.executionSteps && soe.executionSteps.length > 0) {
        soe.executionSteps.forEach(step => {
          // Add Field Table entries
          if (step.fieldTable && Array.isArray(step.fieldTable) && step.fieldTable.length > 0) {
            step.fieldTable.forEach(entry => {
              ultimateDetails.push([
                soe.soeId, soe.title, step.num, 'Field Config', entry.field || '', entry.value || '', entry.notes || ''
              ]);
            });
          }
          // Add Troubleshooting entries
          if (step.troubleshooting && Array.isArray(step.troubleshooting) && step.troubleshooting.length > 0) {
            step.troubleshooting.forEach(entry => {
              ultimateDetails.push([
                soe.soeId, soe.title, step.num, 'Troubleshooting', entry.issue || '', entry.cause || '', entry.solution || ''
              ]);
            });
          }
        });
      }
    });
    if (ultimateDetails.length > 1) { // Only add sheet if there's detail data
      const wsUltimate = XLSX.utils.aoa_to_sheet(ultimateDetails);
      wsUltimate['!cols'] = [{ wch: 15 }, { wch: 40 }, { wch: 8 }, { wch: 18 }, { wch: 25 }, { wch: 30 }, { wch: 40 }];
      XLSX.utils.book_append_sheet(wb, wsUltimate, 'ULTIMATE Details');
    }

    // Sheet 5: Timeline by Phase
    const timeline: any[][] = [['IMPLEMENTATION TIMELINE'], [''], ['Phase', 'SOEs', 'Hours', 'Weeks']];
    const phaseGroups: Record<string, { count: number; hours: number }> = {};
    soes.forEach(soe => {
      const p = soe.phase || 'other';
      if (!phaseGroups[p]) phaseGroups[p] = { count: 0, hours: 0 };
      phaseGroups[p].count++;
      phaseGroups[p].hours += (soe.estimatedHours || 0);
    });
    PHASES.forEach(phase => {
      const d = phaseGroups[phase.id];
      if (d?.count > 0) timeline.push([phase.name, d.count, d.hours, Math.ceil(d.hours / 40)]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(timeline), 'Timeline');

    // Sheet 6: Risk Register - Enhanced with SOW risks
    const riskRegister: any[][] = [
      ['RISK REGISTER'], [''],
      ['ID', 'Category', 'Description', 'Probability', 'Impact', 'Mitigation', 'Owner', 'Status']
    ];

    // Add SOW-specific risks first
    sowRisks.forEach((risk, index) => {
      riskRegister.push([`SOW-R${String(index + 1).padStart(3, '0')}`, 'SOW', risk, 'Medium', 'Medium', 'TBD', 'PM', 'Open']);
    });

    // Add template risks
    const templateRisks = [
      ['R001', 'Data', 'Data quality issues discovered during migration', 'Medium', 'High', 'Early data profiling and cleansing sprints', 'Data Lead', 'Open'],
      ['R002', 'Resource', 'Client availability constraints', 'Medium', 'Medium', 'Advance scheduling and backup contacts', 'PM', 'Open'],
      ['R003', 'Integration', 'Third-party API changes', 'Low', 'High', 'Version locking and regression testing', 'Tech Lead', 'Open'],
      ['R004', 'Timeline', 'Scope creep from additional requirements', 'Medium', 'Medium', 'Change control process', 'PM', 'Open']
    ];
    riskRegister.push(...templateRisks);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(riskRegister), 'Risk Register');

    // Sheet 7: Validation - Hour validation and flagged items
    const validation: any[][] = [
      ['VALIDATION REPORT'], [''],
      ['Issue Type', 'SOE ID', 'SOE Title', 'Step #', 'Details', 'Severity']
    ];
    sortSOEsByPhase(soes).forEach(soe => {
      const totalStepHours = (soe.executionSteps || []).reduce((sum, step) => sum + (step.hours || 0), 0);
      const estimatedHours = soe.estimatedHours || 0;

      // Check if step hours match estimated hours
      if (totalStepHours !== estimatedHours && estimatedHours > 0) {
        validation.push([
          'Hours Mismatch',
          soe.soeId,
          soe.title,
          '',
          `Step hours total (${totalStepHours}) does not match estimated hours (${estimatedHours})`,
          'Warning'
        ]);
      }

      // Check individual steps
      if (soe.executionSteps) {
        soe.executionSteps.forEach(step => {
          // Zero hours
          if (step.hours === 0 || step.hours === undefined) {
            validation.push([
              'Zero Hours',
              soe.soeId,
              soe.title,
              step.num,
              `Step "${step.action}" has 0 or undefined hours`,
              'Error'
            ]);
          }
          // Hours over 40
          if ((step.hours || 0) > 40) {
            validation.push([
              'Excessive Hours',
              soe.soeId,
              soe.title,
              step.num,
              `Step "${step.action}" has ${Math.round((step.hours || 0) * 10) / 10} hours (> 40)`,
              'Warning'
            ]);
          }
        });
      }
    });
    const wsValidation = XLSX.utils.aoa_to_sheet(validation);
    wsValidation['!cols'] = [{ wch: 18 }, { wch: 15 }, { wch: 40 }, { wch: 8 }, { wch: 60 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, wsValidation, 'Validation');

    // Sheet 8: Integration Details (for Productized Integrations)
    const integrationSOEs = soes.filter(s => s.productId === 'prod-integrations');
    if (integrationSOEs.length > 0) {
      const intDetails: any[][] = [
        ['PRODUCTIZED INTEGRATIONS DETAILS'], [''],
        ['SOE ID', 'Integration Name', 'Vendor', 'Category', 'Hours', 'Steps']
      ];
      integrationSOEs.forEach(soe => intDetails.push([
        soe.soeId, soe.title, soe.vendor || '', soe.category || '',
        soe.estimatedHours || 0, soe.executionSteps?.length || 0
      ]));
      const wsInt = XLSX.utils.aoa_to_sheet(intDetails);
      wsInt['!cols'] = [{ wch: 20 }, { wch: 40 }, { wch: 15 }, { wch: 25 }, { wch: 10 }, { wch: 8 }];
      XLSX.utils.book_append_sheet(wb, wsInt, 'Integration Details');
    }

    // Sheet 9: SOW Enrichment - Value Framework, User Stories, Technical Design per custom work item
    const enrichedItems = customWorkItems.filter(cw => cw.valueFramework || cw.userStories?.length || cw.technicalDesign);
    if (enrichedItems.length > 0) {
      const enrichmentData: any[][] = [
        ['SOW ENRICHMENT DATA'], [''],
        ['Item Name', 'Priority', 'Effort (Days)', 'Value Classification', 'Value Rationale', 'Client Benefit',
         'Measurable Outcome', 'User Stories', 'Tech Approach', 'Tech Components', 'SQL Objects',
         'Config Steps', 'Integration Points', 'Complexity', 'Assumptions', 'Risks', 'Dependencies']
      ];
      enrichedItems.forEach(cw => {
        const vf = cw.valueFramework;
        const td = cw.technicalDesign;
        enrichmentData.push([
          cw.name,
          `P${cw.priority}`,
          cw.effortDays,
          vf?.classification || '',
          vf?.rationale || '',
          vf?.clientBenefit || '',
          vf?.measurableOutcome || '',
          Array.isArray(cw.userStories) ? cw.userStories.join('\n\n') : '',
          td?.approach || '',
          Array.isArray(td?.components) ? td.components.join('; ') : '',
          Array.isArray(td?.sqlObjects) ? td.sqlObjects.join('; ') : '',
          Array.isArray(td?.configSteps) ? td.configSteps.join('\n') : '',
          Array.isArray(td?.integrationPoints) ? td.integrationPoints.join('; ') : '',
          td?.estimatedComplexity || '',
          Array.isArray(cw.assumptions) ? cw.assumptions.join('\n') : '',
          Array.isArray(cw.risks) ? cw.risks.join('\n') : '',
          Array.isArray(cw.dependencies) ? cw.dependencies.join('\n') : ''
        ]);
      });
      const wsEnrich = XLSX.utils.aoa_to_sheet(enrichmentData);
      wsEnrich['!cols'] = [
        { wch: 30 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 30 }, { wch: 30 },
        { wch: 25 }, { wch: 40 }, { wch: 35 }, { wch: 25 }, { wch: 20 },
        { wch: 35 }, { wch: 25 }, { wch: 12 }, { wch: 30 }, { wch: 30 }, { wch: 25 }
      ];
      XLSX.utils.book_append_sheet(wb, wsEnrich, 'SOW Enrichment');
    }

    // Sheet 10: Jira Import
    const jiraImport: any[][] = [['Summary', 'Description', 'Issue Type', 'Priority', 'Labels', 'Story Points']];
    sortSOEsByPhase(soes).forEach(soe => {
      jiraImport.push([`[${soe.soeId}] ${soe.title}`, soe.description || '', 'Epic', 'Medium', soe.phase, soe.estimatedHours || 0]);
      if (soe.executionSteps) soe.executionSteps.forEach(step => {
        jiraImport.push([step.action, `${step.description || ''}\n\nOutputs: ${step.outputs || ''}\nCheckpoint: ${step.checkpoint || ''}`, 'Story', 'Medium', soe.phase, step.hours || 0]);
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(jiraImport), 'Jira Import');

    XLSX.writeFile(wb, `${client.name.replace(/\s+/g, '_')}_Value_Playbook_${ts}.xlsx`);
  },

  generateStandardPlaybook: (client: ClientInfo, soes: SOE[], soeProgress: ProgressMap = {}): void => {
    // Use ExcelJS-based ULTIMATE export with full formatting
    generateStandardPlaybookExcel(client, soes, soeProgress).catch(err => {
      console.error('ExcelJS export failed, falling back to basic export:', err);
      ExportService._legacyStandardPlaybook(client, soes);
    });
  },

  /** @deprecated Legacy SheetJS fallback — no formatting */
  _legacyStandardPlaybook: (client: ClientInfo, soes: SOE[]): void => {
    const wb = XLSX.utils.book_new();
    const ts = new Date().toISOString().split('T')[0];

    const summary: any[][] = [
      ['STANDARD IMPLEMENTATION PLAYBOOK'], [''],
      ['Client', client.name],
      ['Products', Array.isArray(client.products) ? client.products.join(', ') : ''],
      ['SOEs', soes.length],
      ['Hours', soes.reduce((s, e) => s + (e.estimatedHours || 0), 0)],
      ['Steps', soes.reduce((s, e) => s + (e.executionSteps?.length || 0), 0)],
      ['Generated', ts]
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Summary');

    // Enhanced SOE List with additional fields
    const taskList: any[][] = [['SOE ID', 'Title', 'Phase', 'Category', 'Hours', 'Steps', 'Status', 'Delivery Model', 'Vendor', 'Component', 'Use Case']];
    sortSOEsByPhase(soes).forEach(soe => taskList.push([
      soe.soeId, soe.title, soe.phase, soe.category || '', soe.estimatedHours || 0,
      soe.executionSteps?.length || 0, 'Not Started', soe.deliveryModel || '', soe.vendor || '',
      soe.component || '', soe.useCase || ''
    ]));
    const ws2 = XLSX.utils.aoa_to_sheet(taskList);
    ws2['!cols'] = [{ wch: 15 }, { wch: 40 }, { wch: 15 }, { wch: 18 }, { wch: 8 }, { wch: 6 }, { wch: 12 }, { wch: 18 }, { wch: 15 }, { wch: 15 }, { wch: 15 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'SOE List');

    // Enhanced Execution Steps with additional fields
    const steps: any[][] = [['SOE ID', 'Title', 'Step #', 'Action', 'Description', 'Hours', 'Responsible', 'Tools', 'Prerequisites', 'Outputs', 'Checkpoint', 'Instructions', 'Critical Notes', 'Navigation Path', 'Expected Result']];
    sortSOEsByPhase(soes).forEach(soe => {
      if (soe.executionSteps) soe.executionSteps.forEach(step => steps.push([
        soe.soeId, soe.title, step.num, step.action, step.description || '',
        step.hours || 0, step.responsible || '', step.tools || '', step.prerequisites || '', step.outputs || '',
        step.checkpoint || '', step.instructions || '', step.criticalNotes || '', step.navigationPath || '',
        step.expectedResult || ''
      ]));
    });
    const ws3 = XLSX.utils.aoa_to_sheet(steps);
    ws3['!cols'] = [{ wch: 15 }, { wch: 35 }, { wch: 6 }, { wch: 30 }, { wch: 45 }, { wch: 6 }, { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 30 }, { wch: 25 }, { wch: 25 }, { wch: 25 }, { wch: 20 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'Execution Steps');

    const jira: any[][] = [['Summary', 'Description', 'Issue Type', 'Priority', 'Labels']];
    sortSOEsByPhase(soes).forEach(soe => {
      jira.push([`[${soe.soeId}] ${soe.title}`, soe.description || '', 'Epic', 'Medium', soe.phase]);
      if (soe.executionSteps) soe.executionSteps.forEach(step => jira.push([
        step.action, step.description || '', 'Story', 'Medium', soe.phase
      ]));
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(jira), 'Jira Import');

    XLSX.writeFile(wb, `${client.name.replace(/\s+/g, '_')}_Standard_Playbook_${ts}.xlsx`);
  },

  // EXP-002: PDF Playbook Export
  generatePlaybookPDF: (client: ClientInfo, soes: SOE[], stepComments: Record<string, string> = {}, customWorkItems: CustomWorkItem[] = []): void => {
    const ts = new Date().toISOString().split('T')[0];
    const totalHours = soes.reduce((sum, s) => sum + (s.estimatedHours || 0), 0);
    const totalSteps = soes.reduce((sum, s) => sum + (s.executionSteps?.length || 0), 0);
    const sorted = sortSOEsByPhase(soes);

    // Build HTML content for PDF generation
    const phaseGroups: Record<string, SOE[]> = {};
    sorted.forEach(soe => {
      const phase = soe.phase || 'other';
      if (!phaseGroups[phase]) phaseGroups[phase] = [];
      phaseGroups[phase].push(soe);
    });

    let html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<title>${escHtml(client.name)} - Implementation Playbook</title>
<style>
  @page { size: letter; margin: 0.75in; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #2D3748; line-height: 1.4; }
  h1 { color: #1B365D; font-size: 20pt; border-bottom: 2px solid #1B365D; padding-bottom: 6px; page-break-after: avoid; }
  h2 { color: #1B365D; font-size: 14pt; margin-top: 18px; page-break-after: avoid; }
  h3 { color: #2E7D8C; font-size: 11pt; margin-top: 12px; page-break-after: avoid; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 9pt; }
  th { background: #1B365D; color: white; text-align: left; padding: 5px 8px; font-size: 8pt; }
  td { border: 1px solid #CBD5E0; padding: 4px 8px; vertical-align: top; }
  tr:nth-child(even) { background: #F7FAFC; }
  .meta-table td { border: none; padding: 2px 8px; }
  .meta-table td:first-child { font-weight: bold; color: #4A5568; width: 120px; }
  .soe-block { page-break-inside: avoid; margin-bottom: 14px; border: 1px solid #E2E8F0; border-radius: 4px; padding: 10px; }
  .soe-header { background: #EDF2F7; margin: -10px -10px 8px -10px; padding: 8px 10px; border-radius: 4px 4px 0 0; }
  .soe-id { color: #2E7D8C; font-weight: bold; font-size: 9pt; }
  .phase-badge { display: inline-block; background: #2E7D8C; color: white; padding: 1px 6px; border-radius: 3px; font-size: 7pt; margin-left: 6px; }
  .hours-badge { display: inline-block; background: #E36414; color: white; padding: 1px 6px; border-radius: 3px; font-size: 7pt; margin-left: 4px; }
  .nav-path { background: #F7FAFC; border-left: 3px solid #2E7D8C; padding: 4px 8px; margin: 4px 0; font-size: 8pt; font-family: monospace; }
  .field-table { margin: 4px 0; }
  .field-table th { background: #4A5568; font-size: 7pt; }
  .field-table td { font-size: 8pt; }
  .troubleshooting { margin: 4px 0; }
  .troubleshooting th { background: #C53030; font-size: 7pt; }
  .troubleshooting td { font-size: 8pt; }
  .expected { background: #F0FFF4; border-left: 3px solid #38A169; padding: 4px 8px; margin: 4px 0; font-size: 8pt; }
  .comment { background: #FFFFF0; border-left: 3px solid #D69E2E; padding: 4px 8px; margin: 4px 0; font-size: 8pt; font-style: italic; }
  .cover { text-align: center; padding-top: 200px; }
  .cover h1 { border: none; font-size: 28pt; }
  .cover .subtitle { font-size: 16pt; color: #2E7D8C; }
  .cover .meta { font-size: 11pt; color: #718096; margin-top: 40px; }
  .page-break { page-break-before: always; }
  .toc a { text-decoration: none; color: #1B365D; }
  .toc li { margin: 4px 0; }
  .vf-badge { display: inline-block; padding: 2px 8px; border-radius: 3px; font-size: 8pt; font-weight: bold; color: white; }
  .vf-FOUND { background: #2563EB; }
  .vf-ACCEL { background: #059669; }
  .vf-RISK { background: #DC2626; }
  .vf-QUALITY { background: #7C3AED; }
  .vf-SCALE { background: #D97706; }
  .enrichment-block { border: 1px solid #CBD5E0; border-radius: 4px; padding: 10px; margin: 8px 0; page-break-inside: avoid; }
  .enrichment-section { margin: 6px 0; }
  .enrichment-label { font-size: 8pt; font-weight: bold; color: #4A5568; text-transform: uppercase; margin-bottom: 3px; }
  .user-story { background: #F7FAFC; border-left: 3px solid #4299E1; padding: 4px 8px; margin: 3px 0; font-size: 8pt; }
  .tech-design { background: #F0FFF4; border-left: 3px solid #48BB78; padding: 4px 8px; margin: 3px 0; font-size: 8pt; }
  .assumption-item { font-size: 8pt; color: #4A5568; margin: 2px 0; padding-left: 10px; }
</style>
</head><body>`;

    // Cover Page
    html += `<div class="cover">
<h1>ALLVUE IMPLEMENTATION PLAYBOOK</h1>
<div class="subtitle">${escHtml(client.name)}</div>
<div class="meta">
<p>${escHtml(client.industry)} ${client.aum ? '| AUM: ' + escHtml(client.aum) : ''}</p>
<p>${soes.length} SOEs | ${totalHours} Hours | ${totalSteps} Execution Steps</p>
<p>Kickoff: ${escHtml(client.kickoffDate) || 'TBD'} | Go-Live: ${escHtml(client.goLiveDate) || 'TBD'}</p>
<p>Generated: ${ts}</p>
</div></div>`;

    // Executive Summary Page
    html += `<div class="page-break"><h1>Executive Summary</h1>
<table class="meta-table">
<tr><td>Client</td><td>${escHtml(client.name)}</td></tr>
<tr><td>Industry</td><td>${escHtml(client.industry) || 'N/A'}</td></tr>
<tr><td>Products</td><td>${Array.isArray(client.products) ? escHtml(client.products.join(', ')) : 'N/A'}</td></tr>
<tr><td>Total SOEs</td><td>${soes.length}</td></tr>
<tr><td>Total Hours</td><td>${totalHours}</td></tr>
<tr><td>Total Steps</td><td>${totalSteps}</td></tr>
</table>
<h2>Phase Breakdown</h2><table>
<tr><th>Phase</th><th>SOEs</th><th>Hours</th><th>Est. Weeks</th></tr>`;
    PHASES.forEach(phase => {
      const group = phaseGroups[phase.id];
      if (group && group.length > 0) {
        const phaseHours = group.reduce((s, soe) => s + (soe.estimatedHours || 0), 0);
        html += `<tr><td>${phase.name}</td><td>${group.length}</td><td>${phaseHours}</td><td>${Math.ceil(phaseHours / 40)}</td></tr>`;
      }
    });
    html += `</table></div>`;

    // SOW Enrichment Section - Value Framework, User Stories, Technical Design
    const enrichedCWIs = customWorkItems.filter(cw => cw.valueFramework || cw.userStories?.length || cw.technicalDesign);
    if (enrichedCWIs.length > 0) {
      html += `<div class="page-break"><h1>SOW Enrichment Analysis</h1>
<p style="font-size:9pt;color:#718096;">AI-enriched analysis of ${enrichedCWIs.length} custom work item${enrichedCWIs.length > 1 ? 's' : ''}, including Value Framework classification, user stories, and technical design.</p>`;

      enrichedCWIs.forEach(cw => {
        const vf = cw.valueFramework;
        const td = cw.technicalDesign;
        html += `<div class="enrichment-block">
<h3 style="margin:0 0 6px 0;">${escHtml(cw.name)}
  <span class="hours-badge">${cw.effortDays} days</span>
  ${vf ? `<span class="vf-badge vf-${escHtml(vf.classification)}">${escHtml(vf.classification)}</span>` : ''}
</h3>`;
        if (cw.description) {
          html += `<p style="font-size:9pt;color:#4A5568;margin:4px 0;">${escHtml(cw.description)}</p>`;
        }

        // Value Framework
        if (vf) {
          html += `<div class="enrichment-section">
<div class="enrichment-label">Value Framework</div>
<table style="font-size:8pt;"><tr><th style="width:120px;">Classification</th><td><span class="vf-badge vf-${escHtml(vf.classification)}">${escHtml(vf.classification)}</span></td></tr>
<tr><th>Rationale</th><td>${escHtml(vf.rationale)}</td></tr>
<tr><th>Client Benefit</th><td>${escHtml(vf.clientBenefit)}</td></tr>
${vf.measurableOutcome ? `<tr><th>Measurable Outcome</th><td>${escHtml(vf.measurableOutcome)}</td></tr>` : ''}
</table></div>`;
        }

        // User Stories
        if (cw.userStories && cw.userStories.length > 0) {
          html += `<div class="enrichment-section">
<div class="enrichment-label">User Stories (${cw.userStories.length})</div>`;
          cw.userStories.forEach(story => {
            html += `<div class="user-story">${escHtml(story)}</div>`;
          });
          html += `</div>`;
        }

        // Technical Design
        if (td) {
          html += `<div class="enrichment-section">
<div class="enrichment-label">Technical Design <span class="hours-badge">${escHtml(td.estimatedComplexity)} complexity</span></div>
<div class="tech-design"><strong>Approach:</strong> ${escHtml(td.approach)}</div>`;
          if (td.components.length > 0) {
            html += `<div class="tech-design"><strong>Components:</strong> ${escHtml(td.components.join(', '))}</div>`;
          }
          if (td.sqlObjects && td.sqlObjects.length > 0) {
            html += `<div class="tech-design"><strong>SQL Objects:</strong> ${escHtml(td.sqlObjects.join(', '))}</div>`;
          }
          if (td.configSteps.length > 0) {
            html += `<div class="tech-design"><strong>Config Steps:</strong><ol style="margin:2px 0 2px 16px;font-size:8pt;">`;
            td.configSteps.forEach(step => {
              html += `<li>${escHtml(step)}</li>`;
            });
            html += `</ol></div>`;
          }
          if (td.integrationPoints && td.integrationPoints.length > 0) {
            html += `<div class="tech-design"><strong>Integration Points:</strong> ${escHtml(td.integrationPoints.join(', '))}</div>`;
          }
          html += `</div>`;
        }

        // Per-item Assumptions & Risks
        if ((cw.assumptions && cw.assumptions.length > 0) || (cw.risks && cw.risks.length > 0)) {
          html += `<div class="enrichment-section">`;
          if (cw.assumptions && cw.assumptions.length > 0) {
            html += `<div class="enrichment-label">Assumptions</div>`;
            cw.assumptions.forEach(a => {
              html += `<div class="assumption-item">- ${escHtml(a)}</div>`;
            });
          }
          if (cw.risks && cw.risks.length > 0) {
            html += `<div class="enrichment-label" style="margin-top:4px;">Risks</div>`;
            cw.risks.forEach(r => {
              html += `<div class="assumption-item" style="color:#C53030;">- ${escHtml(r)}</div>`;
            });
          }
          html += `</div>`;
        }

        html += `</div>`; // close enrichment-block
      });
      html += `</div>`; // close page-break
    }

    // SOE Details by Phase
    PHASES.forEach(phase => {
      const group = phaseGroups[phase.id];
      if (!group || group.length === 0) return;

      html += `<div class="page-break"><h1>${phase.name} Phase</h1>`;
      group.forEach(soe => {
        html += `<div class="soe-block"><div class="soe-header">
<span class="soe-id">${escHtml(soe.soeId)}</span><span class="phase-badge">${escHtml(phase.name)}</span><span class="hours-badge">${soe.estimatedHours || 0}h</span>
<h3 style="margin:4px 0 0 0">${escHtml(soe.title)}</h3>
</div>`;
        if (soe.description) html += `<p>${escHtml(soe.description)}</p>`;
        if (soe.useCase) html += `<p><strong>Use Case:</strong> ${escHtml(soe.useCase)}</p>`;
        if (soe.successCriteria) html += `<p><strong>Success Criteria:</strong> ${escHtml(typeof soe.successCriteria === 'string' ? soe.successCriteria : '')}</p>`;

        // Steps table
        if (soe.executionSteps && soe.executionSteps.length > 0) {
          html += `<table><tr><th>#</th><th>Action</th><th>Description</th><th>Hours</th><th>Responsible</th><th>Outputs</th></tr>`;
          soe.executionSteps.forEach(step => {
            const commentKey = `${soe.soeId}-${step.num}`;
            html += `<tr><td>${step.num}</td><td>${escHtml(step.action)}</td><td>${escHtml(step.description)}</td>
<td>${step.hours || 0}</td><td>${escHtml(step.responsible)}</td><td>${escHtml(step.outputs)}</td></tr>`;

            // Navigation path
            if (step.navigationPath) {
              html += `<tr><td></td><td colspan="5"><div class="nav-path"><strong>Path:</strong> ${escHtml(step.navigationPath)}</div></td></tr>`;
            }

            // Field table
            if (step.fieldTable && step.fieldTable.length > 0) {
              html += `<tr><td></td><td colspan="5"><table class="field-table"><tr><th>Field</th><th>Value</th><th>Notes</th></tr>`;
              step.fieldTable.forEach(f => {
                html += `<tr><td>${escHtml(f.field)}</td><td>${escHtml(f.value)}</td><td>${escHtml(f.notes)}</td></tr>`;
              });
              html += `</table></td></tr>`;
            }

            // Troubleshooting
            if (step.troubleshooting && step.troubleshooting.length > 0) {
              html += `<tr><td></td><td colspan="5"><table class="troubleshooting"><tr><th>Issue</th><th>Cause</th><th>Solution</th></tr>`;
              step.troubleshooting.forEach(t => {
                html += `<tr><td>${escHtml(t.issue)}</td><td>${escHtml(t.cause)}</td><td>${escHtml(t.solution)}</td></tr>`;
              });
              html += `</table></td></tr>`;
            }

            // Expected result
            if (step.expectedResult) {
              html += `<tr><td></td><td colspan="5"><div class="expected"><strong>Expected Result:</strong> ${escHtml(step.expectedResult)}</div></td></tr>`;
            }

            // Comment
            if (stepComments[commentKey]) {
              html += `<tr><td></td><td colspan="5"><div class="comment"><strong>Note:</strong> ${escHtml(stepComments[commentKey])}</div></td></tr>`;
            }
          });
          html += `</table>`;
        }
        html += `</div>`;
      });
      html += `</div>`;
    });

    html += `</body></html>`;

    // Trigger browser download as HTML (can be printed to PDF)
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(client.name || 'Playbook').replace(/[^a-zA-Z0-9_-]/g, '_')}_Playbook_${ts}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
};

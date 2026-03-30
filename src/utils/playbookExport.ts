/**
 * Playbook Excel Export — Standalone playbook export (not client-specific)
 *
 * Generates a branded Excel workbook with:
 *   1. Cover sheet with playbook metadata
 *   2. SOE Master list grouped by product/phase
 *   3. Execution Steps detail sheet
 */

import ExcelJS from 'exceljs';
import type { SOE, Product, Playbook, ExecutionStep } from '@/types';
import { PHASE_ORDER, getPhaseName } from '@/utils/phases';

export interface PlaybookExportOptions {
  /** Include the Detailed Execution sheet with full step fields (instructions, navigation, checkpoint, etc.) */
  includeDetailedExecution?: boolean;
}

// ─── Brand Palette (matches excelExport.ts) ─────────
const BRAND = {
  navy:       'FF1B365D',
  navyLight:  'FF2A4A7F',
  teal:       'FF2E7D8C',
  tealLight:  'FFE8F4F6',
  orange:     'FFE36414',
  orangeLight:'FFFEF3E8',
  white:      'FFFFFFFF',
  offWhite:   'FFF8FAFC',
  lightGray:  'FFF1F5F9',
  midGray:    'FFCBD5E1',
  darkGray:   'FF475569',
  textPrimary:'FF1E293B',
  textSecond: 'FF64748B',
  green:      'FF059669',
};

const FONT_BODY: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, color: { argb: BRAND.textPrimary } };
const FONT_HEADER: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, bold: true, color: { argb: BRAND.white } };

function applyHeaderRow(row: ExcelJS.Row) {
  row.eachCell(cell => {
    cell.font = FONT_HEADER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.navy } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = {
      bottom: { style: 'thin', color: { argb: BRAND.midGray } },
    };
  });
  row.height = 28;
}

function applyBodyRow(row: ExcelJS.Row, isAlt: boolean) {
  row.eachCell(cell => {
    cell.font = FONT_BODY;
    cell.alignment = { vertical: 'top', wrapText: true };
    if (isAlt) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.offWhite } };
    }
  });
}

// ─── Main Export ─────────────────────────────────────

export async function generatePlaybookExcel(
  playbook: Playbook,
  soes: SOE[],
  products: Product[],
  options: PlaybookExportOptions = {}
): Promise<void> {
  const { includeDetailedExecution = false } = options;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Allvue Implementation Platform';
  wb.created = new Date();

  const productMap = new Map(products.map(p => [p.productId, p]));
  const sortedSoes = [...soes].sort((a, b) =>
    (PHASE_ORDER[a.phase] || 99) - (PHASE_ORDER[b.phase] || 99)
  );

  // ── Sheet 1: Cover ────────────────────────────

  const cover = wb.addWorksheet('Cover', { properties: { tabColor: { argb: BRAND.navy } } });
  cover.columns = [{ width: 5 }, { width: 30 }, { width: 50 }];

  // Title block
  cover.getCell('B2').value = 'ALLVUE IMPLEMENTATION PLAYBOOK';
  cover.getCell('B2').font = { name: 'Arial', size: 20, bold: true, color: { argb: BRAND.navy } };
  cover.getRow(2).height = 36;

  cover.getCell('B4').value = playbook.name;
  cover.getCell('B4').font = { name: 'Arial', size: 14, bold: true, color: { argb: BRAND.teal } };

  if (playbook.description) {
    cover.getCell('B6').value = playbook.description;
    cover.getCell('B6').font = { name: 'Arial', size: 10, color: { argb: BRAND.textSecond } };
    cover.getCell('B6').alignment = { wrapText: true };
  }

  // Stats
  const statsStart = 8;
  const stats: [string, string | number][] = [
    ['Total SOEs', playbook.entries.length],
    ['Total Hours', playbook.totalHours],
    ['Total Steps', playbook.totalSteps],
    ['Products', playbook.productIds.length],
    ['Created', new Date(playbook.createdAt).toLocaleDateString()],
    ['Last Updated', new Date(playbook.updatedAt).toLocaleDateString()],
  ];

  if (playbook.tags && playbook.tags.length > 0) {
    stats.push(['Tags', playbook.tags.join(', ')]);
  }

  stats.forEach(([label, val], i) => {
    const row = cover.getRow(statsStart + i);
    row.getCell(2).value = label;
    row.getCell(2).font = { name: 'Arial', size: 10, bold: true, color: { argb: BRAND.darkGray } };
    row.getCell(3).value = val;
    row.getCell(3).font = FONT_BODY;
  });

  // ── Sheet 2: SOE Master ───────────────────────

  const master = wb.addWorksheet('SOE Master', { properties: { tabColor: { argb: BRAND.teal } } });
  master.columns = [
    { header: 'SOE ID',   key: 'soeId',   width: 14 },
    { header: 'Title',    key: 'title',    width: 40 },
    { header: 'Product',  key: 'product',  width: 28 },
    { header: 'Phase',    key: 'phase',    width: 20 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Hours',    key: 'hours',    width: 10 },
    { header: 'Steps',    key: 'steps',    width: 10 },
    { header: 'Description', key: 'description', width: 60 },
  ];

  applyHeaderRow(master.getRow(1));
  master.views = [{ state: 'frozen', ySplit: 1, xSplit: 0 }];
  master.autoFilter = { from: 'A1', to: 'H1' };

  sortedSoes.forEach((soe, i) => {
    const row = master.addRow({
      soeId: soe.soeId,
      title: soe.title,
      product: productMap.get(soe.productId)?.name || soe.productId,
      phase: getPhaseName(soe.phase),
      category: soe.category || '',
      hours: soe.estimatedHours || 0,
      steps: soe.executionSteps?.length || 0,
      description: soe.description || '',
    });
    applyBodyRow(row, i % 2 === 1);
  });

  // ── Sheet 3: Execution Steps ──────────────────

  const steps = wb.addWorksheet('Execution Steps', { properties: { tabColor: { argb: BRAND.orange } } });
  steps.columns = [
    { header: 'SOE ID',   key: 'soeId',       width: 14 },
    { header: 'SOE Title', key: 'soeTitle',    width: 30 },
    { header: 'Step #',   key: 'stepNum',      width: 8 },
    { header: 'Action',   key: 'action',       width: 35 },
    { header: 'Description', key: 'description', width: 50 },
    { header: 'Hours',    key: 'hours',        width: 8 },
    { header: 'Responsible', key: 'responsible', width: 16 },
    { header: 'Tools',    key: 'tools',        width: 20 },
    { header: 'Prerequisites', key: 'prereqs', width: 30 },
    { header: 'Outputs',  key: 'outputs',      width: 30 },
  ];

  applyHeaderRow(steps.getRow(1));
  steps.views = [{ state: 'frozen', ySplit: 1, xSplit: 0 }];
  steps.autoFilter = { from: 'A1', to: 'J1' };

  let rowIdx = 0;
  for (const soe of sortedSoes) {
    for (const step of soe.executionSteps || []) {
      const row = steps.addRow({
        soeId: soe.soeId,
        soeTitle: soe.title,
        stepNum: step.num,
        action: step.action || '',
        description: step.description || '',
        hours: step.hours || 0,
        responsible: step.responsible || '',
        tools: step.tools || '',
        prereqs: step.prerequisites || '',
        outputs: step.outputs || '',
      });
      applyBodyRow(row, rowIdx % 2 === 1);
      rowIdx++;
    }
  }

  // ── Sheet 4 (optional): Detailed Execution ───

  if (includeDetailedExecution) {
    const detail = wb.addWorksheet('Detailed Execution', {
      properties: { tabColor: { argb: BRAND.teal } },
    });
    detail.columns = [
      { header: 'SOE ID',           key: 'soeId',           width: 14 },
      { header: 'SOE Title',        key: 'soeTitle',        width: 28 },
      { header: 'Step #',           key: 'stepNum',         width: 8 },
      { header: 'Action',           key: 'action',          width: 30 },
      { header: 'Description',      key: 'description',     width: 45 },
      { header: 'Hours',            key: 'hours',           width: 8 },
      { header: 'Responsible',      key: 'responsible',     width: 16 },
      { header: 'Instructions',     key: 'instructions',    width: 50 },
      { header: 'Navigation Path',  key: 'navPath',         width: 40 },
      { header: 'Prerequisites',    key: 'prereqs',         width: 30 },
      { header: 'Inputs Required',  key: 'inputs',          width: 30 },
      { header: 'Outputs',          key: 'outputs',         width: 30 },
      { header: 'Checkpoint',       key: 'checkpoint',      width: 35 },
      { header: 'Expected Result',  key: 'expected',        width: 35 },
      { header: 'Critical Notes',   key: 'criticalNotes',   width: 35 },
      { header: 'Common Issues',    key: 'commonIssues',    width: 35 },
      { header: 'Tools',            key: 'tools',           width: 20 },
      { header: 'Value Driver',     key: 'valueDriver',     width: 12 },
      { header: 'References',       key: 'references',      width: 30 },
    ];

    applyHeaderRow(detail.getRow(1));
    detail.views = [{ state: 'frozen', ySplit: 1, xSplit: 0 }];
    detail.autoFilter = { from: 'A1', to: 'S1' };

    let dRowIdx = 0;
    for (const soe of sortedSoes) {
      for (const step of soe.executionSteps || []) {
        const row = detail.addRow({
          soeId:         soe.soeId,
          soeTitle:      soe.title,
          stepNum:       step.num,
          action:        step.action || '',
          description:   step.description || '',
          hours:         step.hours || 0,
          responsible:   step.responsible || '',
          instructions:  step.instructions || '',
          navPath:       step.navigationPath || '',
          prereqs:       step.prerequisites || '',
          inputs:        step.inputsRequired || '',
          outputs:       step.outputs || '',
          checkpoint:    step.checkpoint || '',
          expected:      step.expectedResult || '',
          criticalNotes: step.criticalNotes || '',
          commonIssues:  step.commonIssues || '',
          tools:         step.tools || '',
          valueDriver:   step.valueDriver || '',
          references:    step.references || '',
        });
        applyBodyRow(row, dRowIdx % 2 === 1);
        dRowIdx++;
      }
    }

    // ── Sheet 5 (optional): ULTIMATE Details — Field Tables + Troubleshooting ──

    const hasUltimate = sortedSoes.some(soe =>
      (soe.executionSteps || []).some((step: ExecutionStep) =>
        (step.fieldTable && step.fieldTable.length > 0) ||
        (step.troubleshooting && step.troubleshooting.length > 0)
      )
    );

    if (hasUltimate) {
      const ult = wb.addWorksheet('ULTIMATE Details', {
        properties: { tabColor: { argb: BRAND.green } },
      });
      ult.columns = [
        { header: 'SOE ID',        key: 'soeId',     width: 14 },
        { header: 'SOE Title',     key: 'soeTitle',   width: 30 },
        { header: 'Step #',        key: 'stepNum',    width: 8 },
        { header: 'Type',          key: 'type',       width: 16 },
        { header: 'Field / Issue', key: 'field',      width: 28 },
        { header: 'Value / Cause', key: 'value',      width: 35 },
        { header: 'Notes / Solution', key: 'notes',   width: 45 },
      ];

      applyHeaderRow(ult.getRow(1));
      ult.views = [{ state: 'frozen', ySplit: 1, xSplit: 0 }];
      ult.autoFilter = { from: 'A1', to: 'G1' };

      let uRowIdx = 0;
      for (const soe of sortedSoes) {
        for (const step of soe.executionSteps || []) {
          // Field Table entries
          if (step.fieldTable && Array.isArray(step.fieldTable)) {
            for (const entry of step.fieldTable) {
              const row = ult.addRow({
                soeId:    soe.soeId,
                soeTitle: soe.title,
                stepNum:  step.num,
                type:     'Field Config',
                field:    entry.field || '',
                value:    entry.value || '',
                notes:    entry.notes || '',
              });
              applyBodyRow(row, uRowIdx % 2 === 1);
              uRowIdx++;
            }
          }
          // Troubleshooting entries
          if (step.troubleshooting && Array.isArray(step.troubleshooting)) {
            for (const entry of step.troubleshooting) {
              const row = ult.addRow({
                soeId:    soe.soeId,
                soeTitle: soe.title,
                stepNum:  step.num,
                type:     'Troubleshooting',
                field:    entry.issue || '',
                value:    entry.cause || '',
                notes:    entry.solution || '',
              });
              applyBodyRow(row, uRowIdx % 2 === 1);
              uRowIdx++;
            }
          }
        }
      }
    }
  }

  // ── Download ──────────────────────────────────

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${playbook.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_Playbook.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

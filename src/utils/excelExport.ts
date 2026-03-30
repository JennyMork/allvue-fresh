/**
 * ULTIMATE Excel Export — Professional Implementation Playbooks
 *
 * Uses ExcelJS for rich formatting: branded colors, conditional formatting,
 * data validation, freeze panes, auto-filters, and polished typography.
 */
import ExcelJS from 'exceljs';
import type { SOE, CustomWorkItem, SOEProgressData } from '@/types';
import { STANDARD_PHASES, sortByPhase, getPhaseName } from '@/utils/phases';
import type { ClientInfo } from '@/utils/exportService';

/** Execution progress lookup — keyed by soeId */
export type ProgressMap = Record<string, SOEProgressData>;

// ─── Brand Palette ───────────────────────────────────────────────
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
  greenLight: 'FFECFDF5',
  red:        'FFDC2626',
  redLight:   'FFFEF2F2',
  amber:      'FFD97706',
  amberLight: 'FFFFFBEB',
};

// ─── Shared Style Helpers ────────────────────────────────────────
const FONT_BODY: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, color: { argb: BRAND.textPrimary } };
const FONT_HEADER: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, bold: true, color: { argb: BRAND.white } };
const FONT_TITLE: Partial<ExcelJS.Font> = { name: 'Arial', size: 22, bold: true, color: { argb: BRAND.navy } };
const FONT_SUBTITLE: Partial<ExcelJS.Font> = { name: 'Arial', size: 13, color: { argb: BRAND.teal } };
const FONT_SECTION: Partial<ExcelJS.Font> = { name: 'Arial', size: 11, bold: true, color: { argb: BRAND.navy } };
const FONT_SMALL: Partial<ExcelJS.Font> = { name: 'Arial', size: 9, color: { argb: BRAND.textSecond } };
const FONT_KPI_VALUE: Partial<ExcelJS.Font> = { name: 'Arial', size: 28, bold: true, color: { argb: BRAND.navy } };
const FONT_KPI_LABEL: Partial<ExcelJS.Font> = { name: 'Arial', size: 9, color: { argb: BRAND.textSecond } };

const FILL_NAVY: ExcelJS.FillPattern = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.navy } };
const FILL_OFFWHITE: ExcelJS.FillPattern = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.offWhite } };
const FILL_LIGHT: ExcelJS.FillPattern = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.lightGray } };
const FILL_TEAL_LIGHT: ExcelJS.FillPattern = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealLight } };
const FILL_WHITE: ExcelJS.FillPattern = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.white } };

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: BRAND.midGray } },
  bottom: { style: 'thin', color: { argb: BRAND.midGray } },
  left: { style: 'thin', color: { argb: BRAND.midGray } },
  right: { style: 'thin', color: { argb: BRAND.midGray } },
};

const ALIGN_CENTER: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle' };
const ALIGN_LEFT: Partial<ExcelJS.Alignment> = { horizontal: 'left', vertical: 'middle', wrapText: true };
const ALIGN_WRAP: Partial<ExcelJS.Alignment> = { vertical: 'top', wrapText: true };

// ─── Utility Functions ───────────────────────────────────────────
const sortSOEs = (soes: SOE[]): SOE[] => sortByPhase(soes);
const ts = () => new Date().toISOString().split('T')[0];

function getAILevel(step: { action?: string }): string {
  const action = (step.action || '').toLowerCase();
  if (action.includes('document') || action.includes('create') || action.includes('prepare')) return 'HIGH';
  if (action.includes('configure') || action.includes('review')) return 'MEDIUM';
  return 'LOW';
}

function styleHeaderRow(ws: ExcelJS.Worksheet, row: number, colCount: number) {
  const r = ws.getRow(row);
  r.height = 32;
  for (let c = 1; c <= colCount; c++) {
    const cell = r.getCell(c);
    cell.font = FONT_HEADER;
    cell.fill = FILL_NAVY;
    cell.alignment = { ...ALIGN_CENTER, wrapText: true };
    cell.border = BORDER_THIN;
  }
}

function styleDataRows(ws: ExcelJS.Worksheet, startRow: number, endRow: number, colCount: number) {
  for (let r = startRow; r <= endRow; r++) {
    const row = ws.getRow(r);
    row.height = 22;
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      cell.font = FONT_BODY;
      cell.alignment = ALIGN_WRAP;
      cell.border = BORDER_THIN;
      cell.fill = r % 2 === 0 ? FILL_OFFWHITE : FILL_WHITE;
    }
  }
}

function addAutoFilter(ws: ExcelJS.Worksheet, headerRow: number, colCount: number) {
  ws.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: headerRow, column: colCount },
  };
}

function freezePane(ws: ExcelJS.Worksheet, row: number, col: number = 0) {
  ws.views = [{ state: 'frozen', xSplit: col, ySplit: row }];
}

function setColumns(ws: ExcelJS.Worksheet, widths: number[]) {
  ws.columns = widths.map(w => ({ width: w }));
}

// Phase color mapping for conditional visual indicators
const PHASE_COLORS: Record<string, string> = {
  'project-initiation': BRAND.navy,
  'discovery': BRAND.teal,
  'environment': BRAND.darkGray,
  'configuration': BRAND.navyLight,
  'data-migration': BRAND.orange,
  'integration': BRAND.amber,
  'testing': BRAND.green,
  'uat': BRAND.teal,
  'training': BRAND.navyLight,
  'go-live': BRAND.green,
  'hypercare': BRAND.teal,
};

// ─── Cover Sheet Builder ─────────────────────────────────────────
function buildCoverSheet(wb: ExcelJS.Workbook, client: ClientInfo, soes: SOE[], variant: 'standard' | 'value') {
  const ws = wb.addWorksheet('Cover', { properties: { tabColor: { argb: BRAND.navy.slice(2) } } });
  setColumns(ws, [4, 30, 20, 16, 16, 16, 4]);

  // Spacing rows
  for (let i = 1; i <= 4; i++) ws.getRow(i).height = 20;

  // Title band
  ws.getRow(5).height = 8;
  ws.mergeCells('B5:F5');
  ws.getCell('B5').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.navy } };

  // Title
  ws.getRow(6).height = 44;
  ws.mergeCells('B6:F6');
  const titleCell = ws.getCell('B6');
  titleCell.value = variant === 'value' ? 'VALUE-BASED IMPLEMENTATION PLAYBOOK' : 'STANDARD IMPLEMENTATION PLAYBOOK';
  titleCell.font = FONT_TITLE;
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' };

  // Client name
  ws.getRow(7).height = 30;
  ws.mergeCells('B7:F7');
  const clientCell = ws.getCell('B7');
  clientCell.value = client.name;
  clientCell.font = FONT_SUBTITLE;

  // Divider
  ws.getRow(8).height = 4;
  ws.mergeCells('B8:F8');
  ws.getCell('B8').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.teal } };

  ws.getRow(9).height = 24;

  // KPI Cards row
  const totalSOEs = soes.length;
  const totalHours = soes.reduce((s, e) => s + (e.estimatedHours || 0), 0);
  const totalSteps = soes.reduce((s, e) => s + (e.executionSteps?.length || 0), 0);
  const estWeeks = Math.ceil(totalHours / 40);

  const kpis = [
    { value: totalSOEs, label: 'SOEs' },
    { value: totalHours, label: 'Total Hours' },
    { value: totalSteps, label: 'Execution Steps' },
    { value: estWeeks, label: 'Est. Weeks' },
  ];

  // KPI values row
  ws.getRow(10).height = 44;
  kpis.forEach((kpi, i) => {
    const cell = ws.getCell(10, i + 2);
    cell.value = kpi.value;
    cell.font = FONT_KPI_VALUE;
    cell.alignment = ALIGN_CENTER;
  });

  // KPI labels row
  ws.getRow(11).height = 20;
  kpis.forEach((kpi, i) => {
    const cell = ws.getCell(11, i + 2);
    cell.value = kpi.label;
    cell.font = FONT_KPI_LABEL;
    cell.alignment = ALIGN_CENTER;
  });

  // KPI card borders
  for (let col = 2; col <= 5; col++) {
    for (let row = 10; row <= 11; row++) {
      ws.getCell(row, col).border = {
        top: row === 10 ? { style: 'medium', color: { argb: BRAND.navy } } : undefined,
        bottom: row === 11 ? { style: 'medium', color: { argb: BRAND.navy } } : undefined,
        left: col === 2 || col === 3 || col === 4 || col === 5 ? { style: 'thin', color: { argb: BRAND.midGray } } : undefined,
        right: { style: 'thin', color: { argb: BRAND.midGray } },
      };
      ws.getCell(row, col).fill = FILL_LIGHT;
    }
  }

  ws.getRow(12).height = 20;

  // Client info table
  const infoStart = 13;
  const infoFields = [
    ['Industry', client.industry || '—'],
    ['AUM', client.aum || '—'],
    ['Products', Array.isArray(client.products) ? client.products.join(', ') : '—'],
    ['Kickoff Date', client.kickoffDate || 'TBD'],
    ['Go-Live Target', client.goLiveDate || 'TBD'],
    ['Generated', ts()],
    ['Version', '10.5.0'],
  ];

  ws.getRow(infoStart).height = 26;
  ws.mergeCells(`B${infoStart}:C${infoStart}`);
  ws.getCell(`B${infoStart}`).value = 'PROJECT DETAILS';
  ws.getCell(`B${infoStart}`).font = FONT_SECTION;

  infoFields.forEach((field, i) => {
    const row = infoStart + 1 + i;
    ws.getRow(row).height = 22;
    const labelCell = ws.getCell(row, 2);
    labelCell.value = field[0];
    labelCell.font = { ...FONT_BODY, bold: true, color: { argb: BRAND.darkGray } };
    labelCell.fill = FILL_LIGHT;
    labelCell.border = BORDER_THIN;

    const valCell = ws.getCell(row, 3);
    ws.mergeCells(row, 3, row, 5);
    valCell.value = field[1];
    valCell.font = FONT_BODY;
    valCell.border = BORDER_THIN;
  });

  // Footer
  const footRow = infoStart + infoFields.length + 2;
  ws.getRow(footRow).height = 16;
  ws.mergeCells(`B${footRow}:F${footRow}`);
  ws.getCell(`B${footRow}`).value = 'Allvue Systems — Professional Services';
  ws.getCell(`B${footRow}`).font = { ...FONT_SMALL, italic: true };

  ws.getRow(footRow + 1).height = 4;
  ws.mergeCells(`B${footRow + 1}:F${footRow + 1}`);
  ws.getCell(`B${footRow + 1}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.navy } };

  // Print setup
  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
}

// ─── Status helpers ──────────────────────────────────────────────
const STATUS_DISPLAY: Record<string, string> = {
  'not-started': 'Not Started',
  'in-progress': 'In Progress',
  'complete': 'Complete',
  'blocked': 'Blocked',
};

const STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  'not-started': { bg: BRAND.lightGray, fg: BRAND.textSecond },
  'in-progress': { bg: 'FFE0F2FE', fg: 'FF0369A1' },  // sky
  'complete':    { bg: BRAND.greenLight, fg: BRAND.green },
  'blocked':     { bg: BRAND.redLight, fg: BRAND.red },
};

function getSOEStatus(soeId: string, progress: ProgressMap): string {
  return STATUS_DISPLAY[progress[soeId]?.status || 'not-started'] || 'Not Started';
}

function getSOEStatusKey(soeId: string, progress: ProgressMap): string {
  return progress[soeId]?.status || 'not-started';
}

// ─── SOE Master Sheet ────────────────────────────────────────────
function buildSOEMasterSheet(wb: ExcelJS.Workbook, soes: SOE[], extended: boolean, progress: ProgressMap = {}) {
  const ws = wb.addWorksheet('SOE Master', { properties: { tabColor: { argb: BRAND.teal.slice(2) } } });

  const cols = extended
    ? ['SOE ID', 'Title', 'Phase', 'Category', 'Hours', 'Steps', 'Status', 'Delivery Model', 'Vendor', 'Description', 'Value Drivers', 'Dependencies', 'Success Criteria', 'Component', 'Use Case', 'User Stories']
    : ['SOE ID', 'Title', 'Phase', 'Category', 'Hours', 'Steps', 'Status', 'Delivery Model', 'Vendor', 'Component', 'Use Case'];

  const widths = extended
    ? [16, 42, 18, 18, 10, 8, 14, 16, 14, 45, 28, 28, 28, 16, 18, 30]
    : [16, 42, 18, 18, 10, 8, 14, 16, 14, 16, 18];

  setColumns(ws, widths);

  // Sheet title
  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  const title = ws.getCell('A1');
  title.value = 'SOE MASTER LIST';
  title.font = FONT_SECTION;
  title.fill = FILL_TEAL_LIGHT;

  // Header row
  const headerRow = 2;
  ws.getRow(headerRow).values = cols;
  styleHeaderRow(ws, headerRow, cols.length);
  freezePane(ws, headerRow, 2);
  addAutoFilter(ws, headerRow, cols.length);

  // Data
  const sorted = sortSOEs(soes);
  sorted.forEach((soe, i) => {
    const row = headerRow + 1 + i;
    const status = getSOEStatus(soe.soeId, progress);
    const pct = progress[soe.soeId]?.percentComplete ?? 0;
    const statusDisplay = pct > 0 && pct < 100 ? `${status} (${pct}%)` : status;

    const values = extended
      ? [soe.soeId, soe.title, getPhaseName(soe.phase), soe.category || '', soe.estimatedHours || 0,
         soe.executionSteps?.length || 0, statusDisplay, soe.deliveryModel || '', soe.vendor || '',
         soe.description || '',
         Array.isArray(soe.valueDrivers) ? soe.valueDrivers.join('; ') : '',
         Array.isArray(soe.dependencies) ? soe.dependencies.join('; ') : '',
         Array.isArray(soe.successCriteria) ? soe.successCriteria.join('; ') : '',
         soe.component || '', soe.useCase || '',
         Array.isArray(soe.userStories) ? soe.userStories.join('\n') : '']
      : [soe.soeId, soe.title, getPhaseName(soe.phase), soe.category || '', soe.estimatedHours || 0,
         soe.executionSteps?.length || 0, statusDisplay, soe.deliveryModel || '', soe.vendor || '',
         soe.component || '', soe.useCase || ''];

    ws.getRow(row).values = values;

    // Phase color indicator
    const phaseColor = PHASE_COLORS[soe.phase] || BRAND.darkGray;
    ws.getCell(row, 3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: phaseColor } };
    ws.getCell(row, 3).font = { ...FONT_BODY, color: { argb: BRAND.white }, bold: true };

    // Status color + dropdown
    const sk = getSOEStatusKey(soe.soeId, progress);
    const sc = STATUS_COLORS[sk] || STATUS_COLORS['not-started'];
    ws.getCell(row, 7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sc.bg } };
    ws.getCell(row, 7).font = { ...FONT_BODY, color: { argb: sc.fg }, bold: true };
    ws.getCell(row, 7).alignment = ALIGN_CENTER;
    ws.getCell(row, 7).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: ['"Not Started,In Progress,Complete,Blocked,Deferred"'],
    };
  });

  styleDataRows(ws, headerRow + 1, headerRow + sorted.length, cols.length);

  // Re-apply phase + status colors after styling (styling overwrites fills)
  sorted.forEach((soe, i) => {
    const row = headerRow + 1 + i;
    const phaseColor = PHASE_COLORS[soe.phase] || BRAND.darkGray;
    ws.getCell(row, 3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: phaseColor } };
    ws.getCell(row, 3).font = { ...FONT_BODY, color: { argb: BRAND.white }, bold: true };
    const sk = getSOEStatusKey(soe.soeId, progress);
    const sc = STATUS_COLORS[sk] || STATUS_COLORS['not-started'];
    ws.getCell(row, 7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sc.bg } };
    ws.getCell(row, 7).font = { ...FONT_BODY, color: { argb: sc.fg }, bold: true };
    ws.getCell(row, 7).alignment = ALIGN_CENTER;
  });

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

// ─── Execution Steps Sheet ───────────────────────────────────────
function buildStepsSheet(wb: ExcelJS.Workbook, soes: SOE[], extended: boolean, stepComments: Record<string, string> = {}) {
  const ws = wb.addWorksheet('Execution Steps', { properties: { tabColor: { argb: BRAND.orange.slice(2) } } });

  const cols = extended
    ? ['SOE ID', 'SOE Title', 'Phase', '#', 'Action', 'Description', 'Hrs', 'Responsible', 'Tools', 'Prerequisites', 'Outputs', 'Checkpoint', 'Instructions', 'Critical Notes', 'Nav Path', 'Expected Result', 'AI Level', 'Client Notes']
    : ['SOE ID', 'SOE Title', 'Phase', '#', 'Action', 'Description', 'Hrs', 'Responsible', 'Tools', 'Prerequisites', 'Outputs', 'Checkpoint', 'Instructions', 'Critical Notes', 'Nav Path', 'Expected Result'];

  const widths = extended
    ? [14, 32, 15, 5, 28, 42, 6, 16, 18, 20, 28, 24, 28, 24, 22, 22, 9, 36]
    : [14, 32, 15, 5, 28, 42, 6, 16, 18, 20, 28, 24, 28, 24, 22, 22];

  setColumns(ws, widths);

  // Sheet title
  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = extended ? 'ALL EXECUTION STEPS — VALUE FRAMEWORK' : 'EXECUTION STEPS';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.orangeLight } };

  // Header
  const headerRow = 2;
  ws.getRow(headerRow).values = cols;
  styleHeaderRow(ws, headerRow, cols.length);
  freezePane(ws, headerRow, 2);
  addAutoFilter(ws, headerRow, cols.length);

  // Data
  const sorted = sortSOEs(soes);
  let dataRow = headerRow + 1;
  sorted.forEach(soe => {
    if (!soe.executionSteps?.length) return;
    soe.executionSteps.forEach(step => {
      const commentKey = `${soe.soeId}-${step.num}`;
      const values = extended
        ? [soe.soeId, soe.title, getPhaseName(soe.phase), step.num, step.action, step.description || '',
           step.hours || 0, step.responsible || '', step.tools || '', step.prerequisites || '',
           step.outputs || '', step.checkpoint || '', step.instructions || '',
           step.criticalNotes || '', step.navigationPath || '', step.expectedResult || '',
           getAILevel(step), stepComments[commentKey] || '']
        : [soe.soeId, soe.title, getPhaseName(soe.phase), step.num, step.action, step.description || '',
           step.hours || 0, step.responsible || '', step.tools || '', step.prerequisites || '',
           step.outputs || '', step.checkpoint || '', step.instructions || '',
           step.criticalNotes || '', step.navigationPath || '', step.expectedResult || ''];

      ws.getRow(dataRow).values = values;

      // Highlight critical notes
      if (step.criticalNotes) {
        const cn = extended ? 14 : 14;
        ws.getCell(dataRow, cn).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amberLight } };
      }

      // Color AI Level
      if (extended) {
        const aiCol = 17;
        const aiLevel = getAILevel(step);
        const aiColor = aiLevel === 'HIGH' ? BRAND.greenLight : aiLevel === 'MEDIUM' ? BRAND.amberLight : BRAND.lightGray;
        ws.getCell(dataRow, aiCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: aiColor } };
        ws.getCell(dataRow, aiCol).alignment = ALIGN_CENTER;
      }

      dataRow++;
    });
  });

  styleDataRows(ws, headerRow + 1, dataRow - 1, cols.length);

  // Re-apply conditional colors
  dataRow = headerRow + 1;
  sorted.forEach(soe => {
    if (!soe.executionSteps?.length) return;
    soe.executionSteps.forEach(step => {
      if (step.criticalNotes) {
        ws.getCell(dataRow, 14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amberLight } };
      }
      if (extended) {
        const aiLevel = getAILevel(step);
        const aiColor = aiLevel === 'HIGH' ? BRAND.greenLight : aiLevel === 'MEDIUM' ? BRAND.amberLight : BRAND.lightGray;
        ws.getCell(dataRow, 17).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: aiColor } };
      }
      dataRow++;
    });
  });

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

// ─── Timeline Sheet ──────────────────────────────────────────────
function buildTimelineSheet(wb: ExcelJS.Workbook, soes: SOE[]) {
  const ws = wb.addWorksheet('Timeline', { properties: { tabColor: { argb: BRAND.green.slice(2) } } });
  setColumns(ws, [4, 24, 12, 12, 12, 30, 4]);

  // Title
  ws.getRow(1).height = 30;
  ws.mergeCells('B1:F1');
  ws.getCell('B1').value = 'IMPLEMENTATION TIMELINE';
  ws.getCell('B1').font = FONT_SECTION;
  ws.getCell('B1').fill = FILL_TEAL_LIGHT;

  // Header
  ws.getRow(2).height = 28;
  ['Phase', 'SOEs', 'Hours', 'Est. Weeks', 'Visual'].forEach((h, i) => {
    const cell = ws.getCell(2, i + 2);
    cell.value = h;
    cell.font = FONT_HEADER;
    cell.fill = FILL_NAVY;
    cell.alignment = ALIGN_CENTER;
    cell.border = BORDER_THIN;
  });

  // Phase data
  const phaseGroups: Record<string, { count: number; hours: number }> = {};
  soes.forEach(soe => {
    const p = soe.phase || 'configuration';
    if (!phaseGroups[p]) phaseGroups[p] = { count: 0, hours: 0 };
    phaseGroups[p].count++;
    phaseGroups[p].hours += (soe.estimatedHours || 0);
  });

  const maxHours = Math.max(...Object.values(phaseGroups).map(g => g.hours), 1);
  let row = 3;

  STANDARD_PHASES.forEach(phase => {
    const d = phaseGroups[phase.id];
    if (!d?.count) return;

    ws.getRow(row).height = 26;
    const phaseColor = PHASE_COLORS[phase.id] || BRAND.darkGray;

    ws.getCell(row, 2).value = phase.name;
    ws.getCell(row, 2).font = { ...FONT_BODY, bold: true };
    ws.getCell(row, 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: phaseColor } };
    ws.getCell(row, 2).font = { ...FONT_BODY, bold: true, color: { argb: BRAND.white } };

    ws.getCell(row, 3).value = d.count;
    ws.getCell(row, 3).alignment = ALIGN_CENTER;

    ws.getCell(row, 4).value = d.hours;
    ws.getCell(row, 4).alignment = ALIGN_CENTER;

    ws.getCell(row, 5).value = Math.ceil(d.hours / 40);
    ws.getCell(row, 5).alignment = ALIGN_CENTER;

    // Visual bar using repeated block character
    const barLen = Math.round((d.hours / maxHours) * 20);
    ws.getCell(row, 6).value = '█'.repeat(barLen) + ` ${Math.round((d.hours || 0) * 10) / 10}h`;
    ws.getCell(row, 6).font = { ...FONT_BODY, color: { argb: phaseColor } };

    for (let c = 2; c <= 6; c++) {
      ws.getCell(row, c).border = BORDER_THIN;
    }
    row++;
  });

  // Totals row
  ws.getRow(row).height = 28;
  ws.getCell(row, 2).value = 'TOTAL';
  ws.getCell(row, 2).font = { ...FONT_BODY, bold: true };
  ws.getCell(row, 2).fill = FILL_LIGHT;
  ws.getCell(row, 3).value = soes.length;
  ws.getCell(row, 3).font = { ...FONT_BODY, bold: true };
  ws.getCell(row, 3).alignment = ALIGN_CENTER;
  ws.getCell(row, 4).value = soes.reduce((s, e) => s + (e.estimatedHours || 0), 0);
  ws.getCell(row, 4).font = { ...FONT_BODY, bold: true };
  ws.getCell(row, 4).alignment = ALIGN_CENTER;
  ws.getCell(row, 5).value = Math.ceil(soes.reduce((s, e) => s + (e.estimatedHours || 0), 0) / 40);
  ws.getCell(row, 5).font = { ...FONT_BODY, bold: true };
  ws.getCell(row, 5).alignment = ALIGN_CENTER;
  for (let c = 2; c <= 6; c++) {
    ws.getCell(row, c).border = {
      top: { style: 'medium', color: { argb: BRAND.navy } },
      bottom: { style: 'medium', color: { argb: BRAND.navy } },
      left: { style: 'thin', color: { argb: BRAND.midGray } },
      right: { style: 'thin', color: { argb: BRAND.midGray } },
    };
  }

  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
}

// ─── Risk Register Sheet ─────────────────────────────────────────
function buildRiskSheet(wb: ExcelJS.Workbook, sowRisks: string[]) {
  const ws = wb.addWorksheet('Risk Register', { properties: { tabColor: { argb: BRAND.red.slice(2) } } });
  const cols = ['ID', 'Category', 'Description', 'Probability', 'Impact', 'Mitigation', 'Owner', 'Status'];
  setColumns(ws, [10, 14, 50, 14, 12, 45, 12, 12]);

  // Title
  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = 'RISK REGISTER';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.redLight } };

  // Header
  ws.getRow(2).values = cols;
  styleHeaderRow(ws, 2, cols.length);
  addAutoFilter(ws, 2, cols.length);
  freezePane(ws, 2);

  let row = 3;

  // SOW risks
  sowRisks.forEach((risk, i) => {
    ws.getRow(row).values = [`SOW-R${String(i + 1).padStart(3, '0')}`, 'SOW', risk, 'Medium', 'Medium', 'TBD', 'PM', 'Open'];
    row++;
  });

  // Template risks
  const templateRisks = [
    ['R001', 'Data', 'Data quality issues discovered during migration', 'Medium', 'High', 'Early data profiling and cleansing sprints', 'Data Lead', 'Open'],
    ['R002', 'Resource', 'Client availability constraints', 'Medium', 'Medium', 'Advance scheduling and backup contacts', 'PM', 'Open'],
    ['R003', 'Integration', 'Third-party API changes', 'Low', 'High', 'Version locking and regression testing', 'Tech Lead', 'Open'],
    ['R004', 'Timeline', 'Scope creep from additional requirements', 'Medium', 'Medium', 'Change control process', 'PM', 'Open'],
  ];
  templateRisks.forEach(r => { ws.getRow(row).values = r; row++; });

  styleDataRows(ws, 3, row - 1, cols.length);

  // Probability/Impact dropdowns + conditional color
  for (let r = 3; r < row; r++) {
    ws.getCell(r, 4).dataValidation = { type: 'list', allowBlank: false, formulae: ['"Low,Medium,High"'] };
    ws.getCell(r, 5).dataValidation = { type: 'list', allowBlank: false, formulae: ['"Low,Medium,High"'] };
    ws.getCell(r, 8).dataValidation = { type: 'list', allowBlank: false, formulae: ['"Open,Mitigated,Closed,Accepted"'] };

    // Color high impact
    const impact = String(ws.getCell(r, 5).value);
    if (impact === 'High') {
      ws.getCell(r, 5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.redLight } };
      ws.getCell(r, 5).font = { ...FONT_BODY, color: { argb: BRAND.red }, bold: true };
    }
  }

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

// ─── Validation Sheet ────────────────────────────────────────────
function buildValidationSheet(wb: ExcelJS.Workbook, soes: SOE[]) {
  const ws = wb.addWorksheet('Validation', { properties: { tabColor: { argb: BRAND.amber.slice(2) } } });
  const cols = ['Severity', 'Issue Type', 'SOE ID', 'SOE Title', 'Step', 'Details'];
  setColumns(ws, [12, 18, 16, 40, 8, 55]);

  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = 'VALIDATION REPORT';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amberLight } };

  ws.getRow(2).values = cols;
  styleHeaderRow(ws, 2, cols.length);
  addAutoFilter(ws, 2, cols.length);

  let row = 3;
  sortSOEs(soes).forEach(soe => {
    const totalStepHours = (soe.executionSteps || []).reduce((s, step) => s + (step.hours || 0), 0);
    const est = soe.estimatedHours || 0;

    if (totalStepHours !== est && est > 0) {
      ws.getRow(row).values = ['Warning', 'Hours Mismatch', soe.soeId, soe.title, '', `Step hours (${totalStepHours}) ≠ estimated (${est})`];
      ws.getCell(row, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amberLight } };
      row++;
    }

    (soe.executionSteps || []).forEach(step => {
      if (!step.hours) {
        ws.getRow(row).values = ['Error', 'Zero Hours', soe.soeId, soe.title, step.num, `"${step.action}" has 0 hours`];
        ws.getCell(row, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.redLight } };
        ws.getCell(row, 1).font = { ...FONT_BODY, color: { argb: BRAND.red }, bold: true };
        row++;
      }
      if ((step.hours || 0) > 40) {
        ws.getRow(row).values = ['Warning', 'Excessive Hours', soe.soeId, soe.title, step.num, `"${step.action}" has ${Math.round((step.hours || 0) * 10) / 10}h (> 40)`];
        ws.getCell(row, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amberLight } };
        row++;
      }
    });
  });

  if (row > 3) styleDataRows(ws, 3, row - 1, cols.length);

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

// ─── ULTIMATE Details Sheet ──────────────────────────────────────
function buildUltimateDetailsSheet(wb: ExcelJS.Workbook, soes: SOE[]) {
  const ws = wb.addWorksheet('ULTIMATE Details', { properties: { tabColor: { argb: BRAND.navyLight.slice(2) } } });
  const cols = ['SOE ID', 'SOE Title', 'Step #', 'Type', 'Field / Issue', 'Value / Cause', 'Notes / Solution'];
  setColumns(ws, [14, 36, 7, 16, 28, 32, 42]);

  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = 'ULTIMATE CONFIGURATION DETAILS';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = FILL_TEAL_LIGHT;

  ws.getRow(2).values = cols;
  styleHeaderRow(ws, 2, cols.length);
  addAutoFilter(ws, 2, cols.length);
  freezePane(ws, 2);

  let row = 3;
  let hasData = false;

  sortSOEs(soes).forEach(soe => {
    (soe.executionSteps || []).forEach(step => {
      if (step.fieldTable?.length) {
        step.fieldTable.forEach(entry => {
          ws.getRow(row).values = [soe.soeId, soe.title, step.num, 'Field Config', entry.field || '', entry.value || '', entry.notes || ''];
          ws.getCell(row, 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealLight } };
          row++;
          hasData = true;
        });
      }
      if (step.troubleshooting?.length) {
        step.troubleshooting.forEach(entry => {
          ws.getRow(row).values = [soe.soeId, soe.title, step.num, 'Troubleshoot', entry.issue || '', entry.cause || '', entry.solution || ''];
          ws.getCell(row, 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.redLight } };
          row++;
          hasData = true;
        });
      }
    });
  });

  if (hasData) styleDataRows(ws, 3, row - 1, cols.length);
  // Re-apply type colors
  row = 3;
  sortSOEs(soes).forEach(soe => {
    (soe.executionSteps || []).forEach(step => {
      (step.fieldTable || []).forEach(() => {
        ws.getCell(row, 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tealLight } };
        row++;
      });
      (step.troubleshooting || []).forEach(() => {
        ws.getCell(row, 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.redLight } };
        row++;
      });
    });
  });

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return hasData;
}

// ─── SOW Enrichment Sheet ────────────────────────────────────────
function buildEnrichmentSheet(wb: ExcelJS.Workbook, customWorkItems: CustomWorkItem[]) {
  const enriched = customWorkItems.filter(cw => cw.valueFramework || cw.userStories?.length || cw.technicalDesign);
  if (!enriched.length) return false;

  const ws = wb.addWorksheet('SOW Enrichment', { properties: { tabColor: { argb: BRAND.green.slice(2) } } });
  const cols = ['Item', 'Priority', 'Days', 'Classification', 'Rationale', 'Client Benefit',
    'Measurable Outcome', 'User Stories', 'Tech Approach', 'Components', 'SQL Objects',
    'Config Steps', 'Integration Points', 'Complexity', 'Assumptions', 'Risks', 'Dependencies'];
  setColumns(ws, [30, 8, 7, 14, 30, 30, 26, 40, 34, 24, 20, 34, 24, 12, 30, 30, 24]);

  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = 'SOW ENRICHMENT — VALUE FRAMEWORK';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };

  ws.getRow(2).values = cols;
  styleHeaderRow(ws, 2, cols.length);
  addAutoFilter(ws, 2, cols.length);
  freezePane(ws, 2, 1);

  let row = 3;
  enriched.forEach(cw => {
    const vf = cw.valueFramework;
    const td = cw.technicalDesign;
    ws.getRow(row).values = [
      cw.name, `P${cw.priority}`, cw.effortDays,
      vf?.classification || '', vf?.rationale || '', vf?.clientBenefit || '', vf?.measurableOutcome || '',
      Array.isArray(cw.userStories) ? cw.userStories.join('\n\n') : '',
      td?.approach || '',
      Array.isArray(td?.components) ? td!.components.join('; ') : '',
      Array.isArray(td?.sqlObjects) ? td!.sqlObjects.join('; ') : '',
      Array.isArray(td?.configSteps) ? td!.configSteps.join('\n') : '',
      Array.isArray(td?.integrationPoints) ? td!.integrationPoints.join('; ') : '',
      td?.estimatedComplexity || '',
      Array.isArray(cw.assumptions) ? cw.assumptions.join('\n') : '',
      Array.isArray(cw.risks) ? cw.risks.join('\n') : '',
      Array.isArray(cw.dependencies) ? cw.dependencies.join('\n') : '',
    ];

    // Classification color
    const classColors: Record<string, string> = {
      'FOUND': BRAND.navyLight, 'ACCEL': BRAND.green, 'RISK': BRAND.red,
      'QUALITY': 'FF7C3AED', 'SCALE': BRAND.amber,
    };
    const cls = vf?.classification || '';
    if (classColors[cls]) {
      ws.getCell(row, 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: classColors[cls] } };
      ws.getCell(row, 4).font = { ...FONT_BODY, color: { argb: BRAND.white }, bold: true };
    }

    // Complexity color
    const cplx = td?.estimatedComplexity || '';
    const cplxColors: Record<string, string> = { low: BRAND.greenLight, medium: BRAND.amberLight, high: BRAND.redLight };
    if (cplxColors[cplx]) {
      ws.getCell(row, 14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cplxColors[cplx] } };
    }

    row++;
  });

  styleDataRows(ws, 3, row - 1, cols.length);

  // Re-apply classification/complexity colors
  row = 3;
  enriched.forEach(cw => {
    const cls = cw.valueFramework?.classification || '';
    const classColors: Record<string, string> = {
      'FOUND': BRAND.navyLight, 'ACCEL': BRAND.green, 'RISK': BRAND.red,
      'QUALITY': 'FF7C3AED', 'SCALE': BRAND.amber,
    };
    if (classColors[cls]) {
      ws.getCell(row, 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: classColors[cls] } };
      ws.getCell(row, 4).font = { ...FONT_BODY, color: { argb: BRAND.white }, bold: true };
    }
    const cplx = cw.technicalDesign?.estimatedComplexity || '';
    const cplxColors: Record<string, string> = { low: BRAND.greenLight, medium: BRAND.amberLight, high: BRAND.redLight };
    if (cplxColors[cplx]) {
      ws.getCell(row, 14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cplxColors[cplx] } };
    }
    row++;
  });

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return true;
}

// ─── Checklist Sheet ─────────────────────────────────────────────
function buildChecklistSheet(wb: ExcelJS.Workbook, soes: SOE[], progress: ProgressMap = {}, stepComments: Record<string, string> = {}) {
  const ws = wb.addWorksheet('Checklist', { properties: { tabColor: { argb: BRAND.green.slice(2) } } });
  const cols = ['SOE ID', 'SOE Title', 'Phase', 'Step #', 'Action', 'Hrs', 'Responsible', 'Done', '% Complete', 'Acceptance Criteria', 'Deliverables', 'Notes'];
  setColumns(ws, [14, 34, 15, 6, 30, 6, 16, 8, 11, 36, 30, 36]);

  // Title
  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = 'IMPLEMENTATION CHECKLIST';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };

  // Summary stats row
  ws.getRow(2).height = 22;
  const totalSteps = soes.reduce((s, e) => s + (e.executionSteps?.length || 0), 0);
  let completedSteps = 0;
  soes.forEach(soe => {
    const p = progress[soe.soeId];
    if (p?.stepsComplete) completedSteps += p.stepsComplete.length;
  });
  const overallPct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

  ws.mergeCells(2, 1, 2, 4);
  ws.getCell('A2').value = `Overall Progress: ${completedSteps} / ${totalSteps} steps complete (${overallPct}%)`;
  ws.getCell('A2').font = { ...FONT_BODY, bold: true, color: { argb: overallPct === 100 ? BRAND.green : overallPct > 0 ? '0369A1' : BRAND.textSecond } };

  // Progress bar visual
  ws.mergeCells(2, 5, 2, 8);
  const barLen = Math.round(overallPct / 5);
  ws.getCell(2, 5).value = '█'.repeat(barLen) + '░'.repeat(20 - barLen) + ` ${overallPct}%`;
  ws.getCell(2, 5).font = { ...FONT_BODY, color: { argb: overallPct === 100 ? BRAND.green : BRAND.navy } };

  ws.mergeCells(2, 9, 2, cols.length);
  const exportDate = new Date().toLocaleString();
  ws.getCell(2, 9).value = `Exported: ${exportDate}`;
  ws.getCell(2, 9).font = FONT_SMALL;
  ws.getCell(2, 9).alignment = { horizontal: 'right', vertical: 'middle' };

  // Header row
  const headerRow = 3;
  ws.getRow(headerRow).values = cols;
  styleHeaderRow(ws, headerRow, cols.length);
  freezePane(ws, headerRow, 2);
  addAutoFilter(ws, headerRow, cols.length);

  // Data — one row per step, grouped by SOE
  const sorted = sortSOEs(soes);
  let dataRow = headerRow + 1;

  sorted.forEach(soe => {
    const prog = progress[soe.soeId];
    const stepsComplete = prog?.stepsComplete || [];
    const soeStepCount = soe.executionSteps?.length || 0;
    const soePct = soeStepCount > 0 ? Math.round((stepsComplete.length / soeStepCount) * 100) : 0;

    // Acceptance criteria & deliverables (SOE-level, shown on first step row)
    const acStr = Array.isArray(soe.acceptanceCriteria) ? soe.acceptanceCriteria.map((ac, i) => {
      // If all steps done, mark criteria as checked
      const checked = soePct === 100 ? '☑' : '☐';
      return `${checked} ${ac}`;
    }).join('\n') : '';

    const delStr = Array.isArray(soe.deliverables) ? soe.deliverables.map(d => {
      const checked = soePct === 100 ? '☑' : '☐';
      return `${checked} ${d}`;
    }).join('\n') : '';

    if (!soe.executionSteps?.length) {
      // SOE with no steps — single row
      ws.getRow(dataRow).values = [
        soe.soeId, soe.title, getPhaseName(soe.phase), '', '—', 0, '', soePct === 100 ? '☑' : '☐',
        `${soePct}%`, acStr, delStr, ''
      ];
      dataRow++;
      return;
    }

    soe.executionSteps.forEach((step, stepIdx) => {
      const isDone = stepsComplete.includes(step.num);
      const commentKey = `${soe.soeId}-${step.num}`;
      const comment = stepComments[commentKey] || '';

      ws.getRow(dataRow).values = [
        soe.soeId,
        stepIdx === 0 ? soe.title : '', // Only show title on first step row
        stepIdx === 0 ? getPhaseName(soe.phase) : '',
        step.num,
        step.action,
        step.hours || 0,
        step.responsible || '',
        isDone ? '☑' : '☐',
        stepIdx === 0 ? `${soePct}%` : '',
        stepIdx === 0 ? acStr : '',
        stepIdx === 0 ? delStr : '',
        comment,
      ];

      // Done column styling
      const doneCell = ws.getCell(dataRow, 8);
      doneCell.alignment = ALIGN_CENTER;
      if (isDone) {
        doneCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };
        doneCell.font = { ...FONT_BODY, color: { argb: BRAND.green }, bold: true };
      }

      // Percentage column styling on first row
      if (stepIdx === 0) {
        const pctCell = ws.getCell(dataRow, 9);
        pctCell.alignment = ALIGN_CENTER;
        if (soePct === 100) {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };
          pctCell.font = { ...FONT_BODY, color: { argb: BRAND.green }, bold: true };
        } else if (soePct > 0) {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
          pctCell.font = { ...FONT_BODY, color: { argb: '0369A1' }, bold: true };
        }
      }

      dataRow++;
    });

    // SOE separator — thin colored border on last row of SOE group
    const lastRow = dataRow - 1;
    for (let c = 1; c <= cols.length; c++) {
      const cell = ws.getCell(lastRow, c);
      cell.border = {
        ...BORDER_THIN,
        bottom: { style: 'medium', color: { argb: PHASE_COLORS[soe.phase] || BRAND.midGray } },
      };
    }
  });

  styleDataRows(ws, headerRow + 1, dataRow - 1, cols.length);

  // Re-apply done/percentage colors after styleDataRows (which overwrites fills)
  let reRow = headerRow + 1;
  sorted.forEach(soe => {
    const prog = progress[soe.soeId];
    const stepsComplete = prog?.stepsComplete || [];
    const soeStepCount = soe.executionSteps?.length || 0;
    const soePct = soeStepCount > 0 ? Math.round((stepsComplete.length / soeStepCount) * 100) : 0;

    if (!soe.executionSteps?.length) {
      // Re-color done cell
      const doneCell = ws.getCell(reRow, 8);
      doneCell.alignment = ALIGN_CENTER;
      if (soePct === 100) {
        doneCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };
        doneCell.font = { ...FONT_BODY, color: { argb: BRAND.green }, bold: true };
      }
      reRow++;
      return;
    }

    soe.executionSteps.forEach((step, stepIdx) => {
      const isDone = stepsComplete.includes(step.num);
      const doneCell = ws.getCell(reRow, 8);
      doneCell.alignment = ALIGN_CENTER;
      if (isDone) {
        doneCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };
        doneCell.font = { ...FONT_BODY, color: { argb: BRAND.green }, bold: true };
      }
      if (stepIdx === 0) {
        const pctCell = ws.getCell(reRow, 9);
        pctCell.alignment = ALIGN_CENTER;
        if (soePct === 100) {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.greenLight } };
          pctCell.font = { ...FONT_BODY, color: { argb: BRAND.green }, bold: true };
        } else if (soePct > 0) {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
          pctCell.font = { ...FONT_BODY, color: { argb: '0369A1' }, bold: true };
        }
      }
      // SOE separator border
      if (stepIdx === soe.executionSteps!.length - 1) {
        for (let c = 1; c <= cols.length; c++) {
          ws.getCell(reRow, c).border = {
            ...BORDER_THIN,
            bottom: { style: 'medium', color: { argb: PHASE_COLORS[soe.phase] || BRAND.midGray } },
          };
        }
      }
      reRow++;
    });
  });

  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

// ─── Jira Import Sheet ───────────────────────────────────────────
function buildJiraSheet(wb: ExcelJS.Workbook, soes: SOE[]) {
  const ws = wb.addWorksheet('Jira Import', { properties: { tabColor: { argb: BRAND.darkGray.slice(2) } } });
  const cols = ['Summary', 'Description', 'Issue Type', 'Priority', 'Labels', 'Story Points'];
  setColumns(ws, [50, 60, 12, 12, 18, 12]);

  ws.getRow(1).values = cols;
  styleHeaderRow(ws, 1, cols.length);
  addAutoFilter(ws, 1, cols.length);

  let row = 2;
  sortSOEs(soes).forEach(soe => {
    ws.getRow(row).values = [`[${soe.soeId}] ${soe.title}`, soe.description || '', 'Epic', 'Medium', getPhaseName(soe.phase), soe.estimatedHours || 0];
    ws.getCell(row, 3).font = { ...FONT_BODY, bold: true, color: { argb: BRAND.navy } };
    row++;
    (soe.executionSteps || []).forEach(step => {
      ws.getRow(row).values = [step.action, `${step.description || ''}\n\nOutputs: ${step.outputs || ''}\nCheckpoint: ${step.checkpoint || ''}`, 'Story', 'Medium', getPhaseName(soe.phase), step.hours || 0];
      row++;
    });
  });

  styleDataRows(ws, 2, row - 1, cols.length);
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

// ─── Integration Details Sheet ───────────────────────────────────
function buildIntegrationSheet(wb: ExcelJS.Workbook, soes: SOE[]) {
  const integrations = soes.filter(s => s.productId === 'prod-integrations');
  if (!integrations.length) return false;

  const ws = wb.addWorksheet('Integrations', { properties: { tabColor: { argb: BRAND.amber.slice(2) } } });
  const cols = ['SOE ID', 'Integration Name', 'Vendor', 'Category', 'Hours', 'Steps'];
  setColumns(ws, [18, 42, 18, 26, 10, 8]);

  ws.getRow(1).height = 30;
  ws.mergeCells(1, 1, 1, cols.length);
  ws.getCell('A1').value = 'PRODUCTIZED INTEGRATIONS';
  ws.getCell('A1').font = FONT_SECTION;
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.amberLight } };

  ws.getRow(2).values = cols;
  styleHeaderRow(ws, 2, cols.length);

  let row = 3;
  integrations.forEach(soe => {
    ws.getRow(row).values = [soe.soeId, soe.title, soe.vendor || '', soe.category || '', soe.estimatedHours || 0, soe.executionSteps?.length || 0];
    row++;
  });
  styleDataRows(ws, 3, row - 1, cols.length);
  return true;
}

// ─── Browser Download Helper ─────────────────────────────────────
async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ═══════════════════════════════════════════════════════════════════
//  PUBLIC API
// ═══════════════════════════════════════════════════════════════════

export async function generateStandardPlaybookExcel(
  client: ClientInfo,
  soes: SOE[],
  progress: ProgressMap = {},
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Allvue Implementation Platform';
  wb.created = new Date();

  buildCoverSheet(wb, client, soes, 'standard');
  buildSOEMasterSheet(wb, soes, false, progress);
  buildChecklistSheet(wb, soes, progress);
  buildStepsSheet(wb, soes, false);
  buildTimelineSheet(wb, soes);
  buildValidationSheet(wb, soes);
  buildJiraSheet(wb, soes);

  const filename = `${client.name.replace(/\s+/g, '_')}_Standard_Playbook_${ts()}.xlsx`;
  await downloadWorkbook(wb, filename);
}

export async function generateValuePlaybookExcel(
  client: ClientInfo,
  soes: SOE[],
  stepComments: Record<string, string> = {},
  sowRisks: string[] = [],
  customWorkItems: CustomWorkItem[] = [],
  progress: ProgressMap = {},
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Allvue Implementation Platform';
  wb.created = new Date();

  buildCoverSheet(wb, client, soes, 'value');
  buildSOEMasterSheet(wb, soes, true, progress);
  buildChecklistSheet(wb, soes, progress, stepComments);
  buildStepsSheet(wb, soes, true, stepComments);
  buildUltimateDetailsSheet(wb, soes);
  buildTimelineSheet(wb, soes);
  buildRiskSheet(wb, sowRisks);
  buildValidationSheet(wb, soes);
  buildIntegrationSheet(wb, soes);
  buildEnrichmentSheet(wb, customWorkItems);
  buildJiraSheet(wb, soes);

  const filename = `${client.name.replace(/\s+/g, '_')}_Value_Playbook_${ts()}.xlsx`;
  await downloadWorkbook(wb, filename);
}

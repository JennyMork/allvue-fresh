/**
 * SOW Export Service
 *
 * Generates PDF (via HTML print) and Word (.docx) exports of the SOW document.
 * Follows the exact structure of the Allvue Standard Program Charter v1.10.1-2.
 */

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  HeadingLevel,
  AlignmentType,
  BorderStyle,
  WidthType,
  ShadingType,
  LevelFormat,
  PageBreak,
  ImageRun,
} from 'docx';
import html2pdf from 'html2pdf.js';
import PptxGenJS from 'pptxgenjs';
import type { SOWDocument } from '@/types/sowBuilder';
import sowTemplateDefaults from '@/data/sowTemplateDefaults.json';

// ─── Shared Constants ───────────────────────────────────────────

const ALLVUE_BLUE = '1B4F72';
const HEADER_FILL = 'D5E8F0';
const ALT_ROW_FILL = 'F2F8FC';
const BORDER = { style: BorderStyle.SINGLE, size: 1, color: 'AAAAAA' };
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
const PAGE_WIDTH = 9360; // US Letter with 1" margins in DXA
const CELL_MARGINS = { top: 60, bottom: 60, left: 100, right: 100 };

/** Escape HTML special characters to prevent markup injection in template literals */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── Word Export ────────────────────────────────────────────────

export async function exportSOWAsWord(doc: SOWDocument): Promise<void> {
  const wordDoc = buildWordDocument(doc);
  const blob = await Packer.toBlob(wordDoc);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${doc.clientLegalName || 'Client'} - Allvue - Program Charter - v${doc.versionHistory?.length || doc.version} [${doc.status}].docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildWordDocument(doc: SOWDocument): Document {
  const children: (Paragraph | Table)[] = [];

  // ── Cover / Title ─────────────────────────────────────────────
  children.push(
    new Paragraph({ spacing: { after: 600 }, children: [] }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [new TextRun({ text: 'Implementation SOW', size: 48, bold: true, font: 'Arial', color: ALLVUE_BLUE })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
      children: [new TextRun({ text: `${doc.clientLegalName || '[Client Name]'}`, size: 36, font: 'Arial', color: ALLVUE_BLUE })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 },
      children: [new TextRun({ text: 'Allvue Systems, LLC', size: 28, font: 'Arial', color: '666666' })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
      children: [new TextRun({ text: `Effective Date: ${doc.effectiveDate || '[TBD]'}`, size: 22, font: 'Arial' })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 600 },
      children: [new TextRun({ text: `Expiration Date: ${doc.expirationDate || '[TBD]'}`, size: 22, font: 'Arial' })],
    }),
    new Paragraph({ children: [new PageBreak()] })
  );

  // ── Document Version Info ──────────────────────────────────────
  children.push(
    new Paragraph({
      spacing: { after: 200 },
      children: [new TextRun({ text: `Document Status: ${(doc.status || 'draft').toUpperCase()}`, size: 20, font: 'Arial', color: '666666' })],
    }),
    new Paragraph({
      spacing: { after: 100 },
      children: [new TextRun({ text: `Version: ${doc.versionHistory?.length || doc.version}`, size: 20, font: 'Arial', color: '666666' })],
    }),
  );

  if (doc.versionHistory && doc.versionHistory.length > 0) {
    children.push(
      new Paragraph({ spacing: { before: 200, after: 100 }, children: [new TextRun({ text: 'Version History', size: 22, bold: true, font: 'Arial', color: ALLVUE_BLUE })] }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: ['Version', 'Date', 'Author', 'Status', 'Summary'].map(h =>
              new TableCell({
                shading: { fill: HEADER_FILL },
                children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 18, font: 'Arial', color: ALLVUE_BLUE })] })],
                width: { size: h === 'Summary' ? 40 : 15, type: WidthType.PERCENTAGE },
              })
            ),
          }),
          ...doc.versionHistory.map(entry =>
            new TableRow({
              children: [
                String(entry.versionNum),
                new Date(entry.timestamp).toLocaleDateString(),
                entry.author,
                entry.status,
                entry.summary,
              ].map(val =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: val, size: 18, font: 'Arial' })] })],
                })
              ),
            })
          ),
        ],
      }),
    );
  }

  // ── Engagement Overview Stats ─────────────────────────────────
  const totalCostWord = doc.feeLineItems.reduce((s, i) => s + (i.isLicenseBundled ? 0 : i.cost), 0);
  const totalDaysWord = doc.feeLineItems.reduce((s, i) => s + i.effortDays, 0);
  const maxPhaseWord = doc.feeLineItems.reduce((m, i) => Math.max(m, i.phase), 1);
  const productCountWord = doc.standardConfigItems.length + doc.additionalConfigItems.length;
  const integrationCountWord = doc.standardIntegrations.length;

  children.push(
    new Paragraph({ spacing: { before: 300, after: 100 }, children: [new TextRun({ text: 'Engagement Overview', size: 28, bold: true, font: 'Arial', color: ALLVUE_BLUE })] }),
  );
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: ['Total Investment', 'Effort (Days)', 'Products', 'Integrations', 'Phases'].map(h =>
            new TableCell({
              shading: { fill: ALLVUE_BLUE, type: ShadingType.SOLID, color: ALLVUE_BLUE },
              children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: h, bold: true, size: 16, font: 'Arial', color: 'FFFFFF' })] })],
              borders: BORDERS,
              margins: CELL_MARGINS,
            })
          ),
        }),
        new TableRow({
          children: [
            `$${totalCostWord.toLocaleString()}`,
            String(totalDaysWord),
            String(productCountWord),
            String(integrationCountWord),
            String(maxPhaseWord),
          ].map(val =>
            new TableCell({
              children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: val, size: 22, bold: true, font: 'Arial', color: ALLVUE_BLUE })] })],
              borders: BORDERS,
              margins: CELL_MARGINS,
            })
          ),
        }),
      ],
    }),
  );

  children.push(new Paragraph({ children: [new PageBreak()] }));

  // ── Section I: Scope of Services ────────────────────────────────
  const preambleTemplate = (sowTemplateDefaults as Record<string, unknown>).scopeOfServicesPreamble as string || '';
  const preambleText = preambleTemplate.replace(/\{CLIENT_NAME\}/g, doc.clientLegalName || '[Client Name]');
  const scopeLabel = (sowTemplateDefaults as Record<string, unknown>).scopeOfServicesLabel as string || 'Scope of Services';
  children.push(sectionHeading(`I. ${scopeLabel}`));
  children.push(bodyParagraph(preambleText));

  // ── Section II: Implementation Fees ───────────────────────────
  children.push(sectionHeading('II. Implementation Fees'));

  // Use appropriate fee preamble based on fee structure
  let feePreambleText = '';
  if (doc.feeConfig.feeStructure === 'tm-only') {
    feePreambleText = (sowTemplateDefaults as Record<string, unknown>).tmFeeTablePreamble as string || '';
  } else if (doc.feeConfig.feeStructure === 'fixed-only') {
    feePreambleText = (sowTemplateDefaults as Record<string, unknown>).fixedFeeTablePreamble as string || '';
  } else {
    // mixed - default to T&M
    feePreambleText = (sowTemplateDefaults as Record<string, unknown>).tmFeeTablePreamble as string || '';
  }

  if (feePreambleText) {
    children.push(bodyParagraph(feePreambleText));
  }

  // Add hourly rate clause instead of simple text
  const hourlyRateClause = (sowTemplateDefaults as Record<string, unknown>).hourlyRateClause as string || '';
  const hourlyRateText = hourlyRateClause.replace(/\{HOURLY_RATE\}/g, `$${doc.feeConfig.hourlyRate}`);
  if (hourlyRateText) {
    children.push(bodyParagraph(hourlyRateText));
  }

  if (doc.feeLineItems.length > 0) {
    children.push(buildFeesTable(doc));
  }

  // Show implementation credit if present
  if (doc.feeConfig.implementationCredit && doc.feeConfig.implementationCredit.amount > 0) {
    const creditClause = (sowTemplateDefaults as Record<string, unknown>).implementationCreditClause as string || '';
    if (creditClause) {
      const creditText = creditClause
        .replace(/\{CREDIT_AMOUNT\}/g, `$${doc.feeConfig.implementationCredit.amount.toLocaleString()}`)
        .replace(/\{CREDIT_DOLLARS\}/g, `$${doc.feeConfig.implementationCredit.amount.toLocaleString()}`);
      children.push(bodyParagraph(creditText));
    } else {
      // Fallback to simple format
      children.push(
        bodyParagraph(`Implementation Credit: -$${doc.feeConfig.implementationCredit.amount.toLocaleString()} — ${doc.feeConfig.implementationCredit.description}`)
      );
    }
  }

  // Fee footnotes
  const feeNotes = (sowTemplateDefaults as Record<string, unknown>).feeFootnotes as string[] | undefined;
  if (feeNotes) {
    children.push(new Paragraph({ spacing: { before: 200 }, children: [] }));
    for (const note of feeNotes) {
      children.push(new Paragraph({
        spacing: { after: 40 },
        children: [new TextRun({ text: note, size: 18, font: 'Arial', italics: true, color: '666666' })],
      }));
    }
  }

  // ── Section III: Additional Terms ─────────────────────────────
  children.push(sectionHeading('III. Additional Terms'));
  children.push(bodyParagraph(sowTemplateDefaults.additionalTermsBoilerplate));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // ── Section 1: Scope of Work (parent) ─────────────────────────
  children.push(sectionHeading('1. Scope of Work'));
  const scopeOfWorkPreamble = (sowTemplateDefaults as Record<string, unknown>).scopeOfWorkPreamble as string || '';
  if (scopeOfWorkPreamble) {
    children.push(bodyParagraph(scopeOfWorkPreamble));
  }

  // ── Section 1.1: Standard Configuration ───────────────────────
  children.push(subHeading('1.1 Standard Configuration'));
  const standardConfigPreamble = (sowTemplateDefaults as Record<string, unknown>).standardConfigPreamble as string || '';
  if (standardConfigPreamble) {
    children.push(bodyParagraph(standardConfigPreamble));
  }

  if (doc.standardConfigItems.length > 0) {
    children.push(buildScopeItemsTable(doc.standardConfigItems));

    // Per-product detail blocks
    for (const item of doc.standardConfigItems) {
      children.push(detailHeading(`${item.productName}`));
      if (item.inScopeDetails.length > 0) {
        children.push(bodyParagraph('In Scope:'));
        for (const detail of item.inScopeDetails) {
          children.push(bulletItem(detail));
        }
      }
      if (item.outOfScopeDetails.length > 0) {
        children.push(bodyParagraph('Out of Scope:'));
        for (const detail of item.outOfScopeDetails) {
          children.push(bulletItem(detail));
        }
      }
      if (item.assumptions.length > 0) {
        children.push(bodyParagraph('Assumptions:'));
        for (const a of item.assumptions) {
          children.push(bulletItem(a));
        }
      }
    }
  } else {
    children.push(bodyParagraph('No standard configuration items defined.'));
  }

  // ── Section 1.2: Additional Configuration ─────────────────────
  children.push(subHeading('1.2 Additional Configuration'));
  const additionalConfigPreamble = (sowTemplateDefaults as Record<string, unknown>).additionalConfigPreamble as string || '';
  if (additionalConfigPreamble) {
    children.push(bodyParagraph(additionalConfigPreamble));
  }

  const allAdditional = [...doc.additionalConfigItems, ...doc.customItems.filter(ci => ci.section === 'additional-config').map(ci => ({
    id: ci.id,
    productName: ci.name,
    priority: ci.priority,
    section: ci.section as 'additional-config',
    configRequirements: [ci.name],
    inScopeDetails: ci.inScopeDetails,
    outOfScopeDetails: ci.outOfScopeDetails,
    assumptions: ci.assumptions,
    isEdited: true,
    sourceSOEIds: [],
  }))];

  if (allAdditional.length > 0) {
    for (const item of allAdditional) {
      children.push(detailHeading(item.productName));
      if (item.inScopeDetails.length > 0) {
        children.push(bodyParagraph('In Scope:'));
        for (const detail of item.inScopeDetails) {
          children.push(bulletItem(detail));
        }
      }
      if (item.outOfScopeDetails.length > 0) {
        children.push(bodyParagraph('Out of Scope:'));
        for (const detail of item.outOfScopeDetails) {
          children.push(bulletItem(detail));
        }
      }
      if (item.assumptions.length > 0) {
        children.push(bodyParagraph('Assumptions:'));
        for (const a of item.assumptions) {
          children.push(bulletItem(a));
        }
      }
    }
  } else {
    children.push(bodyParagraph('No additional configuration items defined.'));
  }

  // ── Section 1.3: Standard Integrations ────────────────────────
  children.push(subHeading('1.3 Standard Integrations'));
  const standardIntegrationsPreamble = (sowTemplateDefaults as Record<string, unknown>).standardIntegrationsPreamble as string || '';
  if (standardIntegrationsPreamble) {
    children.push(bodyParagraph(standardIntegrationsPreamble));
  }

  if (doc.standardIntegrations.length > 0) {
    children.push(buildIntegrationsTable(doc.standardIntegrations));
  } else {
    children.push(bodyParagraph('No standard integrations defined.'));
  }

  // ── Section 1.4: Future Phases ────────────────────────────────
  children.push(subHeading('1.4 Configuration for Future Phases'));
  const futurePhasesPreamble = (sowTemplateDefaults as Record<string, unknown>).futurePhasesPreamble as string || '';
  if (futurePhasesPreamble) {
    children.push(bodyParagraph(futurePhasesPreamble));
  }

  const futureItems = [
    ...doc.futurePhaseItems,
    ...doc.customItems.filter(ci => ci.section === 'future-phase').map(ci => ({
      id: ci.id,
      productName: ci.name,
      priority: ci.priority,
      section: ci.section as 'future-phase',
      configRequirements: [ci.description],
      inScopeDetails: ci.inScopeDetails,
      outOfScopeDetails: ci.outOfScopeDetails,
      assumptions: ci.assumptions,
      isEdited: true,
      sourceSOEIds: [],
    })),
  ];

  if (futureItems.length > 0) {
    for (const item of futureItems) {
      children.push(detailHeading(item.productName));
      for (const req of item.configRequirements) {
        children.push(bulletItem(req));
      }
    }
  } else {
    children.push(bodyParagraph('No future phase items identified.'));
  }

  // ── Section 1.5: Data and Architecture ──────────────────────────
  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(subHeading('1.5 Data and Architecture'));
  const dataArchitecturePreamble = (sowTemplateDefaults as Record<string, unknown>).dataArchitecturePreamble as string || '';
  if (dataArchitecturePreamble) {
    children.push(bodyParagraph(dataArchitecturePreamble));
  }

  if (doc.dataFlows.length > 0) {
    children.push(buildDataFlowsTable(doc.dataFlows));
  }

  // Lucid Chart architecture diagram — embedded image + link
  if (doc.architectureDiagramLucidUrl || doc.architectureDiagramImageBase64) {
    children.push(new Paragraph({
      children: [new TextRun({ text: 'Architecture Diagram:', bold: true, size: 20, font: 'Calibri' })],
      spacing: { before: 200, after: 100 },
    }));

    // Embedded image (uploaded or fetched from published URL)
    if (doc.architectureDiagramImageBase64) {
      try {
        const imgBuffer = Uint8Array.from(atob(doc.architectureDiagramImageBase64), c => c.charCodeAt(0));
        children.push(new Paragraph({
          spacing: { after: 120 },
          children: [
            new ImageRun({
              data: imgBuffer,
              transformation: { width: 560, height: 380 },
              type: doc.architectureDiagramImageMime === 'image/jpeg' ? 'jpg' : 'png',
            }),
          ],
        }));
      } catch (imgErr) {
        console.error('[SOW Export] Failed to embed architecture image in docx:', imgErr);
        children.push(bodyParagraph('[Architecture diagram image could not be embedded — see Lucid Chart link below]'));
      }
    }

    if (doc.architectureDiagramLabel) {
      children.push(new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: `Template: ${doc.architectureDiagramLabel}`, size: 20, font: 'Calibri' }),
        ],
      }));
    }
    if (doc.architectureDiagramLucidUrl) {
      children.push(new Paragraph({
        spacing: { after: 100 },
        children: [
          new TextRun({ text: 'View in Lucid Chart: ', size: 20, font: 'Calibri' }),
          new TextRun({ text: doc.architectureDiagramLucidUrl, size: 20, font: 'Calibri', color: '0563C1', underline: {} }),
        ],
      }));
    }
  } else if (doc.architectureDiagramMermaid) {
    children.push(new Paragraph({
      children: [new TextRun({ text: 'Architecture Diagram (Mermaid):', bold: true, size: 20, font: 'Calibri' })],
      spacing: { before: 200, after: 100 },
    }));
    const mermaidLines = doc.architectureDiagramMermaid.split('\n');
    for (const line of mermaidLines) {
      children.push(new Paragraph({
        children: [new TextRun({ text: line, font: 'Consolas', size: 16, color: '333333' })],
        spacing: { before: 20, after: 20 },
        shading: { type: ShadingType.CLEAR, fill: 'F5F5F5' },
      }));
    }
    children.push(bodyParagraph('Note: Paste the above Mermaid markup into mermaid.live or a Mermaid-compatible tool to render the diagram.'));
  }
  if (doc.architectureDiagramNote) {
    children.push(bodyParagraph(`Architecture Note: ${doc.architectureDiagramNote}`));
  }

  // ── Entities in Scope ─────────────────────────────────────────
  if (doc.entitiesInScope.length > 0) {
    children.push(subHeading('1.6 Entities in Scope'));
    children.push(buildEntitiesTable(doc.entitiesInScope));
  }

  // ── Risks & Assumptions ───────────────────────────────────────
  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(sectionHeading('Risks & Assumptions'));

  if (doc.risksAndAssumptions.length > 0) {
    children.push(buildRisksTable(doc.risksAndAssumptions));
  }

  // ── Implementation Timeline ──────────────────────────────────
  if (doc.timeline) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(sectionHeading('Implementation Timeline'));

    // Start / Go-Live summary
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: ['Start Date', 'Target Go-Live'].map(h =>
              new TableCell({
                shading: { fill: HEADER_FILL },
                children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 18, font: 'Arial', color: ALLVUE_BLUE })] })],
                borders: BORDERS,
                margins: CELL_MARGINS,
                width: { size: 50, type: WidthType.PERCENTAGE },
              })
            ),
          }),
          new TableRow({
            children: [
              doc.timeline.startDate ? new Date(doc.timeline.startDate).toLocaleDateString() : '[TBD]',
              doc.timeline.targetGoLive ? new Date(doc.timeline.targetGoLive).toLocaleDateString() : '[TBD]',
            ].map(val =>
              new TableCell({
                children: [new Paragraph({ children: [new TextRun({ text: val, size: 20, font: 'Arial' })] })],
                borders: BORDERS,
                margins: CELL_MARGINS,
              })
            ),
          }),
        ],
      }),
    );

    // Phase details
    if (doc.timeline.phases.length > 0) {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              tableHeader: true,
              children: ['Phase', 'Start', 'End', 'Milestones'].map(h =>
                new TableCell({
                  shading: { fill: ALLVUE_BLUE, type: ShadingType.SOLID, color: ALLVUE_BLUE },
                  children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 16, font: 'Arial', color: 'FFFFFF' })] })],
                  borders: BORDERS,
                  margins: CELL_MARGINS,
                  width: { size: h === 'Milestones' ? 40 : 20, type: WidthType.PERCENTAGE },
                })
              ),
            }),
            ...doc.timeline.phases.map((phase, idx) =>
              new TableRow({
                children: [
                  new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text: `Phase ${idx + 1}: ${phase.name}`, size: 18, bold: true, font: 'Arial' })] })],
                    borders: BORDERS,
                    margins: CELL_MARGINS,
                  }),
                  new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text: phase.startDate ? new Date(phase.startDate).toLocaleDateString() : '[TBD]', size: 18, font: 'Arial' })] })],
                    borders: BORDERS,
                    margins: CELL_MARGINS,
                  }),
                  new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text: phase.endDate ? new Date(phase.endDate).toLocaleDateString() : '[TBD]', size: 18, font: 'Arial' })] })],
                    borders: BORDERS,
                    margins: CELL_MARGINS,
                  }),
                  new TableCell({
                    children: phase.milestones.length > 0
                      ? phase.milestones.map(m => new Paragraph({ children: [new TextRun({ text: `• ${m}`, size: 18, font: 'Arial' })] }))
                      : [new Paragraph({ children: [new TextRun({ text: '—', size: 18, font: 'Arial', color: '999999' })] })],
                    borders: BORDERS,
                    margins: CELL_MARGINS,
                  }),
                ],
              })
            ),
          ],
        }),
      );
    }
  }

  // ── Signature Block ───────────────────────────────────────────
  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(sectionHeading('Signatures'));
  const witnessClause = (sowTemplateDefaults as Record<string, unknown>).witnessClause as string || 'IN WITNESS WHEREOF, the parties have executed this Implementation SOW as of the Effective Date.';
  children.push(bodyParagraph(witnessClause));

  const sigColWidths = [PAGE_WIDTH / 2, PAGE_WIDTH / 2];
  const sigRows: TableRow[] = [];
  const allvueTitle = sowTemplateDefaults.signatureBlockLabels.allvue.title;
  const clientTitle = doc.clientLegalName || sowTemplateDefaults.signatureBlockLabels.client.title;

  // Header row
  sigRows.push(new TableRow({
    children: [
      new TableCell({
        borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER },
        width: { size: sigColWidths[0], type: WidthType.DXA },
        margins: CELL_MARGINS,
        children: [new Paragraph({ children: [new TextRun({ text: allvueTitle, bold: true, size: 22, font: 'Arial', color: ALLVUE_BLUE })] })],
      }),
      new TableCell({
        borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER },
        width: { size: sigColWidths[1], type: WidthType.DXA },
        margins: CELL_MARGINS,
        children: [new Paragraph({ children: [new TextRun({ text: clientTitle, bold: true, size: 22, font: 'Arial', color: ALLVUE_BLUE })] })],
      }),
    ],
  }));

  // Field rows
  for (const field of sowTemplateDefaults.signatureBlockLabels.allvue.fields) {
    sigRows.push(new TableRow({
      children: [
        new TableCell({
          borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER },
          width: { size: sigColWidths[0], type: WidthType.DXA },
          margins: { top: 200, bottom: 200, left: 100, right: 100 },
          children: [new Paragraph({ children: [new TextRun({ text: `${field}: ____________________`, size: 20, font: 'Arial' })] })],
        }),
        new TableCell({
          borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER },
          width: { size: sigColWidths[1], type: WidthType.DXA },
          margins: { top: 200, bottom: 200, left: 100, right: 100 },
          children: [new Paragraph({ children: [new TextRun({ text: `${field}: ____________________`, size: 20, font: 'Arial' })] })],
        }),
      ],
    }));
  }

  children.push(new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: sigColWidths,
    rows: sigRows,
  }));

  return new Document({
    styles: {
      default: { document: { run: { font: 'Arial', size: 22 } } },
      paragraphStyles: [
        {
          id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { size: 32, bold: true, font: 'Arial', color: ALLVUE_BLUE },
          paragraph: { spacing: { before: 360, after: 200 }, outlineLevel: 0 },
        },
        {
          id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { size: 26, bold: true, font: 'Arial', color: ALLVUE_BLUE },
          paragraph: { spacing: { before: 240, after: 120 }, outlineLevel: 1 },
        },
      ],
    },
    numbering: {
      config: [
        {
          reference: 'bullets',
          levels: [{
            level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720, hanging: 360 } } },
          }],
        },
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      children,
    }],
  });
}

// ─── Table Builders ─────────────────────────────────────────────

function buildFeesTable(doc: SOWDocument): Table {
  const colWidths = [3000, 1200, 1200, 900, 1200, 1860];
  const headers = ['Item', 'Complexity', 'Effort (Days)', 'Phase', 'Cost', 'Notes'];

  const totalCost = doc.feeLineItems.reduce((s, i) => s + (i.isLicenseBundled ? 0 : i.cost), 0);
  const totalDays = doc.feeLineItems.reduce((s, i) => s + i.effortDays, 0);

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      headerRow(headers, colWidths),
      ...doc.feeLineItems.map((item, idx) =>
        dataRow([
          item.item,
          item.estimationComplexity,
          item.effortDays.toString(),
          `Phase ${item.phase}`,
          item.isLicenseBundled ? 'Included' : `$${item.cost.toLocaleString()}`,
          item.notes,
        ], colWidths, idx % 2 === 1)
      ),
      // TOTAL row
      new TableRow({
        children: [
          new TableCell({
            borders: BORDERS, width: { size: colWidths[0], type: WidthType.DXA }, margins: CELL_MARGINS,
            shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: 'TOTAL', bold: true, size: 20, font: 'Arial', color: ALLVUE_BLUE })] })],
          }),
          new TableCell({
            borders: BORDERS, width: { size: colWidths[1], type: WidthType.DXA }, margins: CELL_MARGINS,
            shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: '', size: 20, font: 'Arial' })] })],
          }),
          new TableCell({
            borders: BORDERS, width: { size: colWidths[2], type: WidthType.DXA }, margins: CELL_MARGINS,
            shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: totalDays.toString(), bold: true, size: 20, font: 'Arial', color: ALLVUE_BLUE })] })],
          }),
          new TableCell({
            borders: BORDERS, width: { size: colWidths[3], type: WidthType.DXA }, margins: CELL_MARGINS,
            shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: '', size: 20, font: 'Arial' })] })],
          }),
          new TableCell({
            borders: BORDERS, width: { size: colWidths[4], type: WidthType.DXA }, margins: CELL_MARGINS,
            shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: `$${totalCost.toLocaleString()}`, bold: true, size: 20, font: 'Arial', color: ALLVUE_BLUE })] })],
          }),
          new TableCell({
            borders: BORDERS, width: { size: colWidths[5], type: WidthType.DXA }, margins: CELL_MARGINS,
            shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
            children: [new Paragraph({ children: [new TextRun({ text: '', size: 20, font: 'Arial' })] })],
          }),
        ],
      }),
    ],
  });
}

function buildScopeItemsTable(items: { productName: string; priority: number; configRequirements: string[] }[]): Table {
  const colWidths = [2500, 800, 6060];
  const headers = ['Product', 'Priority', 'Configuration Requirements'];

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      headerRow(headers, colWidths),
      ...items.map((item, idx) =>
        new TableRow({
          children: [
            new TableCell({
              borders: BORDERS,
              width: { size: colWidths[0], type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: idx % 2 === 1 ? { fill: ALT_ROW_FILL, type: ShadingType.CLEAR } : undefined,
              children: [new Paragraph({ children: [new TextRun({ text: item.productName, size: 20, font: 'Arial' })] })],
            }),
            new TableCell({
              borders: BORDERS,
              width: { size: colWidths[1], type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: idx % 2 === 1 ? { fill: ALT_ROW_FILL, type: ShadingType.CLEAR } : undefined,
              children: [new Paragraph({ children: [new TextRun({ text: item.priority.toString(), size: 20, font: 'Arial' })] })],
            }),
            new TableCell({
              borders: BORDERS,
              width: { size: colWidths[2], type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: idx % 2 === 1 ? { fill: ALT_ROW_FILL, type: ShadingType.CLEAR } : undefined,
              children: item.configRequirements.map(req =>
                new Paragraph({
                  numbering: { reference: 'bullets', level: 0 },
                  children: [new TextRun({ text: req, size: 20, font: 'Arial' })],
                })
              ),
            }),
          ],
        })
      ),
    ],
  });
}

function buildIntegrationsTable(items: { integrationName: string; direction: string; frequency: string; format: string; requirementDetails: string[] }[]): Table {
  const colWidths = [2800, 1400, 1200, 1200, 2760];
  const headers = ['Integration', 'Direction', 'Frequency', 'Format', 'Details'];

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      headerRow(headers, colWidths),
      ...items.map((item, idx) =>
        dataRow([
          item.integrationName,
          item.direction,
          item.frequency,
          item.format,
          item.requirementDetails.join('; '),
        ], colWidths, idx % 2 === 1)
      ),
    ],
  });
}

function buildDataFlowsTable(items: { system: string; direction: string; frequency: string; format: string; requirementDetails: string }[]): Table {
  const colWidths = [2500, 1400, 1200, 1200, 3060];
  const headers = ['System', 'Direction', 'Frequency', 'Format', 'Requirement Details'];

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      headerRow(headers, colWidths),
      ...items.map((item, idx) =>
        dataRow([
          item.system,
          item.direction,
          item.frequency,
          item.format,
          item.requirementDetails,
        ], colWidths, idx % 2 === 1)
      ),
    ],
  });
}

function buildEntitiesTable(items: { entityName: string; entityType: string; notes: string }[]): Table {
  const colWidths = [3500, 2500, 3360];
  const headers = ['Entity Name', 'Type', 'Notes'];

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      headerRow(headers, colWidths),
      ...items.map((item, idx) =>
        dataRow([
          item.entityName || '[TBD]',
          item.entityType.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
          item.notes,
        ], colWidths, idx % 2 === 1)
      ),
    ],
  });
}

function buildRisksTable(items: { category: string; items: string[] }[]): Table {
  const colWidths = [2800, 6560];
  const headers = ['Item', 'Risk/Assumption'];

  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      headerRow(headers, colWidths),
      ...items.map((item, idx) =>
        new TableRow({
          children: [
            new TableCell({
              borders: BORDERS,
              width: { size: colWidths[0], type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: idx % 2 === 1 ? { fill: ALT_ROW_FILL, type: ShadingType.CLEAR } : undefined,
              children: [new Paragraph({ children: [new TextRun({ text: item.category, bold: true, size: 20, font: 'Arial' })] })],
            }),
            new TableCell({
              borders: BORDERS,
              width: { size: colWidths[1], type: WidthType.DXA },
              margins: CELL_MARGINS,
              shading: idx % 2 === 1 ? { fill: ALT_ROW_FILL, type: ShadingType.CLEAR } : undefined,
              children: item.items.map(bullet =>
                new Paragraph({
                  numbering: { reference: 'bullets', level: 0 },
                  children: [new TextRun({ text: bullet, size: 20, font: 'Arial' })],
                })
              ),
            }),
          ],
        })
      ),
    ],
  });
}

// ─── Paragraph Helpers ──────────────────────────────────────────

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text, bold: true, size: 32, font: 'Arial', color: ALLVUE_BLUE })],
  });
}

function subHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text, bold: true, size: 26, font: 'Arial', color: ALLVUE_BLUE })],
  });
}

function detailHeading(text: string): Paragraph {
  return new Paragraph({
    spacing: { before: 200, after: 80 },
    children: [new TextRun({ text, bold: true, size: 22, font: 'Arial', color: '333333' })],
  });
}

function bodyParagraph(text: string): Paragraph {
  return new Paragraph({
    spacing: { after: 120 },
    children: [new TextRun({ text, size: 22, font: 'Arial' })],
  });
}

function bulletItem(text: string): Paragraph {
  return new Paragraph({
    numbering: { reference: 'bullets', level: 0 },
    spacing: { after: 60 },
    children: [new TextRun({ text, size: 22, font: 'Arial' })],
  });
}

// ─── Table Row Helpers ──────────────────────────────────────────

function headerRow(headers: string[], colWidths: number[]): TableRow {
  return new TableRow({
    children: headers.map((text, i) =>
      new TableCell({
        borders: BORDERS,
        width: { size: colWidths[i], type: WidthType.DXA },
        margins: CELL_MARGINS,
        shading: { fill: HEADER_FILL, type: ShadingType.CLEAR },
        children: [new Paragraph({
          alignment: AlignmentType.LEFT,
          children: [new TextRun({ text, bold: true, size: 20, font: 'Arial', color: ALLVUE_BLUE })],
        })],
      })
    ),
  });
}

function dataRow(cells: string[], colWidths: number[], isAlt: boolean): TableRow {
  return new TableRow({
    children: cells.map((text, i) =>
      new TableCell({
        borders: BORDERS,
        width: { size: colWidths[i], type: WidthType.DXA },
        margins: CELL_MARGINS,
        shading: isAlt ? { fill: ALT_ROW_FILL, type: ShadingType.CLEAR } : undefined,
        children: [new Paragraph({ children: [new TextRun({ text, size: 20, font: 'Arial' })] })],
      })
    ),
  });
}

// ─── HTML/PDF Export ────────────────────────────────────────────

export function exportSOWAsPDF(doc: SOWDocument): void {
  const html = buildSOWHtml(doc);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${doc.clientLegalName || 'Client'} - Program Charter - v${doc.versionHistory?.length || doc.version} [${doc.status}].html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportSOWAsTruePDF(doc: SOWDocument): Promise<void> {
  const html = buildSOWHtml(doc);
  const container = document.createElement('div');
  container.innerHTML = html;
  // Apply print styles for html2pdf
  container.style.width = '8.5in';
  container.style.padding = '0';
  container.style.margin = '0';
  document.body.appendChild(container);

  // Pre-render Mermaid diagrams to SVG before PDF capture
  try {
    const mermaidEl = container.querySelector('pre.mermaid') as HTMLElement | null;
    if (mermaidEl && mermaidEl.textContent) {
      const mermaidUrl = 'https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.esm.min.mjs';
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-explicit-any
      const mermaidModule = await (import(/* @vite-ignore */ mermaidUrl) as Promise<{ default: any }>);
      const mermaid = mermaidModule.default;
      mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'loose' });
      const { svg } = await mermaid.render('sow-arch-diagram', mermaidEl.textContent.trim());
      // Replace the raw code block with the rendered SVG
      const svgWrapper = document.createElement('div');
      svgWrapper.className = 'arch-diagram';
      svgWrapper.innerHTML = svg;
      mermaidEl.replaceWith(svgWrapper);
    }
  } catch (e) {
    console.warn('[SOWExport] Mermaid pre-render failed, falling back to raw code:', e);
  }

  const opt = {
    margin: [0.5, 0.75, 0.5, 0.75] as [number, number, number, number],
    filename: `${doc.clientLegalName || 'Client'} - Program Charter - v${doc.versionHistory?.length || doc.version} [${doc.status}].pdf`,
    image: { type: 'jpeg' as const, quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, letterRendering: true },
    jsPDF: { unit: 'in' as const, format: 'letter' as const, orientation: 'portrait' as const },
    pagebreak: { mode: ['css', 'legacy'] as string[] },
  };

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (html2pdf() as any).set(opt).from(container).save();
  } finally {
    document.body.removeChild(container);
  }
}

function buildSOWHtml(doc: SOWDocument): string {
  const totalCost = doc.feeLineItems.reduce((s, i) => s + (i.isLicenseBundled ? 0 : i.cost), 0);
  const totalDays = doc.feeLineItems.reduce((s, i) => s + i.effortDays, 0);
  const maxPhase = doc.feeLineItems.reduce((m, i) => Math.max(m, i.phase), 1);
  const productCount = doc.standardConfigItems.length + doc.additionalConfigItems.length;
  const integrationCount = doc.standardIntegrations.length;
  const versionNum = doc.versionHistory?.length || doc.version || 1;

  const statusColors: Record<string, { bg: string; text: string; label: string }> = {
    draft: { bg: '#FEF3C7', text: '#92400E', label: 'DRAFT' },
    review: { bg: '#DBEAFE', text: '#1E40AF', label: 'IN REVIEW' },
    final: { bg: '#D1FAE5', text: '#065F46', label: 'FINAL' },
    approved: { bg: '#E0E7FF', text: '#3730A3', label: 'APPROVED' },
    signed: { bg: '#D1FAE5', text: '#065F46', label: 'SIGNED' },
  };
  const st = statusColors[doc.status] || statusColors.draft;

  const fmtDateStr = (d: string) => {
    if (!d) return '[TBD]';
    const dt = new Date(d);
    return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(doc.clientLegalName || 'Client')} — Program Charter v${versionNum}</title>
  <style>
    @page { size: letter; margin: 0.7in 0.75in 0.7in 0.75in; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', system-ui, -apple-system, Arial, sans-serif; font-size: 10.5pt; color: #1a1a2e; line-height: 1.6; max-width: 8.5in; margin: 0 auto; padding: 0; }

    /* Cover */
    .cover { text-align: center; padding-top: 120px; padding-bottom: 60px; }
    .cover-brand { font-size: 11pt; letter-spacing: 3px; text-transform: uppercase; color: #6B7280; margin-bottom: 32px; }
    .cover-title { font-size: 32pt; font-weight: 700; color: #0F172A; margin: 0 0 8px; line-height: 1.1; }
    .cover-client { font-size: 22pt; font-weight: 400; color: #1B4F72; margin: 0 0 40px; }
    .cover-meta { font-size: 10pt; color: #6B7280; margin: 4px 0; }
    .cover-status { display: inline-block; padding: 6px 20px; border-radius: 4px; font-size: 10pt; font-weight: 600; letter-spacing: 1px; margin-top: 24px; }
    .cover-line { width: 80px; height: 3px; background: #1B4F72; margin: 28px auto; }

    /* Document info bar */
    .doc-info { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 16px 20px; margin: 0 0 28px; display: flex; flex-wrap: wrap; gap: 24px; }
    .doc-info-item { flex: 1; min-width: 120px; }
    .doc-info-label { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.5px; color: #94A3B8; font-weight: 600; margin: 0 0 2px; }
    .doc-info-value { font-size: 10pt; color: #1E293B; font-weight: 500; margin: 0; }

    /* Headings */
    h1 { color: #0F172A; font-size: 17pt; font-weight: 700; border-bottom: 2px solid #1B4F72; padding-bottom: 6px; margin-top: 36px; margin-bottom: 12px; }
    h2 { color: #1B4F72; font-size: 13pt; font-weight: 600; margin-top: 24px; margin-bottom: 8px; border-bottom: 1px solid #E2E8F0; padding-bottom: 4px; }
    h3 { color: #334155; font-size: 11pt; font-weight: 600; margin-top: 16px; margin-bottom: 6px; }

    /* Tables */
    table { width: 100%; border-collapse: collapse; margin: 10px 0 20px; font-size: 9pt; }
    th { background: #1B4F72; color: #fff; text-align: left; padding: 8px 10px; font-weight: 600; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.3px; }
    td { padding: 7px 10px; border-bottom: 1px solid #E2E8F0; vertical-align: top; color: #334155; }
    tr:nth-child(even) td { background: #F8FAFC; }
    tr:last-child td { border-bottom: 2px solid #1B4F72; }

    /* Lists */
    ul { margin: 4px 0 12px 18px; padding: 0; }
    li { margin-bottom: 3px; font-size: 10pt; color: #334155; }

    /* Stat cards */
    .stats-grid { display: flex; gap: 12px; margin: 16px 0 24px; flex-wrap: wrap; }
    .stat-card { flex: 1; min-width: 130px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 14px 16px; text-align: center; }
    .stat-card.primary { background: #1B4F72; border-color: #1B4F72; }
    .stat-card.primary .stat-value, .stat-card.primary .stat-label { color: #fff; }
    .stat-value { font-size: 20pt; font-weight: 700; color: #0F172A; line-height: 1.1; margin: 0; }
    .stat-label { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.5px; color: #64748B; margin: 4px 0 0; }

    /* Scope blocks */
    .scope-block { margin: 12px 0 20px; padding: 12px 16px; background: #FAFBFC; border-left: 3px solid #1B4F72; border-radius: 0 4px 4px 0; }
    .scope-block h3 { margin-top: 0; color: #1B4F72; }
    .scope-label { font-size: 9pt; font-weight: 600; color: #475569; text-transform: uppercase; letter-spacing: 0.3px; margin: 8px 0 4px; }

    /* Version history */
    .version-row { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid #F1F5F9; font-size: 9pt; }
    .version-num { background: #1B4F72; color: #fff; width: 24px; height: 24px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 8pt; font-weight: 700; flex-shrink: 0; }
    .version-status { display: inline-block; padding: 2px 8px; border-radius: 3px; font-size: 8pt; font-weight: 600; }
    .version-date { color: #94A3B8; font-size: 8.5pt; }
    .version-summary { color: #475569; flex: 1; }

    /* Timeline */
    .timeline-phase { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 12px 16px; margin: 8px 0; }
    .timeline-phase-name { font-weight: 600; color: #1B4F72; font-size: 10pt; margin: 0 0 4px; }
    .timeline-phase-dates { font-size: 9pt; color: #64748B; }

    /* Utility */
    .page-break { page-break-before: always; }
    .text-muted { color: #94A3B8; }
    .sig-line { border-bottom: 1px solid #333; width: 280px; display: inline-block; margin: 24px 0 4px; }
    .footer-note { font-size: 8pt; color: #94A3B8; text-align: center; margin-top: 40px; padding-top: 12px; border-top: 1px solid #E2E8F0; }
  </style>
</head>
<body>

  <!-- ═══ COVER PAGE ═══ -->
  <div class="cover">
    <div class="cover-brand">Allvue Systems</div>
    <div class="cover-line"></div>
    <h1 class="cover-title" style="border:none;margin-top:0;padding:0;">Program Charter</h1>
    <p class="cover-client">${escapeHtml(doc.clientLegalName || '[Client Name]')}</p>
    <p class="cover-meta">Effective: ${fmtDateStr(doc.effectiveDate)} &mdash; Expires: ${fmtDateStr(doc.expirationDate)}</p>
    <p class="cover-meta">Version ${versionNum} &bull; Last Modified: ${fmtDateStr(doc.lastModified)}</p>
    <div class="cover-status" style="background:${st.bg};color:${st.text};">${st.label}</div>
  </div>

  <div class="page-break"></div>

  <!-- ═══ DOCUMENT INFORMATION ═══ -->
  <div class="doc-info">
    <div class="doc-info-item">
      <p class="doc-info-label">Client</p>
      <p class="doc-info-value">${escapeHtml(doc.clientLegalName || '[TBD]')}</p>
    </div>
    <div class="doc-info-item">
      <p class="doc-info-label">Version</p>
      <p class="doc-info-value">${versionNum}</p>
    </div>
    <div class="doc-info-item">
      <p class="doc-info-label">Status</p>
      <p class="doc-info-value" style="color:${st.text};">${st.label}</p>
    </div>
    <div class="doc-info-item">
      <p class="doc-info-label">Effective Date</p>
      <p class="doc-info-value">${fmtDateStr(doc.effectiveDate)}</p>
    </div>
    <div class="doc-info-item">
      <p class="doc-info-label">Created By</p>
      <p class="doc-info-value">${escapeHtml(doc.createdBy || 'System')}</p>
    </div>
    ${doc.approvedBy ? `<div class="doc-info-item"><p class="doc-info-label">Approved By</p><p class="doc-info-value">${escapeHtml(doc.approvedBy)}</p></div>` : ''}
  </div>

  <!-- ═══ ENGAGEMENT OVERVIEW ═══ -->
  <h1>Engagement Overview</h1>
  <div class="stats-grid">
    <div class="stat-card primary">
      <p class="stat-value">$${totalCost.toLocaleString()}</p>
      <p class="stat-label">Total Investment</p>
    </div>
    <div class="stat-card">
      <p class="stat-value">${totalDays}</p>
      <p class="stat-label">Effort (Days)</p>
    </div>
    <div class="stat-card">
      <p class="stat-value">${productCount}</p>
      <p class="stat-label">Products</p>
    </div>
    <div class="stat-card">
      <p class="stat-value">${integrationCount}</p>
      <p class="stat-label">Integrations</p>
    </div>
    <div class="stat-card">
      <p class="stat-value">${maxPhase}</p>
      <p class="stat-label">Phases</p>
    </div>
  </div>

  <!-- ═══ SECTION I: SCOPE OF SERVICES ═══ -->
  <h1>I. ${(sowTemplateDefaults as Record<string, unknown>).scopeOfServicesLabel as string || 'Scope of Services'}</h1>
  <p>${((sowTemplateDefaults as Record<string, unknown>).scopeOfServicesPreamble as string || '').replace(/\{CLIENT_NAME\}/g, escapeHtml(doc.clientLegalName || '[Client Name]'))}</p>

  <!-- ═══ SECTION II: IMPLEMENTATION FEES ═══ -->
  <h1>II. Implementation Fees</h1>
  ${(() => {
    let feePreambleText = '';
    if (doc.feeConfig.feeStructure === 'tm-only') {
      feePreambleText = (sowTemplateDefaults as Record<string, unknown>).tmFeeTablePreamble as string || '';
    } else if (doc.feeConfig.feeStructure === 'fixed-only') {
      feePreambleText = (sowTemplateDefaults as Record<string, unknown>).fixedFeeTablePreamble as string || '';
    } else {
      feePreambleText = (sowTemplateDefaults as Record<string, unknown>).tmFeeTablePreamble as string || '';
    }
    return feePreambleText ? `<p>${feePreambleText}</p>` : '';
  })()}
  ${(() => {
    const hourlyRateClause = (sowTemplateDefaults as Record<string, unknown>).hourlyRateClause as string || '';
    const hourlyRateText = hourlyRateClause.replace(/\{HOURLY_RATE\}/g, `$${doc.feeConfig.hourlyRate}`);
    return hourlyRateText ? `<p>${hourlyRateText}</p>` : '';
  })()}
  ${doc.feeLineItems.length > 0 ? `
  <table>
    <colgroup>
      <col style="width:30%"><col style="width:10%"><col style="width:12%">
      <col style="width:10%"><col style="width:14%"><col style="width:24%">
    </colgroup>
    <tr><th>Item</th><th>Complexity</th><th>Effort (Days)</th><th>Phase</th><th>Cost</th><th>Notes</th></tr>
    ${doc.feeLineItems.map(i => `<tr>
      <td>${escapeHtml(i.item)}</td><td>${i.estimationComplexity}</td><td>${i.effortDays}</td>
      <td>Phase ${i.phase}</td><td>${i.isLicenseBundled ? 'Included' : '$' + i.cost.toLocaleString()}</td><td>${escapeHtml(i.notes)}</td>
    </tr>`).join('')}
    <tr style="background:#1B4F72;">
      <td style="color:#fff;font-weight:700;">TOTAL</td><td></td><td style="color:#fff;font-weight:700;">${totalDays}</td>
      <td></td><td style="color:#fff;font-weight:700;">$${totalCost.toLocaleString()}</td><td></td>
    </tr>
  </table>
  ${((sowTemplateDefaults as Record<string, unknown>).feeFootnotes as string[] || []).map(n => `<p style="font-size:8.5pt;color:#94A3B8;font-style:italic;margin:2px 0;">${n}</p>`).join('')}` : ''}
  ${(() => {
    if (doc.feeConfig.implementationCredit && doc.feeConfig.implementationCredit.amount > 0) {
      const creditClause = (sowTemplateDefaults as Record<string, unknown>).implementationCreditClause as string || '';
      if (creditClause) {
        const creditText = creditClause
          .replace(/\{CREDIT_AMOUNT\}/g, `$${doc.feeConfig.implementationCredit.amount.toLocaleString()}`)
          .replace(/\{CREDIT_DOLLARS\}/g, `$${doc.feeConfig.implementationCredit.amount.toLocaleString()}`);
        return `<p>${creditText}</p>`;
      } else {
        return `<p><strong>Implementation Credit:</strong> -$${doc.feeConfig.implementationCredit.amount.toLocaleString()} &mdash; ${escapeHtml(doc.feeConfig.implementationCredit.description)}</p>`;
      }
    }
    return '';
  })()}

  <!-- ═══ SECTION III: ADDITIONAL TERMS ═══ -->
  <h1>III. Additional Terms</h1>
  <p>${sowTemplateDefaults.additionalTermsBoilerplate}</p>

  <div class="page-break"></div>

  <!-- ═══ SECTION 1: SCOPE OF WORK ═══ -->
  <h1>1. Scope of Work</h1>
  <p>${(sowTemplateDefaults as Record<string, unknown>).scopeOfWorkPreamble as string || ''}</p>

  <h2>1.1 Standard Configuration</h2>
  ${(() => {
    const standardConfigPreamble = (sowTemplateDefaults as Record<string, unknown>).standardConfigPreamble as string || '';
    return standardConfigPreamble ? `<p>${standardConfigPreamble}</p>` : '';
  })()}
  ${doc.standardConfigItems.length > 0 ? `
  <table>
    <tr><th>Product</th><th>Priority</th><th>Configuration Requirements</th></tr>
    ${doc.standardConfigItems.map(item => `<tr>
      <td>${escapeHtml(item.productName)}</td><td>${item.priority}</td>
      <td><ul style="margin:0;padding-left:18px;">${item.configRequirements.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul></td>
    </tr>`).join('')}
  </table>` : ''}
  ${doc.standardConfigItems.map(item => `
    <div class="scope-block">
      <h3>${escapeHtml(item.productName)}</h3>
      ${item.inScopeDetails.length > 0 ? `<p class="scope-label">In Scope</p><ul>${item.inScopeDetails.map(d => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : ''}
      ${item.outOfScopeDetails.length > 0 ? `<p class="scope-label">Out of Scope</p><ul>${item.outOfScopeDetails.map(d => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : ''}
      ${item.assumptions.length > 0 ? `<p class="scope-label">Assumptions</p><ul>${item.assumptions.map(a => `<li>${escapeHtml(a)}</li>`).join('')}</ul>` : ''}
    </div>
  `).join('')}

  <h2>1.2 Additional Configuration</h2>
  ${(() => {
    const additionalConfigPreamble = (sowTemplateDefaults as Record<string, unknown>).additionalConfigPreamble as string || '';
    return additionalConfigPreamble ? `<p>${additionalConfigPreamble}</p>` : '';
  })()}
  ${(() => {
    const allAdditionalHtml = [...doc.additionalConfigItems, ...doc.customItems.filter(ci => ci.section === 'additional-config').map(ci => ({
      id: ci.id,
      productName: ci.name,
      priority: ci.priority,
      section: ci.section,
      configRequirements: [ci.name],
      inScopeDetails: ci.inScopeDetails,
      outOfScopeDetails: ci.outOfScopeDetails,
      assumptions: ci.assumptions,
      isEdited: true,
      sourceSOEIds: [],
    }))];
    return allAdditionalHtml.length > 0 ? allAdditionalHtml.map(item => `
      <div class="scope-block">
        <h3>${escapeHtml(item.productName)}</h3>
        ${item.inScopeDetails.length > 0 ? `<p class="scope-label">In Scope</p><ul>${item.inScopeDetails.map((d: string) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : ''}
        ${item.outOfScopeDetails.length > 0 ? `<p class="scope-label">Out of Scope</p><ul>${item.outOfScopeDetails.map((d: string) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : ''}
        ${item.assumptions.length > 0 ? `<p class="scope-label">Assumptions</p><ul>${item.assumptions.map((a: string) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>` : ''}
      </div>
    `).join('') : '<p class="text-muted">No additional configuration items defined.</p>';
  })()}

  <h2>1.3 Standard Integrations</h2>
  ${(() => {
    const standardIntegrationsPreamble = (sowTemplateDefaults as Record<string, unknown>).standardIntegrationsPreamble as string || '';
    return standardIntegrationsPreamble ? `<p>${standardIntegrationsPreamble}</p>` : '';
  })()}
  ${doc.standardIntegrations.length > 0 ? `
  <table>
    <colgroup>
      <col style="width:25%"><col style="width:14%"><col style="width:12%">
      <col style="width:14%"><col style="width:35%">
    </colgroup>
    <tr><th>Integration</th><th>Direction</th><th>Frequency</th><th>Format</th><th>Details</th></tr>
    ${doc.standardIntegrations.map(i => `<tr>
      <td>${escapeHtml(i.integrationName)}</td><td>${escapeHtml(i.direction)}</td><td>${escapeHtml(i.frequency)}</td>
      <td>${escapeHtml(i.format)}</td><td><ul style="margin:0;padding-left:18px;">${i.requirementDetails.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul></td>
    </tr>`).join('')}
  </table>` : '<p class="text-muted">No standard integrations defined.</p>'}

  <h2>1.4 Configuration for Future Phases</h2>
  ${(() => {
    const futurePhasesPreamble = (sowTemplateDefaults as Record<string, unknown>).futurePhasesPreamble as string || '';
    return futurePhasesPreamble ? `<p>${futurePhasesPreamble}</p>` : '';
  })()}
  ${(() => {
    const futureItemsHtml = [
      ...doc.futurePhaseItems,
      ...doc.customItems.filter(ci => ci.section === 'future-phase').map(ci => ({
        id: ci.id,
        productName: ci.name,
        priority: ci.priority,
        section: ci.section,
        configRequirements: [ci.description],
        inScopeDetails: ci.inScopeDetails,
        outOfScopeDetails: ci.outOfScopeDetails,
        assumptions: ci.assumptions,
        isEdited: true,
        sourceSOEIds: [],
      })),
    ];
    return futureItemsHtml.length > 0 ? futureItemsHtml.map(item => `
      <div class="scope-block">
        <h3>${escapeHtml(item.productName)}</h3>
        <ul>${item.configRequirements.map((r: string) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
      </div>
    `).join('') : '<p class="text-muted">No future phase items identified.</p>';
  })()}

  <div class="page-break"></div>

  <!-- ═══ SECTION 1.5: DATA & ARCHITECTURE ═══ -->
  <h2>1.5 Data and Architecture</h2>
  ${(() => {
    const dataArchitecturePreamble = (sowTemplateDefaults as Record<string, unknown>).dataArchitecturePreamble as string || '';
    return dataArchitecturePreamble ? `<p>${dataArchitecturePreamble}</p>` : '';
  })()}
  ${doc.dataFlows.length > 0 ? `
  <table>
    <tr><th>System</th><th>Direction</th><th>Frequency</th><th>Format</th><th>Details</th></tr>
    ${doc.dataFlows.map(d => `<tr>
      <td>${escapeHtml(d.system)}</td><td>${escapeHtml(d.direction)}</td><td>${escapeHtml(d.frequency)}</td>
      <td>${escapeHtml(d.format)}</td><td>${escapeHtml(d.requirementDetails)}</td>
    </tr>`).join('')}
  </table>` : ''}
  ${doc.architectureDiagramImageBase64 ? `
  <div style="margin: 16px 0; padding: 14px 16px; background: #F0F7FF; border: 1px solid #93C5FD; border-radius: 6px;">
    <p style="margin: 0 0 6px;"><strong>Allvue System Architecture Diagram${doc.architectureDiagramLabel ? `: ${escapeHtml(doc.architectureDiagramLabel)}` : ''}</strong></p>
    <div style="margin: 10px 0; text-align: center;"><img src="data:${doc.architectureDiagramImageMime || 'image/png'};base64,${doc.architectureDiagramImageBase64}" alt="Allvue System Architecture Diagram" style="max-width: 100%; max-height: 500px; border: 1px solid #E2E8F0; border-radius: 4px;" /></div>
    ${doc.architectureDiagramLucidUrl ? `<p style="margin: 0; font-size: 10px;"><a href="${escapeHtml(doc.architectureDiagramLucidUrl)}" target="_blank" style="color: #1B4F72; text-decoration: underline;">View in Lucid Chart</a></p>` : ''}
  </div>` : doc.architectureDiagramLucidUrl ? `
  <div style="margin: 16px 0; padding: 14px 16px; background: #F0F7FF; border: 1px solid #93C5FD; border-radius: 6px;">
    <p style="margin: 0 0 6px;"><strong>Architecture Diagram:</strong> ${escapeHtml(doc.architectureDiagramLabel || 'Lucid Chart')}</p>
    <p style="margin: 0;"><a href="${escapeHtml(doc.architectureDiagramLucidUrl)}" target="_blank" style="color: #1B4F72; text-decoration: underline;">View in Lucid Chart</a></p>
  </div>` : doc.architectureDiagramMermaid ? `
  <div style="margin: 16px 0;">
    <p><strong>Architecture Diagram:</strong></p>
    <pre class="mermaid" style="background: #F8FAFC; padding: 16px; border-radius: 6px; font-size: 11px; overflow-x-auto; border: 1px solid #E2E8F0;">${escapeHtml(doc.architectureDiagramMermaid)}</pre>
  </div>` : ''}
  ${doc.architectureDiagramNote ? `<p><strong>Architecture Note:</strong> ${escapeHtml(doc.architectureDiagramNote)}</p>` : ''}

  <!-- ═══ SECTION 1.6: ENTITIES IN SCOPE ═══ -->
  ${doc.entitiesInScope.length > 0 ? `
  <h2>1.6 Entities in Scope</h2>
  <table>
    <tr><th>Entity Name</th><th>Type</th><th>Notes</th></tr>
    ${doc.entitiesInScope.map(e => `<tr>
      <td>${escapeHtml(e.entityName || '[TBD]')}</td>
      <td>${e.entityType.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</td>
      <td>${escapeHtml(e.notes)}</td>
    </tr>`).join('')}
  </table>` : ''}

  <div class="page-break"></div>

  <!-- ═══ IMPLEMENTATION TIMELINE ═══ -->
  ${doc.timeline ? `
  <h1>Implementation Timeline</h1>
  <div class="doc-info" style="margin-bottom:16px;">
    <div class="doc-info-item">
      <p class="doc-info-label">Start Date</p>
      <p class="doc-info-value">${fmtDateStr(doc.timeline.startDate)}</p>
    </div>
    <div class="doc-info-item">
      <p class="doc-info-label">Target Go-Live</p>
      <p class="doc-info-value">${fmtDateStr(doc.timeline.targetGoLive)}</p>
    </div>
  </div>
  ${doc.timeline.phases.length > 0 ? doc.timeline.phases.map((phase, idx) => `
    <div class="timeline-phase">
      <p class="timeline-phase-name">Phase ${idx + 1}: ${escapeHtml(phase.name)}</p>
      <p class="timeline-phase-dates">${fmtDateStr(phase.startDate)} &mdash; ${fmtDateStr(phase.endDate)}</p>
      ${phase.milestones.length > 0 ? `<ul style="margin:6px 0 0 18px;">${phase.milestones.map(m => `<li style="font-size:9pt;color:#475569;">${escapeHtml(m)}</li>`).join('')}</ul>` : ''}
    </div>
  `).join('') : '<p class="text-muted">No phases defined.</p>'}
  ` : ''}

  <!-- ═══ RISKS & ASSUMPTIONS ═══ -->
  <h1>Risks &amp; Assumptions</h1>
  ${doc.risksAndAssumptions.length > 0 ? `
  <table>
    <colgroup>
      <col style="width:25%"><col style="width:75%">
    </colgroup>
    <tr><th>Category</th><th>Items</th></tr>
    ${doc.risksAndAssumptions.map(ra => `<tr>
      <td style="font-weight:600;color:#1B4F72;">${escapeHtml(ra.category)}</td>
      <td><ul style="margin:4px 0;padding-left:18px;">${ra.items.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ul></td>
    </tr>`).join('')}
  </table>` : '<p class="text-muted">No risks or assumptions documented.</p>'}

  <div class="page-break"></div>

  <!-- ═══ VERSION HISTORY ═══ -->
  ${doc.versionHistory && doc.versionHistory.length > 0 ? `
  <h1>Version History</h1>
  <table>
    <tr><th style="width:8%;">Ver.</th><th style="width:22%;">Date</th><th style="width:15%;">Author</th><th style="width:15%;">Status</th><th style="width:40%;">Summary</th></tr>
    ${doc.versionHistory.map(v => {
      const vs = statusColors[v.status] || statusColors.draft;
      return `<tr>
        <td style="text-align:center;font-weight:600;">${v.versionNum}</td>
        <td>${fmtDateStr(v.timestamp)}</td>
        <td>${escapeHtml(v.author)}</td>
        <td><span style="display:inline-block;padding:2px 8px;border-radius:3px;background:${vs.bg};color:${vs.text};font-size:8pt;font-weight:600;">${vs.label}</span></td>
        <td>${escapeHtml(v.summary)}</td>
      </tr>`;
    }).join('')}
  </table>
  ` : ''}

  <!-- ═══ SIGNATURES ═══ -->
  <h1>Signatures</h1>
  <p>${(sowTemplateDefaults as Record<string, unknown>).witnessClause as string || 'IN WITNESS WHEREOF, the parties have executed this Implementation SOW as of the Effective Date.'}</p>
  <table style="border:none;">
    <tr>
      <th style="width:50%;background:#F8FAFC;color:#1B4F72;border-bottom:2px solid #1B4F72;">${sowTemplateDefaults.signatureBlockLabels.allvue.title}</th>
      <th style="width:50%;background:#F8FAFC;color:#1B4F72;border-bottom:2px solid #1B4F72;">${escapeHtml(doc.clientLegalName || sowTemplateDefaults.signatureBlockLabels.client.title)}</th>
    </tr>
    ${sowTemplateDefaults.signatureBlockLabels.allvue.fields.map(field => `<tr><td style="border:none;border-bottom:none;padding:18px 10px;">${field}: <span class="sig-line"></span></td><td style="border:none;border-bottom:none;padding:18px 10px;">${field}: <span class="sig-line"></span></td></tr>`).join('')}
  </table>

  <div class="footer-note">
    ${escapeHtml(doc.clientLegalName || 'Client')} &mdash; Program Charter v${versionNum} &bull; ${st.label} &bull; Allvue Systems, LLC &bull; Confidential
  </div>

</body>
</html>`;
}

// ─── PowerPoint Executive Summary Deck ──────────────────────────

/** Slide layout constants */
const SLIDE_W = 10;
const SLIDE_MARGIN = 0.5;
const CONTENT_W = SLIDE_W - 2 * SLIDE_MARGIN;
const HEADER_BAR_H = 0.6;
const FOOTER_Y = 5.2;
const BODY_START_Y = 0.95;
const FONT = 'Arial';
const FOOTER_FILL = 'F2F2F2';
const WHITE = 'FFFFFF';
const DARK_TEXT = '333333';

/** Format a number as US dollars */
function fmtCurrency(n: number): string {
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

/** Format ISO date to readable string */
function fmtDate(d: string): string {
  if (!d) return '[TBD]';
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/** Add consistent header bar + title to a slide */
function addSlideHeader(slide: PptxGenJS.Slide, prs: PptxGenJS, title: string): void {
  slide.addShape(prs.ShapeType.rect, { x: 0, y: 0, w: SLIDE_W, h: HEADER_BAR_H, fill: { color: ALLVUE_BLUE } });
  slide.addText(title, {
    x: SLIDE_MARGIN, y: 0.12, w: CONTENT_W, h: 0.36,
    fontSize: 22, bold: true, color: WHITE, fontFace: FONT,
  });
}

/** Add consistent footer bar to a slide */
function addSlideFooter(slide: PptxGenJS.Slide, prs: PptxGenJS): void {
  slide.addShape(prs.ShapeType.rect, { x: 0, y: FOOTER_Y, w: SLIDE_W, h: 0.425, fill: { color: FOOTER_FILL } });
  slide.addText('Allvue Systems, LLC  |  Confidential', {
    x: SLIDE_MARGIN, y: FOOTER_Y + 0.06, w: CONTENT_W, h: 0.3,
    fontSize: 9, color: '999999', fontFace: FONT, align: 'center',
  });
}

/** Build and download the Executive Summary Deck */
export async function exportSOWAsExecutiveDeck(doc: SOWDocument): Promise<void> {
  const prs = new PptxGenJS();
  prs.layout = 'LAYOUT_16x9';
  prs.author = 'Allvue Systems';
  prs.title = `${doc.clientLegalName || 'Client'} — Program Charter Executive Summary`;

  addTitleSlide(prs, doc);
  addOverviewSlide(prs, doc);
  if (doc.standardConfigItems.length > 0) addProductsSlide(prs, doc);
  if (doc.feeLineItems.length > 0) addFeesSlide(prs, doc);
  if (doc.standardIntegrations.length > 0) addIntegrationsSlide(prs, doc);
  if (doc.dataFlows.length > 0 || doc.architectureDiagramNote || doc.architectureDiagramLucidUrl) addArchitectureSlide(prs, doc);
  addPhasesSlide(prs, doc);
  if (doc.risksAndAssumptions.length > 0) addRisksSlide(prs, doc);
  addNextStepsSlide(prs, doc);

  await prs.writeFile({
    fileName: `${doc.clientLegalName || 'Client'} - Executive Deck - v${doc.versionHistory?.length || doc.version} [${doc.status}].pptx`,
  });
}

// ── Slide 1: Title ──────────────────────────────────────────────

function addTitleSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  slide.background = { color: ALLVUE_BLUE };

  // Accent stripe at top
  slide.addShape(prs.ShapeType.rect, { x: 0, y: 0, w: SLIDE_W, h: 0.06, fill: { color: HEADER_FILL } });

  slide.addText(doc.clientLegalName || '[Client Name]', {
    x: SLIDE_MARGIN, y: 1.1, w: CONTENT_W, h: 1,
    fontSize: 42, bold: true, color: WHITE, fontFace: FONT, align: 'center',
  });

  slide.addText('Program Charter Executive Summary', {
    x: SLIDE_MARGIN, y: 2.2, w: CONTENT_W, h: 0.6,
    fontSize: 24, color: WHITE, fontFace: FONT, align: 'center',
  });

  slide.addText('Allvue Systems, LLC', {
    x: SLIDE_MARGIN, y: 3.1, w: CONTENT_W, h: 0.4,
    fontSize: 16, color: HEADER_FILL, fontFace: FONT, align: 'center',
  });

  // Date & version
  slide.addText(`Effective: ${fmtDate(doc.effectiveDate)}   |   Version ${doc.version}`, {
    x: SLIDE_MARGIN, y: 4.6, w: CONTENT_W, h: 0.4,
    fontSize: 12, italic: true, color: 'A8C8E0', fontFace: FONT, align: 'center',
  });
}

// ── Slide 2: Engagement Overview ────────────────────────────────

function addOverviewSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Engagement Overview');
  addSlideFooter(slide, prs);

  const totalCost = doc.feeLineItems.reduce((s, i) => s + (i.isLicenseBundled ? 0 : i.cost), 0);
  const totalDays = doc.feeLineItems.reduce((s, i) => s + i.effortDays, 0);
  const maxPhase = doc.feeLineItems.reduce((m, i) => Math.max(m, i.phase), 1);
  const productCount = doc.standardConfigItems.length + doc.additionalConfigItems.length;
  const integrationCount = doc.standardIntegrations.length;

  // Big stat callouts — 2×2 grid
  const stats = [
    { label: 'Total Investment', value: fmtCurrency(totalCost) },
    { label: 'Effort (Days)', value: String(totalDays) },
    { label: 'Products', value: String(productCount) },
    { label: 'Integrations', value: String(integrationCount) },
  ];

  stats.forEach((stat, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = SLIDE_MARGIN + col * 4.6;
    const y = BODY_START_Y + row * 1.6;

    // Card background
    slide.addShape(prs.ShapeType.rect, {
      x, y, w: 4.2, h: 1.35,
      fill: { color: i === 0 ? ALLVUE_BLUE : 'F8FAFB' },
      shadow: { type: 'outer', blur: 4, offset: 1, angle: 135, color: '000000', opacity: 0.08 },
    });

    slide.addText(stat.value, {
      x: x + 0.3, y: y + 0.15, w: 3.6, h: 0.65,
      fontSize: 32, bold: true, color: i === 0 ? WHITE : ALLVUE_BLUE, fontFace: FONT,
    });

    slide.addText(stat.label, {
      x: x + 0.3, y: y + 0.8, w: 3.6, h: 0.35,
      fontSize: 13, color: i === 0 ? HEADER_FILL : '888888', fontFace: FONT,
    });
  });

  // Key dates on the right
  slide.addText([
    { text: 'Key Dates', options: { bold: true, fontSize: 13, color: ALLVUE_BLUE, breakLine: true } },
    { text: `Effective: ${fmtDate(doc.effectiveDate)}`, options: { fontSize: 11, color: DARK_TEXT, breakLine: true, bullet: true } },
    { text: `Expiration: ${fmtDate(doc.expirationDate)}`, options: { fontSize: 11, color: DARK_TEXT, breakLine: true, bullet: true } },
    { text: `Phases: ${maxPhase}`, options: { fontSize: 11, color: DARK_TEXT, bullet: true } },
  ], { x: 5.5, y: 4.15, w: 4, h: 0.95, valign: 'top' });
}

// ── Slide 3: Products in Scope ──────────────────────────────────

function addProductsSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Products in Scope');
  addSlideFooter(slide, prs);

  const allProducts = [
    ...doc.standardConfigItems.map(p => ({ name: p.productName, priority: p.priority, section: 'Standard' })),
    ...doc.additionalConfigItems.map(p => ({ name: p.productName, priority: p.priority, section: 'Additional' })),
  ];

  const headerRow: PptxGenJS.TableCell[] = [
    { text: 'Product', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 11, fontFace: FONT } },
    { text: 'Type', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 11, fontFace: FONT } },
    { text: 'Priority', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 11, fontFace: FONT, align: 'center' } },
  ];

  const dataRows: PptxGenJS.TableCell[][] = allProducts.map((p, idx) => [
    { text: p.name, options: { fontSize: 10, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: p.section, options: { fontSize: 10, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: String(p.priority), options: { fontSize: 10, fontFace: FONT, align: 'center', fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
  ]);

  slide.addTable([headerRow, ...dataRows], {
    x: SLIDE_MARGIN, y: BODY_START_Y, w: CONTENT_W,
    colW: [5, 2.2, 1.8],
    border: { pt: 0.5, color: 'CCCCCC' },
    rowH: 0.35,
  });
}

// ── Slide 4: Implementation Fees ────────────────────────────────

function addFeesSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Implementation Fees');
  addSlideFooter(slide, prs);

  const billableItems = doc.feeLineItems.filter(i => !i.isLicenseBundled);
  const totalCost = billableItems.reduce((s, i) => s + i.cost, 0);
  const totalDays = billableItems.reduce((s, i) => s + i.effortDays, 0);

  const headerRow: PptxGenJS.TableCell[] = [
    { text: 'Item', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
    { text: 'Phase', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT, align: 'center' } },
    { text: 'Days', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT, align: 'center' } },
    { text: 'Cost', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT, align: 'right' } },
  ];

  const dataRows: PptxGenJS.TableCell[][] = billableItems.map((item, idx) => [
    { text: item.item, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: String(item.phase), options: { fontSize: 9, fontFace: FONT, align: 'center', fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: String(item.effortDays), options: { fontSize: 9, fontFace: FONT, align: 'center', fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: fmtCurrency(item.cost), options: { fontSize: 9, fontFace: FONT, align: 'right', fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
  ]);

  // Total row
  const totalRow: PptxGenJS.TableCell[] = [
    { text: 'TOTAL', options: { bold: true, fontSize: 10, fontFace: FONT, fill: { color: HEADER_FILL }, color: ALLVUE_BLUE } },
    { text: '', options: { fill: { color: HEADER_FILL } } },
    { text: String(totalDays), options: { bold: true, fontSize: 10, fontFace: FONT, align: 'center', fill: { color: HEADER_FILL }, color: ALLVUE_BLUE } },
    { text: fmtCurrency(totalCost), options: { bold: true, fontSize: 10, fontFace: FONT, align: 'right', fill: { color: HEADER_FILL }, color: ALLVUE_BLUE } },
  ];

  slide.addTable([headerRow, ...dataRows, totalRow], {
    x: SLIDE_MARGIN, y: BODY_START_Y, w: CONTENT_W,
    colW: [4.5, 1.2, 1.2, 2.1],
    border: { pt: 0.5, color: 'CCCCCC' },
    rowH: 0.32,
  });

  // Hourly rate note
  const rateY = BODY_START_Y + 0.32 * (billableItems.length + 2) + 0.2;
  if (rateY < FOOTER_Y - 0.4) {
    slide.addText(`Hourly Rate: ${fmtCurrency(doc.feeConfig.hourlyRate)}/hr  |  Fee Structure: ${doc.feeConfig.feeStructure.replace(/-/g, ' & ').replace(/\b\w/g, l => l.toUpperCase())}`, {
      x: SLIDE_MARGIN, y: Math.min(rateY, 4.7), w: CONTENT_W, h: 0.3,
      fontSize: 10, italic: true, color: '888888', fontFace: FONT,
    });
  }
}

// ── Slide 5: Standard Integrations ──────────────────────────────

function addIntegrationsSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Standard Integrations');
  addSlideFooter(slide, prs);

  const headerRow: PptxGenJS.TableCell[] = [
    { text: 'Integration', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
    { text: 'Direction', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
    { text: 'Frequency', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
    { text: 'Format', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
  ];

  const dataRows: PptxGenJS.TableCell[][] = doc.standardIntegrations.map((intg, idx) => [
    { text: intg.integrationName, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: intg.direction, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: intg.frequency, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    { text: intg.format, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
  ]);

  slide.addTable([headerRow, ...dataRows], {
    x: SLIDE_MARGIN, y: BODY_START_Y, w: CONTENT_W,
    colW: [3.5, 2, 2, 1.5],
    border: { pt: 0.5, color: 'CCCCCC' },
    rowH: 0.35,
  });
}

// ── Slide 6: Architecture & Data Flows ──────────────────────────

function addArchitectureSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Architecture & Data Flows');
  addSlideFooter(slide, prs);

  if (doc.dataFlows.length > 0) {
    const headerRow: PptxGenJS.TableCell[] = [
      { text: 'System', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
      { text: 'Direction', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
      { text: 'Frequency', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
      { text: 'Format', options: { bold: true, color: ALLVUE_BLUE, fill: { color: HEADER_FILL }, fontSize: 10, fontFace: FONT } },
    ];

    const dataRows: PptxGenJS.TableCell[][] = doc.dataFlows.slice(0, 8).map((df, idx) => [
      { text: df.system, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
      { text: df.direction, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
      { text: df.frequency, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
      { text: df.format, options: { fontSize: 9, fontFace: FONT, fill: idx % 2 === 1 ? { color: ALT_ROW_FILL } : undefined } },
    ]);

    slide.addTable([headerRow, ...dataRows], {
      x: SLIDE_MARGIN, y: BODY_START_Y, w: CONTENT_W,
      colW: [3, 2.2, 2, 1.8],
      border: { pt: 0.5, color: 'CCCCCC' },
      rowH: 0.32,
    });
  }

  // Architecture note
  if (doc.architectureDiagramNote) {
    const noteY = doc.dataFlows.length > 0 ? BODY_START_Y + 0.32 * (Math.min(doc.dataFlows.length, 8) + 1) + 0.3 : BODY_START_Y;
    if (noteY < FOOTER_Y - 0.6) {
      slide.addText([
        { text: 'Architecture Note: ', options: { bold: true, fontSize: 10, color: ALLVUE_BLUE } },
        { text: doc.architectureDiagramNote, options: { fontSize: 10, color: DARK_TEXT } },
      ], { x: SLIDE_MARGIN, y: noteY, w: CONTENT_W, h: 0.5, fontFace: FONT, valign: 'top' });
    }
  }

  // Lucid Chart link + embedded image, or generic diagram reference
  if (doc.architectureDiagramLucidUrl || doc.architectureDiagramImageBase64) {
    const lucidNoteY = doc.architectureDiagramNote
      ? (doc.dataFlows.length > 0 ? BODY_START_Y + 0.32 * (Math.min(doc.dataFlows.length, 8) + 1) + 0.9 : BODY_START_Y + 0.6)
      : (doc.dataFlows.length > 0 ? BODY_START_Y + 0.32 * (Math.min(doc.dataFlows.length, 8) + 1) + 0.3 : BODY_START_Y);

    // Embedded architecture image
    if (doc.architectureDiagramImageBase64) {
      try {
        const imgDataUri = `data:${doc.architectureDiagramImageMime || 'image/png'};base64,${doc.architectureDiagramImageBase64}`;
        const imgY = lucidNoteY;
        const imgH = Math.min(FOOTER_Y - imgY - 0.8, 3.2);
        if (imgH > 0.5) {
          slide.addImage({
            data: imgDataUri,
            x: SLIDE_MARGIN + 0.5,
            y: imgY,
            w: CONTENT_W - 1,
            h: imgH,
            sizing: { type: 'contain', w: CONTENT_W - 1, h: imgH },
          });
        }
      } catch (imgErr) {
        console.error('[SOW Export] Failed to embed architecture image in pptx:', imgErr);
      }
    }

    // Label + link below image or at lucidNoteY if no image
    const linkY = doc.architectureDiagramImageBase64 ? FOOTER_Y - 0.6 : lucidNoteY;
    if (linkY < FOOTER_Y - 0.3) {
      if (doc.architectureDiagramLucidUrl) {
        slide.addText([
          { text: `${doc.architectureDiagramLabel || 'Architecture Diagram'}: `, options: { bold: true, fontSize: 9, color: ALLVUE_BLUE } },
          { text: doc.architectureDiagramLucidUrl, options: { fontSize: 8, color: '0563C1', underline: { style: 'sng' } } },
        ], { x: SLIDE_MARGIN, y: linkY, w: CONTENT_W, h: 0.3, fontFace: FONT, valign: 'top' });
      }
    }
  } else {
    slide.addText('See full Program Charter for complete architecture diagram.', {
      x: SLIDE_MARGIN, y: FOOTER_Y - 0.4, w: CONTENT_W, h: 0.3,
      fontSize: 9, italic: true, color: '999999', fontFace: FONT,
    });
  }
}

// ── Slide 7: Phases Timeline ────────────────────────────────────

function addPhasesSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Implementation Phases');
  addSlideFooter(slide, prs);

  // Group products by phase
  const phaseMap = new Map<number, string[]>();
  for (const item of doc.feeLineItems) {
    const list = phaseMap.get(item.phase) || [];
    list.push(item.item);
    phaseMap.set(item.phase, list);
  }
  const phases = Array.from(phaseMap.entries()).sort((a, b) => a[0] - b[0]);
  const phaseCount = phases.length || 1;

  // Calculate column width per phase (max 4 columns)
  const displayPhases = phases.slice(0, 4);
  const colW = (CONTENT_W - 0.2 * (displayPhases.length - 1)) / displayPhases.length;

  displayPhases.forEach(([phaseNum, items], i) => {
    const x = SLIDE_MARGIN + i * (colW + 0.2);

    // Phase header card
    slide.addShape(prs.ShapeType.rect, {
      x, y: BODY_START_Y, w: colW, h: 0.55,
      fill: { color: ALLVUE_BLUE },
    });
    slide.addText(`Phase ${phaseNum}`, {
      x, y: BODY_START_Y + 0.08, w: colW, h: 0.4,
      fontSize: 16, bold: true, color: WHITE, fontFace: FONT, align: 'center',
    });

    // Items list
    const bulletItems = items.slice(0, 8).map((item, idx) => ({
      text: item,
      options: { bullet: true, fontSize: 10, color: DARK_TEXT, breakLine: idx < items.length - 1 },
    }));

    slide.addText(bulletItems as PptxGenJS.TextProps[], {
      x: x + 0.1, y: BODY_START_Y + 0.65, w: colW - 0.2, h: 3.2,
      fontFace: FONT, valign: 'top', paraSpaceAfter: 4,
    });

    // Item count badge
    slide.addText(`${items.length} item${items.length !== 1 ? 's' : ''}`, {
      x, y: BODY_START_Y + 4, w: colW, h: 0.3,
      fontSize: 9, italic: true, color: '999999', fontFace: FONT, align: 'center',
    });
  });

  if (phases.length > 4) {
    slide.addText(`+ ${phases.length - 4} additional phase(s) — see full charter`, {
      x: SLIDE_MARGIN, y: FOOTER_Y - 0.4, w: CONTENT_W, h: 0.3,
      fontSize: 9, italic: true, color: '999999', fontFace: FONT,
    });
  }
}

// ── Slide 8: Risks & Assumptions ────────────────────────────────

function addRisksSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Key Risks & Assumptions');
  addSlideFooter(slide, prs);

  const categories = doc.risksAndAssumptions.slice(0, 6);
  const textParts: PptxGenJS.TextProps[] = [];

  categories.forEach((cat, catIdx) => {
    textParts.push({
      text: cat.category,
      options: { bold: true, fontSize: 12, color: ALLVUE_BLUE, breakLine: true, paraSpaceBefore: catIdx > 0 ? 8 : 0 },
    });
    const items = cat.items.slice(0, 3);
    items.forEach((item, idx) => {
      textParts.push({
        text: item.length > 90 ? item.slice(0, 87) + '...' : item,
        options: { bullet: true, fontSize: 10, color: DARK_TEXT, breakLine: idx < items.length - 1 || catIdx < categories.length - 1, indentLevel: 0 },
      });
    });
    if (cat.items.length > 3) {
      textParts.push({
        text: `+ ${cat.items.length - 3} more`,
        options: { fontSize: 9, italic: true, color: '999999', breakLine: catIdx < categories.length - 1, indentLevel: 1 },
      });
    }
  });

  // Split into two columns if many categories
  if (categories.length > 3) {
    const mid = Math.ceil(categories.length / 2);
    const leftCats = categories.slice(0, mid);
    const rightCats = categories.slice(mid);

    const buildCol = (cats: typeof categories): PptxGenJS.TextProps[] => {
      const parts: PptxGenJS.TextProps[] = [];
      cats.forEach((cat, catIdx) => {
        parts.push({ text: cat.category, options: { bold: true, fontSize: 11, color: ALLVUE_BLUE, breakLine: true, paraSpaceBefore: catIdx > 0 ? 6 : 0 } });
        cat.items.slice(0, 3).forEach((item, idx) => {
          parts.push({ text: item.length > 70 ? item.slice(0, 67) + '...' : item, options: { bullet: true, fontSize: 9, color: DARK_TEXT, breakLine: true } });
        });
      });
      return parts;
    };

    slide.addText(buildCol(leftCats), { x: SLIDE_MARGIN, y: BODY_START_Y, w: 4.3, h: 3.9, fontFace: FONT, valign: 'top' });
    slide.addText(buildCol(rightCats), { x: 5.2, y: BODY_START_Y, w: 4.3, h: 3.9, fontFace: FONT, valign: 'top' });
  } else {
    slide.addText(textParts, { x: SLIDE_MARGIN, y: BODY_START_Y, w: CONTENT_W, h: 3.9, fontFace: FONT, valign: 'top' });
  }

  if (doc.risksAndAssumptions.length > 6) {
    slide.addText(`See full charter for all ${doc.risksAndAssumptions.length} risk/assumption categories.`, {
      x: SLIDE_MARGIN, y: FOOTER_Y - 0.4, w: CONTENT_W, h: 0.3,
      fontSize: 9, italic: true, color: '999999', fontFace: FONT,
    });
  }
}

// ── Slide 9: Next Steps ─────────────────────────────────────────

function addNextStepsSlide(prs: PptxGenJS, doc: SOWDocument): void {
  const slide = prs.addSlide();
  addSlideHeader(slide, prs, 'Next Steps');
  addSlideFooter(slide, prs);

  const steps = [
    { number: '1', title: 'Review', desc: 'Review Program Charter with all stakeholders and confirm scope alignment.' },
    { number: '2', title: 'Approve', desc: 'Obtain legal and business approval. Execute signatures on final charter.' },
    { number: '3', title: 'Kick Off', desc: 'Schedule implementation kickoff meeting and establish project governance.' },
  ];

  steps.forEach((step, i) => {
    const x = SLIDE_MARGIN + i * 3.15;
    const cardW = 2.85;

    // Number circle
    slide.addShape(prs.ShapeType.ellipse, {
      x: x + cardW / 2 - 0.3, y: BODY_START_Y + 0.3, w: 0.6, h: 0.6,
      fill: { color: ALLVUE_BLUE },
    });
    slide.addText(step.number, {
      x: x + cardW / 2 - 0.3, y: BODY_START_Y + 0.32, w: 0.6, h: 0.56,
      fontSize: 22, bold: true, color: WHITE, fontFace: FONT, align: 'center', valign: 'middle',
    });

    // Title
    slide.addText(step.title, {
      x, y: BODY_START_Y + 1.15, w: cardW, h: 0.4,
      fontSize: 18, bold: true, color: ALLVUE_BLUE, fontFace: FONT, align: 'center',
    });

    // Description
    slide.addText(step.desc, {
      x: x + 0.15, y: BODY_START_Y + 1.65, w: cardW - 0.3, h: 1,
      fontSize: 11, color: DARK_TEXT, fontFace: FONT, align: 'center', valign: 'top',
    });
  });

  // Connecting arrows between steps
  for (let i = 0; i < 2; i++) {
    const arrowX = SLIDE_MARGIN + (i + 1) * 3.15 - 0.25;
    slide.addText('\u25B6', {
      x: arrowX, y: BODY_START_Y + 0.38, w: 0.3, h: 0.45,
      fontSize: 18, color: HEADER_FILL, fontFace: FONT, align: 'center', valign: 'middle',
    });
  }

  // Contact info
  slide.addText(`${doc.clientLegalName || '[Client]'}  |  Allvue Systems, LLC`, {
    x: SLIDE_MARGIN, y: 4.4, w: CONTENT_W, h: 0.35,
    fontSize: 12, bold: true, color: ALLVUE_BLUE, fontFace: FONT, align: 'center',
  });
}

import * as XLSX from 'xlsx';
import type {
  FolderConfig,
  FolderNode,
  FolderResult,
  ChecklistItem,
  EmailDraft,
  DocRequestConfig,
  CredentialRequestConfig,
  ProjectSetupState,
  SOWImportState,
  PlanningData,
} from '@/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const timestamp = (): string => new Date().toISOString().split('T')[0];

const sanitizeFilename = (name: string): string =>
  (name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');

const safe = (val: unknown, fallback = ''): string => {
  if (val === null || val === undefined) return fallback;
  return String(val);
};

const joinList = (arr: unknown[] | undefined, sep = '; '): string => {
  if (!Array.isArray(arr) || arr.length === 0) return '';
  return arr.filter(Boolean).join(sep);
};

// ---------------------------------------------------------------------------
// Folder Structure Helpers
// ---------------------------------------------------------------------------

function makeNode(
  name: string,
  path: string,
  purpose: string,
  children: FolderNode[] = []
): FolderNode {
  return {
    name,
    path,
    purpose,
    children,
  };
}

function countFolders(node: FolderNode): number {
  let count = 1; // Count this folder
  node.children.forEach(child => {
    count += countFolders(child);
  });
  return count;
}

// ---------------------------------------------------------------------------
// A. Build Folder Structure
// ---------------------------------------------------------------------------

function buildFolderStructure(config: FolderConfig): FolderResult {
  const clientPath = `/${config.clientName}`;

  const governanceChildren: FolderNode[] = [
    makeNode(
      'SOW_and_Contracts',
      `${clientPath}/00_Project_Governance/SOW_and_Contracts`,
      'Statement of Work, contracts, amendments, and legal agreements'
    ),
    makeNode(
      'Status_Reports',
      `${clientPath}/00_Project_Governance/Status_Reports`,
      'Weekly/monthly status reports and project dashboards'
    ),
    makeNode(
      'Meeting_Notes',
      `${clientPath}/00_Project_Governance/Meeting_Notes`,
      'Kickoff, steering committee, and standup meeting notes'
    ),
    makeNode(
      'Change_Requests',
      `${clientPath}/00_Project_Governance/Change_Requests`,
      'Change request forms, approvals, and tracking'
    ),
  ];

  const discoveryChildren: FolderNode[] = [
    makeNode(
      'Scope_Analysis',
      `${clientPath}/01_Discovery/Scope_Analysis`,
      'In-scope, out-of-scope, and scope boundary documents'
    ),
    makeNode(
      'Stakeholder_Matrix',
      `${clientPath}/01_Discovery/Stakeholder_Matrix`,
      'RACI matrix, stakeholder contact list, communication plan'
    ),
    makeNode(
      'Integration_Inventory',
      `${clientPath}/01_Discovery/Integration_Inventory`,
      'Current system inventory, integration points, data flows'
    ),
    makeNode(
      'Assumptions_Tracker',
      `${clientPath}/01_Discovery/Assumptions_Tracker`,
      'Project assumptions, constraints, and validation'
    ),
    makeNode(
      'Risk_Register',
      `${clientPath}/01_Discovery/Risk_Register`,
      'Risk identification, assessment, and mitigation tracking'
    ),
    makeNode(
      'Workshop_Materials',
      `${clientPath}/01_Discovery/Workshop_Materials`,
      'Discovery workshop agendas, questions, and deliverables'
    ),
  ];

  const configChildren: FolderNode[] = [
    ...config.products.map(product =>
      makeNode(
        product.replace(/\s+/g, '_'),
        `${clientPath}/02_Configuration/${product.replace(/\s+/g, '_')}`,
        `Configuration documentation and artifacts for ${product}`
      )
    ),
  ];

  const integrationChildren: FolderNode[] = [
    ...config.integrations.map(integration =>
      makeNode(
        integration.replace(/\s+/g, '_'),
        `${clientPath}/04_Integration/${integration.replace(/\s+/g, '_')}`,
        `Integration setup and configuration for ${integration}`
      )
    ),
  ];

  const testingChildren: FolderNode[] = [
    makeNode(
      'Test_Plans',
      `${clientPath}/05_Testing/Test_Plans`,
      'Test case documentation, test plans by component'
    ),
    makeNode(
      'Test_Results',
      `${clientPath}/05_Testing/Test_Results`,
      'Test execution logs, defect tracking, results summary'
    ),
    makeNode(
      'UAT_Sign_Off',
      `${clientPath}/05_Testing/UAT_Sign_Off`,
      'User acceptance testing results and formal sign-off'
    ),
  ];

  const rootChildren: FolderNode[] = [
    makeNode(
      '00_Project_Governance',
      `${clientPath}/00_Project_Governance`,
      'Project governance, SOW, contracts, status tracking',
      governanceChildren
    ),
    makeNode(
      '01_Discovery',
      `${clientPath}/01_Discovery`,
      'Discovery phase deliverables and analysis',
      discoveryChildren
    ),
    makeNode(
      '02_Configuration',
      `${clientPath}/02_Configuration`,
      'Product-specific configuration by module',
      configChildren.length > 0
        ? configChildren
        : [
            makeNode(
              '(product_folders)',
              `${clientPath}/02_Configuration/(product_folders)`,
              'One folder per selected product'
            ),
          ]
    ),
    makeNode(
      '03_Data_Migration',
      `${clientPath}/03_Data_Migration`,
      'Data migration artifacts, mappings, and validation'
    ),
    makeNode(
      '04_Integration',
      `${clientPath}/04_Integration`,
      'Third-party integration setup and testing',
      integrationChildren.length > 0
        ? integrationChildren
        : [
            makeNode(
              '(integration_folders)',
              `${clientPath}/04_Integration/(integration_folders)`,
              'One folder per integration vendor'
            ),
          ]
    ),
    makeNode(
      '05_Testing',
      `${clientPath}/05_Testing`,
      'Testing artifacts and sign-offs',
      testingChildren
    ),
    makeNode(
      '06_Training',
      `${clientPath}/06_Training`,
      'Training materials, user guides, and training records'
    ),
    makeNode(
      '07_Go_Live',
      `${clientPath}/07_Go_Live`,
      'Go-live checklist, cutover plan, runbooks'
    ),
    makeNode(
      '08_Hypercare',
      `${clientPath}/08_Hypercare`,
      'Post-launch support tickets, issues, and resolutions'
    ),
  ];

  if (config.hasCustomWork) {
    rootChildren.push(
      makeNode(
        '09_Custom_Work',
        `${clientPath}/09_Custom_Work`,
        'Custom development artifacts and deliverables'
      )
    );
  }

  const root = makeNode(
    config.clientName,
    clientPath,
    `Project folder for ${config.clientName} (Project ID: ${config.projectId})`,
    rootChildren
  );

  const totalFolders = countFolders(root);

  return {
    root,
    totalFolders,
    generatedAt: timestamp(),
  };
}

// ---------------------------------------------------------------------------
// B. Build Document Checklist
// ---------------------------------------------------------------------------

function buildDocumentChecklist(
  sowImport: SOWImportState,
  planningData: PlanningData
): ChecklistItem[] {
  const checklist: ChecklistItem[] = [];
  let index = 0;

  // Governance - always required
  const governanceItems: Array<{
    doc: string;
    desc: string;
    required: boolean;
  }> = [
    {
      doc: 'SOW Copy',
      desc: 'Complete Statement of Work document',
      required: true,
    },
    {
      doc: 'MSA / NDA',
      desc: 'Master Service Agreement and Non-Disclosure Agreement',
      required: true,
    },
    {
      doc: 'Project Charter',
      desc: 'Allvue project charter with scope and deliverables',
      required: true,
    },
    {
      doc: 'RACI Matrix',
      desc: 'Responsibility assignment matrix for key roles',
      required: true,
    },
    {
      doc: 'Communication Plan',
      desc: 'Project communication schedule and contact list',
      required: true,
    },
  ];

  governanceItems.forEach(item => {
    checklist.push({
      id: `checklist-governance-${index}`,
      document: item.doc,
      description: item.desc,
      owner: 'client',
      status: 'pending',
      category: 'governance',
      required: item.required,
      dueDate: planningData.kickoffDate,
    });
    index++;
  });

  // Technical - always required
  const technicalItems: Array<{
    doc: string;
    desc: string;
    owner: 'client' | 'allvue' | 'third-party';
    required: boolean;
  }> = [
    {
      doc: 'Network Diagram',
      desc: 'Current network architecture and connectivity',
      owner: 'client',
      required: true,
    },
    {
      doc: 'Security Policies',
      desc: 'Current security policies and compliance requirements',
      owner: 'client',
      required: true,
    },
    {
      doc: 'Data Dictionary',
      desc: 'Current data element definitions and field mappings',
      owner: 'client',
      required: false,
    },
    {
      doc: 'Current System Documentation',
      desc: 'Existing system user guides and technical documentation',
      owner: 'client',
      required: false,
    },
  ];

  technicalItems.forEach(item => {
    checklist.push({
      id: `checklist-technical-${index}`,
      document: item.doc,
      description: item.desc,
      owner: item.owner,
      status: 'pending',
      category: 'technical',
      required: item.required,
      dueDate: planningData.kickoffDate,
    });
    index++;
  });

  // Data - always required
  const dataItems: Array<{
    doc: string;
    desc: string;
    owner: 'client' | 'allvue' | 'third-party';
    required: boolean;
  }> = [
    {
      doc: 'Sample Data Files',
      desc: 'Representative sample files in current format',
      owner: 'client',
      required: true,
    },
    {
      doc: 'Data Mapping Specification',
      desc: 'Detailed field-by-field mapping from legacy to Allvue',
      owner: 'allvue',
      required: true,
    },
    {
      doc: 'Historical Data Requirements',
      desc: 'Specification of historical data to migrate (volumes, date range)',
      owner: 'client',
      required: false,
    },
  ];

  dataItems.forEach(item => {
    checklist.push({
      id: `checklist-data-${index}`,
      document: item.doc,
      description: item.desc,
      owner: item.owner,
      status: 'pending',
      category: 'data',
      required: item.required,
      dueDate: planningData.goLiveDate
        ? new Date(new Date(planningData.goLiveDate).getTime() - 30 * 24 * 60 * 60 * 1000)
            .toISOString()
            .split('T')[0]
        : undefined,
    });
    index++;
  });

  // Integration - per selected integration vendor
  const selectedIntegrations = (sowImport.mappedIntegrations || []).filter(
    i => i.selected
  );

  selectedIntegrations.forEach(integration => {
    const vendor = integration.sowName || 'Vendor';

    // API Credentials
    checklist.push({
      id: `checklist-integration-${index}`,
      document: `${vendor} API Credentials`,
      description: `API keys, SFTP credentials, or other authentication for ${vendor}`,
      owner: 'third-party',
      status: 'pending',
      category: 'integration',
      required: true,
      dueDate: planningData.goLiveDate
        ? new Date(new Date(planningData.goLiveDate).getTime() - 14 * 24 * 60 * 60 * 1000)
            .toISOString()
            .split('T')[0]
        : undefined,
    });
    index++;

    // Environment Access
    checklist.push({
      id: `checklist-integration-${index}`,
      document: `${vendor} Environment Access`,
      description: `Sandbox or production environment access for testing and integration`,
      owner: 'third-party',
      status: 'pending',
      category: 'integration',
      required: true,
      dueDate: planningData.goLiveDate
        ? new Date(new Date(planningData.goLiveDate).getTime() - 14 * 24 * 60 * 60 * 1000)
            .toISOString()
            .split('T')[0]
        : undefined,
    });
    index++;

    // Technical Specification
    checklist.push({
      id: `checklist-integration-${index}`,
      document: `${vendor} Technical Specification`,
      description: `API documentation, data specifications, and technical requirements`,
      owner: 'third-party',
      status: 'pending',
      category: 'integration',
      required: false,
      dueDate: planningData.kickoffDate,
    });
    index++;
  });

  // Legal - always
  const legalItems: Array<{
    doc: string;
    desc: string;
    required: boolean;
  }> = [
    {
      doc: 'Data Processing Agreement',
      desc: 'DPA for data handling and GDPR/data privacy compliance',
      required: false,
    },
    {
      doc: 'Security Questionnaire Responses',
      desc: 'Completed security assessment or vendor questionnaire',
      required: false,
    },
  ];

  legalItems.forEach(item => {
    checklist.push({
      id: `checklist-legal-${index}`,
      document: item.doc,
      description: item.desc,
      owner: 'client',
      status: 'pending',
      category: 'legal',
      required: item.required,
      dueDate: planningData.kickoffDate,
    });
    index++;
  });

  return checklist;
}

// ---------------------------------------------------------------------------
// C. Generate Document Request Email
// ---------------------------------------------------------------------------

function generateDocRequestEmail(config: DocRequestConfig): EmailDraft {
  const requiredDocs = config.pendingDocs.filter(d => d.required);
  const optionalDocs = config.pendingDocs.filter(d => !d.required);

  let body = `Dear Project Team,\n\n`;
  body += `As we move forward with the ${config.clientName} implementation, we need to collect the following documents to support our discovery and planning efforts.\n\n`;

  if (requiredDocs.length > 0) {
    body += `REQUIRED DOCUMENTS (Critical Path):\n`;
    requiredDocs.forEach(doc => {
      body += `• ${doc.document}: ${doc.description}\n`;
      if (doc.dueDate) {
        body += `  Due Date: ${doc.dueDate}\n`;
      }
    });
    body += `\n`;
  }

  if (optionalDocs.length > 0) {
    body += `OPTIONAL DOCUMENTS (Nice to Have):\n`;
    optionalDocs.forEach(doc => {
      body += `• ${doc.document}: ${doc.description}\n`;
    });
    body += `\n`;
  }

  body += `Please send these documents to the project team or upload them to the shared project repository. If you have questions about any of these items, please reach out directly.\n\n`;
  body += `Target kickoff date: ${config.kickoffDate}\n\n`;
  body += `Best regards,\n`;
  body += `Allvue Professional Services\n`;

  return {
    to: '', // PM email to be filled by user
    subject: `[Allvue] Document Request — ${config.clientName} Implementation`,
    body,
    category: 'doc-request',
  };
}

// ---------------------------------------------------------------------------
// D. Generate Credential Request Email
// ---------------------------------------------------------------------------

function generateCredentialRequestEmail(
  config: CredentialRequestConfig
): EmailDraft {
  let body = `Dear ${config.vendorName} Contact,\n\n`;
  body += `We are implementing the Allvue Platform for ${config.clientName} and require integration access to ${config.vendorName} to support the following data flows:\n\n`;
  body += `Integration: ${config.integrationName}\n`;
  body += `Data Flow Direction: ${config.dataFlowDirection}\n`;
  body += `Target Environment: ${config.integrationName} Sandbox (for testing) and Production (for go-live)\n`;
  body += `Target Date: ${config.targetDate}\n\n`;
  body += `Please provide the following credentials and access:\n`;
  body += `• API keys or authentication tokens\n`;
  body += `• SFTP credentials (if applicable)\n`;
  body += `• Sandbox and production environment URLs\n`;
  body += `• Technical specification or integration documentation\n`;
  body += `• Contact information for technical support during integration testing\n\n`;
  body += `Project Manager: ${config.projectManager}\n`;
  body += `Client: ${config.clientName}\n\n`;
  body += `Please confirm receipt and provide an estimated delivery date for these credentials. If you have any questions, please contact us directly.\n\n`;
  body += `Best regards,\n`;
  body += `Allvue Professional Services\n`;

  return {
    to: '', // Vendor contact email to be filled by user
    subject: `[Allvue] Integration Credential Request — ${config.clientName} / ${config.integrationName}`,
    body,
    category: 'credential-request',
  };
}

// ---------------------------------------------------------------------------
// E. Generate All Credential Emails
// ---------------------------------------------------------------------------

function generateAllCredentialEmails(
  sowImport: SOWImportState,
  planningData: PlanningData
): EmailDraft[] {
  const emails: EmailDraft[] = [];

  const selectedIntegrations = (sowImport.mappedIntegrations || []).filter(
    i => i.selected
  );

  const dataFlowMap: Record<string, string> = {};
  (sowImport.dataFlows || []).forEach(df => {
    if (!dataFlowMap[df.thirdParty]) {
      dataFlowMap[df.thirdParty] = df.direction;
    }
  });

  selectedIntegrations.forEach(integration => {
    const vendorName = integration.sowName || 'Vendor';
    const direction =
      dataFlowMap[vendorName] || integration.matchType || 'inbound/outbound';

    const email = generateCredentialRequestEmail({
      clientName: sowImport.client?.name || planningData.name,
      vendorName,
      integrationName: vendorName,
      dataFlowDirection: direction,
      projectManager: planningData.name,
      targetDate: planningData.goLiveDate || new Date().toISOString().split('T')[0],
    });

    emails.push(email);
  });

  return emails;
}

// ---------------------------------------------------------------------------
// F. Initialize Project Setup
// ---------------------------------------------------------------------------

function initializeProjectSetup(
  sowImport: SOWImportState,
  planningData: PlanningData
): ProjectSetupState {
  // 1. Build folder structure
  const folderStructure = buildFolderStructure({
    clientName: sowImport.client?.name || planningData.name,
    projectId: `proj-${Date.now()}`,
    products: (sowImport.mappedProducts || [])
      .filter(p => p.selected)
      .map(p => p.sowName),
    integrations: (sowImport.mappedIntegrations || [])
      .filter(i => i.selected)
      .map(i => i.sowName),
    hasCustomWork: (sowImport.customWork || []).length > 0,
  });

  // 2. Build document checklist
  const checklist = buildDocumentChecklist(sowImport, planningData);

  // 3. Generate credential emails
  const emailDrafts = generateAllCredentialEmails(sowImport, planningData);

  return {
    checklist,
    folderStructure,
    emailDrafts,
    initialized: true,
  };
}

// ---------------------------------------------------------------------------
// G. Export Project Setup Package
// ---------------------------------------------------------------------------

function exportProjectSetupPackage(
  state: ProjectSetupState,
  clientName: string
): void {
  const wb = XLSX.utils.book_new();
  const ts = timestamp();

  // Sheet 1: Folder Structure
  const folderData: unknown[][] = [
    ['PATH', 'FOLDER NAME', 'PURPOSE'],
  ];

  function addFolderRows(node: FolderNode): void {
    folderData.push([node.path, node.name, node.purpose]);
    node.children.forEach(child => addFolderRows(child));
  }

  if (state.folderStructure) {
    addFolderRows(state.folderStructure.root);
  }

  const ws1 = XLSX.utils.aoa_to_sheet(folderData);
  ws1['!cols'] = [{ wch: 50 }, { wch: 30 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(wb, ws1, 'Folder Structure');

  // Sheet 2: Document Checklist
  const checklistData: unknown[][] = [
    [
      'ID',
      'DOCUMENT',
      'DESCRIPTION',
      'OWNER',
      'CATEGORY',
      'REQUIRED',
      'STATUS',
      'DUE DATE',
      'NOTES',
    ],
  ];

  state.checklist.forEach(item => {
    checklistData.push([
      item.id,
      item.document,
      item.description,
      item.owner,
      item.category,
      item.required ? 'Yes' : 'No',
      item.status,
      item.dueDate || '',
      item.notes || '',
    ]);
  });

  const ws2 = XLSX.utils.aoa_to_sheet(checklistData);
  ws2['!cols'] = [
    { wch: 25 },
    { wch: 35 },
    { wch: 50 },
    { wch: 15 },
    { wch: 15 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, ws2, 'Document Checklist');

  // Sheet 3: Email Templates
  const emailData: unknown[][] = [
    ['CATEGORY', 'TO', 'SUBJECT', 'BODY'],
  ];

  state.emailDrafts.forEach(email => {
    emailData.push([
      email.category,
      email.to || '(to be filled)',
      email.subject,
      email.body,
    ]);
  });

  const ws3 = XLSX.utils.aoa_to_sheet(emailData);
  ws3['!cols'] = [{ wch: 20 }, { wch: 25 }, { wch: 50 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, ws3, 'Email Templates');

  // Sheet 4: Summary
  const summaryData: unknown[][] = [
    ['PROJECT SETUP SUMMARY'],
    [''],
    ['Generated Date', ts],
    ['Client Name', clientName],
    ['Total Folders', state.folderStructure?.totalFolders || 0],
    [''],
    ['DOCUMENT CHECKLIST SUMMARY'],
    ['Total Items', state.checklist.length],
    [
      'Required Items',
      state.checklist.filter(c => c.required).length,
    ],
    [
      'Optional Items',
      state.checklist.filter(c => !c.required).length,
    ],
    [
      'Pending Items',
      state.checklist.filter(c => c.status === 'pending').length,
    ],
    [''],
    ['EMAIL TEMPLATES'],
    ['Total Emails', state.emailDrafts.length],
    [
      'Doc Request Emails',
      state.emailDrafts.filter(e => e.category === 'doc-request').length,
    ],
    [
      'Credential Request Emails',
      state.emailDrafts.filter(e => e.category === 'credential-request').length,
    ],
    [''],
    ['PROJECT SETUP INITIALIZED', state.initialized ? 'Yes' : 'No'],
  ];

  const ws4 = XLSX.utils.aoa_to_sheet(summaryData);
  ws4['!cols'] = [{ wch: 30 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, ws4, 'Summary');

  const filename = `${sanitizeFilename(clientName)}_Project_Setup_${ts}.xlsx`;
  XLSX.writeFile(wb, filename);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const ProjectScaffolderService = {
  buildFolderStructure,
  buildDocumentChecklist,
  generateDocRequestEmail,
  generateCredentialRequestEmail,
  generateAllCredentialEmails,
  initializeProjectSetup,
  exportProjectSetupPackage,
};

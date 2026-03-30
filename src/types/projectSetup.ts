// ---------------------------------------------------------------------------
// Project Scaffolding Types — Phase 2
// Strategy Pattern: provider interface for future Graph API integration
// ---------------------------------------------------------------------------

// Provider interface — consumed by service, implemented by LocalProvider (now)
// and GraphApiProvider (future, when Azure AD app is approved)
export interface ProjectScaffolderProvider {
  name: string;
  createFolderStructure(config: FolderConfig): Promise<FolderResult>;
  generateDocRequest(config: DocRequestConfig): Promise<EmailDraft>;
  generateCredentialRequest(config: CredentialRequestConfig): Promise<EmailDraft>;
}

// Folder hierarchy definition
export interface FolderConfig {
  clientName: string;
  projectId: string;
  products: string[];
  integrations: string[];
  hasCustomWork: boolean;
}

export interface FolderNode {
  name: string;
  path: string;
  children: FolderNode[];
  purpose: string;
}

export interface FolderResult {
  root: FolderNode;
  totalFolders: number;
  generatedAt: string;
}

// Document checklist
export type ChecklistItemStatus = 'pending' | 'received' | 'reviewed' | 'na';

export interface ChecklistItem {
  id: string;
  document: string;
  description: string;
  owner: 'client' | 'allvue' | 'third-party';
  status: ChecklistItemStatus;
  category: 'governance' | 'technical' | 'data' | 'integration' | 'legal';
  required: boolean;
  receivedDate?: string;
  notes?: string;
  dueDate?: string;
}

// Email template types
export interface EmailDraft {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  category: 'doc-request' | 'credential-request' | 'reminder';
}

export interface CredentialRequestConfig {
  clientName: string;
  vendorName: string;
  integrationName: string;
  dataFlowDirection: string;
  projectManager: string;
  targetDate: string;
}

export interface DocRequestConfig {
  clientName: string;
  projectManager: string;
  pendingDocs: ChecklistItem[];
  kickoffDate: string;
}

// State stored inside ExecuteState.projectSetup
export interface ProjectSetupState {
  checklist: ChecklistItem[];
  folderStructure: FolderResult | null;
  emailDrafts: EmailDraft[];
  initialized: boolean;
}

export type ResponseFormat = "json" | "markdown";

export interface PolarionConfig {
  baseUrl: string;
  projectId: string;
  defaultDocumentLocation: string;
  authMode: "password" | "access_token";
  username?: string | undefined;
  password?: string | undefined;
  accessToken?: string | undefined;
  timeoutMs: number;
  writeEnabled?: boolean | undefined;
  writeProjectIds?: string[] | undefined;
  writeDocumentLocations?: string[] | undefined;
}

export interface ConnectionStatus {
  server: string;
  project_id: string;
  wsdl_reachable: boolean;
  wsdl_status: number;
  authentication_mode: "password" | "access_token";
  credentials_configured: boolean;
  authenticated: boolean;
  writes_enabled: boolean;
  write_project_allowlist: string[];
  write_document_allowlist: string[];
  message: string;
}

export interface PolarionLink {
  role?: string | undefined;
  work_item_uri?: string | undefined;
  revision?: string | undefined;
  suspect?: boolean | undefined;
}

export interface PolarionEnumOption {
  id?: string | undefined;
  name?: string | undefined;
  hidden?: boolean | undefined;
  default?: boolean | undefined;
  sequence_number?: number | undefined;
}

export interface PolarionCustomField {
  key: string;
  value: unknown;
}

export interface PolarionWorkItem {
  id?: string | undefined;
  title?: string | undefined;
  type?: string | undefined;
  status?: string | undefined;
  description?: string | undefined;
  description_type?: string | undefined;
  outline_number?: string | undefined;
  module_uri?: string | undefined;
  location?: string | undefined;
  uri?: string | undefined;
  created?: string | undefined;
  updated?: string | undefined;
  unresolvable?: boolean | undefined;
  linked_work_items: PolarionLink[];
  custom_fields: PolarionCustomField[];
}

export interface PolarionDocument {
  id?: string | undefined;
  title?: string | undefined;
  type?: string | undefined;
  status?: string | undefined;
  location?: string | undefined;
  module_location?: string | undefined;
  module_name?: string | undefined;
  module_folder?: string | undefined;
  uri?: string | undefined;
  updated?: string | undefined;
}

export interface PaginatedWorkItems {
  project_id: string;
  query?: string | undefined;
  document_location?: string | undefined;
  total: number;
  count: number;
  offset: number;
  has_more: boolean;
  next_offset?: number | undefined;
  items: PolarionWorkItem[];
}

export interface WorkItemMutationResult {
  operation: "create" | "update" | "delete";
  project_id: string;
  work_item_id?: string | undefined;
  work_item_uri?: string | undefined;
  document_location?: string | undefined;
  executed: boolean;
  verified: boolean;
  verification_errors?: string[] | undefined;
  item?: PolarionWorkItem | undefined;
}

export interface WorkItemLinkMutationResult {
  operation: "link" | "unlink";
  project_id: string;
  source_work_item_id: string;
  target_work_item_id: string;
  role: string;
  executed: boolean;
  verified: boolean;
  server_returned?: boolean | undefined;
  source_item?: PolarionWorkItem | undefined;
}

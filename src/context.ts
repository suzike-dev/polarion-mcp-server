import type { PolarionConfig } from "./types.js";

export interface ContextInput {
  projectId?: string | undefined;
  polarionUrl?: string | undefined;
  requireExplicit?: boolean | undefined;
}

export interface ResolvedPolarionContext {
  projectId: string;
  documentLocation?: string | undefined;
  source: "default" | "project_id" | "polarion_url";
}

const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error("Polarion URL contains invalid percent encoding.");
  }
}

export function parsePolarionUrl(
  config: PolarionConfig,
  polarionUrl: string
): ResolvedPolarionContext {
  const candidate = new URL(polarionUrl);
  const base = new URL(config.baseUrl);
  if (candidate.origin !== base.origin || !candidate.pathname.startsWith(base.pathname)) {
    throw new Error(`Polarion URL must belong to ${config.baseUrl}.`);
  }

  const fragment = candidate.hash.replace(/^#\/?/, "").split("?", 1)[0] ?? "";
  const parts = fragment.split("/").filter(Boolean).map(decodeSegment);
  if (parts[0] !== "project" || !parts[1] || !PROJECT_ID_PATTERN.test(parts[1])) {
    throw new Error("Polarion URL does not contain a valid '#/project/{projectId}' context.");
  }

  let documentLocation: string | undefined;
  const wikiIndex = parts.indexOf("wiki");
  if (wikiIndex >= 0 && parts.length > wikiIndex + 2) {
    documentLocation = parts.slice(wikiIndex + 1).join("/");
  }

  return { projectId: parts[1], documentLocation, source: "polarion_url" };
}

export function resolvePolarionContext(
  config: PolarionConfig,
  input: ContextInput
): ResolvedPolarionContext {
  const explicitProject = input.projectId?.trim();
  if (explicitProject && !PROJECT_ID_PATTERN.test(explicitProject)) {
    throw new Error("project_id contains unsupported characters.");
  }

  const urlContext = input.polarionUrl ? parsePolarionUrl(config, input.polarionUrl) : undefined;
  if (explicitProject && urlContext && explicitProject !== urlContext.projectId) {
    throw new Error(
      `project_id '${explicitProject}' does not match Polarion URL project '${urlContext.projectId}'.`
    );
  }
  if (urlContext) return urlContext;
  if (explicitProject) return { projectId: explicitProject, source: "project_id" };
  if (input.requireExplicit) {
    throw new Error("A write operation requires an explicit project_id or polarion_url.");
  }
  if (!config.projectId) {
    throw new Error(
      "No default project is configured. Provide project_id or polarion_url for this operation."
    );
  }
  return { projectId: config.projectId, source: "default" };
}

export function resolveDocumentLocation(
  config: PolarionConfig,
  context: ResolvedPolarionContext,
  explicitLocation?: string
): string {
  const location = explicitLocation?.trim() || context.documentLocation;
  if (location) return location;
  if (context.projectId === config.projectId && config.defaultDocumentLocation) {
    return config.defaultDocumentLocation;
  }
  throw new Error(
    "Document location is required when using a non-default project without a Polarion wiki URL."
  );
}

export function requireWriteConfirmation(actual: string, expected: string): void {
  if (actual !== expected) {
    throw new Error(`Write confirmation mismatch. Required exact value: ${expected}`);
  }
}

export function requireWriteAccess(
  config: PolarionConfig,
  projectId: string,
  documentLocation?: string
): void {
  if (config.writeEnabled === false) {
    throw new Error("Polarion writes are disabled by configuration.");
  }
  const projectAllowlist = config.writeProjectIds ?? [];
  if (projectAllowlist.length > 0 && !projectAllowlist.includes(projectId)) {
    throw new Error(`Project '${projectId}' is not in the Polarion write allowlist.`);
  }
  const documentAllowlist = config.writeDocumentLocations ?? [];
  if (documentAllowlist.length > 0 && documentLocation === undefined) {
    throw new Error(
      "A document write allowlist is configured, but this write target has no provable document location."
    );
  }
  if (documentLocation !== undefined && documentAllowlist.length > 0 && !documentAllowlist.includes(documentLocation)) {
    throw new Error(
      `Document '${documentLocation}' is not in the Polarion write document allowlist.`
    );
  }
}

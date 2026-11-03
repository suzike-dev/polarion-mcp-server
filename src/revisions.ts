/** Polarion repository revisions are immutable numeric SVN revisions. */
export function validateRevision(revision: string): string {
  if (!/^(?:0|[1-9][0-9]{0,15})$/.test(revision)) throw new Error("Expected an explicit numeric repository revision, not HEAD or a baseline name.");
  return revision;
}

/** Accept only the server-returned versioned Subterra URI; never invent a HEAD fallback. */
export function requireRevisionUri(uri: string | undefined, revision: string): string {
  validateRevision(revision);
  if (!uri?.startsWith("subterra:") || !uri.endsWith(`%${revision}`)) throw new Error(`Server did not return an object URI pinned to revision ${revision}; refusing historical content read.`);
  return uri;
}

export function attachmentRevisionPath(path: string, revision?: string): string {
  return revision === undefined ? path : `${path}?revision=${validateRevision(revision)}`;
}

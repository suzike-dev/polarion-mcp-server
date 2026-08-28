import { createHash } from "node:crypto";

export interface SimulinkTraceEntry {
  work_item_id: string;
  url: string;
  role?: string | undefined;
}

export function normalizeTraceEntries(entries: SimulinkTraceEntry[]) {
  return entries
    .map((entry) => ({ work_item_id: entry.work_item_id, url: entry.url, role: entry.role ?? "" }))
    .sort((a, b) => `${a.work_item_id}|${a.url}|${a.role}`.localeCompare(`${b.work_item_id}|${b.url}|${b.role}`));
}

export function traceBatchDigest(projectId: string, operation: "add" | "remove", entries: SimulinkTraceEntry[]): string {
  const normalized = normalizeTraceEntries(entries);
  return createHash("sha256")
    .update(JSON.stringify({ project_id: projectId, operation, entries: normalized }))
    .digest("hex")
    .slice(0, 16);
}

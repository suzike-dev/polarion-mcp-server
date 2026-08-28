import { createHash } from "node:crypto";

export interface SimulinkTraceEntry {
  work_item_id: string;
  url: string;
  role?: string | undefined;
}

export interface NormalizedTraceEntry {
  work_item_id: string;
  url: string;
  role: string;
}

export interface TraceReconciliation {
  additions: NormalizedTraceEntry[];
  removals: NormalizedTraceEntry[];
  unchanged: NormalizedTraceEntry[];
  role_changes: Array<{
    work_item_id: string;
    url: string;
    current_role: string;
    desired_role: string;
  }>;
  conflicts: Array<{
    work_item_id: string;
    url: string;
    current_role: string;
    desired_role: string;
    reason: string;
  }>;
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

function traceKey(entry: SimulinkTraceEntry): string {
  return `${entry.work_item_id}|${entry.url}|${entry.role ?? ""}`;
}

function urlKey(entry: SimulinkTraceEntry): string {
  return `${entry.work_item_id}|${entry.url}`;
}

export function reconcileTraceEntries(
  desiredEntries: SimulinkTraceEntry[],
  currentEntries: SimulinkTraceEntry[],
  managedUrlPrefixes: string[],
  managedRoles: string[]
): TraceReconciliation {
  const desired = normalizeTraceEntries(desiredEntries);
  const duplicate = desired.find((entry, index) => index > 0 && traceKey(entry) === traceKey(desired[index - 1]!));
  if (duplicate) throw new Error(`Duplicate desired trace entry: ${traceKey(duplicate)}`);
  const desiredRolesByUrl = new Map<string, string>();
  for (const entry of desired) {
    const key = urlKey(entry);
    const priorRole = desiredRolesByUrl.get(key);
    if (priorRole && priorRole !== entry.role) throw new Error(`Conflicting desired roles for ${key}: ${priorRole}, ${entry.role}`);
    desiredRolesByUrl.set(key, entry.role);
  }

  const roleSet = new Set(managedRoles);
  const isManaged = (entry: SimulinkTraceEntry) =>
    roleSet.has(entry.role ?? "") && managedUrlPrefixes.some((prefix) => entry.url.startsWith(prefix));
  const current = normalizeTraceEntries(currentEntries);
  const managedCurrent = current.filter(isManaged);
  const currentByExact = new Map(managedCurrent.map((entry) => [traceKey(entry), entry]));
  const currentByUrl = new Map(current.map((entry) => [urlKey(entry), entry]));
  const desiredByExact = new Map(desired.map((entry) => [traceKey(entry), entry]));

  const result: TraceReconciliation = {
    additions: [],
    removals: [],
    unchanged: [],
    role_changes: [],
    conflicts: []
  };
  for (const entry of desired) {
    const exact = currentByExact.get(traceKey(entry));
    if (exact) {
      result.unchanged.push(entry);
      continue;
    }
    const sameUrl = currentByUrl.get(urlKey(entry));
    if (sameUrl && sameUrl.role !== entry.role) {
      if (!isManaged(sameUrl)) {
        result.conflicts.push({
          work_item_id: entry.work_item_id,
          url: entry.url,
          current_role: sameUrl.role,
          desired_role: entry.role,
          reason: "同一 URL 已使用不在本次托管范围内的角色，未自动覆盖。"
        });
        continue;
      }
      result.role_changes.push({
        work_item_id: entry.work_item_id,
        url: entry.url,
        current_role: sameUrl.role,
        desired_role: entry.role
      });
    }
    result.additions.push(entry);
  }
  for (const entry of managedCurrent) {
    if (!desiredByExact.has(traceKey(entry))) result.removals.push(entry);
  }
  return result;
}

export function traceSyncDigest(
  projectId: string,
  scopeWorkItemIds: string[],
  desiredEntries: SimulinkTraceEntry[],
  currentEntries: SimulinkTraceEntry[],
  managedUrlPrefixes: string[],
  managedRoles: string[]
): string {
  const payload = {
    project_id: projectId,
    scope_work_item_ids: [...new Set(scopeWorkItemIds)].sort(),
    desired_entries: normalizeTraceEntries(desiredEntries),
    current_entries: normalizeTraceEntries(currentEntries),
    managed_url_prefixes: [...new Set(managedUrlPrefixes)].sort(),
    managed_roles: [...new Set(managedRoles)].sort()
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

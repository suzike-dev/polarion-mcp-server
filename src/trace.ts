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

const SAFE_MATLAB_NAVIGATION_FUNCTIONS = new Set(["rmiobjnavigate", "rmitmnavigate"]);

function isLocalNavigationHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const mappedHex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const high = Number.parseInt(mappedHex[1]!, 16);
    const low = Number.parseInt(mappedHex[2]!, 16);
    return isLocalNavigationHost(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }
  const mappedDecimal = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mappedDecimal) return isLocalNavigationHost(mappedDecimal[1]!);
  const octets = normalized.split(".").map(Number);
  const privateIpv4 = octets.length === 4 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) && (
    octets[0] === 0 || octets[0] === 10 || octets[0] === 127 ||
    (octets[0] === 169 && octets[1] === 254) ||
    (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
  return normalized === "localhost" || normalized.endsWith(".localhost") ||
    normalized === "::" || normalized === "::1" || privateIpv4 ||
    /^(?:fc|fd|fe[89ab])[0-9a-f]*:/.test(normalized);
}

export function isSafeTraceUrl(value: string): boolean {
  let candidate: URL;
  try {
    candidate = new URL(value);
  } catch {
    return false;
  }
  if (!(["http:", "https:"] as string[]).includes(candidate.protocol)) return false;
  if (candidate.username || candidate.password) return false;
  if (/(?:^|\/)(?:\.{1,2}|(?:%2e){1,2})(?:\/|$)/i.test(value)) return false;
  const matlabFeval = candidate.pathname.match(/^\/matlab\/feval\/([^/]+)$/);
  if (matlabFeval) {
    try {
      return SAFE_MATLAB_NAVIGATION_FUNCTIONS.has(decodeURIComponent(matlabFeval[1]!));
    } catch {
      return false;
    }
  }
  if (isLocalNavigationHost(candidate.hostname)) return false;
  return true;
}

export function urlMatchesManagedTracePrefix(value: string, prefix: string): boolean {
  try {
    const candidate = new URL(value);
    const boundary = new URL(prefix);
    return candidate.origin === boundary.origin && candidate.pathname.startsWith(boundary.pathname);
  } catch {
    return false;
  }
}

export function isSafeManagedTracePrefix(value: string): boolean {
  let candidate: URL;
  try {
    candidate = new URL(value);
  } catch {
    return false;
  }
  if (!(["http:", "https:"] as string[]).includes(candidate.protocol)) return false;
  if (candidate.username || candidate.password || candidate.search || candidate.hash) return false;
  if (/(?:^|\/)(?:\.{1,2}|(?:%2e){1,2})(?:\/|$)/i.test(value)) return false;
  if (candidate.pathname === "/" || !candidate.pathname.endsWith("/")) return false;
  if (isLocalNavigationHost(candidate.hostname)) {
    return candidate.pathname === "/matlab/";
  }
  return true;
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
    roleSet.has(entry.role ?? "") && managedUrlPrefixes.some((prefix) => urlMatchesManagedTracePrefix(entry.url, prefix));
  const current = normalizeTraceEntries(currentEntries);
  const managedCurrent = current.filter(isManaged);
  const currentByExact = new Map(managedCurrent.map((entry) => [traceKey(entry), entry]));
  const currentByUrl = new Map<string, NormalizedTraceEntry[]>();
  for (const entry of current) {
    const key = urlKey(entry);
    currentByUrl.set(key, [...(currentByUrl.get(key) ?? []), entry]);
  }
  const desiredByExact = new Map(desired.map((entry) => [traceKey(entry), entry]));

  const result: TraceReconciliation = {
    additions: [],
    removals: [],
    unchanged: [],
    role_changes: [],
    conflicts: []
  };
  for (const entry of desired) {
    const sameUrl = currentByUrl.get(urlKey(entry)) ?? [];
    const exact = currentByExact.get(traceKey(entry));
    if (exact) {
      if (sameUrl.length > 1) {
        result.conflicts.push({
          work_item_id: entry.work_item_id,
          url: entry.url,
          current_role: sameUrl.map((candidate) => candidate.role).join(","),
          desired_role: entry.role,
          reason: "同一 URL 存在重复或多个角色；Polarion 删除接口只能按 URL 删除，无法安全地仅删除多余记录。"
        });
      } else {
        result.unchanged.push(entry);
      }
      continue;
    }
    if (sameUrl.length > 0) {
      if (sameUrl.length > 1 || sameUrl.some((candidate) => !isManaged(candidate))) {
        result.conflicts.push({
          work_item_id: entry.work_item_id,
          url: entry.url,
          current_role: sameUrl.map((candidate) => candidate.role).join(","),
          desired_role: entry.role,
          reason: "同一 URL 已存在无法按角色安全替换的链接，未自动覆盖。"
        });
        continue;
      }
      const prior = sameUrl[0]!;
      result.role_changes.push({
        work_item_id: entry.work_item_id,
        url: entry.url,
        current_role: prior.role,
        desired_role: entry.role
      });
    }
    result.additions.push(entry);
  }
  for (const entry of managedCurrent) {
    if (desiredByExact.has(traceKey(entry))) continue;
    const sameUrl = currentByUrl.get(urlKey(entry)) ?? [];
    if (sameUrl.length > 1) {
      if (!result.conflicts.some((conflict) => conflict.work_item_id === entry.work_item_id && conflict.url === entry.url)) {
        result.conflicts.push({
          work_item_id: entry.work_item_id,
          url: entry.url,
          current_role: sameUrl.map((candidate) => candidate.role).join(","),
          desired_role: "",
          reason: "同一 URL 存在多个角色；Polarion 删除接口只能按 URL 删除，未自动删除。"
        });
      }
      continue;
    }
    result.removals.push(entry);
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

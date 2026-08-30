import type { PolarionDocument } from "./types.js";

export const DEFAULT_SRS_KEYWORDS = [
  "SRS", "SWR", "Software Requirement", "Software Requirements", "软件需求", "需求分析", "需求规格"
] as const;

export const DEFAULT_STAGE_ORDER = ["SOP", "PVS", "PVP", "PTP", "PPE", "OTS", "PV", "DV", "EP"] as const;

export interface VehicleRule {
  vehicle: string;
  patterns: string[];
}

export interface SrsCandidate {
  project_id: string;
  project_name?: string | undefined;
  document_location: string;
  title?: string | undefined;
  type?: string | undefined;
  status?: string | undefined;
  updated?: string | undefined;
  module_uri?: string | undefined;
  work_item_count: number;
  matched_keywords: string[];
  stage?: string | undefined;
  stage_rank: number;
  vehicle: string;
  version: number[];
  source_revision: "head";
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function normalized(value: string): string {
  return value.normalize("NFKC").toLowerCase();
}

function tokenPresent(text: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i").test(text);
}

export function detectStage(text: string, stageOrder: readonly string[]): { stage?: string | undefined; rank: number } {
  for (let index = 0; index < stageOrder.length; index += 1) {
    const stage = stageOrder[index]!;
    if (tokenPresent(text, stage)) return { stage, rank: index };
  }
  return { rank: stageOrder.length };
}

export function extractVersion(text: string): number[] {
  const match = text.match(/(?:^|[^A-Za-z0-9])(?:v(?:ersion)?|rev(?:ision)?|r)\s*[-_.:]?\s*(\d+(?:[._-]\d+){0,3})(?:[^A-Za-z0-9]|$)/i);
  return match?.[1]?.split(/[._-]/).map(Number) ?? [];
}

function detectVehicle(text: string, projectId: string, rules: VehicleRule[]): string {
  for (const rule of rules) {
    if (rule.patterns.some((pattern) => normalized(text).includes(normalized(pattern)))) return rule.vehicle;
  }
  return projectId;
}

export function createSrsCandidate(input: {
  projectId: string;
  projectName?: string | undefined;
  document: PolarionDocument;
  workItemCount: number;
  keywords: readonly string[];
  stageOrder: readonly string[];
  vehicleRules: VehicleRule[];
}): SrsCandidate | undefined {
  const location = input.document.module_location ?? input.document.location;
  if (!location) return undefined;
  const searchText = `${input.projectId} ${input.projectName ?? ""} ${input.document.title ?? ""} ${location}`;
  const normalizedText = normalized(searchText);
  const matchedKeywords = input.keywords.filter((keyword) => normalizedText.includes(normalized(keyword)));
  if (matchedKeywords.length === 0) return undefined;
  const stage = detectStage(searchText, input.stageOrder);
  return {
    project_id: input.projectId,
    ...(input.projectName ? { project_name: input.projectName } : {}),
    document_location: location,
    ...(input.document.title ? { title: input.document.title } : {}),
    ...(input.document.type ? { type: input.document.type } : {}),
    ...(input.document.status ? { status: input.document.status } : {}),
    ...(input.document.updated ? { updated: input.document.updated } : {}),
    ...(input.document.uri ? { module_uri: input.document.uri } : {}),
    work_item_count: input.workItemCount,
    matched_keywords: matchedKeywords,
    ...(stage.stage ? { stage: stage.stage } : {}),
    stage_rank: stage.rank,
    vehicle: detectVehicle(searchText, input.projectId, input.vehicleRules),
    version: extractVersion(searchText),
    source_revision: "head"
  };
}

function compareVersion(left: number[], right: number[]): number {
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function statusRank(status: string | undefined, preferredStatuses: readonly string[]): number {
  if (!status) return preferredStatuses.length;
  const index = preferredStatuses.map(normalized).indexOf(normalized(status));
  return index < 0 ? preferredStatuses.length : index;
}

export function compareSrsCandidates(left: SrsCandidate, right: SrsCandidate, preferredStatuses: readonly string[]): number {
  if (left.stage_rank !== right.stage_rank) return left.stage_rank - right.stage_rank;
  const statusDifference = statusRank(left.status, preferredStatuses) - statusRank(right.status, preferredStatuses);
  if (statusDifference !== 0) return statusDifference;
  const versionDifference = compareVersion(left.version, right.version);
  if (versionDifference !== 0) return versionDifference;
  const updatedDifference = (Date.parse(right.updated ?? "") || 0) - (Date.parse(left.updated ?? "") || 0);
  if (updatedDifference !== 0) return updatedDifference;
  if (left.work_item_count !== right.work_item_count) return right.work_item_count - left.work_item_count;
  return compareText(`${left.project_id}\u0000${left.document_location}`, `${right.project_id}\u0000${right.document_location}`);
}

function rejectionReason(selected: SrsCandidate, rejected: SrsCandidate, preferredStatuses: readonly string[]): string {
  if (selected.stage_rank !== rejected.stage_rank) return `阶段优先级较低：${rejected.stage ?? "未识别"} < ${selected.stage ?? "未识别"}`;
  if (statusRank(selected.status, preferredStatuses) !== statusRank(rejected.status, preferredStatuses)) return `状态优先级较低：${rejected.status ?? "未知"}`;
  if (compareVersion(selected.version, rejected.version) !== 0) return `版本较低：${rejected.version.join(".") || "未识别"}`;
  if ((selected.updated ?? "") !== (rejected.updated ?? "")) return `更新时间较早：${rejected.updated ?? "未知"}`;
  if (selected.work_item_count !== rejected.work_item_count) return `条目数量较少：${rejected.work_item_count}`;
  return "稳定排序后未入选";
}

export function selectLatestSrs(input: {
  candidates: SrsCandidate[];
  preferredStatuses: string[];
}): {
  selected: Array<{ vehicle: string; candidate: SrsCandidate; reason: string }>;
  rejected: Array<{ vehicle: string; candidate: SrsCandidate; reason: string }>;
} {
  const groups = new Map<string, SrsCandidate[]>();
  for (const candidate of input.candidates) {
    const group = groups.get(candidate.vehicle) ?? [];
    group.push(candidate);
    groups.set(candidate.vehicle, group);
  }
  const selected: Array<{ vehicle: string; candidate: SrsCandidate; reason: string }> = [];
  const rejected: Array<{ vehicle: string; candidate: SrsCandidate; reason: string }> = [];
  for (const vehicle of [...groups.keys()].sort(compareText)) {
    const candidates = groups.get(vehicle)!.sort((left, right) => compareSrsCandidates(left, right, input.preferredStatuses));
    const winner = candidates[0]!;
    selected.push({
      vehicle,
      candidate: winner,
      reason: `阶段 ${winner.stage ?? "未识别"}；状态 ${winner.status ?? "未知"}；版本 ${winner.version.join(".") || "未识别"}；更新时间 ${winner.updated ?? "未知"}；条目 ${winner.work_item_count}`
    });
    for (const candidate of candidates.slice(1)) rejected.push({ vehicle, candidate, reason: rejectionReason(winner, candidate, input.preferredStatuses) });
  }
  return { selected, rejected };
}

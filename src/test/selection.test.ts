import assert from "node:assert/strict";
import test from "node:test";
import { createSrsCandidate, DEFAULT_STAGE_ORDER, detectStage, extractVersion, selectLatestSrs } from "../selection.js";
import type { PolarionDocument } from "../types.js";

function document(title: string, location: string, updated: string, status = "released"): PolarionDocument {
  return { title, module_location: location, updated, status, uri: `subterra:${location}` };
}

test("SRS candidate detection identifies keywords, stages, vehicles and versions", () => {
  const candidate = createSrsCandidate({
    projectId: "P1",
    projectName: "Vehicle B14",
    document: document("B14 PVS Software Requirement Specification V2.3", "Design/SWR PVS", "2026-08-30T01:00:00Z"),
    workItemCount: 435,
    keywords: ["SWR", "Software Requirement", "软件需求"],
    stageOrder: DEFAULT_STAGE_ORDER,
    vehicleRules: [{ vehicle: "B14", patterns: ["B14"] }]
  });
  assert.equal(candidate?.stage, "PVS");
  assert.equal(candidate?.vehicle, "B14");
  assert.deepEqual(candidate?.version, [2, 3]);
  assert.equal(candidate?.work_item_count, 435);
  assert.deepEqual(candidate?.matched_keywords, ["SWR", "Software Requirement"]);
});

test("stage detection uses token boundaries and version parsing is explicit", () => {
  assert.equal(detectStage("SOP Software Requirements", DEFAULT_STAGE_ORDER).stage, "SOP");
  assert.equal(detectStage("SOPHISTICATED requirements", DEFAULT_STAGE_ORDER).stage, undefined);
  assert.deepEqual(extractVersion("Requirements revision 12.4"), [12, 4]);
});

test("latest SRS selection groups by vehicle and explains deterministic rejection", () => {
  const base = {
    project_id: "P1", project_name: "Project", type: "requirements", module_uri: "uri",
    matched_keywords: ["SWR"], vehicle: "B14", source_revision: "head" as const
  };
  const result = selectLatestSrs({
    preferredStatuses: ["released", "approved", "final"],
    candidates: [
      { ...base, document_location: "EP/SWR", title: "EP SWR V9", status: "released", updated: "2026-08-30T00:00:00Z", work_item_count: 500, stage: "EP", stage_rank: 8, version: [9] },
      { ...base, document_location: "PVS/SWR-v1", title: "PVS SWR V1", status: "draft", updated: "2026-08-28T00:00:00Z", work_item_count: 300, stage: "PVS", stage_rank: 1, version: [1] },
      { ...base, document_location: "PVS/SWR-v2", title: "PVS SWR V2", status: "released", updated: "2026-08-27T00:00:00Z", work_item_count: 250, stage: "PVS", stage_rank: 1, version: [2] }
    ]
  });
  assert.equal(result.selected[0]?.candidate.document_location, "PVS/SWR-v2");
  assert.match(result.rejected.find((entry) => entry.candidate.document_location === "EP/SWR")?.reason ?? "", /阶段优先级较低/);
  assert.match(result.rejected.find((entry) => entry.candidate.document_location === "PVS/SWR-v1")?.reason ?? "", /状态优先级较低/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withWriteOperation, journalMutation, inspectWriteOperation } from "../write-journal.js";

test("shared export roots cannot replay or inspect an operation against a different instance", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-journal-instance-"));
  let writes = 0;
  const input = { project_id: "P", work_item_id: "R-1", write_operation_id: "same-id" };
  const write = () => journalMutation(root, "updateWorkItem", "<item/>", async () => { writes++; return "<ok/>"; });
  try {
    await withWriteOperation(root, "update", input, write, "https://one.example/polarion");
    await assert.rejects(withWriteOperation(root, "update", input, write, "https://two.example/polarion"), /拒绝覆盖/);
    await assert.rejects(inspectWriteOperation(root, "same-id", "https://two.example/polarion"), /another or an unidentified/);
    assert.equal(writes, 1);
    assert.equal((await inspectWriteOperation(root, "same-id", "https://one.example/polarion")).steps.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("write journal persists before mutation, deduplicates responses and refuses uncertain retries or changed requests", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-journal-")); let mutations = 0;
  const input = { project_id: "P", work_item_id: "R-1", write_operation_id: "op", value: 1 };
  const write = () => journalMutation(root, "updateWorkItem", "<item>value</item>", async () => { mutations++; return "<ok/>"; });
  try {
    assert.equal(await withWriteOperation(root, "update", input, write), "<ok/>");
    assert.equal(await withWriteOperation(root, "update", input, write), "<ok/>"); assert.equal(mutations, 1);
    assert.equal((await inspectWriteOperation(root, "op")).steps[0]!.state, "response_received");
    await assert.rejects(withWriteOperation(root, "update", { ...input, value: 2 }, write), /拒绝覆盖/);
    const fail = () => journalMutation(root, "addComment", "<comment/>", async () => { mutations++; throw new Error("response lost"); });
    await assert.rejects(withWriteOperation(root, "comment", { ...input, write_operation_id: "uncertain" }, fail), /Recovery record/);
    assert.equal((await inspectWriteOperation(root, "uncertain")).steps[0]!.state, "requires_readback");
    await assert.rejects(withWriteOperation(root, "comment", { ...input, write_operation_id: "uncertain" }, fail), /uncertain/);
    assert.equal(mutations, 2);
    const stripped = await withWriteOperation(root, "update", { ...input, write_operation_id: "headers" }, () => journalMutation(root, "updateWorkItem", "<item/>", async () => '<soap:Envelope><soap:Header><sessionID>fixture-session-secret</sessionID></soap:Header><soap:Body><result>ok</result></soap:Body></soap:Envelope>'));
    assert.ok(!stripped.includes("fixture-session-secret"));
    assert.ok(!(await readFile(join(root, "write-journal/headers/00001/response.json"), "utf8")).includes("fixture-session-secret"));
  } finally { await rm(root, { recursive: true, force: true }); }
});

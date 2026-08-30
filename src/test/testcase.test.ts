import assert from "node:assert/strict";
import test from "node:test";
import { createTestCaseBatchPlan, renderTestStepsHtml } from "../testcase.js";

test("test-case plan is deterministic and binds requirements, fields and steps", () => {
  const base = {
    project_id: "PROJECT", testcase_type: "testcase", test_steps_field: "steps", link_role: "verifies",
    cases: [{ client_key: "B", title: "TC B", requirement_ids: ["REQ-2", "REQ-1"], steps: [{ step: 1, action: "执行 <操作>", expected_result: "结果 & 正确" }], custom_fields: [] }]
  };
  const first = createTestCaseBatchPlan(base);
  const second = createTestCaseBatchPlan({ ...base, cases: [{ ...base.cases[0]!, requirement_ids: ["REQ-1", "REQ-2"] }] });
  assert.equal(first.digest, second.digest);
  assert.deepEqual(first.cases[0]?.requirement_ids, ["REQ-1", "REQ-2"]);
  const html = renderTestStepsHtml(first.cases[0]!.steps);
  assert.match(html, /执行 &lt;操作&gt;/);
  assert.match(html, /结果 &amp; 正确/);
});

test("test-case plan rejects duplicate keys and missing step field", () => {
  const draft = { client_key: "A", title: "TC", requirement_ids: ["REQ-1"], steps: [], custom_fields: [] };
  assert.throws(() => createTestCaseBatchPlan({ project_id: "P", testcase_type: "testcase", link_role: "verifies", cases: [draft, draft] }), /unique/);
  assert.throws(() => createTestCaseBatchPlan({ project_id: "P", testcase_type: "testcase", link_role: "verifies", cases: [{ ...draft, steps: [{ step: 1, action: "A", expected_result: "B" }] }] }), /test_steps_field/);
});

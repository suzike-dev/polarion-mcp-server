import assert from "node:assert/strict";
import test from "node:test";
import { CHARACTER_LIMIT, operationErrorText, textResult } from "../format.js";

test("oversized JSON responses remain valid JSON", () => {
  const result = textResult({ body: "x".repeat(CHARACTER_LIMIT) }, "", "json");
  const parsed = JSON.parse(result) as { truncated?: boolean; character_limit?: number };
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.character_limit, CHARACTER_LIMIT);
});

test("operation errors identify the failed operation", () => {
  assert.equal(operationErrorText("work-item update", new Error("denied")), "Polarion work-item update failed: denied");
});

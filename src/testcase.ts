import { sha256Text, stableJson } from "./export.js";
import type { PolarionCustomFieldInput } from "./types.js";

export interface TestStep {
  step: number;
  action: string;
  test_data?: string | undefined;
  expected_result: string;
}

export interface TestCaseDraft {
  client_key: string;
  title: string;
  description?: string | undefined;
  requirement_ids: string[];
  steps: TestStep[];
  custom_fields: PolarionCustomFieldInput[];
}

export interface TestCaseBatchPlan {
  project_id: string;
  testcase_type: string;
  document_location?: string | undefined;
  test_steps_field?: string | undefined;
  link_role: string;
  cases: TestCaseDraft[];
  digest: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
}

export function renderTestStepsHtml(steps: TestStep[]): string {
  const rows = [...steps].sort((a, b) => a.step - b.step).map((item) =>
    `<tr><td>${item.step}</td><td>${escapeHtml(item.action)}</td><td>${escapeHtml(item.test_data ?? "")}</td><td>${escapeHtml(item.expected_result)}</td></tr>`
  ).join("");
  return `<table><thead><tr><th>步骤</th><th>操作</th><th>测试数据</th><th>预期结果</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function createTestCaseBatchPlan(input: Omit<TestCaseBatchPlan, "cases" | "digest"> & { cases: TestCaseDraft[] }): TestCaseBatchPlan {
  const cases = input.cases.map((item) => ({
    ...item,
    requirement_ids: [...new Set(item.requirement_ids)].sort((a, b) => a.localeCompare(b, "en")),
    steps: [...item.steps].sort((a, b) => a.step - b.step),
    custom_fields: [...item.custom_fields].sort((a, b) => a.key.localeCompare(b.key, "en"))
  })).sort((a, b) => a.client_key.localeCompare(b.client_key, "en"));
  if (new Set(cases.map((item) => item.client_key)).size !== cases.length) throw new Error("Test-case client_key values must be unique.");
  for (const item of cases) {
    if (new Set(item.steps.map((step) => step.step)).size !== item.steps.length) throw new Error(`Test case '${item.client_key}' has duplicate step numbers.`);
    if (item.steps.length > 0 && !input.test_steps_field) throw new Error(`Test case '${item.client_key}' has steps but test_steps_field is missing.`);
    if (new Set(item.custom_fields.map((field) => field.key)).size !== item.custom_fields.length) throw new Error(`Test case '${item.client_key}' has duplicate custom field keys.`);
  }
  const body = { ...input, cases };
  return { ...body, digest: sha256Text(stableJson(body)) };
}

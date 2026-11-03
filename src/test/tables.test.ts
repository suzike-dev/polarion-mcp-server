import assert from "node:assert/strict";
import test from "node:test";
import { readHtmlTables, planTableEdits, manageWorkItemTable } from "../tables.js";
import { ioValidationSchema } from "../io-validation.js";

const html = '<p>Outside 图</p><table class="io"><tr><th rowspan="2">Signal</th><td style="color:red">旧值</td></tr><tr><td>A &amp; B</td></tr></table><p>After</p>';

test("table patches use logical merged-cell coordinates and preserve every byte outside selected content", () => {
  const tables = readHtmlTables(html);
  assert.deepEqual(tables[0]!.cells.map(cell => [cell.row, cell.column]), [[0, 0], [0, 1], [1, 1]]);
  const plan = planTableEdits("P", "R-1", html, "t1", [{ table: 0, row: 0, column: 1, text: "<新>&\n单位" }]);
  assert.equal(plan.description, html.replace("旧值", "&lt;新&gt;&amp;<br/>单位"));
  assert.equal(plan.tables[0]!.cells[2]!.text, "A & B");
  assert.throws(() => planTableEdits("P", "R-1", html, "t1", [{ table: 0, row: 1, column: 0, text: "x" }]), /top-left/);
});

test("table patches reject ambiguous or malformed structures", () => {
  assert.throws(() => readHtmlTables("<table><tr><td><table></table></td></tr></table>"), /Nested/);
  assert.throws(() => readHtmlTables("<table><tr><td>A<td>B</tr></table>"), /implicit/);
  assert.throws(() => readHtmlTables('<table><tr><td rowspan="0">A</td></tr></table>'), /span/);
  const edit = { table: 0, row: 0, column: 1, text: "x" };
  assert.throws(() => planTableEdits("P", "R-1", html, "t1", [edit, edit]), /Duplicate/);
});

test("table preview never writes; changed content invalidates execution even if timestamp is reused", async () => {
  let body = html, writes = 0;
  const client = {
    getWorkItem: async () => ({ id: "R-1", description: body, updated: "t1" }),
    updateWorkItem: async (input: { description: string; expectedUpdated: string }) => { writes++; assert.equal(input.expectedUpdated, "t1"); body = input.description; return { verified: true }; }
  };
  const input = { projectId: "P", workItemId: "R-1", edits: [{ table: 0, row: 0, column: 1, text: "new" }] };
  const preview = await manageWorkItemTable(client, { ...input, execute: false });
  assert.equal(writes, 0);
  body = html.replace("旧值", "another edit");
  await assert.rejects(manageWorkItemTable(client, { ...input, execute: true, expectedDigest: preview.plan.digest, confirmation: preview.plan.confirmation }), /digest/);
  assert.equal(writes, 0);
  body = html;
  const result = await manageWorkItemTable(client, { ...input, execute: true, expectedDigest: preview.plan.digest, confirmation: preview.plan.confirmation });
  assert.equal(writes, 1); assert.equal(result.verified, true);
  assert.equal(body, html.replace("旧值", "new"));
});

const rectangular = '<p>Outside</p><table class="io"><thead><tr class="head"><th>A</th><th>B</th></tr></thead><tbody><tr id="kept"><td style="color:red">x</td><td><b>y</b></td></tr></tbody></table><p>After</p>';

test("structural inserts preserve existing markup and row groups, escape text, and use sequential coordinates", () => {
  const plan = planTableEdits("P", "R", rectangular, "t1", [], [
    { operation: "insert_row", table: 0, index: 1, values: ["new", "<unit>"] },
    { operation: "insert_column", table: 0, index: 1, values: ["Unit", "°C", "K"] }
  ]);
  assert.match(plan.description, /<\/thead><tbody><tr><td>new<\/td><td>°C<\/td><td>&lt;unit&gt;<\/td><\/tr>/);
  assert.match(plan.description, /<tr class="head"><th>A<\/th><th>Unit<\/th><th>B<\/th>/);
  assert.match(plan.description, /<tr id="kept"><td style="color:red">x<\/td><td>K<\/td><td><b>y<\/b><\/td>/);
  assert.equal(plan.result_tables[0]?.rows, 3); assert.equal(plan.result_tables[0]?.columns, 3);
  assert.ok(plan.description.startsWith("<p>Outside</p>")); assert.ok(plan.description.endsWith("<p>After</p>"));
  const reversed = planTableEdits("P", "R", rectangular, "t1", [], [{ operation: "insert_column", table: 0, index: 1, values: ["Unit", "K"] }]);
  assert.notEqual(plan.digest, reversed.digest);
});

test("row and column deletion expose removed rich content and preserve surrounding attributes", () => {
  const removeColumn = planTableEdits("P", "R", rectangular, "t1", [], [{ operation: "delete_column", table: 0, index: 1 }]);
  assert.equal(removeColumn.description, rectangular.replace("<th>B</th>", "").replace("<td><b>y</b></td>", ""));
  assert.match(removeColumn.structural_changes[0]!.patches[1]!.before_html, /<b>y<\/b>/);
  const removeRow = planTableEdits("P", "R", rectangular, "t1", [], [{ operation: "delete_row", table: 0, index: 1 }]);
  assert.match(removeRow.description, /<tbody><\/tbody>/);
  assert.match(removeRow.structural_changes[0]!.patches[0]!.before_html, /id="kept"/);
  assert.equal(removeRow.result_tables[0]?.rows, 1);
});

test("structural edits reject ambiguous grids, column layouts, incorrect widths and mixed coordinate requests", () => {
  assert.throws(() => planTableEdits("P", "R", html, "t", [], [{ operation: "delete_row", table: 0, index: 1 }]), /without merged/);
  assert.throws(() => planTableEdits("P", "R", '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td></tr></table>', "t", [], [{ operation: "delete_column", table: 0, index: 0 }]), /rectangular/);
  assert.throws(() => planTableEdits("P", "R", rectangular.replace('<thead>', '<colgroup><col/><col/></colgroup><thead>'), "t", [], [{ operation: "delete_column", table: 0, index: 1 }]), /colgroup/);
  assert.throws(() => planTableEdits("P", "R", rectangular, "t", [], [{ operation: "insert_row", table: 0, index: 2, values: ["one"] }]), /exactly one/);
  assert.throws(() => planTableEdits("P", "R", rectangular, "t", [{ table: 0, row: 0, column: 0, text: "z" }], [{ operation: "delete_row", table: 0, index: 1 }]), /separate requests/);
  assert.throws(() => readHtmlTables('<table><tr><td>A</td></tr><td>B</td></table>'), /row\/cell/);
});

test("empty tables can receive rows and appended rows stay within the last row group", () => {
  const empty = '<table class="empty"><tbody></tbody></table>';
  const inserted = planTableEdits("P", "R", empty, "t", [], [{ operation: "insert_row", table: 0, index: 0, values: ["A", "B"] }]);
  assert.equal(inserted.description, '<table class="empty"><tbody><tr><td>A</td><td>B</td></tr></tbody></table>');
  assert.equal(planTableEdits("P", "R", inserted.description, "t", [], [{ operation: "delete_row", table: 0, index: 0 }]).description, empty);
  const appended = planTableEdits("P", "R", rectangular, "t", [], [{ operation: "insert_row", table: 0, index: 2, values: ["c", "d"] }]);
  assert.match(appended.description, /<tr><td>c<\/td><td>d<\/td><\/tr><\/tbody>/);
});

test("validation and recovery preflight failures block writes and successful repairs use the new checked content", async () => {
  let body = '<table><tr><th>Signal</th><th>Min</th><th>Max</th></tr><tr><td>Temp</td><td>10</td><td>0</td></tr></table>', writes = 0;
  const client = { getWorkItem: async () => ({ id: "R", description: body, updated: "t" }),
    updateWorkItem: async (input: { description: string }) => { writes++; body = input.description; return { verified: true }; } };
  const validation = ioValidationSchema.parse({ table: 0, columns: { signal: 0, minimum: 1, maximum: 2 } });
  const invalidInput = { projectId: "P", workItemId: "R", validation, edits: [{ table: 0, row: 1, column: 0, text: "TempNew" }] };
  const invalid = await manageWorkItemTable(client, { ...invalidInput, execute: false });
  assert.equal(invalid.plan.validation_after?.status, "failed");
  await assert.rejects(manageWorkItemTable(client, { ...invalidInput, execute: true, expectedDigest: invalid.plan.digest, confirmation: invalid.plan.confirmation }), /validation did not pass/);
  assert.equal(writes, 0);
  const repairInput = { ...invalidInput, edits: [{ table: 0, row: 1, column: 2, text: "20" }] };
  const repair = await manageWorkItemTable(client, { ...repairInput, execute: false });
  assert.equal(repair.plan.validation_before?.status, "failed"); assert.equal(repair.plan.validation_after?.status, "passed");
  const execute = { ...repairInput, execute: true, expectedDigest: repair.plan.digest, confirmation: repair.plan.confirmation };
  await assert.rejects(manageWorkItemTable(client, { ...execute, beforeWrite: async () => { throw new Error("disk unavailable"); } }), /disk unavailable/);
  await assert.rejects(manageWorkItemTable(client, { ...execute, tableIndex: 99 }), /table_index/);
  await assert.rejects(manageWorkItemTable(client, { ...execute, validation: { ...validation, header_rows: 0 } }), /digest/);
  assert.equal(writes, 0);
  assert.equal((await manageWorkItemTable(client, execute)).verified, true); assert.equal(writes, 1);
});

test("patch output must remain readable within the source-size limit", () => {
  const big = `<p>${"x".repeat(499900)}</p><table><tr><td>small</td></tr></table>`;
  assert.throws(() => planTableEdits("P", "R", big, "t", [{ table: 0, row: 0, column: 0, text: "z".repeat(1000) }]), /500000/);
});

test("column insertion validates the resulting mapping without reinterpreting old columns", () => {
  const source = '<table><tr><th>Signal</th></tr><tr><td>Enable</td></tr></table>';
  const validation = ioValidationSchema.parse({ table: 0, columns: { signal: 0, data_type: 1 } });
  const plan = planTableEdits("P", "R", source, "t", [], [{ operation: "insert_column", table: 0, index: 1, values: ["Type", "boolean"] }], validation);
  assert.equal(plan.validation_after?.status, "passed");
  assert.equal(plan.validation_before, null);
  assert.equal(plan.validation_before_note, "not_checked_column_mapping_targets_result");
});

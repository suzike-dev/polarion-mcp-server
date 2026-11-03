import assert from "node:assert/strict";
import test from "node:test";
import { planAdvancedTableEdits } from "../advanced-tables.js";
import type { AdvancedTableInput } from "../advanced-tables.js";
import { readHtmlTables } from "../tables.js";

const rowSpan = '<p data-x="keep">Before</p><table class="source"><tbody data-group="yes"><tr class="first"><td id="anchor" rowspan="2"><b>A</b></td><td>B</td></tr><tr class="second"><td>C</td></tr></tbody></table><p>After</p>';
const columnSpan = '<table data-k="1"><tr><td id="a" colspan="2"><em>A</em></td><td>B</td></tr><tr><td>C</td><td>D</td><td>E</td></tr></table>';
function plan(description: string, operations: AdvancedTableInput["operations"]) { return planAdvancedTableEdits({ project_id: "P", work_item_id: "R-1", description, updated: "v1", operations }); }

test("merged row insertion expands spanning cells and preserves non-target HTML/attributes", () => {
  const result = plan(rowSpan, [{ operation: "insert_row", table: 0, index: 1, values: ["", "X"] }]);
  const table = readHtmlTables(result.description)[0]!;
  assert.equal(table.rows, 3); assert.equal(table.columns, 2); assert.equal(table.cells[0]!.rowspan, 3);
  assert.ok(result.description.startsWith('<p data-x="keep">Before</p><table class="source"><tbody data-group="yes">'));
  assert.ok(result.description.endsWith('</tbody></table><p>After</p>')); assert.match(result.description, /id="anchor"/);
  assert.throws(() => plan(rowSpan, [{ operation: "insert_row", table: 0, index: 1, values: ["lost", "X"] }]), /must be empty/);
});

test("deleting a rowspan anchor moves its content to the next row and shrinks the span", () => {
  const result = plan(rowSpan, [{ operation: "delete_row", table: 0, index: 0 }]);
  const table = readHtmlTables(result.description)[0]!;
  assert.equal(table.rows, 1); assert.equal(table.columns, 2);
  assert.equal(table.cells[0]!.html, "<b>A</b>"); assert.equal(table.cells[0]!.rowspan, 1);
  assert.match(result.description, /<tr class="second"><td id="anchor"><b>A<\/b><\/td><td>C/);
});

test("column operations expand crossing colspan and retain a deleted-column anchor's rich text", () => {
  const inserted = plan(columnSpan, [{ operation: "insert_column", table: 0, index: 1, values: ["", "X"] }]);
  assert.equal(readHtmlTables(inserted.description)[0]!.cells[0]!.colspan, 3);
  const deleted = plan(inserted.description, [{ operation: "delete_column", table: 0, index: 0 }]);
  assert.equal(readHtmlTables(deleted.description)[0]!.cells[0]!.colspan, 2);
  assert.match(deleted.description, /id="a" colspan="2"><em>A<\/em>/);
  assert.equal(readHtmlTables(deleted.description)[0]!.columns, 3);
});

test("explicit merge preserves all contents and split preserves anchor content and unique attributes", () => {
  const source = '<table><tbody><tr><td id="a"><b>A</b></td><td>B</td><td>X</td></tr><tr><td>C</td><td>D</td><td>Y</td></tr></tbody></table>';
  const merged = plan(source, [{ operation: "merge_cells", table: 0, row: 0, column: 0, end_row: 1, end_column: 1 }]);
  const cell = readHtmlTables(merged.description)[0]!.cells[0]!;
  assert.equal(cell.rowspan, 2); assert.equal(cell.colspan, 2); assert.equal(cell.html, "<b>A</b><br/>B<br/>C<br/>D");
  const split = plan(merged.description, [{ operation: "split_cell", table: 0, row: 0, column: 0 }]);
  const table = readHtmlTables(split.description)[0]!;
  assert.equal(table.cells.length, 6); assert.equal(table.cells[0]!.html, cell.html);
  assert.equal((split.description.match(/id="a"/g) ?? []).length, 1);
});

test("merge refuses cuts through existing spans and cross-row-group rectangles", () => {
  assert.throws(() => plan(rowSpan, [{ operation: "merge_cells", table: 0, row: 1, column: 0, end_row: 1, end_column: 1 }]), /cuts through/);
  const source = '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>B</td></tr></tbody></table>';
  assert.throws(() => plan(source, [{ operation: "merge_cells", table: 0, row: 0, column: 0, end_row: 1, end_column: 0 }]), /thead\/tbody\/tfoot/);
});

test("rich-text edits sanitize only target content and reject executable input", () => {
  const source = '<p untouched="yes">Outside</p><table><tr><td id="keep">Old</td><td data-other="untouched"><i>B</i></td></tr></table>';
  const result = plan(source, [{ operation: "rich_text", table: 0, row: 0, column: 0, html: '<p><strong>New</strong><span style="color:#ff0000;position:fixed"> color</span></p>' }]);
  assert.match(result.description, /<td id="keep"><p><strong>New/); assert.doesNotMatch(result.description, /position/);
  assert.match(result.description, /<td data-other="untouched"><i>B<\/i><\/td>/);
  for (const html of ['<script>alert(1)</script>', '<img src="x" onerror="bad()">', '<a href="jav&#97;script:bad()">x</a>', '<table><tr><td>nested</td></tr></table>']) {
    assert.throws(() => plan(source, [{ operation: "rich_text", table: 0, row: 0, column: 0, html }]), /Forbidden|forbidden/);
  }
});

test("sequential operations use resulting coordinates and digest binds source identity and edits", () => {
  const edits: AdvancedTableInput["operations"] = [{ operation: "insert_row", table: 0, index: 1, values: ["", "X"] }, { operation: "delete_row", table: 0, index: 1 }];
  const result = plan(rowSpan, edits);
  assert.equal(result.description, rowSpan); assert.equal(result.changed, false);
  assert.notEqual(result.digest, planAdvancedTableEdits({ project_id: "Q", work_item_id: "R-1", description: rowSpan, operations: edits }).digest);
});

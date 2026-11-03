import assert from "node:assert/strict";
import test from "node:test";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { createTableWorkbook, planTableWorkbookImport } from "../table-exchange.js";

const source = { project_id: "P", work_item_id: "R-1", table_index: 0, updated: "v1", document_location: "D/SWR",
  description: '<p>Preserved</p><table><tr><th>Signal</th><th>Value</th></tr><tr><td id="keep"><b>Temperature</b></td><td>23.5</td></tr><tr><td colspan="2"><em>Merged</em></td></tr></table><p>After</p>' };
function change(data: Uint8Array, name: string, modify: (xml: string) => string) {
  const files = unzipSync(data); files[name] = strToU8(modify(strFromU8(files[name]!))); return zipSync(files);
}

test("native XLSX contains data and hidden provenance, roundtrips unchanged HTML byte-for-byte", () => {
  const workbook = createTableWorkbook(source), files = unzipSync(workbook.data);
  assert.equal(workbook.data.readUInt32LE(0), 0x04034b50); assert.match(strFromU8(files["xl/workbook.xml"]!), /state="veryHidden"/);
  assert.match(strFromU8(files["xl/worksheets/sheet1.xml"]!), /mergeCell ref="A3:B3"/);
  const plan = planTableWorkbookImport(source, workbook.data);
  assert.equal(plan.imported_cell_changes, 0); assert.equal(plan.description, source.description); assert.equal(plan.changed, false);
});

test("actual OOXML value edit replaces only the changed cell and keeps other rich HTML", () => {
  const workbook = createTableWorkbook(source);
  const edited = change(workbook.data, "xl/worksheets/sheet1.xml", xml => xml.replace(">23.5<", ">24.25<"));
  const plan = planTableWorkbookImport(source, edited);
  assert.equal(plan.imported_cell_changes, 1); assert.match(plan.description, /<td>24.25<\/td>/);
  assert.ok(plan.description.includes('<td id="keep"><b>Temperature</b></td>')); assert.ok(plan.description.endsWith("<p>After</p>"));
});

test("source hash, work item identity, update version and hidden base cells are independently checked", () => {
  const workbook = createTableWorkbook(source);
  for (const changed of [{ ...source, description: source.description + " " }, { ...source, work_item_id: "R-2" }, { ...source, updated: "v2" }]) {
    assert.throws(() => planTableWorkbookImport(changed, workbook.data), /source hash\/identity\/version/);
  }
  const alteredBase = change(workbook.data, "xl/worksheets/sheet2.xml", xml => xml.replace("Temperature", "Tampered"));
  assert.throws(() => planTableWorkbookImport(source, alteredBase), /Base-cell/);
});

test("XLSX formulas, external links, new ranges and changed merges are rejected", () => {
  const workbook = createTableWorkbook(source);
  const formula = change(workbook.data, "xl/worksheets/sheet1.xml", xml => xml.replace('<c r="B2" t="inlineStr">', '<c r="B2" t="inlineStr"><f>1+1</f>'));
  assert.throws(() => planTableWorkbookImport(source, formula), /formulas/);
  const external = change(workbook.data, "xl/_rels/workbook.xml.rels", xml => xml.replace('Target="worksheets/sheet1.xml"', 'Target="https://example.test/payload" TargetMode="External"'));
  assert.throws(() => planTableWorkbookImport(source, external), /External/);
  const range = change(workbook.data, "xl/worksheets/sheet1.xml", xml => xml.replace("</sheetData>", '<row r="99"><c r="A99" t="inlineStr"><is><t>outside</t></is></c></row></sheetData>'));
  assert.throws(() => planTableWorkbookImport(source, range), /leaves exported range/);
  const merges = change(workbook.data, "xl/worksheets/sheet1.xml", xml => xml.replace("A3:B3", "A3:C3"));
  assert.throws(() => planTableWorkbookImport(source, merges), /merged ranges changed/);
});

test("XLSX import reads Excel-style shared strings and numeric cells without evaluating them", () => {
  const workbook = createTableWorkbook(source), files = unzipSync(workbook.data);
  files["xl/sharedStrings.xml"] = strToU8('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>24.25</t></si></sst>');
  files["xl/worksheets/sheet1.xml"] = strToU8(strFromU8(files["xl/worksheets/sheet1.xml"]!).replace('<c r="B2" t="inlineStr"><is><t xml:space="preserve">23.5</t></is></c>', '<c r="B2" t="s"><v>0</v></c>'));
  assert.match(planTableWorkbookImport(source, zipSync(files)).description, /24.25/);
  files["xl/worksheets/sheet1.xml"] = strToU8(strFromU8(files["xl/worksheets/sheet1.xml"]!).replace('<c r="B2" t="s"><v>0</v></c>', '<c r="B2"><v>25.5</v></c>'));
  assert.match(planTableWorkbookImport(source, zipSync(files)).description, /25.5/);
});

test("ZIP expansion metadata and unsupported active parts are rejected before XML import", () => {
  const workbook = createTableWorkbook(source), inflated = Buffer.from(workbook.data);
  let directory = inflated.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); assert.ok(directory >= 0);
  inflated.writeUInt32LE(100_000_000, directory + 24);
  assert.throws(() => planTableWorkbookImport(source, inflated), /inflated/);
  const files = unzipSync(workbook.data); files["xl/vbaProject.bin"] = new Uint8Array([1, 2, 3]);
  assert.throws(() => planTableWorkbookImport(source, zipSync(files)), /active\/external/);
});

test("OOXML escape-looking text and formula-looking literal strings survive as text", () => {
  const literal = { ...source, description: '<table><tr><td>_x000A_</td><td>=1+1</td><td>中文 &amp; text</td></tr></table>' };
  const workbook = createTableWorkbook(literal);
  assert.equal(planTableWorkbookImport(literal, workbook.data).description, literal.description);
});

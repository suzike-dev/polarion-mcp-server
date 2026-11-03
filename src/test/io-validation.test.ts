import assert from "node:assert/strict";
import test from "node:test";
import { ioValidationSchema, validateIoTable } from "../io-validation.js";
import { readHtmlTables } from "../tables.js";

function table(rows: string[][]) { return readHtmlTables(`<table><tr>${["Signal", "Type", "Unit", "Min", "Max", "Default", "Enum", "Direction"].map(value => `<th>${value}</th>`).join("")}</tr>${rows.map(row => `<tr>${row.map(value => `<td>${value}</td>`).join("")}</tr>`).join("")}</table>`); }
const mapping = { signal: 0, data_type: 1, unit: 2, minimum: 3, maximum: 4, default_value: 5, enum_values: 6, direction: 7 };
const raw = ioValidationSchema.parse({ table: 0, columns: mapping, numeric_domain: "raw" });

test("uint64 boundaries and decimal comparisons are exact beyond JavaScript Number precision", () => {
  const rows = [["Counter", "uint64", "1", "0", "18446744073709551615", "18446744073709551615", "", "output"]];
  assert.equal(validateIoTable(table(rows), raw).status, "passed");
  rows[0]![5] = "18446744073709551616";
  const overflow = validateIoTable(table(rows), raw);
  assert.ok(overflow.issues.some(issue => issue.code === "type_range_violation"));
  assert.ok(overflow.issues.some(issue => issue.code === "default_out_of_range"));
  rows[0] = ["Ratio", "double", "1", "0", "0.1", "0.10000000000000000001", "", "input"];
  assert.ok(validateIoTable(table(rows), raw).issues.some(issue => issue.code === "default_out_of_range"));
});

test("physical values are not constrained by integer storage bounds unless raw values are explicitly selected", () => {
  const data = table([["Temperature", "uint16", "degC", "-40", "125", "20.5", "", "input"]]);
  assert.equal(validateIoTable(data, { ...raw, numeric_domain: "physical" }).status, "passed");
  assert.equal(validateIoTable(data, raw).status, "failed");
});

test("raw floating-point limits use the exact finite IEEE boundary instead of a rounded decimal", () => {
  const data = table([["X", "single", "1", "0", "3.40282346638528859811704183484516925440e38", "0", "", "input"]]);
  assert.equal(validateIoTable(data, raw).status, "passed");
  const roundedUp = table([["X", "single", "1", "0", "3.4028234663852886e38", "0", "", "input"]]);
  assert.ok(validateIoTable(roundedUp, raw).issues.some(issue => issue.code === "type_range_violation"));
});

test("signal, range, enum, type and unit findings retain row and field provenance", () => {
  const data = table([
    ["Mode", "uint8", "state", "0", "2", "3", "0=Off<br/>0x0=Idle<br/>1=On<br/>256=Overflow", "in"],
    ["Mode", "uint8", "wrong", "10", "2", "0", "0=Off;1=Off", "sideways"]
  ]);
  const result = validateIoTable(data, { ...raw, allowed_units: ["state"], allowed_types: ["uint8"] });
  for (const code of ["duplicate_signal", "reversed_range", "default_not_in_enum", "duplicate_enum_code", "duplicate_enum_label", "type_range_violation", "unit_not_allowed", "invalid_direction"]) {
    assert.ok(result.issues.some(issue => issue.code === code), code);
  }
  const duplicate = result.issues.find(issue => issue.code === "duplicate_signal")!;
  assert.equal(duplicate.row, 2); assert.equal(duplicate.column, 0);
  assert.equal(result.checked_rows, 2);
});

test("boolean defaults and enum names are explicit; scientific and hexadecimal values parse without eval", () => {
  const data = table([
    ["Enable", "boolean_T", "1", "0", "1", "true", "0=Off;1=On", "input"],
    ["Mode", "uint8_T", "1", "0", "0xFF", "Idle", "0=Off;1=Idle", "output"],
    ["Count", "int16", "1", "-1e2", "1e3", "10.00", "", "inout"]
  ]);
  assert.equal(validateIoTable(data, raw).status, "passed");
  const invalid = table([["X", "uint8", "1", "0", "255", "1+1", "1.5=bad", "input"]]);
  assert.ok(validateIoTable(invalid, raw).issues.some(issue => issue.code === "invalid_number"));
  assert.ok(validateIoTable(invalid, raw).issues.some(issue => issue.code === "invalid_enum"));
});

test("ambiguous grids, unknown types and absent data are inconclusive instead of silently passing", () => {
  const unknown = table([["X", "ProjectType", "1", "0", "1", "0", "", "input"]]);
  assert.equal(validateIoTable(unknown, raw).status, "inconclusive");
  assert.equal(validateIoTable(unknown, { ...raw, numeric_domain: "physical" }).status, "inconclusive");
  assert.equal(validateIoTable(unknown, { ...raw, numeric_domain: "physical", allowed_types: ["ProjectType"] }).status, "passed");
  assert.equal(validateIoTable(table([]), raw).status, "inconclusive");
  const merged = readHtmlTables('<table><tr><th>A</th><th>B</th></tr><tr><td colspan="2">X</td></tr></table>');
  assert.equal(validateIoTable(merged, ioValidationSchema.parse({ table: 0, columns: { signal: 0 } })).status, "inconclusive");
});

test("profiles reject ambiguous mappings and missing dependencies; explicit required units are enforced", () => {
  assert.throws(() => ioValidationSchema.parse({ table: 0, columns: { signal: 0, minimum: 0 } }), /different column/);
  assert.throws(() => ioValidationSchema.parse({ table: 0, columns: { signal: 0 }, require_units: true }), /unit column/);
  assert.throws(() => ioValidationSchema.parse({ table: 0, columns: { signal: 0 }, numeric_domain: "raw" }), /data_type column/);
  const data = table([["X", "uint8", "", "0", "1", "0", "", "input"]]);
  assert.ok(validateIoTable(data, { ...raw, require_units: true }).issues.some(issue => issue.code === "missing_unit"));
  assert.throws(() => validateIoTable(data, { ...raw, columns: { signal: 99 } }), /table width/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { validateModelInterface } from "../interface-validation.js";
import type { InterfaceValidationInput } from "../interface-validation.js";

const html = (values: string[]) => `<table><tr>${["Name", "Direction", "Type", "Unit", "Min", "Max", "Default"].map(value => `<th>${value}</th>`).join("")}</tr><tr>${values.map(value => `<td>${value}</td>`).join("")}</tr></table>`;
const row = ["Temperature", "input", "single", "degC", "-40", "100", "23.5"];
const base: InterfaceValidationInput = {
  description: html(row), io_validation: { table: 0, columns: { signal: 0, direction: 1, data_type: 2, unit: 3, minimum: 4, maximum: 5, default_value: 6 } },
  manifest: { schema_version: "1.0", kind: "polarion_model_interface", model_file: "C:/isolated/model.slx", model_sha256: "a".repeat(64), compiled: false, source_files_unchanged: true,
    ports: [{ name: "Temperature", direction: "input", data_type: "single", unit: "degC", minimum: "-40", maximum: "100", default_value: "23.5", block_path: "model/Temperature" }], parameters: [] }
};

test("interface comparison matches explicit declared fields and states IEEE/compiled limits", () => {
  const result = validateModelInterface(base);
  assert.equal(result.status, "passed"); assert.equal(result.issues.length, 0);
  assert.equal(result.ieee_precision, "not_requested"); assert.equal(result.compiled_interface_verified, false);
  assert.equal(result.physical_behavior_verified, false); assert.match(result.numeric_comparison, /not a proof/);
});

test("interface names, directions, types and units require exact equality or explicit mappings", () => {
  const modified = ["TempAlias", "in", "float32", "Celsius", "-40", "100", "23.5"];
  assert.equal(validateModelInterface({ ...base, description: html(modified) }).status, "failed");
  const mapped = validateModelInterface({ ...base, description: html(modified), name_mappings: [{ source: "TempAlias", model: "Temperature" }],
    direction_mappings: [{ source: "in", model: "input" }], type_mappings: [{ source: "float32", model: "single" }],
    unit_conversions: [{ from: "Celsius", to: "degC", scale: "1", offset: "0" }] });
  assert.equal(mapped.status, "passed");
  const noUnit = validateModelInterface({ ...base, description: html(["Temperature", ...modified.slice(1)]), direction_mappings: [{ source: "in", model: "input" }], type_mappings: [{ source: "float32", model: "single" }] });
  assert.ok(noUnit.issues.some(issue => issue.field === "unit" && issue.status === "mismatch"));
});

test("explicit raw scale/offset and unit conversion compare physical bounds with decimal arithmetic", () => {
  const raw = ["Temperature", "input", "uint16", "degC", "0", "1400", "635"];
  const result = validateModelInterface({ ...base, description: html(raw), io_validation: { ...base.io_validation, numeric_domain: "raw" },
    type_mappings: [{ source: "uint16", model: "single" }], signal_transforms: [{ signal: "Temperature", scale: "0.1", offset: "-40" }] });
  assert.equal(result.status, "passed"); assert.deepEqual(result.comparisons[0]!.decimal_range_in_model_unit, { minimum: "-40", maximum: "100" });
  const kelvin = ["Temperature", "input", "single", "K", "233.15", "373.15", "296.65"];
  assert.equal(validateModelInterface({ ...base, description: html(kelvin), unit_conversions: [{ from: "K", to: "degC", scale: "1", offset: "-273.15" }] }).status, "passed");
  assert.equal(validateModelInterface({ ...base, description: html([...row.slice(0, 6), "23.500000000000000001"]) }).status, "failed");
});

test("negative affine scales reorder range endpoints; missing/expressive declarations stay inconclusive", () => {
  const source = ["Temperature", "input", "single", "degC", "-100", "40", "-23.5"];
  assert.equal(validateModelInterface({ ...base, description: html(source), signal_transforms: [{ signal: "Temperature", scale: "-1", offset: "0" }] }).status, "passed");
  const ports = [{ ...base.manifest.ports[0]!, minimum: "MIN_TEMP", data_type: "Inherit: auto" }];
  const result = validateModelInterface({ ...base, manifest: { ...base.manifest, ports } });
  assert.equal(result.status, "inconclusive"); assert.ok(result.issues.some(issue => issue.reason === "bound_is_empty_symbolic_or_nonfinite"));
});

test("explicit dictionary parameters compare scalar values and optional completeness finds omissions", () => {
  const parameterManifest = { ...base.manifest, ports: [], parameters: [{ name: "Temperature", data_type: "single", unit: "degC", minimum: "-40", maximum: "100", value_matlab: "23.5", dictionary: "params.sldd" }] };
  const result = validateModelInterface({ ...base, description: html(["Temperature", "parameter", ...row.slice(2)]), manifest: parameterManifest,
    io_validation: { ...base.io_validation, allowed_directions: ["parameter"] } });
  assert.equal(result.status, "passed");
  const other = { ...base.manifest.ports[0]!, name: "Unlisted" };
  assert.equal(validateModelInterface({ ...base, manifest: { ...base.manifest, ports: [...base.manifest.ports, other] }, require_all_manifest_entries: true }).status, "failed");
});

test("duplicate mappings, ambiguous manifest names and merged data rows cannot pass", () => {
  assert.throws(() => validateModelInterface({ ...base, signal_transforms: [{ signal: "Temperature", scale: "1", offset: "0" }, { signal: "Temperature", scale: "2", offset: "0" }] }), /Duplicate/);
  assert.throws(() => validateModelInterface({ ...base, signal_transforms: [{ signal: "Temperature", scale: "0", offset: "0" }] }), /nonzero/);
  assert.equal(validateModelInterface({ ...base, manifest: { ...base.manifest, ports: [...base.manifest.ports, base.manifest.ports[0]!] } }).status, "failed");
  const merged = base.description.replace("<td>input</td><td>single</td>", '<td colspan="2">input / single</td>');
  assert.equal(validateModelInterface({ ...base, description: merged }).status, "inconclusive");
});

test("raw IEEE checks distinguish exact 0.5 from inexact 0.1 and respect explicit tolerances", () => {
  function floating(type: string, token: string): InterfaceValidationInput {
    return { ...base, description: html(["Temperature", "input", type, "degC", token, token, token]),
      io_validation: { ...base.io_validation, numeric_domain: "raw" },
      manifest: { ...base.manifest, ports: [{ ...base.manifest.ports[0]!, data_type: type, minimum: token, maximum: token, default_value: token }] } };
  }
  for (const type of ["single", "double"]) {
    const exact = validateModelInterface(floating(type, "0.5")); assert.equal(exact.status, "passed");
    assert.ok(exact.ieee_checks.every(check => check.status === "exact" && check.absolute_error === "0"));
    const inexact = validateModelInterface(floating(type, "0.1")); assert.equal(inexact.status, "inconclusive");
    assert.ok(inexact.ieee_checks.every(check => check.status === "inexact_requires_tolerance"));
    assert.notEqual(inexact.ieee_checks[0]!.roundtrip_exact_decimal, "0.1");
    assert.equal(validateModelInterface({ ...floating(type, "0.1"), float_tolerances: [{ signal: "Temperature", absolute: "0.00000001" }] }).status, "passed");
    assert.equal(validateModelInterface({ ...floating(type, "0.1"), float_tolerances: [{ signal: "Temperature", absolute: "0" }] }).status, "failed");
  }
});

test("raw float32 integer boundary and overflow report encoded values and errors", () => {
  const make = (token: string): InterfaceValidationInput => ({ ...base, description: html(["Temperature", "input", "single", "degC", token, token, token]),
    io_validation: { ...base.io_validation, numeric_domain: "raw" }, manifest: { ...base.manifest, ports: [{ ...base.manifest.ports[0]!, minimum: token, maximum: token, default_value: token }] } });
  assert.equal(validateModelInterface(make("16777216")).status, "passed");
  const rounded = validateModelInterface(make("16777217")); assert.equal(rounded.status, "inconclusive");
  assert.equal(rounded.ieee_checks[0]!.roundtrip_value, "16777216"); assert.equal(rounded.ieee_checks[0]!.absolute_error, "1");
  assert.equal(validateModelInterface({ ...make("16777217"), float_tolerances: [{ signal: "Temperature", relative: "0.0000001" }] }).status, "passed");
  const overflow = validateModelInterface(make("3.5e38")); assert.equal(overflow.status, "failed"); assert.equal(overflow.ieee_checks[0]!.status, "overflow");
  assert.equal(overflow.ieee_checks[0]!.roundtrip_value, "Infinity");
});

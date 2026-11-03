import * as z from "zod/v4";
import { ioValidationSchema, validateIoTable } from "./io-validation.js";
import { readHtmlTables } from "./tables.js";
import { sha256Text, stableJson } from "./export.js";

const value = z.union([z.string(), z.number().finite()]).transform(String);
const portSchema = z.object({ name: z.string().min(1), direction: z.enum(["input", "output"]), data_type: z.string(), unit: z.string(),
  minimum: value, maximum: value, default_value: value.optional(), port: z.number().optional(), block_path: z.string().optional(), sid: z.string().optional() }).passthrough();
const parameterSchema = z.object({ name: z.string().min(1), data_type: z.string(), unit: z.string(), minimum: value, maximum: value,
  value_matlab: z.string(), dictionary: z.string().optional() }).passthrough();
export const modelInterfaceManifestSchema = z.object({ schema_version: z.literal("1.0"), kind: z.literal("polarion_model_interface"),
  model_file: z.string(), model_sha256: z.string().regex(/^[a-f0-9]{64}$/), dictionary_file: z.string().optional(), dictionary_sha256: z.string().optional(),
  ports: z.array(portSchema).max(20000), parameters: z.array(parameterSchema).max(20000).default([]), compiled: z.literal(false).optional(),
  source_files_unchanged: z.literal(true).optional() }).passthrough();
const decimalString = z.string().min(1).max(300);
export const interfaceValidationInputSchema = z.object({ description: z.string().max(500000), io_validation: ioValidationSchema,
  manifest: modelInterfaceManifestSchema,
  name_mappings: z.array(z.object({ source: z.string().min(1), model: z.string().min(1) }).strict()).max(20000).default([]),
  direction_mappings: z.array(z.object({ source: z.string().min(1), model: z.enum(["input", "output", "parameter"]) }).strict()).max(100).default([]),
  type_mappings: z.array(z.object({ source: z.string().min(1), model: z.string().min(1) }).strict()).max(100).default([]),
  signal_transforms: z.array(z.object({ signal: z.string().min(1), scale: decimalString, offset: decimalString }).strict()).max(20000).default([]),
  unit_conversions: z.array(z.object({ from: z.string().min(1), to: z.string().min(1), scale: decimalString, offset: decimalString }).strict()).max(100).default([]),
  float_tolerances: z.array(z.object({ signal: z.string().min(1), absolute: decimalString.optional(), relative: decimalString.optional() }).strict()
    .refine(entry => entry.absolute !== undefined || entry.relative !== undefined, "Provide absolute and/or relative tolerance.")).max(20000).default([]),
  require_all_manifest_entries: z.boolean().default(false)
}).strict();
export type InterfaceValidationInput = z.input<typeof interfaceValidationInputSchema>;
interface Decimal { n: bigint; scale: number }
function parse(value: string): Decimal | null {
  const token = value.trim(); if (token.length > 300) return null;
  const hex = /^([+-]?)0x([0-9a-f]+)$/i.exec(token);
  if (hex) return { n: BigInt(`0x${hex[2]}`) * (hex[1] === "-" ? -1n : 1n), scale: 0 };
  const match = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(token); if (!match) return null;
  const exponent = Number(match[3] ?? 0); if (!Number.isInteger(exponent) || Math.abs(exponent) > 300) return null;
  let n = BigInt(match[2]!.replace(".", "")) * (match[1] === "-" ? -1n : 1n), scale = (match[2]!.split(".")[1]?.length ?? 0) - exponent;
  if (scale < 0) { n *= 10n ** BigInt(-scale); scale = 0; } return { n, scale };
}
function compare(a: Decimal, b: Decimal) { const s = Math.max(a.scale, b.scale), delta = a.n * 10n ** BigInt(s - a.scale) - b.n * 10n ** BigInt(s - b.scale); return delta < 0 ? -1 : delta > 0 ? 1 : 0; }
function add(a: Decimal, b: Decimal) { const scale = Math.max(a.scale, b.scale); return { n: a.n * 10n ** BigInt(scale - a.scale) + b.n * 10n ** BigInt(scale - b.scale), scale }; }
function multiply(a: Decimal, b: Decimal) { return { n: a.n * b.n, scale: a.scale + b.scale }; }
function affine(number: Decimal, scale: Decimal, offset: Decimal) { return add(multiply(number, scale), offset); }
function display(value: Decimal) {
  const negative = value.n < 0n, digits = (negative ? -value.n : value.n).toString().padStart(value.scale + 1, "0");
  const decimal = value.scale ? `${digits.slice(0, -value.scale)}.${digits.slice(-value.scale)}`.replace(/\.?0+$/, "") : digits;
  return `${negative ? "-" : ""}${decimal || "0"}`;
}
function uniqueMap<T>(items: T[], getKey: (item: T) => string) {
  const result = new Map<string, T>();
  for (const item of items) { const key = getKey(item); if (result.has(key)) throw new Error(`Duplicate or conflicting explicit mapping: ${key}`); result.set(key, item); }
  return result;
}
interface Rational { n: bigint; d: bigint }
const abs = (value: bigint) => value < 0n ? -value : value;
function decimalRational(value: Decimal): Rational { return { n: value.n, d: 10n ** BigInt(value.scale) }; }
function rationalDecimal(value: Rational) {
  let denominator = value.d, twos = 0, fives = 0;
  while (denominator % 2n === 0n) { denominator /= 2n; twos++; }
  while (denominator % 5n === 0n) { denominator /= 5n; fives++; }
  if (denominator !== 1n) return `${value.n}/${value.d}`;
  const scale = Math.max(twos, fives);
  return display({ n: value.n * 2n ** BigInt(scale - twos) * 5n ** BigInt(scale - fives), scale });
}
function ieeeRational(number: number, bits: 32 | 64): Rational {
  const buffer = new ArrayBuffer(8), view = new DataView(buffer);
  let raw: bigint, fractionBits: bigint, exponentBits: bigint, bias: bigint;
  if (bits === 32) { view.setFloat32(0, number, false); raw = BigInt(view.getUint32(0, false)); fractionBits = 23n; exponentBits = 8n; bias = 127n; }
  else { view.setFloat64(0, number, false); raw = view.getBigUint64(0, false); fractionBits = 52n; exponentBits = 11n; bias = 1023n; }
  const exponent = raw >> fractionBits & (2n ** exponentBits - 1n), fraction = raw & (2n ** fractionBits - 1n);
  const significand = fraction + (exponent ? 2n ** fractionBits : 0n), power = (exponent || 1n) - bias - fractionBits;
  const sign = raw >> (fractionBits + exponentBits) ? -1n : 1n;
  return { n: sign * significand * (power >= 0n ? 2n ** power : 1n), d: power < 0n ? 2n ** (-power) : 1n };
}
function checkIeee(token: string, bits: 32 | 64, tolerance?: { absolute?: string | undefined; relative?: string | undefined }) {
  const desiredDecimal = parse(token); if (!desiredDecimal) return null;
  const converted = Number(display(desiredDecimal)), readback = bits === 32 ? Math.fround(converted) : converted;
  if (!Number.isFinite(readback)) return { format: `float${bits}`, input: token, status: "overflow", roundtrip_value: String(readback), roundtrip_exact_decimal: null, absolute_error: null, relative_error: null, tolerance: tolerance ?? null };
  const expected = decimalRational(desiredDecimal), actual = ieeeRational(readback, bits);
  const error: Rational = { n: abs(actual.n * expected.d - expected.n * actual.d), d: actual.d * expected.d };
  let status = error.n === 0n ? "exact" : "inexact_requires_tolerance";
  let allowed: Rational | null = null;
  if (tolerance && error.n !== 0n) {
    const absolute = decimalRational(parse(tolerance.absolute ?? "0")!), relative = decimalRational(parse(tolerance.relative ?? "0")!);
    allowed = { n: absolute.n * relative.d * expected.d + relative.n * abs(expected.n) * absolute.d, d: absolute.d * relative.d * expected.d };
    status = error.n * allowed.d <= allowed.n * error.d ? "within_tolerance" : "exceeds_tolerance";
  }
  return { format: `float${bits}`, input: token, status, roundtrip_value: String(readback), roundtrip_exact_decimal: rationalDecimal(actual),
    absolute_error: rationalDecimal(error), relative_error: expected.n === 0n ? error.n === 0n ? "0" : null : rationalDecimal({ n: error.n * expected.d, d: error.d * abs(expected.n) }),
    tolerance: tolerance ?? null, allowed_absolute_error: allowed ? rationalDecimal(allowed) : "0" };
}

export function validateModelInterface(rawInput: InterfaceValidationInput) {
  const input = interfaceValidationInputSchema.parse(rawInput), tables = readHtmlTables(input.description), table = tables[input.io_validation.table];
  const tableValidation = validateIoTable(tables, input.io_validation);
  if (!table) throw new Error("I/O table index is out of range.");
  const names = uniqueMap(input.name_mappings, item => item.source), directions = uniqueMap(input.direction_mappings, item => item.source), types = uniqueMap(input.type_mappings, item => item.source);
  const transforms = uniqueMap(input.signal_transforms, item => item.signal), conversions = uniqueMap(input.unit_conversions, item => stableJson([item.from, item.to]));
  const tolerances = uniqueMap(input.float_tolerances, item => item.signal);
  for (const transform of [...input.signal_transforms, ...input.unit_conversions]) {
    if (!parse(transform.scale) || parse(transform.scale)!.n === 0n || !parse(transform.offset)) throw new Error("Explicit scale/offset must be finite decimal constants with nonzero scale.");
  }
  for (const tolerance of input.float_tolerances) for (const token of [tolerance.absolute ?? "0", tolerance.relative ?? "0"]) {
    if (!parse(token) || parse(token)!.n < 0n) throw new Error("Floating-point tolerances must be finite nonnegative decimal constants.");
  }
  const model = [...input.manifest.ports.map(port => ({ name: port.name, direction: port.direction as string, data_type: port.data_type, unit: port.unit,
    minimum: port.minimum, maximum: port.maximum, default_value: port.default_value ?? "", evidence: port.block_path ?? port.sid ?? input.manifest.model_file })),
    ...input.manifest.parameters.map(parameter => ({ name: parameter.name, direction: "parameter", data_type: parameter.data_type, unit: parameter.unit,
      minimum: parameter.minimum, maximum: parameter.maximum, default_value: parameter.value_matlab, evidence: parameter.dictionary ?? input.manifest.dictionary_file ?? "" }))];
  const issues: Array<{ row: number | null; signal: string; field: string; status: "mismatch" | "inconclusive"; reason: string; source?: string; model?: string }> = [];
  const comparisons: Array<Record<string, unknown>> = [], seen = new Set<string>(), matched = new Set<string>();
  const ieeeChecks: Array<Record<string, unknown>> = [];
  const columns = input.io_validation.columns;
  const cell = (row: number, field: keyof typeof columns) => columns[field] === undefined ? undefined : table.cells.find(entry => entry.row === row && entry.column === columns[field])?.text.trim();
  const issue = (row: number | null, signal: string, field: string, status: "mismatch" | "inconclusive", reason: string, source?: string, target?: string) => {
    issues.push({ row, signal, field, status, reason, ...(source !== undefined ? { source } : {}), ...(target !== undefined ? { model: target } : {}) });
  };
  for (let row = input.io_validation.header_rows; row < table.rows; row++) {
    const name = cell(row, "signal") ?? "";
    if (!name) { issue(row, name, "signal", "inconclusive", "empty_or_merged_signal_cell"); continue; }
    if (seen.has(name)) { issue(row, name, "signal", "mismatch", "duplicate_source_name"); continue; } seen.add(name);
    if (table.cells.some(entry => entry.row <= row && entry.row + entry.rowspan > row && (entry.rowspan !== 1 || entry.colspan !== 1))) { issue(row, name, "row", "inconclusive", "merged_data_row_requires_explicit_flattening"); continue; }
    if (input.io_validation.numeric_domain === "raw") {
      const type = (cell(row, "data_type") ?? "").toLowerCase().replace(/_t$/, "");
      const bits = ["single", "float", "float32", "real32"].includes(type) ? 32 : ["double", "float64", "real"].includes(type) ? 64 : null;
      if (bits) for (const field of ["minimum", "maximum", "default_value"] as const) {
        const token = cell(row, field); if (token === undefined || token === "") continue;
        const checked = checkIeee(token, bits, tolerances.get(name));
        if (!checked) continue;
        ieeeChecks.push({ row, signal: name, field, ...checked });
        if (checked.status === "overflow") issue(row, name, field, "mismatch", "ieee_encoding_overflow", token, checked.roundtrip_value);
        else if (checked.status === "exceeds_tolerance") issue(row, name, field, "mismatch", "ieee_rounding_exceeds_tolerance", token, checked.roundtrip_value);
        else if (checked.status === "inexact_requires_tolerance") issue(row, name, field, "inconclusive", "ieee_representation_not_exact_without_tolerance", token, checked.roundtrip_value);
      }
    }
    const modelName = names.get(name)?.model ?? name, candidates = model.filter(entry => entry.name === modelName);
    if (candidates.length !== 1) { issue(row, name, "signal", "mismatch", candidates.length ? "ambiguous_model_name" : "missing_model_name", name, modelName); continue; }
    const target = candidates[0]!; matched.add(modelName);
    const rowIssues = issues.length;
    for (const field of ["direction", "data_type"] as const) {
      const source = cell(row, field); if (source === undefined) continue;
      const mapped = field === "direction" ? directions.get(source)?.model ?? source : types.get(source)?.model ?? source;
      if (!source || !target[field] || /inherit|auto|^-1$/i.test(target[field])) issue(row, name, field, "inconclusive", "declaration_missing_or_unresolved", source, target[field]);
      else if (mapped !== target[field]) issue(row, name, field, "mismatch", "explicit_name_or_mapping_does_not_match", source, target[field]);
    }
    const sourceUnit = cell(row, "unit");
    const conversion = sourceUnit !== undefined && sourceUnit !== target.unit ? conversions.get(stableJson([sourceUnit, target.unit])) : undefined;
    if (sourceUnit !== undefined && sourceUnit !== target.unit && !conversion) issue(row, name, "unit", "mismatch", "unit_mismatch_without_explicit_conversion", sourceUnit, target.unit);
    const transform = transforms.get(name), scale = parse(transform?.scale ?? "1")!, offset = parse(transform?.offset ?? "0")!;
    const unitScale = parse(conversion?.scale ?? "1")!, unitOffset = parse(conversion?.offset ?? "0")!;
    const convert = (number: Decimal) => affine(affine(number, scale, offset), unitScale, unitOffset);
    const sourceMin = cell(row, "minimum"), sourceMax = cell(row, "maximum");
    let low: Decimal | null = sourceMin === undefined ? null : parse(sourceMin), high: Decimal | null = sourceMax === undefined ? null : parse(sourceMax);
    if (low) low = convert(low); if (high) high = convert(high);
    const negative = scale.n * unitScale.n < 0n;
    if (negative) {
      if (sourceMin !== undefined && sourceMax !== undefined) [low, high] = [high, low];
      else if (sourceMin !== undefined || sourceMax !== undefined) issue(row, name, "range", "inconclusive", "negative_scale_requires_both_range_endpoints");
    }
    for (const [field, original, converted] of [["minimum", sourceMin, low], ["maximum", sourceMax, high]] as const) {
      if (original === undefined) continue;
      const actual = parse(target[field]);
      if (!converted || !actual) issue(row, name, field, "inconclusive", "bound_is_empty_symbolic_or_nonfinite", original, target[field]);
      else if (compare(converted, actual) !== 0) issue(row, name, field, "mismatch", "declared_decimal_bound_mismatch_after_explicit_transform", display(converted), target[field]);
    }
    const defaultValue = cell(row, "default_value");
    if (defaultValue !== undefined) {
      const source = parse(defaultValue), actual = parse(target.default_value);
      if (!source || !actual) issue(row, name, "default_value", "inconclusive", "default_is_empty_symbolic_vector_or_nonfinite", defaultValue, target.default_value);
      else if (compare(convert(source), actual) !== 0) issue(row, name, "default_value", "mismatch", "declared_decimal_default_mismatch_after_explicit_transform", display(convert(source)), target.default_value);
    }
    comparisons.push({ row, signal: name, model_name: modelName, model_evidence: target.evidence, issues: issues.length - rowIssues,
      signal_transform: transform ?? null, unit_conversion: conversion ?? null, decimal_range_in_model_unit: { minimum: low ? display(low) : null, maximum: high ? display(high) : null } });
  }
  const unmatched = model.filter(entry => !matched.has(entry.name));
  if (input.require_all_manifest_entries) for (const entry of unmatched) issue(null, entry.name, "signal", "mismatch", "model_entry_missing_from_supplied_table");
  const status = tableValidation.status === "failed" || issues.some(entry => entry.status === "mismatch") ? "failed" : tableValidation.status !== "passed" || issues.length || !comparisons.length ? "inconclusive" : "passed";
  const payload = { status, source_hash: sha256Text(input.description), manifest_sha256: sha256Text(stableJson(input.manifest)),
    model_sha256: input.manifest.model_sha256, table_validation: tableValidation, comparisons, issues, unmatched_model_entries: unmatched,
    scope: "Only explicitly mapped fields and supplied declared root ports/named parameters are compared.",
    numeric_comparison: "Exact decimal affine comparison of declarations; not a proof of binary floating-point representation.",
    ieee_precision: ieeeChecks.length ? "checked_explicit_raw_float_values" : "not_requested", ieee_checks: ieeeChecks,
    ieee_method: "JavaScript decimal-to-binary64 conversion, then IEEE float32/float64 encoding/readback; exact rational error compared to decimal input.",
    tolerance_rule: "absolute_error <= absolute_tolerance + relative_tolerance * abs(decimal_input)",
    compiled_interface_verified: false, physical_behavior_verified: false };
  return { ...payload, digest: sha256Text(stableJson({ input, payload })) };
}

import * as z from "zod/v4";
import type { HtmlTable } from "./tables.js";

const column = z.number().int().min(0).max(199);
export const ioValidationSchema = z.object({
  table: z.number().int().min(0).max(500), header_rows: z.number().int().min(0).max(499).default(1),
  columns: z.object({ signal: column, data_type: column.optional(), unit: column.optional(),
    minimum: column.optional(), maximum: column.optional(), default_value: column.optional(),
    enum_values: column.optional(), direction: column.optional() }).strict(),
  numeric_domain: z.enum(["physical", "raw"]).default("physical"), require_units: z.boolean().default(false),
  allowed_types: z.array(z.string().trim().min(1).max(100)).min(1).max(100).optional(),
  allowed_units: z.array(z.string().trim().min(1).max(100)).min(1).max(100).optional(),
  allowed_directions: z.array(z.string().trim().min(1).max(100)).min(1).max(100)
    .default(["input", "output", "inout", "in", "out", "i", "o", "i/o", "输入", "输出", "双向"])
}).strict().superRefine((profile, ctx) => {
  const columns = Object.values(profile.columns);
  if (new Set(columns).size !== columns.length) ctx.addIssue({ code: "custom", message: "Each I/O field must map to a different column." });
  if (profile.require_units && profile.columns.unit === undefined) ctx.addIssue({ code: "custom", message: "require_units needs a unit column." });
  if (profile.allowed_units && profile.columns.unit === undefined) ctx.addIssue({ code: "custom", message: "allowed_units needs a unit column." });
  if (profile.allowed_types && profile.columns.data_type === undefined) ctx.addIssue({ code: "custom", message: "allowed_types needs a data_type column." });
  if (profile.numeric_domain === "raw" && profile.columns.data_type === undefined) ctx.addIssue({ code: "custom", message: "Raw bounds need a data_type column." });
});
export type IoValidationProfile = z.infer<typeof ioValidationSchema>;
type Field = keyof IoValidationProfile["columns"];
interface Decimal { coefficient: bigint; scale: number; }

// Exact decimal arithmetic avoids turning uint64 limits or close decimals into equal doubles.
function decimal(value: string): Decimal | null {
  if (value.length > 300) return null;
  const hex = /^([+-]?)0x([\da-f]+)$/i.exec(value);
  if (hex) return { coefficient: BigInt(`0x${hex[2]}`) * (hex[1] === "-" ? -1n : 1n), scale: 0 };
  const match = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(value);
  if (!match) return null;
  const exponent = Number(match[3] ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 1000) return null;
  let coefficient = BigInt(match[2]!.replace(".", "")) * (match[1] === "-" ? -1n : 1n);
  let scale = (match[2]!.split(".")[1]?.length ?? 0) - exponent;
  if (scale < 0) { coefficient *= 10n ** BigInt(-scale); scale = 0; }
  while (scale > 0 && coefficient % 10n === 0n) { coefficient /= 10n; scale--; }
  return { coefficient, scale };
}
function compare(a: Decimal, b: Decimal) {
  const scale = Math.max(a.scale, b.scale);
  const left = a.coefficient * 10n ** BigInt(scale - a.scale), right = b.coefficient * 10n ** BigInt(scale - b.scale);
  return left < right ? -1 : left > right ? 1 : 0;
}
function bounds(type: string): { minimum: Decimal; maximum: Decimal; integer: boolean } | undefined {
  const normalized = type.toLowerCase().replace(/_t$/, "");
  if (["bool", "boolean"].includes(normalized)) return { minimum: decimal("0")!, maximum: decimal("1")!, integer: true };
  const integer = /^(u?)int(8|16|32|64)$/.exec(normalized);
  if (integer) {
    const bits = BigInt(integer[2]!), unsigned = integer[1] === "u";
    return { minimum: { coefficient: unsigned ? 0n : -(2n ** (bits - 1n)), scale: 0 },
      maximum: { coefficient: 2n ** (bits - (unsigned ? 0n : 1n)) - 1n, scale: 0 }, integer: true };
  }
  const maximum = ["single", "float", "float32", "real32"].includes(normalized) ? (2n ** 24n - 1n) * 2n ** 104n
    : ["double", "float64", "real"].includes(normalized) ? (2n ** 53n - 1n) * 2n ** 971n : undefined;
  return maximum ? { minimum: { coefficient: -maximum, scale: 0 }, maximum: { coefficient: maximum, scale: 0 }, integer: false } : undefined;
}

export function validateIoTable(tables: HtmlTable[], profile: IoValidationProfile) {
  const table = tables[profile.table];
  if (!table) throw new Error("I/O validation table index is out of range.");
  const fields = Object.entries(profile.columns) as Array<[Field, number]>;
  if (fields.some(([, column]) => column >= table.columns)) throw new Error("I/O column mapping exceeds the table width.");
  const issues: Array<{ severity: "error" | "warning"; code: string; row: number; field: Field | null; column: number | null; message: string; value: string }> = [];
  let checkedRows = 0, skippedRows = 0, inconclusive = false;
  const signals = new Map<string, number>();
  const add = (severity: "error" | "warning", code: string, row: number, field: Field | null, message: string, value = "") => {
    issues.push({ severity, code, row, field, column: field ? profile.columns[field] ?? null : null, message, value: value.slice(0, 200) });
  };
  for (let row = profile.header_rows; row < table.rows; row++) {
    const cells = table.cells.filter(cell => cell.row === row);
    if (table.cells.some(cell => cell.row <= row && cell.row + cell.rowspan > row && (cell.rowspan > 1 || cell.colspan > 1)) ||
        fields.some(([, column]) => !cells.some(cell => cell.column === column))) {
      inconclusive = true; add("warning", "ambiguous_grid", row, null, "数据行含合并格或缺格，不能可靠映射 I/O 字段。"); continue;
    }
    const values = Object.fromEntries(fields.map(([field, column]) => [field, cells.find(cell => cell.column === column)!.text.trim()])) as Partial<Record<Field, string>>;
    if (Object.values(values).every(value => !value)) { skippedRows++; continue; }
    checkedRows++;
    const signal = values.signal ?? "";
    if (!signal) add("error", "missing_signal", row, "signal", "信号名为空。");
    else if (signals.has(signal)) add("error", "duplicate_signal", row, "signal", `信号名与第 ${signals.get(signal)} 行重复（索引从 0 开始）。`, signal);
    else signals.set(signal, row);
    const type = values.data_type ?? "";
    if (profile.columns.data_type !== undefined && !type) add("error", "missing_data_type", row, "data_type", "数据类型为空。");
    if (type && profile.allowed_types && !profile.allowed_types.some(allowed => allowed.toLowerCase() === type.toLowerCase())) add("error", "type_not_allowed", row, "data_type", "数据类型不在本次指定的项目类型清单中。", type);
    const typeBounds = bounds(type);
    if (type && !typeBounds && profile.numeric_domain === "raw") { inconclusive = true; add("warning", "unknown_raw_type", row, "data_type", "没有此类型的原始数值边界定义，不能判定取值范围。", type); }
    else if (type && !typeBounds && !profile.allowed_types) { inconclusive = true; add("warning", "unknown_type", row, "data_type", "未识别数据类型；自定义类型需显式提供项目类型清单。", type); }
    if (profile.require_units && !values.unit) add("error", "missing_unit", row, "unit", "本次检查要求填写单位。");
    if (values.unit && profile.allowed_units && !profile.allowed_units.includes(values.unit)) add("error", "unit_not_allowed", row, "unit", "单位不在本次指定的项目单位清单中；未进行单位换算。", values.unit);
    if (profile.columns.direction !== undefined && !values.direction) add("error", "missing_direction", row, "direction", "输入输出方向为空。");
    else if (values.direction && !profile.allowed_directions.some(allowed => allowed.toLowerCase() === values.direction!.toLowerCase())) add("error", "invalid_direction", row, "direction", "输入输出方向不在指定清单中。", values.direction);
    const enumCodes = new Map<string, { label: string; number: Decimal }>(), enumLabels = new Map<string, Decimal>();
    for (const entry of (values.enum_values ?? "").split(/[;；\r\n]+/).map(value => value.trim()).filter(Boolean)) {
      const match = /^(.*?)\s*[:=]\s*(.+)$/.exec(entry);
      const number = match ? decimal(match[1]!.trim()) : null;
      if (!number || number.scale !== 0) { add("error", "invalid_enum", row, "enum_values", "枚举格式应为整数代码=名称，各项用分号或换行分隔。", entry); continue; }
      const code = number.coefficient.toString(), label = match![2]!.trim();
      if (enumCodes.has(code)) add("error", "duplicate_enum_code", row, "enum_values", "枚举代码重复。", entry);
      if (enumLabels.has(label)) add("error", "duplicate_enum_label", row, "enum_values", "枚举名称重复，默认值名称无法唯一定位。", entry);
      enumCodes.set(code, { label, number }); enumLabels.set(label, number);
    }
    const parsed = new Map<Field, Decimal>();
    for (const field of ["minimum", "maximum", "default_value"] as const) {
      const value = values[field]; if (!value) continue;
      const bool = /^(true|false)$/i.test(value) && ["bool", "boolean", "boolean_t"].includes(type.toLowerCase()) ? decimal(value.toLowerCase() === "true" ? "1" : "0") : null;
      const number = decimal(value) ?? (field === "default_value" ? enumLabels.get(value) ?? bool : null);
      if (!number) add("error", "invalid_number", row, field, "无法按明确数值或枚举默认名称解析；未对公式、占位符或单位后缀作推断。", value);
      else parsed.set(field, number);
    }
    const minimum = parsed.get("minimum"), maximum = parsed.get("maximum"), defaultValue = parsed.get("default_value");
    if (minimum && maximum && compare(minimum, maximum) > 0) add("error", "reversed_range", row, "minimum", "最小值大于最大值。");
    if (defaultValue && ((minimum && compare(defaultValue, minimum) < 0) || (maximum && compare(defaultValue, maximum) > 0))) add("error", "default_out_of_range", row, "default_value", "默认值不在给定量程内。", values.default_value);
    if (enumCodes.size && defaultValue && (defaultValue.scale !== 0 || !enumCodes.has(defaultValue.coefficient.toString()))) add("error", "default_not_in_enum", row, "default_value", "默认值未在枚举代码中定义。", values.default_value);
    if (typeBounds && (profile.numeric_domain === "raw" || /^(bool|boolean|boolean_t)$/i.test(type))) {
      const numbers = [...parsed.entries(), ...[...enumCodes.values()].map(entry => ["enum_values", entry.number] as [Field, Decimal])];
      for (const [field, number] of numbers) {
        if ((typeBounds.integer && number.scale !== 0) || compare(number, typeBounds.minimum) < 0 || compare(number, typeBounds.maximum) > 0) add("error", "type_range_violation", row, field, "数值超出明确数据类型的取值范围或不是整数。", values[field]);
      }
    }
    for (const { number } of enumCodes.values()) if ((minimum && compare(number, minimum) < 0) || (maximum && compare(number, maximum) > 0)) {
      add("error", "enum_out_of_range", row, "enum_values", "枚举代码不在给定量程内。", number.coefficient.toString());
    }
  }
  if (checkedRows === 0) { inconclusive = true; add("warning", "no_data_rows", profile.header_rows, null, "没有可完成检查的数据行。"); }
  const errors = issues.filter(issue => issue.severity === "error").length;
  return { status: errors ? "failed" : inconclusive ? "inconclusive" : "passed", checked_rows: checkedRows, skipped_empty_rows: skippedRows,
    error_count: errors, warning_count: issues.length - errors, issues, checked_fields: fields.map(([field]) => field),
    numeric_domain: profile.numeric_domain,
    note: "检查范围由显式列映射和项目清单决定。physical 不按整数存储类型限制物理量程；raw 检查类型有限范围。空数值格不参与数值比较。未验证缩放/偏置、浮点舍入精度、单位等价性、跨表映射或模型接口。" };
}

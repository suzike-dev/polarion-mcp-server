import * as z from "zod/v4";
import { randomUUID } from "node:crypto";
import { requireWriteAccess } from "./context.js";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { advancedTableOperationSchema, planAdvancedTableEdits } from "./advanced-tables.js";
import { createTableWorkbook, planTableWorkbookImport } from "./table-exchange.js";
import { interfaceValidationInputSchema, validateModelInterface } from "./interface-validation.js";
import { ioValidationSchema, validateIoTable } from "./io-validation.js";
import { readHtmlTables } from "./tables.js";
import { sha256Text, stableJson } from "./export.js";
import type { PolarionConfig } from "./types.js";
import type { PolarionSoapClient } from "./soap.js";
const target = { project_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/), work_item_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/), document_location: z.string().min(1).max(500).optional() };
export const tableWorkbookSchema = z.object({ ...target, table_index: z.number().int().min(0).max(500).default(0), output_directory: z.string().max(500).optional() }).strict();
export const complexTableSchema = z.object({ ...target, operations: z.array(advancedTableOperationSchema).max(50).default([]), workbook_path: z.string().max(2000).optional(),
  table_index: z.number().int().min(0).max(500).default(0), io_validation: ioValidationSchema.optional(), execute: z.boolean().default(false),
  expected_digest: z.string().regex(/^[a-f0-9]{64}$/).optional(), confirmation: z.string().max(400).optional() }).strict();
export const modelInterfaceCheckSchema = interfaceValidationInputSchema.omit({ description: true, manifest: true }).extend({ ...target, interface_manifest_path: z.string().min(1).max(2000) });
type Context = { config: PolarionConfig; client: Pick<PolarionSoapClient, "getWorkItem" | "getDocumentWorkItems" | "updateWorkItem"> };
async function source(ctx: Context, input: { project_id: string; work_item_id: string; document_location?: string | undefined }) {
  const item = await ctx.client.getWorkItem(input.project_id, input.work_item_id);
  if (item.id !== input.work_item_id || !item.uri || item.unresolvable) throw new Error("Work item is missing or inaccessible.");
  if (input.document_location) {
    const scope = await ctx.client.getDocumentWorkItems(input.project_id, input.document_location, ["id"]);
    if (!scope.document.uri || scope.document.unresolvable || item.module_uri !== scope.document.uri || scope.items.filter(member => member.id === item.id && member.uri === item.uri && !member.unresolvable).length !== 1) throw new Error("Cannot prove actual document ownership; references do not authorize edits.");
  }
  return { item, source: { project_id: input.project_id, work_item_id: input.work_item_id, description: item.description ?? "", ...(item.updated ? { updated: item.updated } : {}), ...(input.document_location ? { document_location: input.document_location } : {}) } };
}
export async function exportTableWorkbook(ctx: Context, input: z.infer<typeof tableWorkbookSchema>) {
  const read = await source(ctx, input), workbook = createTableWorkbook({ ...read.source, table_index: input.table_index });
  const artifact = await writeExportArtifact({ exportRoot: ctx.config.exportRoot!, outputDirectory: input.output_directory ?? "table-workbooks",
    fileName: `${input.work_item_id}-${input.table_index}-${sha256Text(stableJson(workbook.manifest)).slice(0, 24)}.xlsx`, data: workbook.data, sourceUri: read.item.uri });
  return { artifact, source_hash: workbook.manifest.source_hash, sheets: workbook.sheet_names, next_action: "Edit Data cells in Excel, keep _polarion_meta, then preview polarion_edit_complex_table with workbook_path." };
}
export async function editComplexTable(ctx: Context, input: z.infer<typeof complexTableSchema>) {
  if (input.execute) requireWriteAccess(ctx.config, input.project_id, input.document_location);
  if (Boolean(input.workbook_path) === Boolean(input.operations.length)) throw new Error("Provide either workbook_path or non-empty operations.");
  const read = await source(ctx, input);
  const plan = input.workbook_path ? planTableWorkbookImport({ ...read.source, table_index: input.table_index }, (await readExportArtifact(ctx.config.exportRoot!, input.workbook_path, 20_000_000)).data) :
    planAdvancedTableEdits({ ...read.source, operations: input.operations });
  const validation = input.io_validation ? validateIoTable(readHtmlTables(plan.description), input.io_validation) : null;
  const digest = sha256Text(stableJson({ plan_digest: plan.digest, validation_rules: input.io_validation ?? null })), confirmation = `TABLE_EDIT:${input.project_id}:${input.work_item_id}:${digest}`;
  const preview = await writeExportArtifact({ exportRoot: ctx.config.exportRoot!, outputDirectory: "table-previews", fileName: `${digest}.json`, data: Buffer.from(stableJson({ ...plan, digest, confirmation, validation })) });
  if (!input.execute) return { executed: false, changed: plan.changed, expected_digest: digest, confirmation, preview_artifact: preview, validation,
    change_count: plan.changes.length, ready: Boolean(plan.changed && read.item.updated && (!validation || validation.status === "passed")) };
  if (!read.item.updated || input.expected_digest !== digest || input.confirmation !== confirmation) throw new Error("Table source or preview changed; obtain a fresh digest and confirmation.");
  if (validation && validation.status !== "passed") throw new Error("I/O validation did not pass.");
  if (!plan.changed) return { executed: false, verified: true, changed: false, preview_artifact: preview };
  const directory = `table-writes/${randomUUID()}`;
  const recovery = await writeExportArtifact({ exportRoot: ctx.config.exportRoot!, outputDirectory: directory, fileName: "prepared.json", data: Buffer.from(stableJson({ schema_version: "1.0", kind: "table_write_recovery",
    project_id: input.project_id, work_item_id: input.work_item_id, document_location: input.document_location, digest, expected_updated: read.item.updated,
    before_description: read.source.description, desired_description: plan.description, status: "prepared_not_proof_of_execution" })) });
  try {
    const mutation = await ctx.client.updateWorkItem({ projectId: input.project_id, workItemId: input.work_item_id, description: plan.description, expectedUpdated: read.item.updated });
    const actual = await ctx.client.getWorkItem(input.project_id, input.work_item_id), verified = mutation.verified && !actual.unresolvable && actual.description === plan.description;
    const result = { executed: true, verified, changed: true, preview_artifact: preview, recovery_artifact: recovery };
    await writeExportArtifact({ exportRoot: ctx.config.exportRoot!, outputDirectory: directory, fileName: "outcome.json", data: Buffer.from(stableJson(result)) }); return result;
  } catch (error) { throw new Error(`${error instanceof Error ? error.message : String(error)} Table recovery record: ${recovery.path}`); }
}
export async function checkModelInterface(ctx: Context, input: z.infer<typeof modelInterfaceCheckSchema>) {
  const read = await source(ctx, input), manifest = JSON.parse((await readExportArtifact(ctx.config.exportRoot!, input.interface_manifest_path, 20_000_000)).data.toString("utf8"));
  const { project_id, work_item_id, document_location, interface_manifest_path, ...rules } = input;
  const report = validateModelInterface({ ...rules, description: read.source.description, manifest });
  const artifact = await writeExportArtifact({ exportRoot: ctx.config.exportRoot!, outputDirectory: "interface-validation", fileName: `${report.digest}.json`, data: Buffer.from(stableJson(report)) });
  return { ...report, artifact, project_id, work_item_id, interface_manifest_path, source_updated: read.item.updated, model_read_scope: "provided_static_manifest_not_live_compiled_model" };
}

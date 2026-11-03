import * as z from "zod/v4";
import { createHash } from "node:crypto";
import { Parser } from "htmlparser2";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import { parseSnapshotArtifact } from "./snapshot-diff.js";
import { buildSimulinkRequirementsPackage, createModuleAssetRecoveryPlan } from "./simulink-package.js";
import type { PolarionSoapClient } from "./soap.js";
import { downloadHttpResumable } from "./http-resume.js";
import { attachmentRevisionPath, requireRevisionUri } from "./revisions.js";

export const moduleAssetsSchema = z.object({ snapshot_path: z.string().max(2000), output_directory: z.string().max(500).optional(),
  transport: z.enum(["auto", "rest", "module"]).default("auto"), max_attachment_bytes: z.number().int().min(1).max(1_000_000_000).default(100_000_000),
  max_attachments: z.number().int().min(1).max(1000).default(200) }).strict();

export function validateImageBytes(bytes: Buffer, contentType: string, name: string) {
  if (!bytes.length || /text\/html/i.test(contentType) || /^\s*(?:<!doctype\s+html|<html|<form)/i.test(bytes.subarray(0, 500).toString())) throw new Error("Attachment endpoint returned an empty file or an HTML login/error page.");
  const ext = name.toLowerCase().split(".").at(-1);
  const valid = ext === "png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) :
    ["jpg", "jpeg"].includes(ext ?? "") ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
    ext === "gif" ? /^GIF8[79]a/.test(bytes.subarray(0, 6).toString()) :
    ext === "webp" ? bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP" :
    ext === "svg" ? /<svg\b/.test(bytes.toString()) && !/<!DOCTYPE|<script|\bon\w+\s*=|(?:href|src)\s*=\s*["'](?:https?:|javascript:)/i.test(bytes.toString()) : true;
  if (!valid) throw new Error(`Attachment bytes do not match the expected image format: ${ext}.`);
}

export async function recoverModuleAssets(ctx: { exportRoot: string; instance: string; client: Pick<PolarionSoapClient, "readAttachmentResource"> }, input: z.infer<typeof moduleAssetsSchema>) {
  const raw = await readExportArtifact(ctx.exportRoot, input.snapshot_path, 100_000_000);
  const snapshot = parseSnapshotArtifact(JSON.parse(raw.data.toString("utf8")));
  const revision = snapshot.source.source_revision === "baseline" ? snapshot.source.baseline_revision : undefined;
  if (snapshot.source.source_revision === "baseline") {
    if (!revision) throw new Error("Historical snapshot is missing its repository revision.");
    requireRevisionUri(snapshot.document.uri, revision);
  }
  const plan = createModuleAssetRecoveryPlan(buildSimulinkRequirementsPackage(snapshot, []));
  // Document-level content can contain images outside any work-item fragment.
  const found = new Set(plan.expected_assets.map(asset => asset.file_name));
  const parser = new Parser({ onopentag(tag, attrs) {
    if (tag !== "img" || !attrs.src?.startsWith("attachment:")) return;
    const name = decodeURIComponent(attrs.src.slice("attachment:".length));
    if (!name || /[\\/\x00-\x1f]/.test(name)) throw new Error("Module image reference is not a plain attachment identifier.");
    if (!found.has(name)) { found.add(name); plan.expected_assets.push({ file_name: name, reference_count: 1, work_item_ids: [], source_tokens: [attrs.src], module_attachment_path: "" }); }
  } }, { decodeEntities: true });
  parser.end(snapshot.document.home_page_content ?? "");
  if (plan.expected_assets.length > input.max_attachments) throw new Error("Module attachments exceed the configured count limit.");
  const slash = snapshot.source.document_location.lastIndexOf("/");
  if (slash < 1) throw new Error("Document location requires space/documentName for attachment retrieval.");
  const project = encodeURIComponent(snapshot.source.project_id), space = encodeURIComponent(snapshot.source.document_location.slice(0, slash)), document = encodeURIComponent(snapshot.source.document_location.slice(slash + 1));
  const assets: Array<Record<string, unknown>> = [], failures: Array<Record<string, unknown>> = []; let total = 0;
  for (const expected of plan.expected_assets) {
    const encoded = encodeURIComponent(expected.file_name);
    const routes = input.transport === "module" ? ["module"] : input.transport === "rest" ? ["rest"] : ["rest", "module"];
    let obtained = false; const attempts: Array<{ transport: string; status: number }> = [];
    for (const transport of routes) {
      const path = attachmentRevisionPath(transport === "rest" ? `/rest/v1/projects/${project}/spaces/${space}/documents/${document}/attachments/${encoded}/content` :
        `/module-attachment/${project}/${snapshot.source.document_location.split("/").map(encodeURIComponent).join("/")}/${encoded}`, revision);
      try {
        const response = await downloadHttpResumable({ exportRoot: ctx.exportRoot, identity: `${ctx.instance}${path}:${sha256Text(stableJson(snapshot))}`,
          path, maxBytes: input.max_attachment_bytes - total, client: ctx.client });
        attempts.push({ transport, status: response.status });
        if (response.status !== 200) continue;
        validateImageBytes(response.data, response.contentType, expected.file_name);
        const extension = expected.file_name.match(/\.[A-Za-z0-9]{1,10}$/)?.[0] ?? ".bin";
        const artifact = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: input.output_directory ?? "module-assets",
          fileName: `${sha256Text(`${snapshot.source.project_id}/${snapshot.source.document_location}/${expected.file_name}`).slice(0, 20)}-${createHash("sha256").update(response.data).digest("hex").slice(0, 12)}${extension}`,
          data: response.data, sourceUri: `${ctx.instance}${path}` });
        total += artifact.bytes; obtained = true;
        assets.push({ ...artifact, file_name: expected.file_name, artifact_file_name: artifact.file_name, project_id: snapshot.source.project_id,
          document_location: snapshot.source.document_location, source_tokens: expected.source_tokens, transport, etag: response.etag, transfer: response.transfer,
          source_revision: snapshot.source.source_revision, ...(revision ? { baseline_revision: revision } : {}), source_snapshot_sha256: sha256Text(stableJson(snapshot)) }); break;
      } catch (error) { failures.push({ file_name: expected.file_name, transport, reason: error instanceof Error ? error.message : String(error) }); }
    }
    if (!obtained) failures.push({ file_name: expected.file_name, attempts, reason: "No supported authenticated attachment endpoint produced verified bytes." });
  }
  const data = { schema_version: "1.0", source: snapshot.source, instance: ctx.instance, source_snapshot_sha256: sha256Text(stableJson(snapshot)),
    status: assets.length === plan.expected_assets.length ? "complete" : "partial", expected_count: plan.expected_assets.length, recovered_count: assets.length, bytes: total, assets, failures,
    freshness: revision ? "fixed_repository_revision" : "HEAD_attachment_read_not_atomic_with_source_snapshot" };
  const manifest = await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: input.output_directory ?? "module-assets",
    fileName: `module-assets-${sha256Text(stableJson(data))}.json`, data: Buffer.from(stableJson(data)) });
  return { ...data, manifest_artifact: manifest, next_action: "Pass manifest_artifact.path as module_asset_manifest_path to the requirements package tool." };
}

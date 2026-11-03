import { createHash } from "node:crypto";
import * as z from "zod/v4";
import { ArtifactSizeLimitError, readExportArtifact, resolveExportDirectory, safeArtifactName, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import type { DocumentSnapshot } from "./export.js";
import type { PolarionExportArtifact } from "./types.js";

const receiptSchema = z.object({ schema_version: z.literal("1.0"), source_digest: z.string().regex(/^[a-f0-9]{64}$/),
  step_key: z.string().regex(/^[a-f0-9]{64}$/), file_name: z.string(), bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

export class ExportSlicePaused extends Error {
  constructor() { super("Attachment download budget reached; resume the same run to reuse completed files."); }
}
class ExportCacheError extends Error {
  constructor(public readonly code: "source_changed" | "cache_integrity_failed" | "cache_artifact_missing", message: string) { super(message); }
}
export interface AttachmentBudget { limit: number; attempted: number; downloaded: number; reused: number; }

export async function createExportCache(input: {
  exportRoot: string; outputDirectory?: string | undefined; instance: string; snapshot: DocumentSnapshot;
}) {
  const directory = input.outputDirectory?.replace(/[\\/]+$/g, "") || ".";
  const identity = sha256Text(stableJson({ instance: input.instance, project: input.snapshot.source.project_id, location: input.snapshot.source.document_location }));
  const stateDirectory = `${directory}/.export-state/${identity}`;
  const sourceDigest = sha256Text(stableJson(input.snapshot));
  try {
    await writeExportArtifact({ exportRoot: input.exportRoot, outputDirectory: stateDirectory, fileName: "source.json",
      data: Buffer.from(stableJson({ schema_version: "1.0", identity, source_digest: sourceDigest, source: input.snapshot.source })) });
  } catch (error: unknown) {
    if (error instanceof Error && error.message.includes("拒绝覆盖")) throw new ExportCacheError("source_changed", "Export source changed since the checkpoint. Use a new run_id or output_directory; old and new HEAD content must not be mixed.");
    throw error;
  }

  return {
    source_digest: sourceDigest,
    async step(step: {
      key: unknown; fileName: string; subdirectory?: string | undefined; sourceUri?: string | undefined;
      maxBytes: number; generate: () => Promise<Buffer>; beforeGenerate?: (() => void) | undefined;
    }): Promise<{ artifact: PolarionExportArtifact; data: Buffer; cache_hit: boolean }> {
      const targetDirectory = step.subdirectory ? `${directory}/${step.subdirectory}` : directory;
      safeArtifactName(step.fileName);
      await resolveExportDirectory(input.exportRoot, targetDirectory);
      const stepKey = sha256Text(stableJson({ key: step.key, file_name: step.fileName, subdirectory: step.subdirectory ?? "" }));
      const receiptName = `${stepKey}.json`;
      let receiptBytes: Buffer | undefined;
      try { receiptBytes = (await readExportArtifact(input.exportRoot, `${stateDirectory}/${receiptName}`, 10000)).data; }
      catch (error: unknown) {
        if (error instanceof ArtifactSizeLimitError) throw new ExportCacheError("cache_integrity_failed", "Export checkpoint exceeds the supported record size.");
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      if (receiptBytes) {
        let receipt: z.infer<typeof receiptSchema>;
        try { receipt = receiptSchema.parse(JSON.parse(receiptBytes.toString("utf8"))); }
        catch { throw new ExportCacheError("cache_integrity_failed", "Export checkpoint is malformed; preserve it for inspection and use a new output directory."); }
        if (receipt.source_digest !== sourceDigest || receipt.step_key !== stepKey || receipt.file_name !== step.fileName) throw new ExportCacheError("cache_integrity_failed", "Export checkpoint does not match the source or artifact step.");
        if (receipt.bytes > step.maxBytes) throw new ArtifactSizeLimitError(receipt.bytes, step.maxBytes);
        // Only the expected output path is read; a checkpoint cannot redirect the reader.
        let existing;
        try { existing = await readExportArtifact(input.exportRoot, `${targetDirectory}/${step.fileName}`, receipt.bytes); }
        catch (error: unknown) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ExportCacheError("cache_artifact_missing", "A completed export artifact is missing. Use a new output directory to rebuild it.");
          if (error instanceof ArtifactSizeLimitError) throw new ExportCacheError("cache_integrity_failed", "Export cache integrity check failed: artifact size exceeds its completed record.");
          throw error;
        }
        const actualHash = createHash("sha256").update(existing.data).digest("hex");
        if (existing.data.byteLength !== receipt.bytes || actualHash !== receipt.sha256) throw new ExportCacheError("cache_integrity_failed", "Export cache integrity check failed. Preserve the modified artifact and use a new output directory.");
        return { data: existing.data, cache_hit: true, artifact: { path: existing.path, file_name: step.fileName,
          bytes: receipt.bytes, sha256: receipt.sha256, reused: true, ...(step.sourceUri ? { source_uri: step.sourceUri } : {}) } };
      }
      step.beforeGenerate?.();
      const data = await step.generate();
      if (data.byteLength > step.maxBytes) throw new Error(`Artifact exceeds the remaining byte limit ${step.maxBytes}.`);
      const artifact = await writeExportArtifact({ exportRoot: input.exportRoot, outputDirectory: targetDirectory,
        fileName: step.fileName, data, sourceUri: step.sourceUri });
      // Publish the receipt last. A crash before this point may cause one re-download,
      // but never treats an unverified existing file as a completed download.
      await writeExportArtifact({ exportRoot: input.exportRoot, outputDirectory: stateDirectory, fileName: receiptName,
        data: Buffer.from(stableJson({ schema_version: "1.0", source_digest: sourceDigest, step_key: stepKey,
          file_name: step.fileName, bytes: artifact.bytes, sha256: artifact.sha256 })) });
      return { artifact, data, cache_hit: false };
    }
  };
}

/** Completed documents are skipped only after their recorded local artifacts still match. */
export async function verifyCompletedArtifacts(exportRoot: string, artifacts: unknown): Promise<number> {
  const records = new Map<string, { path: string; sha256: string; bytes: number }>();
  function visit(value: unknown, depth = 0) {
    if (depth > 8) throw new ExportCacheError("cache_integrity_failed", "Artifact manifest nesting exceeds supported depth.");
    if (Array.isArray(value)) { for (const child of value) visit(child, depth + 1); return; }
    if (!value || typeof value !== "object") return;
    const object = value as Record<string, unknown>;
    if (typeof object.path === "string" && "sha256" in object) {
      const record = z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.number().int().nonnegative() }).parse(object);
      const previous = records.get(record.path);
      if (previous && (previous.sha256 !== record.sha256 || previous.bytes !== record.bytes)) throw new ExportCacheError("cache_integrity_failed", "Artifact manifest contains conflicting hashes for one file.");
      records.set(record.path, record);
      return;
    }
    for (const key of ["artifacts", "attachment_artifacts", "evidence", "report", "report_artifacts"]) if (key in object) visit(object[key], depth + 1);
  }
  visit(artifacts);
  if (!records.size) throw new ExportCacheError("cache_integrity_failed", "Completed document has no verifiable artifact records.");
  for (const record of records.values()) {
    let file;
    try { file = await readExportArtifact(exportRoot, record.path, Math.min(record.bytes, 1_000_000_000)); }
    catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ExportCacheError("cache_artifact_missing", "A completed document artifact is missing; use a new run_id to rebuild.");
      if (error instanceof ArtifactSizeLimitError) throw new ExportCacheError("cache_integrity_failed", "Completed document artifact failed its checksum: file size exceeds its recorded limit.");
      throw error;
    }
    if (file.data.byteLength !== record.bytes || createHash("sha256").update(file.data).digest("hex") !== record.sha256) throw new ExportCacheError("cache_integrity_failed", "Completed document artifact failed its checksum; no completed document was downloaded again.");
  }
  return records.size;
}

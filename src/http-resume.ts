import { createHash } from "node:crypto";
import * as z from "zod/v4";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import type { PolarionSoapClient } from "./soap.js";
const chunkSchema = z.object({ offset: z.number().int().nonnegative(), bytes: z.number().int().positive(), total: z.number().int().positive(),
  etag: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

export async function downloadHttpResumable(input: { exportRoot: string; identity: string; path: string; maxBytes: number;
  client: Pick<PolarionSoapClient, "readAttachmentResource">; chunkBytes?: number }) {
  const directory = `http-resume/${sha256Text(input.identity)}`, chunks: Buffer[] = [];
  const chunkSize = input.chunkBytes ?? 1_048_576; let offset = 0, total: number | undefined, etag: string | undefined, reused = 0, downloaded = 0;
  while (total === undefined || offset < total) {
    let saved: z.infer<typeof chunkSchema> | undefined;
    try { saved = chunkSchema.parse(JSON.parse((await readExportArtifact(input.exportRoot, `${directory}/${offset}.json`, 10000)).data.toString("utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    if (saved) {
      if (saved.offset !== offset || saved.total > input.maxBytes || (etag && saved.etag !== etag) || (total && saved.total !== total)) throw new Error("HTTP resume record does not match the saved file version or byte limit.");
      const bytes = (await readExportArtifact(input.exportRoot, `${directory}/${offset}-${saved.sha256}.bin`, saved.bytes)).data;
      if (bytes.length !== saved.bytes || createHash("sha256").update(bytes).digest("hex") !== saved.sha256 || offset + bytes.length > saved.total) throw new Error("HTTP resume chunk integrity mismatch.");
      total = saved.total; etag = saved.etag; offset += bytes.length; chunks.push(bytes); reused++; continue;
    }
    const response = await input.client.readAttachmentResource(input.path, input.maxBytes, { start: offset, end: Math.min(input.maxBytes - 1, offset + chunkSize - 1), ...(etag ? { etag } : {}) });
    downloaded++;
    if (response.status === 200) {
      if (offset) throw new Error("HTTP source changed or stopped honoring Range; preserve partial files and start a new snapshot/output scope.");
      return { ...response, transfer: { mode: "whole_file", chunks_reused: 0, requests: downloaded } };
    }
    if (response.status !== 206) return { ...response, transfer: { mode: "unsupported_or_denied", chunks_reused: reused, requests: downloaded } };
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.contentRange ?? "");
    if (!range || !response.data.length || Number(range[1]) !== offset || Number(range[2]) - offset + 1 !== response.data.length || Number(range[3]) > input.maxBytes || Number(range[2]) >= Number(range[3])) throw new Error("Invalid Content-Range or attachment byte limit exceeded.");
    if (!response.etag || response.etag.startsWith("W/")) {
      if (offset) throw new Error("HTTP resume requires a stable strong ETag.");
      const whole = await input.client.readAttachmentResource(input.path, input.maxBytes);
      if (whole.status !== 200) throw new Error("Server cannot provide a verifiable whole file without Range.");
      return { ...whole, transfer: { mode: "whole_file_without_strong_etag", chunks_reused: 0, requests: downloaded + 1 } };
    }
    if ((etag && response.etag !== etag) || (total && Number(range[3]) !== total)) throw new Error("HTTP attachment source version changed during transfer.");
    total = Number(range[3]); etag = response.etag;
    const artifact = await writeExportArtifact({ exportRoot: input.exportRoot, outputDirectory: directory,
      fileName: `${offset}-${createHash("sha256").update(response.data).digest("hex")}.bin`, data: response.data });
    await writeExportArtifact({ exportRoot: input.exportRoot, outputDirectory: directory, fileName: `${offset}.json`,
      data: Buffer.from(stableJson({ offset, bytes: artifact.bytes, total, etag, sha256: artifact.sha256 })) });
    offset += response.data.length; chunks.push(response.data);
  }
  return { status: 200, data: Buffer.concat(chunks), contentType: "application/octet-stream", etag: etag ?? null, contentRange: null,
    transfer: { mode: "verified_ranges", chunks_reused: reused, requests: downloaded } };
}

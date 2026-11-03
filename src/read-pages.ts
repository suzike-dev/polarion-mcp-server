import * as z from "zod/v4";
import { readExportArtifact, writeExportArtifact } from "./artifacts.js";
import { sha256Text, stableJson } from "./export.js";
import type { PolarionSoapClient } from "./soap.js";

export const readPageSchema = z.object({
  project_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/).optional(),
  document_location: z.string().min(1).max(500).optional(),
  query: z.string().min(1).max(4000).optional(),
  fields: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_.]*$/)).min(1).max(40).default(["id", "title", "type", "status", "updated", "module"]),
  sort: z.string().regex(/^[A-Za-z][A-Za-z0-9_. ~-]{0,100}$/).default("id"),
  page_size: z.number().int().min(1).max(100).default(30),
  max_items: z.number().int().min(1).max(20000).default(5000),
  cursor: z.string().max(2000).optional()
}).strict();
const cursorSchema = z.object({ version: z.literal(1), id: z.string().regex(/^[a-f0-9]{64}$/), offset: z.number().int().min(0) }).strict();

export async function readWorkItemsPage(ctx: { exportRoot: string; instance: string; client: Pick<PolarionSoapClient, "getDocumentWorkItems" | "queryWorkItemsPage"> }, input: z.infer<typeof readPageSchema>) {
  let snapshot: { instance: string; captured_at: string; source: { project_id: string; document_location?: string; query?: string; fields: string[]; sort: string };
    total_reported: number; items: unknown[]; completeness: string; freshness: string };
  let id: string, offset = 0;
  if (input.cursor) {
    const cursor = cursorSchema.parse(JSON.parse(Buffer.from(input.cursor, "base64url").toString("utf8")));
    const bytes = (await readExportArtifact(ctx.exportRoot, `read-pages/${cursor.id}.json`, 100_000_000)).data;
    if (sha256Text(bytes.toString("utf8")) !== cursor.id) throw new Error("Read page snapshot checksum mismatch; start a new traversal.");
    snapshot = JSON.parse(bytes.toString("utf8")); id = cursor.id; offset = cursor.offset;
    if (snapshot.instance !== ctx.instance) throw new Error("Cursor belongs to another Polarion instance.");
    if ((input.project_id && input.project_id !== snapshot.source.project_id) ||
        (input.document_location && input.document_location !== snapshot.source.document_location) ||
        (input.query && input.query !== snapshot.source.query)) throw new Error("Cursor scope differs from the requested source.");
    if (offset > snapshot.items.length) throw new Error("Cursor is outside its captured result set.");
  } else {
    if (!input.project_id || Boolean(input.query) === Boolean(input.document_location)) throw new Error("First page requires project_id and exactly one of query or document_location.");
    const fields = [...new Set(["id", ...input.fields])];
    const source = { project_id: input.project_id, fields, sort: input.sort,
      ...(input.document_location ? { document_location: input.document_location } : { query: input.query! }) };
    let items: unknown[], total: number;
    if (input.document_location) {
      const result = await ctx.client.getDocumentWorkItems(input.project_id, input.document_location, fields);
      if (result.document.unresolvable || !result.document.uri) throw new Error("Document is missing or inaccessible.");
      items = result.items.slice(0, input.max_items); total = result.items.length;
    } else {
      const result = await ctx.client.queryWorkItemsPage(input.project_id, input.query!, input.sort, fields, 0, input.max_items);
      items = result.items; total = result.total;
    }
    snapshot = { instance: ctx.instance, captured_at: new Date().toISOString(), source, total_reported: total, items,
      completeness: total === items.length ? "captured_reported_set" : "truncated",
      freshness: "captured_HEAD_read_not_atomic_baseline" };
    const content = stableJson(snapshot); id = sha256Text(content);
    await writeExportArtifact({ exportRoot: ctx.exportRoot, outputDirectory: "read-pages", fileName: `${id}.json`, data: Buffer.from(content) });
  }
  const items = snapshot.items.slice(offset, offset + input.page_size), end = offset + items.length;
  return { source: snapshot.source, captured_at: snapshot.captured_at, freshness: snapshot.freshness, completeness: snapshot.completeness,
    total_reported: snapshot.total_reported, captured_count: snapshot.items.length, returned_count: items.length, offset, items,
    next_cursor: end < snapshot.items.length ? Buffer.from(JSON.stringify({ version: 1, id, offset: end })).toString("base64url") : null,
    exhausted_captured_set: end === snapshot.items.length, source_complete: snapshot.completeness === "captured_reported_set",
    snapshot_path: `read-pages/${id}.json`, snapshot_sha256: id, network_read: !input.cursor,
    note: "续页读取同一份已保存结果，不重新访问源端；刷新时省略 cursor。截断结果不可当作全部命中。" };
}

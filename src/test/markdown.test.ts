import assert from "node:assert/strict";
import test from "node:test";
import { buildEvidenceReport, renderEvidenceMarkdown } from "../evidence.js";
import { renderDocumentDocx, validateDocx } from "../docx.js";
import { makeDocumentSnapshot, renderSnapshotHtml } from "../export.js";
import { htmlToMarkdown, renderDocumentMarkdown, sanitizePolarionHtml, validateMarkdown } from "../markdown.js";
import type { MarkdownAsset } from "../markdown.js";
import type { PolarionDocument, PolarionWorkItem } from "../types.js";

const asset: MarkdownAsset = {
  work_item_id: "REQ-1", attachment_id: "att-1", original_file_name: "diagram.png",
  mime_type: "image/png", relative_path: "assets/REQ-1/att-1-diagram.png", bytes: 10, sha256: "a".repeat(64)
};

const item: PolarionWorkItem = {
  id: "REQ-1", title: "温控需求", type: "requirement", status: "released", outline_number: "1.2",
  description: '<p>控制器应保持温度。</p><table><tr><th rowspan="2">信号</th><th colspan="2">范围</th></tr><tr><th>最小</th><th>最大</th></tr><tr><td>T</td><td>-40</td><td>85</td></tr></table><img src="attachment/att-1/diagram.png" alt="框图"><script>alert(1)</script>',
  uri: "subterra:wi:req-1", updated: "2026-08-30T00:00:00Z",
  assignees: [], comments: [], approvals: [], hyperlinks: [], linked_work_items: [], custom_fields: [],
  attachments: [{ id: "att-1", file_name: "diagram.png", length: 10 }]
};
const document: PolarionDocument = { title: "软件需求", module_location: "Design/SWR", uri: "subterra:module:swr", updated: "2026-08-30T00:00:00Z" };

test("HTML sanitization removes executable content and Markdown expands merged tables", () => {
  assert.doesNotMatch(sanitizePolarionHtml('<a href="javascript:alert(1)" onclick="x()">x</a><script>x</script>'), /javascript:|onclick|script/i);
  const markdown = htmlToMarkdown(item.description!, { assets: [asset], profile: "obsidian_swrs_wiki" });
  assert.match(markdown, /\| 信号 \| 范围 \| 范围 \|/);
  assert.match(markdown, /\| 信号 \| 最小 \| 最大 \|/);
  assert.match(markdown, /!\[\[assets\/REQ-1\/att-1-diagram\.png\|框图\]\]/);
  assert.doesNotMatch(markdown, /alert\(1\)/);
});

test("safe colors and scientific subscript or superscript survive Markdown conversion", () => {
  const markdown = htmlToMarkdown('<span style="color:#ff0000;background-image:url(javascript:bad)">告警</span> CO<sub>2</sub> x<sup>2</sup>');
  assert.match(markdown, /<span style="color:#ff0000">告警<\/span>/);
  assert.match(markdown, /CO<sub>2<\/sub>/);
  assert.match(markdown, /x<sup>2<\/sup>/);
  assert.doesNotMatch(markdown, /background-image|javascript:/);
});

test("document Markdown carries frontmatter, trace markers and passes quality validation", () => {
  const snapshot = makeDocumentSnapshot({ projectId: "P1", documentLocation: "Design/SWR", document, workItems: [item] });
  const markdown = renderDocumentMarkdown(snapshot, { profile: "obsidian_swrs_wiki", assets: [asset] });
  const quality = validateMarkdown(markdown, {
    expectedWorkItemIds: ["REQ-1"], availableAssetPaths: [asset.relative_path], requireFrontmatter: true
  });
  assert.match(markdown, /^---\n/);
  assert.match(markdown, /<!-- polarion-work-item:REQ-1 -->/);
  assert.equal(quality.work_item_coverage, 1);
  assert.equal(quality.heading_level_jumps, 0);
  assert.equal(quality.table_count, 1);
  assert.equal(quality.inconsistent_table_rows, 0);
  assert.equal(quality.broken_image_references.length, 0);
  assert.equal(quality.passed, true);
});

test("offline HTML rewrites downloaded images to local assets and blocks scripts", () => {
  const snapshot = makeDocumentSnapshot({ projectId: "P1", documentLocation: "Design/SWR", document, workItems: [item] });
  const html = renderSnapshotHtml(snapshot, [asset]);
  assert.match(html, /src="assets\/REQ-1\/att-1-diagram\.png"/);
  assert.match(html, /img-src 'self' data:/);
  assert.doesNotMatch(html, /<script|alert\(1\)/);
});

test("Markdown quality reports missing work items, broken images and malformed tables", () => {
  const quality = validateMarkdown("# T\n\n| A | B |\n| --- | --- |\n| one |\n\n![[missing.png]]\n", {
    expectedWorkItemIds: ["REQ-9"], availableAssetPaths: [], requireFrontmatter: true
  });
  assert.equal(quality.passed, false);
  assert.equal(quality.work_item_coverage, 0);
  assert.equal(quality.inconsistent_table_rows, 1);
  assert.deepEqual(quality.broken_image_references, ["missing.png"]);
  assert.ok(quality.warnings.includes("frontmatter_missing_or_unclosed"));
});

test("Markdown quality parses standard image titles without treating them as paths", () => {
  const markdown = "---\ntitle: T\n---\n# T\n![示意图](assets/REQ-1/diagram.png \"附件标题\")\n";
  const quality = validateMarkdown(markdown, {
    availableAssetPaths: ["assets/REQ-1/diagram.png"]
  });
  assert.equal(quality.passed, true);
  assert.deepEqual(quality.broken_image_references, []);
});

test("evidence report validates formats and renders a hash inventory", () => {
  const report = buildEvidenceReport({
    generatedAt: "2026-08-30T00:00:00Z", projectId: "P1", documentLocation: "Design/SWR",
    artifacts: [
      { path: "snapshot.json", bytes: Buffer.from('{"counts":{"work_items":1,"attachments":1}}') },
      { path: "document.pdf", bytes: Buffer.from("%PDF-test") },
      { path: "bad.pdf", bytes: Buffer.from("not-pdf") }
    ]
  });
  assert.equal(report.counts.valid_artifacts, 2);
  assert.equal(report.counts.invalid_artifacts, 1);
  assert.equal(report.counts.work_items, 1);
  assert.match(renderEvidenceMarkdown(report), /SHA-256/);
});

test("DOCX export produces a valid Open XML package with tables and embedded images", async () => {
  const snapshot = makeDocumentSnapshot({
    projectId: "P1", documentLocation: "Design/SWR", document,
    workItems: [{ ...item, description: '<p>正文</p><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><img src="diagram.png" alt="框图">' }]
  });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const docx = await renderDocumentDocx(snapshot, [{ ...asset, original_file_name: "diagram.png", data: png }]);
  const validation = validateDocx(docx);
  assert.equal(validation.valid, true);
  assert.ok(validation.embedded_image_count >= 1);
  const evidence = buildEvidenceReport({ generatedAt: "2026-08-30T00:00:00Z", artifacts: [{ path: "document.docx", bytes: docx }] });
  assert.equal(evidence.artifacts[0]?.validation, "docx_openxml_valid");
});

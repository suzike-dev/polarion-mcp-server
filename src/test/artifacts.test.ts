import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readExportArtifact, writeExportArtifact } from "../artifacts.js";

test("artifact reuse rejects a final-file symlink outside the export root", async context => {
  const temp = await mkdtemp(join(tmpdir(), "polarion-artifact-file-link-"));
  try {
    const root = join(temp, "root"), outside = join(temp, "outside.json");
    await mkdir(root); await writeFile(outside, "{}");
    try { await symlink(outside, join(root, "data.json"), "file"); }
    catch (error) {
      if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") { context.skip("File symlinks require Windows developer mode; Linux CI covers this path."); return; }
      throw error;
    }
    await assert.rejects(writeExportArtifact({ exportRoot: root, fileName: "data.json", data: Buffer.from("{}") }), /符号链接离开/);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test("artifact reads accept the configured root alias but still reject nested junction escapes", async () => {
  const temp = await mkdtemp(join(tmpdir(), "polarion-artifact-alias-"));
  try {
    const root = join(temp, "actual"), alias = join(temp, "alias"), outside = join(temp, "outside");
    await mkdir(root); await mkdir(outside);
    await symlink(root, alias, process.platform === "win32" ? "junction" : "dir");
    const artifact = await writeExportArtifact({ exportRoot: alias, fileName: "data.json", data: Buffer.from("{}") });
    assert.equal((await readExportArtifact(alias, join(alias, "data.json"))).data.toString(), "{}");
    assert.equal((await readExportArtifact(alias, artifact.path)).data.toString(), "{}");
    await writeFile(join(outside, "data.json"), "outside");
    await symlink(outside, join(root, "escape"), process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(readExportArtifact(alias, join(alias, "escape", "data.json")), /符号链接离开/);
    await assert.rejects(writeExportArtifact({ exportRoot: alias, outputDirectory: "escape/should-not-exist/deeper", fileName: "x.json", data: Buffer.from("{}") }), /符号链接离开/);
    await assert.rejects(stat(join(outside, "should-not-exist")), { code: "ENOENT" });
  } finally { await rm(temp, { recursive: true, force: true }); }
});

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
function git(args) {
  try { return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim(); }
  catch { return null; }
}
const digest = createHash("sha256");
async function hashDirectory(directory) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await hashDirectory(path);
    else if (entry.name.endsWith(".js")) {
      digest.update(relative(root, path).replaceAll("\\", "/") + "\0");
      digest.update(await readFile(path));
      digest.update("\0");
    }
  }
}
await hashDirectory(join(root, "dist"));
const metadata = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const index = await readFile(join(root, "src", "index.ts"), "utf8");
const toolNames = [...index.matchAll(/server\.registerTool\(\s*"([a-z_]+)"/g)].map(match => match[1]).sort();
if (toolNames.length === 0 || new Set(toolNames).size !== toolNames.length) throw new Error("Invalid build tool inventory.");
const status = git(["status", "--porcelain", "--untracked-files=normal"]);
await writeFile(join(root, "dist", "build-info.json"), JSON.stringify({
  schema_version: "1.0", package_version: metadata.version,
  git_commit: git(["rev-parse", "HEAD"]),
  source_tags: (git(["tag", "--points-at", "HEAD"]) ?? "").split(/\r?\n/).filter(Boolean),
  source_modified: status === null ? null : status.length > 0,
  compiled_js_sha256: digest.digest("hex"),
  built_at: new Date().toISOString(), tool_names: toolNames
}, null, 2) + "\n");

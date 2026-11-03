import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const ignored = new Set([".git", "node_modules", "coverage", "work", "tmp", "temp"]);
// Scan the release sources, including untracked additions, but not ignored local evidence.
// Extracted release archives have no Git metadata: scan their entire payload instead.
let sourcePaths;
try {
  await stat(join(root, ".git"));
  sourcePaths = new Set(execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const textExtensions = new Set([".ts", ".js", ".mjs", ".m", ".json", ".md", ".yml", ".yaml", ".ps1", ".toml", ".svg", ".example", ""]);
const findings = [];

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const path = join(directory, entry.name);
    const relativePath = relative(root, path).replaceAll("\\", "/");
    if (sourcePaths && !sourcePaths.has(relativePath) && ![...sourcePaths].some((source) => source.startsWith(`${relativePath}/`))) continue;
    if (entry.isDirectory()) {
      await walk(path);
      continue;
    }
    if ((await stat(path)).size > 2_000_000) continue;
    const extension = entry.name.includes(".") ? `.${entry.name.split(".").pop()}` : "";
    if (!textExtensions.has(extension)) continue;
    const text = await readFile(path, "utf8");
    const rules = [
      ["private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
      ["GitHub token", /gh[opusr]_[A-Za-z0-9]{20,}/],
      ["OpenAI-style token", /sk-[A-Za-z0-9_-]{20,}/],
      ["credential JSON", /"(?:password|accessToken|token)"\s*:\s*"(?!dummy|secret|example|\$\{)[^"\n]{8,}"/i],
      ["user-specific Windows path", /[A-Za-z]:[\\/]Users[\\/](?!USERNAME|user|example)[^\\/\s"']+/i]
    ];
    for (const [label, pattern] of rules) {
      if (pattern.test(text)) findings.push(`${relative(root, path)}: ${label}`);
    }
  }
}

await walk(root);
if (findings.length) throw new Error(`Potential secret or local path found:\n${findings.join("\n")}`);
process.stdout.write("SECURITY_SCAN_OK\n");

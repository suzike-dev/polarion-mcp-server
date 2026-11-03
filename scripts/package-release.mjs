import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const root = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const build = JSON.parse(await readFile(join(root, "dist/build-info.json"), "utf8"));
if (build.package_version !== pkg.version) throw new Error("Build version differs from package.json; rebuild first.");
const entries = new Map();
const sha256 = data => createHash("sha256").update(data).digest("hex");
async function add(path) {
  const info = await lstat(path).catch(error => { if (error.code === "ENOENT") return null; throw error; });
  if (!info) return;
  if (info.isSymbolicLink()) throw new Error("Release cannot contain symbolic links.");
  if (info.isDirectory()) { for (const name of (await readdir(path)).sort()) await add(join(path, name)); return; }
  if (!info.isFile()) throw new Error("Release contains a non-regular file.");
  const name = relative(root, path).replaceAll("\\", "/");
  if (name.startsWith("../") || /(?:^|\/)(?:\.git|\.env[^/]*|node_modules|work|credentials\.json)(?:\/|$)/i.test(name)) throw new Error(`Forbidden release entry: ${name}`);
  entries.set(name, await readFile(path));
}
for (const name of ["package.json", ...pkg.files]) await add(resolve(root, name));
const ordered = [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const manifest = { schema_version: "1.0", package: pkg.name, version: pkg.version,
  compiled_js_sha256: build.compiled_js_sha256, tool_count: build.tool_names.length,
  files: ordered.map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha256(bytes) })) };
entries.set("release-manifest.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n"));
const archive = Buffer.from(zipSync(Object.fromEntries(entries), { level: 9, mtime: new Date(1980, 0, 1) }));
const destination = join(root, "work", "releases", `${pkg.name}-${pkg.version}.zip`);
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, archive);
await writeFile(`${destination}.sha256`, `${sha256(archive)}  ${pkg.name}-${pkg.version}.zip\n`);
console.log(JSON.stringify({ path: destination, bytes: archive.length, sha256: sha256(archive), files: entries.size, tools: build.tool_names.length }));

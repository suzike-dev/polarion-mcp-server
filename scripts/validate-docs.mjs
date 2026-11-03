import { readFile, readdir, access } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const index = await readFile(resolve(root, "src/index.ts"), "utf8");
const names = [...index.matchAll(/server\.registerTool\(\s*"([a-z_]+)"/g)].map(m => m[1]).sort();
const reference = await readFile(resolve(root, "docs/TOOL-SCHEMAS.md"), "utf8");
const documented = [...reference.matchAll(/^## (polarion_\w+)$/gm)].map(m => m[1]).sort();
if (JSON.stringify(names) !== JSON.stringify(documented) || !reference.includes(`版本 ${pkg.version}`)) throw new Error("Tool reference is stale; regenerate it from the built MCP.");
const files = ["README.md", ...(await readdir(resolve(root, "docs"))).filter(n=>n.endsWith(".md")).map(n=>`docs/${n}`)];
for (const file of files) {
  const text = await readFile(resolve(root, file), "utf8");
  for (const match of text.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].split("#")[0];
    if (!target || /^[a-z]+:|^\/\//i.test(target)) continue;
    await access(resolve(dirname(resolve(root, file)), decodeURIComponent(target)));
  }
}
const readme = await readFile(resolve(root, "README.md"), "utf8");
if (!readme.includes(pkg.version) || /suzike\/polarion-mcp-server|1\.10\.0-rc/.test(readme)) throw new Error("README release identity is stale.");
console.log(`DOCS_VALIDATION_OK files=${files.length} tools=${names.length} version=${pkg.version}`);

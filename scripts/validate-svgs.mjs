import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { XMLValidator } from "fast-xml-parser";

const imageDir = new URL("../docs/images/", import.meta.url);
const names = (await readdir(imageDir)).filter((name) => name.endsWith(".svg")).sort();
if (names.length < 6) throw new Error(`Expected at least 6 SVG files; found ${names.length}.`);

for (const name of names) {
  const path = join(fileURLToPath(imageDir), name);
  const svg = await readFile(path, "utf8");
  const validation = XMLValidator.validate(svg);
  if (validation !== true) throw new Error(`${name}: invalid XML: ${JSON.stringify(validation)}`);
  if (!/<svg[^>]+viewBox="0 0 \d+ \d+"/.test(svg)) throw new Error(`${name}: missing numeric viewBox.`);
  if (!/<title[^>]*>[^<]+<\/title>/.test(svg) || !/<desc[^>]*>[^<]+<\/desc>/.test(svg)) {
    throw new Error(`${name}: accessible title/description missing.`);
  }
  if (/<foreignObject\b|<image\b|(?:href|xlink:href)="https?:/i.test(svg)) {
    throw new Error(`${name}: external or raster content is not allowed.`);
  }
  const textNodes = [...svg.matchAll(/<text\b[^>]*font-size="([0-9.]+)"[^>]*>([^<]*)<\/text>/g)];
  for (const match of textNodes) {
    const fontSize = Number(match[1]);
    const text = match[2] ?? "";
    if (fontSize < 10) throw new Error(`${name}: text smaller than 10 px: ${text}`);
    if (text.length * fontSize * 0.58 > 1100) {
      throw new Error(`${name}: estimated text width exceeds the canvas: ${text}`);
    }
  }
}

process.stdout.write(`SVG_VALIDATION_OK files=${names.length}\n`);

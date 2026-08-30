import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import type { PolarionExportArtifact } from "./types.js";
import type { BatchManifest } from "./export.js";

function inside(root: string, candidate: string): boolean {
  const relation = relative(root, candidate);
  return relation === "" || (!relation.startsWith("..") && !isAbsolute(relation));
}

export function safeArtifactName(value: string): string {
  const name = basename(value.trim());
  if (name !== value.trim() || !/^[\p{L}\p{N}_.() -]{1,200}$/u.test(name) || name === "." || name === "..") {
    throw new Error("导出文件名不安全；只能使用不含路径的普通文件名。");
  }
  return name;
}

export async function resolveExportDirectory(exportRoot: string, outputDirectory?: string): Promise<{ root: string; directory: string }> {
  const configuredRoot = resolve(exportRoot);
  const relativeDirectory = outputDirectory?.trim() || ".";
  if (isAbsolute(relativeDirectory)) throw new Error("output_directory 必须是隔离导出根目录下的相对路径。");
  const configuredDirectory = resolve(configuredRoot, relativeDirectory);
  if (!inside(configuredRoot, configuredDirectory)) throw new Error("output_directory 不能离开隔离导出根目录。");
  await mkdir(configuredRoot, { recursive: true });
  const root = await realpath(configuredRoot);
  await mkdir(configuredDirectory, { recursive: true });
  const directory = await realpath(configuredDirectory);
  if (!inside(root, directory)) throw new Error("output_directory 通过符号链接离开了隔离导出根目录。");
  return { root, directory };
}

export async function writeExportArtifact(input: {
  exportRoot: string;
  outputDirectory?: string | undefined;
  fileName: string;
  data: Uint8Array;
  sourceUri?: string | undefined;
}): Promise<PolarionExportArtifact> {
  const fileName = safeArtifactName(input.fileName);
  const { root, directory } = await resolveExportDirectory(input.exportRoot, input.outputDirectory);
  const target = resolve(directory, fileName);
  if (!inside(root, target)) throw new Error("导出目标不能离开隔离导出根目录。");
  const sha256 = createHash("sha256").update(input.data).digest("hex");
  try {
    const existing = await readFile(target);
    const existingHash = createHash("sha256").update(existing).digest("hex");
    if (existingHash !== sha256) {
      throw new Error(`导出目标已存在且内容不同，拒绝覆盖：${target}`);
    }
    return {
      path: target,
      file_name: fileName,
      bytes: existing.byteLength,
      sha256,
      reused: true,
      ...(input.sourceUri ? { source_uri: input.sourceUri } : {})
    };
  } catch (error: unknown) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
  }

  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, input.data, { flag: "wx" });
    try {
      await link(temporary, target);
    } catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") {
        const existing = await readFile(target);
        const existingHash = createHash("sha256").update(existing).digest("hex");
        if (existingHash === sha256) {
          return {
            path: target,
            file_name: fileName,
            bytes: existing.byteLength,
            sha256,
            reused: true,
            ...(input.sourceUri ? { source_uri: input.sourceUri } : {})
          };
        }
        throw new Error(`导出目标已存在且内容不同，拒绝覆盖：${target}`);
      }
      throw error;
    }
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
  return {
    path: target,
    file_name: fileName,
    bytes: input.data.byteLength,
    sha256,
    reused: false,
    ...(input.sourceUri ? { source_uri: input.sourceUri } : {})
  };
}

export async function readExportArtifact(exportRoot: string, artifactPath: string, maxBytes = 100_000_000): Promise<{ path: string; data: Buffer; updated_at: string }> {
  const root = await realpath(resolve(exportRoot));
  const candidate = isAbsolute(artifactPath) ? resolve(artifactPath) : resolve(root, artifactPath);
  if (!inside(root, candidate)) throw new Error("只能读取隔离导出根目录中的产物。");
  const actual = await realpath(candidate);
  if (!inside(root, actual)) throw new Error("导出产物通过符号链接离开了隔离导出根目录。");
  const metadata = await stat(actual);
  if (!metadata.isFile()) throw new Error("目标导出产物不是普通文件。");
  if (metadata.size > maxBytes) throw new Error(`导出产物 ${metadata.size} 字节超过读取上限 ${maxBytes} 字节。`);
  return { path: actual, data: await readFile(actual), updated_at: metadata.mtime.toISOString() };
}

export async function loadLatestBatchManifest(exportRoot: string, runId: string): Promise<BatchManifest | undefined> {
  const safeRunId = safeArtifactName(runId);
  const { root, directory } = await resolveExportDirectory(exportRoot, safeRunId);
  const names = (await readdir(directory))
    .filter((name) => name === "manifest.json" || /^manifest-\d{6}\.json$/.test(name))
    .sort();
  const selected = names.includes("manifest.json") ? "manifest.json" : names.at(-1);
  if (!selected) return undefined;
  const path = resolve(directory, selected);
  const actual = await realpath(path);
  if (!inside(root, actual)) throw new Error("批量清单通过符号链接离开了隔离导出根目录。");
  const parsed: unknown = JSON.parse(await readFile(actual, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("批量清单格式无效。");
  const manifest = parsed as Partial<BatchManifest>;
  if (manifest.schema_version !== "1.0" || manifest.run_id !== runId || typeof manifest.request_digest !== "string" || !Array.isArray(manifest.entries)) {
    throw new Error("批量清单缺少必要字段或 run_id 不一致。");
  }
  return manifest as BatchManifest;
}

export async function writeBatchManifestCheckpoint(input: {
  exportRoot: string;
  runId: string;
  manifest: BatchManifest;
  final?: boolean | undefined;
}): Promise<PolarionExportArtifact> {
  const safeRunId = safeArtifactName(input.runId);
  let fileName = "manifest.json";
  if (!input.final) {
    const { directory } = await resolveExportDirectory(input.exportRoot, safeRunId);
    const existing = (await readdir(directory)).filter((name) => /^manifest-\d{6}\.json$/.test(name)).sort();
    const previous = existing.at(-1);
    const sequence = previous ? Number(previous.slice(9, 15)) + 1 : 1;
    fileName = `manifest-${String(sequence).padStart(6, "0")}.json`;
  }
  return writeExportArtifact({
    exportRoot: input.exportRoot,
    outputDirectory: safeRunId,
    fileName,
    data: Buffer.from(`${JSON.stringify(input.manifest, null, 2)}\n`, "utf8")
  });
}

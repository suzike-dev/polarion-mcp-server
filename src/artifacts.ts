import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import type { PolarionExportArtifact } from "./types.js";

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

export async function writeExportArtifact(input: {
  exportRoot: string;
  outputDirectory?: string | undefined;
  fileName: string;
  data: Uint8Array;
  sourceUri?: string | undefined;
}): Promise<PolarionExportArtifact> {
  const configuredRoot = resolve(input.exportRoot);
  const relativeDirectory = input.outputDirectory?.trim() || ".";
  if (isAbsolute(relativeDirectory)) {
    throw new Error("output_directory 必须是隔离导出根目录下的相对路径。");
  }
  const configuredDirectory = resolve(configuredRoot, relativeDirectory);
  if (!inside(configuredRoot, configuredDirectory)) throw new Error("output_directory 不能离开隔离导出根目录。");
  const fileName = safeArtifactName(input.fileName);
  await mkdir(configuredRoot, { recursive: true });
  const root = await realpath(configuredRoot);
  await mkdir(configuredDirectory, { recursive: true });
  const directory = await realpath(configuredDirectory);
  if (!inside(root, directory)) throw new Error("output_directory 通过符号链接离开了隔离导出根目录。");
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

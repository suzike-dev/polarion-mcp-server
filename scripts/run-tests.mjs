import { readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";

const directory = new URL("../dist/test/", import.meta.url);
const names = (await readdir(directory)).filter((name) => name.endsWith(".test.js")).sort();
if (names.length === 0) throw new Error("No compiled test files found in dist/test.");
const files = names.map((name) => join(directory.pathname.replace(/^\/(.:)/, "$1"), name));

const child = spawn(process.execPath, ["--test", ...files], { stdio: "inherit" });
child.on("error", (error) => {
  throw error;
});
child.on("exit", (code, signal) => {
  if (signal) {
    process.stderr.write(`Test runner terminated by ${signal}.\n`);
    process.exitCode = 1;
  }
  else {
    process.exitCode = code ?? 1;
  }
});

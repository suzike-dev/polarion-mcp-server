import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

const repository = resolve(import.meta.dirname, "..");
const candidates = [
  { release: "R2023b", root: "C:/Program Files/MATLAB/R2023b" },
  { release: "R2025b", root: "D:/Software/Matlab2025b" },
  { release: "R2025b", root: "C:/Program Files/MATLAB/R2025b" }
];
const installations = candidates.filter((candidate, index) =>
  existsSync(join(candidate.root, "bin", "matlab.exe")) &&
  candidates.findIndex((entry) => entry.release === candidate.release && existsSync(join(entry.root, "bin", "matlab.exe"))) === index
);
for (const required of ["R2023b", "R2025b"]) {
  if (!installations.some((entry) => entry.release === required)) {
    throw new Error(`MATLAB compatibility matrix requires ${required}; installation was not found.`);
  }
}

for (const installation of installations) {
  process.stdout.write(`\n=== MATLAB ${installation.release} ===\n`);
  await new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [join(repository, "scripts", "matlab-integration-test.mjs")], {
      cwd: repository,
      env: { ...process.env, MATLAB_ROOT: installation.root },
      stdio: "inherit"
    });
    child.on("error", rejectRun);
    child.on("exit", (code) => code === 0 ? resolveRun() : rejectRun(new Error(`${installation.release} integration failed with exit code ${code}.`)));
  });
}
process.stdout.write("MATLAB_COMPATIBILITY_MATRIX_OK\n");

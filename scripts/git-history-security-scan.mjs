import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const { stdout } = await execFileAsync("git", ["log", "--all", "-p", "--no-ext-diff", "--no-textconv"], {
  cwd: new URL("../", import.meta.url),
  encoding: "utf8",
  maxBuffer: 50_000_000
});
const rules = [
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["GitHub token", /gh[opusr]_[A-Za-z0-9]{20,}/],
  ["OpenAI-style token", /sk-[A-Za-z0-9_-]{20,}/],
  ["credential JSON", /"(?:password|accessToken|token)"\s*:\s*"(?!dummy|secret|example|\$\{)[^"\n]{8,}"/i]
];
const findings = rules.filter(([, pattern]) => pattern.test(stdout)).map(([label]) => label);
if (findings.length > 0) throw new Error(`Potential secret found in Git history: ${findings.join(", ")}`);
process.stdout.write("GIT_HISTORY_SECURITY_SCAN_OK\n");

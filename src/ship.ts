import { open, realpath, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { MAX_BYTES } from "./core";
export type Finding = { id: string; status: "observed" | "attention" | "not-checked"; message: string };
export async function readLocal(root: string, name: string): Promise<string | null> {
  // Caller supplies only fixed filenames, never user-provided relative paths.
  const path = join(root, name);
  try {
    const before = await lstat(path);
    if (before.isSymbolicLink() || !before.isFile() || before.size > MAX_BYTES) throw new Error("Unsafe or oversized file.");
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES || stat.ino !== before.ino || stat.dev !== before.dev) throw new Error("File changed during inspection.");
      const buffer = Buffer.alloc(MAX_BYTES + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > MAX_BYTES) throw new Error("Input exceeds limit.");
      return buffer.subarray(0, bytesRead).toString("utf8");
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw new Error(`Cannot safely inspect ${name}.`);
  }
}
export async function ship(directory: string) {
  const root = await realpath(directory);
  if (!(await lstat(root)).isDirectory()) throw new Error("Choose a project directory.");
  const findings: Finding[] = [];
  let scripts: string[] = [];
  let nodeProject = false;
  try {
    const text = await readLocal(root, "package.json");
    if (text === null) findings.push({ id: "project", status: "not-checked", message: "No package.json; Node project checks unavailable." });
    else {
      const pkg: unknown = JSON.parse(text);
      if (pkg === null || typeof pkg !== "object" || Array.isArray(pkg)) throw new Error("Invalid package manifest.");
      nodeProject = true;
      const value = (pkg as Record<string, unknown>)["scripts"];
      if (value && typeof value === "object" && !Array.isArray(value)) scripts = Object.keys(value).filter(k => ["build", "test", "lint", "typecheck"].includes(k));
      findings.push({ id: "scripts", status: scripts.length ? "observed" : "attention", message: scripts.length ? `Declared checks: ${scripts.join(", ")}. Not executed.` : "No recognised build/test/lint/typecheck script declared." });
    }
  } catch { findings.push({ id: "project", status: "not-checked", message: "package.json could not be safely inspected." }); }
  for (const name of [".env", ".env.local", ".gitignore"]) {
    try {
      // Never read environment values.
      if (name !== ".gitignore") {
        try { await lstat(join(root, name)); findings.push({ id: name, status: "attention", message: `${name} exists. Confirm it is excluded from version control; contents were not read.` }); }
        catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
      } else {
        const text = await readLocal(root, name);
        findings.push({ id: name, status: text === null ? "attention" : "observed", message: text === null ? "No .gitignore found." : ".gitignore exists; effective Git exclusion was not verified." });
      }
    } catch { findings.push({ id: name, status: "not-checked", message: `${name} could not be safely inspected.` }); }
  }
  return {
    findings,
    stage: [
      { name: "TruffleHog", purpose: "Secret scanning, including Git history", url: "https://github.com/trufflesecurity/trufflehog", state: "recommended-not-run", boundary: "Review network verification settings before use." },
      ...(nodeProject ? [{ name: "ESLint", purpose: "JavaScript/TypeScript code checks", url: "https://eslint.org", state: "recommended-not-run", boundary: "Project plugins/configuration execute code; review before running." }] : []),
    ],
    limits: "Read-only file observations, not a security audit or release approval. No build, dependency audit, Git history, AI skill or workflow execution checked. Third-party tools may require network access or credentials.",
  };
}

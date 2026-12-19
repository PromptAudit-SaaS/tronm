#!/usr/bin/env bun
// Developer-only check. Does not publish or change the manifest.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function validateManifest(manifest: Record<string, unknown>, releaseTag?: string): void {
  if (manifest["name"] !== "@promptaudit/tronm" || manifest["license"] !== "MIT") throw new Error("Unexpected package identity or licence.");
  if (typeof manifest["version"] !== "string" || !/^\d+\.\d+\.\d+$/.test(manifest["version"])) throw new Error("Expected a fixed release version.");
  const dependencies = manifest["dependencies"];
  if (dependencies && Object.keys(dependencies as object).length) throw new Error("Runtime dependencies are not permitted.");
  if (releaseTag !== undefined) {
    if (releaseTag !== `v${manifest["version"]}`) throw new Error("Release tag does not match package version.");
    if (manifest["private"] !== false) throw new Error("Publication remains blocked: private must be explicitly false after owner approval.");
  }
}

/** The Registry descriptor names exactly this package and version; the manifest carries the ownership marker the Registry reads from npm. */
export function validateRegistry(manifest: Record<string, unknown>, descriptor: Record<string, unknown>): void {
  const name = "io.github.PromptAudit-SaaS/tronm";
  if (manifest["mcpName"] !== name) throw new Error("Registry ownership marker (mcpName) missing or unexpected in the manifest.");
  if (descriptor["name"] !== name || descriptor["version"] !== manifest["version"]) throw new Error("Registry descriptor name or version differs from the manifest.");
  const packages = descriptor["packages"];
  const entry = Array.isArray(packages) && packages.length === 1 ? packages[0] as Record<string, unknown> : null;
  const transport = entry?.["transport"] as Record<string, unknown> | undefined;
  if (!entry || entry["registryType"] !== "npm" || entry["identifier"] !== manifest["name"] || entry["version"] !== manifest["version"] || transport?.["type"] !== "stdio")
    throw new Error("Registry descriptor must name this npm package, this version and the stdio transport only.");
}

export function validateFiles(paths: string[]): void {
  const required = ["package.json", "dist/cli.js", "README.md", "LICENSE", "CONTRIBUTING.md", "assets/demo.gif", "assets/tronm-logo.svg"];
  if (!paths.length || new Set(paths).size !== paths.length) throw new Error("Empty or duplicate package paths.");
  for (const path of paths) {
    if (path.includes("\\") || path.split("/").some(p => !p || p === "." || p === ".." || p.startsWith(".")) ||
        !(required.includes(path) || /^assets\/[a-zA-Z0-9_-]+\.(svg|gif|txt)$/.test(path))) throw new Error(`Unapproved package file: ${path}`);
  }
  for (const path of required) if (!paths.includes(path)) throw new Error(`Missing package file: ${path}`);
}

if (import.meta.main) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as Record<string, unknown>;
  const release = process.argv.includes("--release");
  const tag = process.env["RELEASE_TAG"];
  if (release && !tag) throw new Error("RELEASE_TAG is required for publication checks.");
  validateManifest(manifest, release ? tag : undefined);
  validateRegistry(manifest, JSON.parse(readFileSync(resolve(root, "server.json"), "utf8")) as Record<string, unknown>);
  const packed = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8", maxBuffer: 2 * 1024 * 1024 })) as { files: { path: string }[]; size: number; unpackedSize: number }[];
  const pack = packed[0];
  if (!pack || packed.length !== 1 || pack.size > 2 * 1024 * 1024 || pack.unpackedSize > 4 * 1024 * 1024) throw new Error("Unexpected or oversized tarball.");
  validateFiles(pack.files.map(file => file.path));
  if (!readFileSync(resolve(root, "dist/cli.js"), "utf8").startsWith("#!/usr/bin/env node\n")) throw new Error("CLI executable header missing.");
  console.log(`Package dry-run passed: ${pack.files.length} allowlisted files, ${pack.size} packed bytes. No upload or publication.`);
}
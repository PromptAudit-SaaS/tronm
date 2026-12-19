import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateFiles, validateManifest, validateRegistry } from "../scripts/release-policy";

const manifest = { name: "@promptaudit/tronm", license: "MIT", version: "0.12.0", private: true };
const files = ["package.json", "dist/cli.js", "README.md", "LICENSE", "CONTRIBUTING.md", "assets/demo.gif", "assets/tronm-logo.svg"];

test("preparation accepts a private package but publication requires explicit release approval", () => {
  expect(() => validateManifest(manifest)).not.toThrow();
  expect(() => validateManifest(manifest, "v0.12.0")).toThrow("private");
  expect(() => validateManifest({ ...manifest, private: false }, "v0.12.0")).not.toThrow();
});
test("publication rejects a mismatched immutable version tag", () => {
  expect(() => validateManifest({ ...manifest, private: false }, "v0.12.1")).toThrow("tag");
});
test("runtime dependencies are refused", () => {
  expect(() => validateManifest({ ...manifest, dependencies: { unexpected: "1.0.0" } })).toThrow("dependencies");
});
test("package inspection refuses private code, unexpected dist files and traversal", () => {
  expect(() => validateFiles(files)).not.toThrow();
  for (const path of ["src/mcp.ts", "AGENTS.md", "dist/internal.js", "assets/../secret.txt", ".npmrc"]) {
    expect(() => validateFiles([...files, path])).toThrow("Unapproved");
  }
});
test("a package without the executable or licence cannot pass", () => {
  for (const missing of ["dist/cli.js", "LICENSE"]) expect(() => validateFiles(files.filter(path => path !== missing))).toThrow("Missing");
});
const marked = { ...manifest, mcpName: "io.github.PromptAudit-SaaS/tronm" };
const descriptor = { name: "io.github.PromptAudit-SaaS/tronm", version: "0.12.0", packages: [{ registryType: "npm", identifier: "@promptaudit/tronm", version: "0.12.0", transport: { type: "stdio" } }] };
test("the Registry descriptor must name this package, this version and carry the ownership marker", () => {
  expect(() => validateRegistry(marked, descriptor)).not.toThrow();
  expect(() => validateRegistry(manifest, descriptor)).toThrow("mcpName");
  expect(() => validateRegistry(marked, { ...descriptor, version: "0.12.1" })).toThrow("differs");
  expect(() => validateRegistry(marked, { ...descriptor, name: "io.github.someone-else/tronm" })).toThrow("differs");
  expect(() => validateRegistry(marked, { ...descriptor, packages: [{ ...descriptor.packages[0], version: "0.11.0" }] })).toThrow("npm package");
  expect(() => validateRegistry(marked, { ...descriptor, packages: [{ ...descriptor.packages[0], transport: { type: "streamable-http" } }] })).toThrow("npm package");
  expect(() => validateRegistry(marked, { ...descriptor, packages: [] })).toThrow("npm package");
});
test("the checked-in descriptor and manifest agree", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (name: string) => JSON.parse(readFileSync(join(root, name), "utf8")) as Record<string, unknown>;
  expect(() => validateRegistry(read("package.json"), read("server.json"))).not.toThrow();
});

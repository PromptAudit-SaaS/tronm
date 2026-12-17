import { expect, test } from "bun:test";
import { validateFiles, validateManifest } from "../scripts/release-policy";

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
#!/usr/bin/env bun
// Assembles the tree of a standalone TRONM repository in an empty directory OUTSIDE this monorepo.
// It copies files and checks them. It creates no git repository, uploads nothing and publishes nothing:
// GitHub and npm remain separately approved steps, and the workflow it places has not run until GitHub runs it.
//
//   bun scripts/prepare-standalone.ts /tmp/tronm-standalone
import { cp, mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { validateRegistry } from "./release-policy";
import { maskSource } from "../src/skeleton";

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2];
if (!target) throw new Error("Name an empty target directory outside this repository.");
const out = resolve(target);

const inside = (parent: string, child: string) => { const r = relative(parent, child); return r === "" || (!r.startsWith("..") && !r.startsWith(sep) && !/^[a-zA-Z]:/.test(r)); };
const monorepo = await realpath(resolve(pkg, "..", ".."));
await mkdir(out, { recursive: true });
if (inside(monorepo, await realpath(out))) throw new Error("The target must lie outside this repository.");
if ((await readdir(out)).length) throw new Error("The target directory is not empty.");

// Everything the public repository holds. AGENTS.md stays behind: it is this monorepo's working file.
const COPY = ["src", "assets", "media", "scripts", "templates", "README.md", "LICENSE", "CONTRIBUTING.md", "SECURITY.md", "RELEASE.md", "package.json", "tsconfig.json", "glama.json", "server.json"];
for (const name of COPY) await cp(join(pkg, name), join(out, name), { recursive: true, errorOnExist: true, force: false });

// The CI template and the feedback forms go where GitHub looks for them.
const ci = (await readFile(join(pkg, "templates", "ci.yml"), "utf8")).split("\n");
if (!ci[0]?.startsWith("# Template")) throw new Error("templates/ci.yml no longer starts with its template note.");
await mkdir(join(out, ".github", "workflows"), { recursive: true });
await writeFile(join(out, ".github", "workflows", "ci.yml"), ci.slice(1).join("\n"));
const publish = (await readFile(join(pkg, "templates", "publish.yml"), "utf8")).split("\n");
if (!publish[0]?.startsWith("# Template")) throw new Error("templates/publish.yml must start with its template note.");
await writeFile(join(out, ".github", "workflows", "publish.yml"), publish.slice(1).join("\n"));
const registry = (await readFile(join(pkg, "templates", "publish-registry.yml"), "utf8")).split("\n");
if (!registry[0]?.startsWith("# Template")) throw new Error("templates/publish-registry.yml must start with its template note.");
await writeFile(join(out, ".github", "workflows", "publish-registry.yml"), registry.slice(1).join("\n"));
await mkdir(join(out, ".github", "ISSUE_TEMPLATE"), { recursive: true });
for (const name of (await readdir(join(pkg, "templates"))).filter(n => n.startsWith("issue-") && n.endsWith(".md")))
  await cp(join(pkg, "templates", name), join(out, ".github", "ISSUE_TEMPLATE", name.replace(/^issue-/, "")));
await writeFile(join(out, ".gitignore"), "node_modules\ndist\n*.log\n.DS_Store\n");

// Checks on the copy, not on the source.
const files: string[] = [];
const walk = async (dir: string) => { for (const entry of await readdir(dir, { withFileTypes: true })) { const p = join(dir, entry.name); if (entry.isDirectory()) await walk(p); else files.push(p); } };
await walk(out);
const problems: string[] = [];
for (const file of files.filter(f => /\.(?:ts|mjs|js)$/.test(f))) {
  const text = await readFile(file, "utf8");
  const code = maskSource(text).code;
  for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)) {
    // Ignore import-like fixture text inside strings and comments, not actual imports.
    if (!/^(?:from|import)\b/.test(code.slice(m.index))) continue;
    const spec = m[1] ?? "";
    if (spec.startsWith("node:") || spec === "bun:test" || spec === "bun") continue;
    if (!spec.startsWith(".")) problems.push(`${relative(out, file)}: imports the package "${spec}"`);
    else if (!inside(out, resolve(dirname(file), spec))) problems.push(`${relative(out, file)}: imports "${spec}" from outside the package`);
  }
}
const manifest = JSON.parse(await readFile(join(out, "package.json"), "utf8")) as Record<string, unknown>;
if (manifest["private"] !== true) problems.push("package.json is no longer private: publication needs its own approval, not this script.");
if (manifest["dependencies"] && Object.keys(manifest["dependencies"] as object).length) problems.push("package.json declares runtime dependencies.");
try { validateRegistry(manifest, JSON.parse(await readFile(join(out, "server.json"), "utf8")) as Record<string, unknown>); } catch (e) { problems.push(`server.json: ${(e as Error).message}`); }
const readme = await readFile(join(out, "README.md"), "utf8");
for (const m of readme.matchAll(/(?:src|href)="([^"#:]+)"|\]\((?!https?:|#|mailto:)([^)\s]+)\)/g)) {
  const link = (m[1] ?? m[2] ?? "").split("#")[0] ?? "";
  if (link && !(await stat(join(out, link)).catch(() => null))) problems.push(`README.md links to a missing file: ${link}`);
}
if (problems.length) { for (const p of problems) console.error(`✕ ${p}`); process.exit(1); }

let bytes = 0;
for (const f of files) bytes += (await stat(f)).size;
console.log(`Standalone tree: ${out}`);
console.log(`${files.length} files · ${(bytes / 1024).toFixed(0)} KB · version ${String(manifest["version"])} · private: true`);
console.log("Checked on the copy: only relative and node: imports, no runtime dependency, README links resolve.");
console.log("Not done here: no git repository, no upload, no npm publication. The workflow in .github/workflows has not run.");
console.log(`Next, in that directory: bun run build && bun run test`);

import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SKELETON_LIMITS, maskSource, outline, readSkeleton, skeletonText } from "./skeleton";

async function project(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "tronm-skeleton-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}
const texts = (source: string) => outline(source).entries.map(entry => entry.text);

describe("outline of one file", () => {
  test("masking keeps length and line ends, hides string, template and regex contents and blanks comments", () => {
    const source = "const a = 'x{'; // }{\nconst b = `t${ {k: 1}.k }}`; /* { */ const c = /[/}]{/g.test(a);\n";
    const { code, clean } = maskSource(source);
    expect(code.length).toBe(source.length);
    expect(code.split("\n").length).toBe(source.split("\n").length);
    expect(code.replace(/[^{}]/g, "")).toBe("");
    expect(clean).toBe(true);
    expect(maskSource("const a = `open").clean).toBe(false);
    expect(maskSource("/* never closed").clean).toBe(false);
  });
  test("functions, arrow functions, variables and re-exports appear without bodies or initialisers", () => {
    expect(texts([
      "import { x } from './x';",
      "export async function load(id: string, options: { retry?: number } = {}): Promise<Item> {",
      "  const secret = 'body text';",
      "  return fetchItem(id);",
      "}",
      "export const add = (a: number, b: number): number => a + b;",
      "const LIMIT = 12;",
      "export const table: Record<string, number> = { one: 1 };",
      "function* walk(",
      "  root: Node,",
      "  depth = 0,",
      "): Generator<Node> { yield root; }",
      "export { load as default };",
      "export * from './other';",
    ].join("\n"))).toEqual([
      "export async function load(id: string, options: { retry?: number } = {}): Promise<Item> { … }",
      "export const add = (a: number, b: number): number => …",
      "const LIMIT = …",
      "export const table: Record<string, number> = …",
      "function* walk( root: Node, depth = 0, ): Generator<Node> { … }",
      "export { load as default }",
      "export * from '…'",
    ]);
  });
  test("classes, interfaces and object types list their members one level below; nested bodies stay closed", () => {
    expect(texts([
      "export abstract class Store<T> extends Base implements Reader {",
      "  private items = new Map<string, T>();",
      "  static readonly version = '1.2';",
      "  constructor(private now: () => number = Date.now) { super(); }",
      "  async get(id: string): Promise<T | undefined> {",
      "    if (!id) { return undefined; }",
      "    return this.items.get(id);",
      "  }",
      "  #purge = () => { this.items.clear(); };",
      "}",
      "export interface Options {",
      "  mode: 'fast' | 'safe';",
      "  retry?: number;",
      "  nested: {",
      "    deep: string;",
      "  };",
      "  run(input: string): void;",
      "}",
      "type Point = {",
      "  x: number",
      "  y: number",
      "}",
      "export enum Level { Low = 1, High }",
      "function after() {}",
    ].join("\n"))).toEqual([
      "export abstract class Store<T> extends Base implements Reader {",
      "  private items = …",
      "  static readonly version = …",
      "  constructor(private now: () => number = Date.now) { … }",
      "  async get(id: string): Promise<T | undefined> { … }",
      "  #purge = () => …",
      "export interface Options {",
      "  mode: 'fast' | 'safe'",
      "  retry?: number",
      "  nested: { … }",
      "  run(input: string): void",
      "type Point = {",
      "  x: number",
      "  y: number",
      "export enum Level { … }",
      "function after() { … }",
    ]);
  });
  test("string contents are shown inside type declarations only; a secret-like initialiser or default never appears", () => {
    const lines = texts("export type Lang = \"de\" | \"en\";\nconst key = \"sk-live-123\";\nexport function call(token = \"abc123\", url = `https://x/${key}`) { return token; }\n");
    expect(lines).toEqual(["export type Lang = \"de\" | \"en\"", "const key = …", "export function call(token = \"…\", url = `…`) { … }"]);
    expect(lines.join("\n")).not.toMatch(/sk-live|abc123|https/);
  });
  test("code in comments and strings is not taken for a declaration, and line numbers point at the file", () => {
    const found = outline("// export function ghost() {}\n/*\nexport class Ghost {}\n*/\nconst text = `\nexport function alsoGhost() {}\n`;\n\nexport function real() {}\n");
    expect(found.entries).toEqual([{ line: 5, text: "const text = …" }, { line: 9, text: "export function real() { … }" }]);
    expect(found.structureComplete).toBe(true);
  });
  test("an unbalanced or unfinished file is reported as not recognised to the end", () => {
    expect(outline("export function open() {\n  if (x) {\n").structureComplete).toBe(false);
    expect(outline("export function a() {}\n}\n").structureComplete).toBe(false);
    expect(outline("const a = `never closed\n").structureComplete).toBe(false);
  });
});

describe("reading the outline of a named project file", () => {
  test("returns the hash of the file it was drawn from, the measured sizes and the text form", async () => {
    await project(async root => {
      await mkdir(join(root, "src"));
      const source = "export function tax(income: number): number {\n  return income * 0.2;\n}\n";
      await writeFile(join(root, "src", "tax.ts"), source);
      const found = await readSkeleton(root, "src/tax.ts");
      expect(found.file).toEqual({ path: "src/tax.ts", bytes: source.length, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
      expect(found.lines).toBe(4);
      expect(found.complete).toBe(true);
      expect(found.notes).toEqual([]);
      expect(found.outlineBytes).toBe(Buffer.byteLength(found.entries[0]?.text ?? "") + 1);
      expect(skeletonText(found)).toBe("1  export function tax(income: number): number { … }");
    });
  });
  test("refuses other file types, links, secret-like and missing paths and the home or root directory", async () => {
    await project(async root => {
      await writeFile(join(root, "real.ts"), "export const a = 1;\n");
      await writeFile(join(root, "notes.md"), "# notes\n");
      await symlink(join(root, "real.ts"), join(root, "link.ts"));
      for (const path of ["notes.md", "link.ts", "gone.ts", ".hidden.ts", "../real.ts", "node_modules/a.ts", "secrets/a.ts", "token.ts"]) await expect(readSkeleton(root, path)).rejects.toThrow();
      await expect(readSkeleton("/", "real.ts")).rejects.toThrow();
    });
  });
  test("limits are stated in the result: too many declarations are counted as omitted and the outline is partial", async () => {
    await project(async root => {
      await writeFile(join(root, "many.ts"), Array.from({ length: SKELETON_LIMITS.entries + 5 }, (_, i) => `export const v${i} = ${i};`).join("\n"));
      const found = await readSkeleton(root, "many.ts");
      expect(found.entries).toHaveLength(SKELETON_LIMITS.entries);
      expect(found.omitted).toBe(5);
      expect(found.complete).toBe(false);
      await writeFile(join(root, "empty.ts"), "console.log(1);\n");
      const empty = await readSkeleton(root, "empty.ts");
      expect(empty.entries).toEqual([]);
      expect(empty.complete).toBe(false);
    });
  });
});

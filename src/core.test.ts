import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile, symlink, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tune, heal, MAX_BYTES } from "./core";
import { ship, readLocal } from "./ship";
describe("TRONM local rules", () => {
  test("tune preserves constraints, negation, amounts and original task", () => {
    const prompt = "Do not delete records. Keep CHF 12'480. Output CSV, not JSON.";
    expect(tune(prompt).prompt).toBe(prompt);
    expect(tune(prompt).hints.length).toBe(3);
  });
  test("bounded inputs refuse empty and oversized text", () => {
    expect(() => tune(" ")).toThrow();
    expect(() => heal("x".repeat(MAX_BYTES + 1))).toThrow();
  });
  test("heal removes only fence and trailing commas", () => {
    const result = heal('```json\n{"items":[1,2,],}\n```');
    expect(result.json).toBe('{"items":[1,2]}');
    expect(result.repairs.length).toBe(2);
  });
  test("heal preserves number lexemes, key strings and quoted punctuation", () => {
    const input = '{"a,}":"escaped \\\" ,]","n":9007199254740993,"z":1.200e+02}';
    expect(heal(input).json).toBe(input);
  });
  test("heal refuses missing structure, prose and ambiguous quotes", () => {
    for (const input of ['{"a":', '{"a":1', "Here is {\"a\":1}", "{'a':1}", '{"a":"bad"quote"}']) expect(() => heal(input)).toThrow();
  });
  test("valid JSON needs no repair", () => {
    expect(heal("null").repairs).toEqual([]);
    expect(heal('[true,false,0,"x"]' ).json).toBe('[true,false,0,"x"]');
  });
  test("ship is read-only, reports missing coverage and never prints environment values", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-"));
    try {
      const pkg = '{"scripts":{"build":"touch SHOULD_NOT_EXIST"}}';
      await writeFile(join(root, "package.json"), pkg);
      await writeFile(join(root, ".env"), "FICTIONAL_PRIVATE_VALUE=not-for-report");
      const result = await ship(root);
      expect(result.findings.some(f => f.id === ".env" && f.status === "attention")).toBe(true);
      expect(result.findings.some(f => f.id === "scripts" && f.message.includes("Not executed"))).toBe(true);
      expect(result.stage.some(t => t.name === "ESLint")).toBe(true);
      expect(JSON.stringify(result)).not.toContain("not-for-report");
      expect(await readFile(join(root, "package.json"), "utf8")).toBe(pkg);
      expect(await readLocal(root, "SHOULD_NOT_EXIST")).toBeNull();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("missing project is not a successful check", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-empty-"));
    try { const result = await ship(root); expect(result.findings.some(f => f.id === "project" && f.status === "not-checked")).toBe(true); }
    finally { await rm(root, { recursive: true, force: true }); }
  });
  // Creating links needs extra rights on Windows; the refusal is covered on Linux and macOS only.
  test.skipIf(process.platform === "win32")("leaf symlinks and oversized files refused", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-bounds-"));
    try {
      await writeFile(join(root, "target"), "{}");
      await symlink(join(root, "target"), join(root, "package.json"));
      await expect(readLocal(root, "package.json")).rejects.toThrow();
      await writeFile(join(root, ".gitignore"), "x".repeat(MAX_BYTES + 1));
      await expect(readLocal(root, ".gitignore")).rejects.toThrow();
      expect((await ship(root)).findings.some(f => f.id === "project" && f.status === "not-checked")).toBe(true);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
describe("built Node CLI", () => {
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  test("demo runs in actual Node", () => {
    const result = spawnSync("node", [cli, "demo"], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).heal.json).toBe('{"fictional":true,"items":[1,2]}');
  });
  test("pipe output is pure JSON with review notes on stderr", () => {
    const result = spawnSync("node", [cli, "heal"], { input: '{"x":[1,],}', encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ x: [1] });
    expect(result.stderr).toContain("not checked");
  });
  test("ambiguous repair exits nonzero without original text in error", () => {
    const result = spawnSync("node", [cli, "heal"], { input: '{"FICTIONAL_PRIVATE":"', encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).not.toContain("FICTIONAL_PRIVATE");
  });
  test("unknown commands fail", () => {
    expect(spawnSync("node", [cli, "no-such-command"]).status).toBe(1);
  });
});

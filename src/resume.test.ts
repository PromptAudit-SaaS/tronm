import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composeHandover, type Handover } from "./handover";
import { AUTO_LINE, HANDOVER_FILE, HANDOVER_LIMITS, WAIT_LINE, automaticStart, parseHandover, readHandover, serializeHandover, writeHandover } from "./resume";

const base: Handover = { project: "Booking page", done: "Sign-in built, checked with 12 tests.", open: "Password reset is missing.", decisions: "", untouchable: "Do not rebuild the members table.", nextStep: "Build the password reset.", online: false, checks: {} };
const prompt = (lang: "en" | "de") => composeHandover(base, { date: "2026-12-21", lang }).prompt;
async function inDir(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "tronm-resume-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

describe("saved closing and re-entry", () => {
  test("a written closing is read back word for word and reported unchanged", async () => inDir(async root => {
    for (const lang of ["en", "de"] as const) {
      const path = await writeHandover(root, await serializeHandover(prompt(lang), "2026-12-21", lang));
      expect(path).toBe(join(root, HANDOVER_FILE));
      const saved = await readHandover(root);
      expect(saved?.text).toBe(prompt(lang));
      expect(saved?.intact).toBe(true);
      expect(saved?.date).toBe("2026-12-21");
      expect(saved?.lang).toBe(lang);
    }
    expect(await readdir(root)).toEqual([HANDOVER_FILE]);
    expect(await readHandover(await mkdtemp(join(tmpdir(), "tronm-empty-")))).toBeNull();
  }));
  test("a text changed after writing is reported and automatic start refuses it", async () => inDir(async root => {
    await writeHandover(root, await serializeHandover(prompt("en"), "2026-12-21", "en"));
    const file = join(root, HANDOVER_FILE);
    await writeFile(file, (await readFile(file, "utf8")).replace("Password reset is missing.", "Everything is finished."));
    const saved = await readHandover(root);
    expect(saved?.intact).toBe(false);
    expect(saved?.text).toContain("Everything is finished.");
    expect(() => automaticStart(saved!)).toThrow("changed after it was written");
  }));
  test("automatic start replaces only the waiting line and keeps every limit", async () => {
    for (const lang of ["en", "de"] as const) {
      const saved = await parseHandover(await serializeHandover(prompt(lang), "2026-12-21", lang));
      expect(saved.text).toContain(WAIT_LINE[lang]);
      const auto = automaticStart(saved);
      expect(auto).not.toContain(WAIT_LINE[lang]);
      expect(auto).toContain(AUTO_LINE[lang]);
      expect(auto.replace(AUTO_LINE[lang], WAIT_LINE[lang])).toBe(saved.text);
      for (const kept of ["Do not rebuild the members table.", "Password reset is missing.", "Build the password reset."]) expect(auto).toContain(kept);
    }
    const en = automaticStart(await parseHandover(await serializeHandover(prompt("en"), "2026-12-21", "en")));
    expect(en).toContain("- Apply the limits: change nothing listed under \"Do not change\".");
    expect(en).toContain("- Unchecked stays unchecked:");
    expect(en).toContain("Stop and ask as soon as something contradicts these statements");
    const foreign = await parseHandover(await serializeHandover("My own notes without start instructions.", "2026-12-21", "en"));
    expect(() => automaticStart(foreign)).toThrow("start instructions");
  });
  test("a hand-written file, a link and an oversized closing are refused and left as they are", async () => inDir(async root => {
    const content = await serializeHandover(prompt("en"), "2026-12-21", "en");
    await writeFile(join(root, HANDOVER_FILE), "# My notes\nCall the supplier.\n");
    await expect(writeHandover(root, content)).rejects.toThrow("not written by TRONM");
    await expect(readHandover(root)).rejects.toThrow("not written by TRONM");
    expect(await readFile(join(root, HANDOVER_FILE), "utf8")).toBe("# My notes\nCall the supplier.\n");
    await rm(join(root, HANDOVER_FILE));
    await writeFile(join(root, "elsewhere.md"), "target");
    await symlink(join(root, "elsewhere.md"), join(root, HANDOVER_FILE));
    await expect(writeHandover(root, content)).rejects.toThrow("link");
    expect(await readFile(join(root, "elsewhere.md"), "utf8")).toBe("target");
    expect((await readdir(root)).sort()).toEqual([HANDOVER_FILE, "elsewhere.md"]);
    await expect(serializeHandover("x".repeat(HANDOVER_LIMITS.file), "2026-12-21", "en")).rejects.toThrow("exceeds");
    await expect(serializeHandover(prompt("en"), "21.12.2026", "en")).rejects.toThrow("YYYY-MM-DD");
    await expect(writeHandover(root, "free text")).rejects.toThrow("not written by TRONM");
  }));
});

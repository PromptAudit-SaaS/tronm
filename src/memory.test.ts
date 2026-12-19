import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MEMORY_FILE, MEMORY_SEARCH_DEPTH, addEntry, closeOpen, emptyMemory, findMemoryDirectory, memoryBrief, parseMemory, readMemory, serializeMemory, writeMemory } from "./memory";

const day = "2026-01-02";
const sample = () => {
  let m = addEntry(emptyMemory(), "project", "Cake ordering page", day);
  m = addEntry(m, "rule", "Prices stay in CHF", day);
  m = addEntry(m, "decision", "Pickup only,\nno delivery", day);
  m = addEntry(m, "rejected", "Online payment", day);
  m = addEntry(m, "open", "Order form sends no confirmation", day);
  return addEntry(m, "next", "Fix the confirmation", day);
};

describe("project memory", () => {
  test("the file round-trips and entries stay one dated line", () => {
    const text = serializeMemory(sample());
    expect(text).toContain("- [2026-01-02] Pickup only, no delivery");
    expect(parseMemory(text)).toEqual(sample());
    expect(parseMemory(serializeMemory(emptyMemory()))).toEqual(emptyMemory());
  });
  test("project and next step are replaced, list entries are appended", () => {
    const m = addEntry(addEntry(sample(), "next", "Test on a phone", day), "open", "Second point", day);
    expect(m.next).toBe("Test on a phone");
    expect(m.lists.open).toHaveLength(2);
  });
  test("closing moves an open entry to done and refuses a number that does not exist", () => {
    const m = closeOpen(sample(), 1, "2026-01-03");
    expect(m.lists.open).toEqual([]);
    expect(m.lists.done).toEqual([{ date: "2026-01-03", text: "Order form sends no confirmation" }]);
    expect(() => closeOpen(sample(), 2, day)).toThrow();
    expect(() => closeOpen(sample(), 0, day)).toThrow();
  });
  test("a file TRONM does not fully recognise is refused instead of rewritten", () => {
    expect(() => parseMemory("# My notes\n- something")).toThrow();
    expect(() => parseMemory(`${serializeMemory(sample())}\n## My own section\n- text`)).toThrow();
    expect(() => parseMemory(serializeMemory(sample()).replace("- [2026-01-02] Prices", "- Prices"))).toThrow();
  });
  test("empty and oversized entries and bad dates are refused", () => {
    expect(() => addEntry(emptyMemory(), "open", "  ", day)).toThrow();
    expect(() => addEntry(emptyMemory(), "open", "x".repeat(2001), day)).toThrow();
    expect(() => addEntry(emptyMemory(), "open", "x", "today")).toThrow();
  });
  test("the re-entry text keeps rules, rejected ideas and open points and calls done an unverified statement", () => {
    const brief = memoryBrief(closeOpen(sample(), 1, day), "2026-01-04");
    expect(brief).toContain("Prices stay in CHF");
    expect(brief).toContain("Rejected ideas – do not propose again\n- Online payment");
    expect(brief).toContain("Done (my statement, not verified by you)\n- Order form sends no confirmation");
    expect(brief).toContain("Nothing stated as open.");
  });
  test("writing replaces the file and leaves no temporary file", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-memory-"));
    try {
      expect(await readMemory(root)).toBeNull();
      await writeMemory(root, sample());
      await writeMemory(root, addEntry(sample(), "done", "Form built", day));
      expect((await readMemory(root))?.lists.done).toHaveLength(1);
      expect(await readdir(root)).toEqual([MEMORY_FILE]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  // Creating links needs extra rights on Windows; the refusal is covered on Linux and macOS only.
  test.skipIf(process.platform === "win32")("writing refuses a link and leaves its target untouched", async () => {
    const linked = await mkdtemp(join(tmpdir(), "tronm-memory-link-"));
    try {
      await writeFile(join(linked, "target.md"), "keep");
      await symlink(join(linked, "target.md"), join(linked, MEMORY_FILE));
      await expect(writeMemory(linked, sample())).rejects.toThrow();
      expect(await readFile(join(linked, "target.md"), "utf8")).toBe("keep");
      expect((await readdir(linked)).sort()).toEqual([MEMORY_FILE, "target.md"]);
    } finally { await rm(linked, { recursive: true, force: true }); }
  });
});

describe("finding project memory without --dir", () => {
  const project = async () => realpath(await mkdtemp(join(tmpdir(), "tronm-find-")));
  test("the start directory and its parents are searched, nearest first", async () => {
    const root = await project();
    try {
      const deep = join(root, "src", "parts");
      await mkdir(deep, { recursive: true });
      expect(await findMemoryDirectory(deep)).toBeNull();
      await writeMemory(root, sample());
      expect(await findMemoryDirectory(root)).toBe(root);
      expect(await findMemoryDirectory(deep)).toBe(root);
      await writeMemory(join(root, "src"), sample());
      expect(await findMemoryDirectory(deep)).toBe(join(root, "src"));
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("the search ends at the repository top and never crosses into the directory above it", async () => {
    const root = await project();
    try {
      const repo = join(root, "repo"), inner = join(repo, "app");
      await mkdir(join(repo, ".git"), { recursive: true });
      await mkdir(inner);
      await writeMemory(root, sample());
      expect(await findMemoryDirectory(inner)).toBeNull();
      expect(await findMemoryDirectory(repo)).toBeNull();
      await writeMemory(repo, sample());
      expect(await findMemoryDirectory(inner)).toBe(repo);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("a linked TRONM.md is not used and ends the search; the climb is bounded", async () => {
    const root = await project();
    try {
      await writeMemory(root, sample());
      const linked = join(root, "linked");
      await mkdir(linked);
      await symlink(join(root, MEMORY_FILE), join(linked, MEMORY_FILE));
      expect(await findMemoryDirectory(linked)).toBeNull();
      let deep = root;
      for (let i = 0; i <= MEMORY_SEARCH_DEPTH; i++) deep = join(deep, `d${i}`);
      await mkdir(deep, { recursive: true });
      expect(await findMemoryDirectory(deep)).toBeNull();
      expect(await findMemoryDirectory(join(deep, ".."))).toBe(root);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

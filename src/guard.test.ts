import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyRuleBlock, inspect, planRuleFile, ruleBlock, writeRuleFile } from "./guard";
import { addEntry, emptyMemory, writeMemory } from "./memory";

const own = "# Rules of this project\n\n- Prices stay in CHF.\n- Never delete customer rows.\n";

describe("project mode: section in the AI tool's rule file", () => {
  test("the section points to TRONM.md instead of copying its entries, in both languages", () => {
    expect(ruleBlock("en")).toContain("Before every task, read `TRONM.md`");
    expect(ruleBlock("en")).toContain("Do not change `TRONM.md` yourself");
    expect(ruleBlock("de")).toContain("Lies vor jeder Aufgabe `TRONM.md`");
    expect(ruleBlock("en").split("\n")).toHaveLength(14);
  });
  test("adding keeps every existing character; a second run changes nothing; a language change replaces only the section", () => {
    const added = applyRuleBlock(own, ruleBlock("en"));
    expect(added.change).toBe("added");
    expect(added.text.startsWith(own.trimEnd())).toBe(true);
    expect(applyRuleBlock(added.text, ruleBlock("en"))).toEqual({ text: added.text, change: "current" });
    const tail = `${added.text}\n## Later rule\n- Keep this line.\n`;
    const updated = applyRuleBlock(tail, ruleBlock("de"));
    expect(updated.change).toBe("updated");
    expect(updated.text.startsWith(own.trimEnd())).toBe(true);
    expect(updated.text.endsWith("\n## Later rule\n- Keep this line.\n")).toBe(true);
    expect(updated.text).not.toContain("Before every task");
  });
  test("damaged or doubled markers are refused instead of guessed", () => {
    const once = applyRuleBlock(own, ruleBlock("en")).text;
    expect(() => applyRuleBlock(once.replace("<!-- tronm:guard:end -->", ""), ruleBlock("en"))).toThrow("damaged");
    expect(() => applyRuleBlock(`${once}\n${ruleBlock("en")}`, ruleBlock("en"))).toThrow("damaged");
    expect(() => applyRuleBlock(`<!-- tronm:guard:end -->\n${own}`, ruleBlock("en"))).toThrow("damaged");
  });
  test("writing backs the old file up first, refuses other names and links, and reports the state", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-guard-"));
    try {
      await expect(planRuleFile(root, "package.json", "en")).rejects.toThrow("only into one of");
      await expect(writeRuleFile(root, "../AGENTS.md", "en")).rejects.toThrow("only into one of");
      expect((await planRuleFile(root, "AGENTS.md", "en")).change).toBe("created");
      expect(await readdir(root)).toEqual([]);
      await writeFile(join(root, "AGENTS.md"), own);
      const written = await writeRuleFile(root, "AGENTS.md", "en");
      expect(written.change).toBe("added");
      expect(await readFile(join(root, written.backup ?? ""), "utf8")).toBe(own);
      expect((await readFile(join(root, "AGENTS.md"), "utf8")).startsWith(own.trimEnd())).toBe(true);
      expect((await readdir(root)).sort()).toEqual(["AGENTS.md", written.backup ?? ""].sort());
      expect(await writeRuleFile(root, "AGENTS.md", "en")).toEqual({ file: "AGENTS.md", change: "current", backup: null });
      await writeFile(join(root, "elsewhere.md"), own);
      await symlink(join(root, "elsewhere.md"), join(root, "CLAUDE.md"));
      await expect(writeRuleFile(root, "CLAUDE.md", "en")).rejects.toThrow("Cannot safely inspect");
      expect(await readFile(join(root, "elsewhere.md"), "utf8")).toBe(own);
      await writeFile(join(root, ".cursorrules"), "Use tabs.\n");
      await writeMemory(root, addEntry(addEntry(emptyMemory(), "decision", "Pickup only", "2026-01-01"), "rejected", "Online payment", "2026-01-01"));
      const { status } = await inspect(root);
      expect(status.memory).toEqual({ project: false, settled: 1, rejected: 1, open: 0, next: false });
      expect(status.files).toEqual([{ name: "AGENTS.md", state: "current" }, { name: "CLAUDE.md", state: "unreadable" }, { name: ".cursorrules", state: "no-section" }]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONTEXT_LIMITS, contextOrder, namedFiles, suggestContext } from "./context";

async function project(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "tronm-context-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

describe("context proposal from the person's words", () => {
  test("names are taken as written, in order of mention, once each", () => {
    expect(namedFiles("Change ./src/webhook.js, then README.md. Leave src/webhook.js short.")).toEqual(["src/webhook.js", "README.md"]);
    expect(namedFiles("See https://example.com/docs/guide.md and notes.txt")).toEqual(["notes.txt"]);
    expect(namedFiles("Nothing named here, only version 1.2 and e.g. words.")).toEqual([]);
    expect(() => namedFiles("  ")).toThrow();
    expect(() => namedFiles("a".repeat(CONTEXT_LIMITS.words + 1))).toThrow();
  });
  test("proposes existing named files with hashes and no contents; the rest is listed with its reason", async () => {
    await project(async root => {
      await mkdir(join(root, "src"));
      await writeFile(join(root, "src", "webhook.js"), "export const retry = 3;\n");
      await writeFile(join(root, "billing.js"), "export const price = 12;\n");
      await writeFile(join(root, "unnamed.js"), "never mentioned\n");
      await writeFile(join(root, "real.txt"), "target\n");
      await symlink(join(root, "real.txt"), join(root, "link.txt"));
      const proposal = await suggestContext(root, "Change only src/webhook.js. Read billing.js, missing.ts, link.txt, secrets/keys.json and ../outside.md first.");
      expect(proposal.contextFiles).toEqual(["src/webhook.js", "billing.js"]);
      expect(proposal.files[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(proposal.totalBytes).toBe(24 + 25);
      expect(proposal.skipped).toEqual([
        { name: "missing.ts", reason: "not-found" },
        { name: "link.txt", reason: "not-found" },
        { name: "secrets/keys.json", reason: "outside-scope" },
        { name: "../outside.md", reason: "outside-scope" },
      ]);
      expect(proposal.confirmed).toBe(false);
      expect(JSON.stringify(proposal)).not.toContain("retry");
      expect(JSON.stringify(proposal)).not.toContain("unnamed.js");
    });
  });
  test("the project memory comes first when present and is not reported when absent", async () => {
    await project(async root => {
      await writeFile(join(root, "a.md"), "a\n");
      expect((await suggestContext(root, "Edit a.md")).skipped).toEqual([]);
      await writeFile(join(root, "TRONM.md"), "# TRONM project memory\n");
      expect((await suggestContext(root, "Edit a.md")).contextFiles).toEqual(["TRONM.md", "a.md"]);
    });
  });
  test("count and total size are bounded; what does not fit is named, not dropped silently", async () => {
    await project(async root => {
      const names = Array.from({ length: CONTEXT_LIMITS.files + 2 }, (_, i) => `f${i}.txt`);
      for (const name of names) await writeFile(join(root, name), "x\n");
      const many = await suggestContext(root, names.join(" "));
      expect(many.files).toHaveLength(CONTEXT_LIMITS.files);
      expect(many.skipped).toEqual([{ name: "f12.txt", reason: "over-count" }, { name: "f13.txt", reason: "over-count" }]);
      await writeFile(join(root, "big1.txt"), "a".repeat(90_000));
      await writeFile(join(root, "big2.txt"), "b".repeat(90_000));
      await writeFile(join(root, "small.txt"), "s\n");
      const heavy = await suggestContext(root, "big1.txt big2.txt small.txt");
      expect(heavy.contextFiles).toEqual(["big1.txt", "small.txt"]);
      expect(heavy.skipped).toEqual([{ name: "big2.txt", reason: "over-budget" }]);
      expect(heavy.totalBytes).toBeLessThanOrEqual(CONTEXT_LIMITS.total);
    });
  });
  test("the order names the files and keeps the limit sentence; an empty proposal gives none", async () => {
    await project(async root => {
      await writeFile(join(root, "a.md"), "a\n");
      const proposal = await suggestContext(root, "Edit a.md");
      expect(contextOrder(proposal, "en")).toContain("- a.md (2 bytes · sha256 ");
      expect(contextOrder(proposal, "de")).toContain("Lies keine weiteren Dateien");
      expect(() => contextOrder({ ...proposal, files: [] })).toThrow();
    });
  });
});

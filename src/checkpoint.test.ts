import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile, rm, symlink, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Checkpoints, parseTask, checkedPath, CHECKPOINT_LIMITS } from "./checkpoint";
const spec = { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "Fix the mobile menu", contextFiles: ["map.md"], conditions: [{ id: "handler", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] };
async function fixture(run: (root: string) => Promise<void>) { const root = await mkdtemp(join(tmpdir(), "tronm-checkpoint-")); try { await writeFile(join(root, "map.md"), "menu.ts holds the menu."); await writeFile(join(root, "menu.ts"), "openMenu()"); await run(root); } finally { await rm(root, { recursive: true, force: true }); } }
describe("task evidence checkpoints", () => {
  test("binds literal scope, refuses invented scope and unknown fields", () => {
    expect(parseTask(spec).words).toBe(spec.words);
    expect(() => parseTask({ ...spec, scopeQuote: "Add payment" })).toThrow("original words");
    expect(() => parseTask({ ...spec, verified: true })).toThrow("Unknown");
    expect(() => parseTask({ ...spec, conditions: [] })).toThrow("conditions");
  });
  test("reads actual files and returns hashes, never their contents or matched values", async () => fixture(async root => {
    const gate = new Checkpoints(); const prepared = await gate.prepare(root, spec);
    expect(prepared.context[0]?.sha256).toHaveLength(64);
    expect(JSON.stringify(prepared)).not.toContain("menu.ts holds the menu.");
    expect(JSON.stringify(prepared)).not.toContain("openMenu()");
    const report = await gate.assess(root, prepared.taskId, "The declared file condition was checked. Runtime behaviour was not checked.", false, null, "en");
    expect(report.status).toBe("file-conditions-passed");
    // The same passing files with a stated effect in the draft: held, because the word check found it.
    const second = await gate.prepare(root, spec);
    const promised = await gate.assess(root, second.taskId, "The declared file condition was checked. This prevents every menu fault from now on.", false, null, "en");
    expect(promised.status).toBe("hold");
    expect(promised.blockers).toContain("Wording needs review: effect");
    expect(report.checks[0]?.status).toBe("passed");
    expect(report.releaseAsCompleted).toBe(false);
    expect((await readdir(root)).sort()).toEqual(["map.md", "menu.ts"]);
  }));
  test("fresh read rejects stale success after a file change", async () => fixture(async root => {
    const gate = new Checkpoints(); const p = await gate.prepare(root, spec);
    await writeFile(join(root, "menu.ts"), "stillBroken()");
    await writeFile(join(root, "map.md"), "changed mapping");
    const r = await gate.assess(root, p.taskId, "The check remains pending.", false, null, "en");
    expect(r.status).toBe("hold"); expect(r.checks[0]?.status).toBe("failed"); expect(r.changedContext).toEqual(["map.md"]);
  }));
  test("completion and a claimed test pass cannot turn a literal match into functional proof", async () => fixture(async root => {
    const gate = new Checkpoints(); const p = await gate.prepare(root, { ...spec, runtimeChecks: ["Click the mobile menu at phone width"] });
    const r = await gate.assess(root, p.taskId, "Checked: all browser tests passed. Not checked: nothing.", true, null, "en");
    expect(r.status).toBe("hold"); expect(r.pending[0]?.status).toBe("not-run"); expect(r.releaseAsCompleted).toBe(false);
    expect(r.blockers).toContain("Whole-task completion is not supported by literal file checks.");
  }));
  test("missing files cannot pass a negative condition", async () => fixture(async root => {
    const gate = new Checkpoints(); const p = await gate.prepare(root, { ...spec, conditions: [{ ...spec.conditions[0], path: "missing.ts", contains: "bad", present: false, id: "absence" }] });
    expect((await gate.assess(root, p.taskId, "Pending.", false, null, "en")).checks[0]?.status).toBe("unreadable");
  }));
  test("refuses secret files, traversal, absolute paths, links and linked parents", async () => fixture(async root => {
    for (const path of ["../outside.ts", "/outside.ts", ".env", ".git/config", "passwords.txt", "secrets/config.json", "a\\b.ts"]) expect(() => checkedPath(path)).toThrow();
    await symlink(join(root, "map.md"), join(root, "link.md"));
    await mkdir(join(root, "folder")); await symlink(join(root, "folder"), join(root, "alias"));
    const gate = new Checkpoints();
    await expect(gate.prepare(root, { ...spec, contextFiles: ["link.md"] })).rejects.toThrow();
    await expect(gate.prepare(root, { ...spec, contextFiles: ["alias/map.md"] })).rejects.toThrow();
  }));
  test("oversized and non-UTF8 files fail closed", async () => fixture(async root => {
    const gate = new Checkpoints();
    await writeFile(join(root, "map.md"), "x".repeat(CHECKPOINT_LIMITS.bytes + 1));
    await expect(gate.prepare(root, spec)).rejects.toThrow();
    await writeFile(join(root, "map.md"), Buffer.from([0xff]));
    await expect(gate.prepare(root, spec)).rejects.toThrow();
  }));
  test("expiry and unknown references refuse delivery", async () => fixture(async root => {
    let now = 0; const gate = new Checkpoints(() => now); const p = await gate.prepare(root, spec);
    now = CHECKPOINT_LIMITS.lifetime;
    await expect(gate.assess(root, p.taskId, "Pending.", false, null, "en")).rejects.toThrow("expired");
    await expect(new Checkpoints().assess(root, p.taskId, "Pending.", false, null, "en")).rejects.toThrow("Unknown");
  }));
});

test("a task reference cannot move to another directory", async () => fixture(async root => {
  const gate = new Checkpoints(); const p = await gate.prepare(root, spec);
  const other = await mkdtemp(join(tmpdir(), "tronm-other-"));
  try { await expect(gate.assess(other, p.taskId, "Pending.", false, null, "en")).rejects.toThrow("different project"); }
  finally { await rm(other, { recursive: true, force: true }); }
}));

test("explicit negative condition on an existing file is measured, not inferred", async () => fixture(async root => {
  const gate = new Checkpoints(); const p = await gate.prepare(root, { ...spec, conditions: [{ id: "no-old", path: "menu.ts", contains: "broken()", present: false }] });
  const r = await gate.assess(root, p.taskId, "Declared absence checked; runtime not checked.", false, null, "en");
  expect(r.checks[0]?.status).toBe("passed");
}));

describe("the bound original words also limit what the draft may name", () => {
  const limited = { ...spec, words: "Fix the mobile menu only, leave pricing unchanged.", scopeQuote: "Fix the mobile menu only" };
  test("a name outside the limiting statement holds the task; the same draft inside it passes; words without a limiting word are reported as not compared", async () => fixture(async root => {
    const gate = new Checkpoints();
    const first = await gate.prepare(root, limited);
    const outside = await gate.assess(root, first.taskId, "The declared file condition was checked. The same change is due in PromptAudit. Runtime behaviour was not checked.", false, null, "en");
    expect(outside.status).toBe("hold");
    expect(outside.blockers).toContain("Wording needs review: scope");
    expect(outside.nameMatch).toBe("checked");
    expect(outside.wording.map(f => [f.kind, f.entry])).toEqual([["scope", "PromptAudit"]]);
    const second = await gate.prepare(root, limited);
    const inside = await gate.assess(root, second.taskId, "The declared file condition was checked. Runtime behaviour was not checked.", false, null, "en");
    expect(inside.status).toBe("file-conditions-passed");
    expect(inside.nameMatch).toBe("checked");
    const third = await gate.prepare(root, spec);
    const open = await gate.assess(root, third.taskId, "The declared file condition was checked. The same change is due in PromptAudit. Runtime behaviour was not checked.", false, null, "en");
    expect(open.status).toBe("file-conditions-passed");
    expect(open.nameMatch).toBe("no-limit");
  }));
});
test("a required text that stands only in a comment does not pass; in code, in a string or in another file type it does", async () => fixture(async root => {
  const gate = new Checkpoints(), reply = "The declared file condition was checked. Runtime behaviour was not checked.";
  const run = async (path: string, text: string, contains = "openMenu()") => {
    await writeFile(join(root, path), text);
    const p = await gate.prepare(root, { ...spec, conditions: [{ id: "handler", path, contains, present: true }] });
    return (await gate.assess(root, p.taskId, reply, false, null, "en")).checks[0]?.status;
  };
  expect(await run("menu.ts", "broken() // openMenu()")).toBe("comment-only");
  expect(await run("menu.ts", "/* later:\n openMenu() */ broken()")).toBe("comment-only");
  expect(await run("menu.ts", "// todo\nopenMenu()")).toBe("passed");
  expect(await run("menu.ts", "const label = 'Open // menu';", "'Open // menu'")).toBe("passed");
  expect(await run("notes.md", "// openMenu()")).toBe("passed");
  expect(await run("menu.ts", "broken()\n// Local scope measurement.", "// Local scope measurement.")).toBe("passed");
  const held = await gate.prepare(root, { ...spec, conditions: [{ id: "handler", path: "menu.ts", contains: "openMenu()", present: true }] });
  await writeFile(join(root, "menu.ts"), "broken() // openMenu()");
  expect((await gate.assess(root, held.taskId, reply, false, null, "en")).blockers).toEqual(["File condition not passed: handler"]);
}));

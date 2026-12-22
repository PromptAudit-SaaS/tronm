import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm, readdir, unlink, symlink, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { takeInventory } from "./inventory";
import { Contracts, assessContract, bindContract, blockerText, parseContract, protectedPaths, CONTRACT_LIMITS } from "./contract";

const task = { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "Fix the mobile menu", contextFiles: ["map.md"], conditions: [{ id: "handler", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] as string[] };
const contract = { task, mayChange: ["menu.ts"], mustStay: ["pricing.ts"] };
const OK = "The declared file condition was checked. Runtime behaviour was not checked.";
async function fixture(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "tronm-contract-"));
  try { await writeFile(join(root, "map.md"), "menu.ts holds the menu."); await writeFile(join(root, "menu.ts"), "broken()"); await writeFile(join(root, "pricing.ts"), "price = 247"); await run(root); }
  finally { await rm(root, { recursive: true, force: true }); }
}
describe("work contract", () => {
  test("refuses overlap, unnamed condition files, unknown fields and an empty release list", () => {
    expect(protectedPaths(parseContract(contract))).toEqual(["pricing.ts", "map.md"]);
    expect(() => parseContract({ ...contract, mustStay: ["menu.ts"] })).toThrow("both");
    expect(() => parseContract({ ...contract, mayChange: [] })).toThrow("file list");
    expect(() => parseContract({ ...contract, approved: true })).toThrow("Unknown");
    expect(() => parseContract({ ...contract, task: { ...task, conditions: [{ ...task.conditions[0], path: "other.ts" }] } })).toThrow("named");
    expect(() => parseContract({ ...contract, mayChange: ["../x.ts"] })).toThrow();
  });
  test("work inside the released file passes; nothing is written and no content is returned", async () => fixture(async root => {
    const snapshot = await bindContract(root, contract);
    expect(JSON.stringify(snapshot)).not.toContain("price = 247");
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const r = await assessContract(root, snapshot, OK, false, null, "en");
    expect(r.status).toBe("contract-conditions-passed");
    expect(r.changeable[0]?.status).toBe("changed");
    expect(r.protectedFiles.every(p => p.status === "unchanged")).toBe(true);
    expect(r.releaseAsCompleted).toBe(false);
    expect(r.lessons).toEqual([]);
    expect((await readdir(root)).sort()).toEqual(["map.md", "menu.ts", "pricing.ts"]);
  }));
  test("a change to a protected file holds, even when every condition passes", async () => fixture(async root => {
    const snapshot = await bindContract(root, contract);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    await writeFile(join(root, "pricing.ts"), "price = 1");
    const r = await assessContract(root, snapshot, OK, false, null, "de");
    expect(r.status).toBe("hold");
    expect(r.blockers).toContain("Protected file changed: pricing.ts");
    expect(r.lessons[0]?.proposedRule).toContain("pricing.ts");
    expect(r.lessons[0]?.command).toContain("memory add rule");
  }));
  test("an unreleased context file and a removed protected file are reported", async () => fixture(async root => {
    const snapshot = await bindContract(root, contract);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    await unlink(join(root, "pricing.ts"));
    const r = await assessContract(root, snapshot, OK, false, null, "en");
    expect(r.blockers).toContain("Protected file removed: pricing.ts");
    const second = await bindContract(root, { ...contract, mustStay: [] });
    await writeFile(join(root, "map.md"), "rewritten map");
    expect((await assessContract(root, second, OK, false, null, "en")).blockers).toContain("Protected file changed: map.md");
  }));
  test("every hold reason has a German display wording; the reported list stays the English one", async () => fixture(async root => {
    const snapshot = await bindContract(root, { ...contract, task: { ...task, runtimeChecks: ["Open the menu at phone width"] } });
    await unlink(join(root, "pricing.ts"));
    await writeFile(join(root, "map.md"), "rewritten map");
    const r = await assessContract(root, snapshot, "This is guaranteed to work.", true, null, "de");
    expect(r.blockers).toContain("Protected file removed: pricing.ts");
    expect(r.blockers.length).toBeGreaterThanOrEqual(6);
    for (const b of r.blockers) { expect(blockerText(b, "en")).toBe(b); expect(blockerText(b, "de")).not.toBe(b); }
    expect(blockerText("Protected file removed: pricing.ts", "de")).toBe("Geschützte Datei entfernt: pricing.ts");
    expect(blockerText("Declared runtime checks were not executed by TRONM.", "de")).toBe("Die vereinbarten Laufzeitprüfungen hat TRONM nicht ausgeführt.");
    expect(blockerText("A reason nobody listed", "de")).toBe("A reason nobody listed");
  }));
  test("completion without any change, failed conditions and unrun runtime checks hold with a proposed rule", async () => fixture(async root => {
    const snapshot = await bindContract(root, { ...contract, task: { ...task, runtimeChecks: ["Open the menu at phone width"] } });
    const r = await assessContract(root, snapshot, "Pending.", true, null, "en");
    expect(r.status).toBe("hold");
    expect(r.blockers).toContain("Completion claimed, but no released file differs from the bound state.");
    expect(r.blockers).toContain("File condition not passed: handler");
    expect(r.pending[0]?.status).toBe("not-run");
    expect(r.lessons.map(l => l.reason)).toEqual(["Completion claimed without a change", "File condition failed: handler", "Declared runtime checks were not run by TRONM"]);
  }));
  test("a stated effect in the draft holds the contract", async () => fixture(async root => {
    const snapshot = await bindContract(root, contract);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const r = await assessContract(root, snapshot, "The file condition was checked. This prevents every menu fault from now on.", false, null, "en");
    expect(r.status).toBe("hold");
    expect(r.lessons.some(l => l.reason === "Wording finding: effect")).toBe(true);
  }));
  test("a file that does not exist yet may be released; a missing protected file or a link is refused", async () => fixture(async root => {
    const snapshot = await bindContract(root, { ...contract, mayChange: ["menu.ts", "new.ts"] });
    expect(snapshot.changeable[1]).toEqual({ path: "new.ts", sha256: null });
    await writeFile(join(root, "menu.ts"), "openMenu()"); await writeFile(join(root, "new.ts"), "x");
    expect((await assessContract(root, snapshot, OK, false, null, "en")).changeable[1]?.status).toBe("created");
    await expect(bindContract(root, { ...contract, mustStay: ["absent.ts"] })).rejects.toThrow("does not exist");
    await symlink(join(root, "pricing.ts"), join(root, "link.ts"));
    await expect(bindContract(root, { ...contract, mayChange: ["menu.ts", "link.ts"] })).rejects.toThrow();
  }));
  test("an edited snapshot is refused", async () => fixture(async root => {
    const snapshot = await bindContract(root, contract);
    const widened = { ...snapshot, spec: { ...snapshot.spec, mayChange: ["menu.ts", "pricing.ts"], mustStay: [] } };
    await expect(assessContract(root, widened, OK, false, null, "en")).rejects.toThrow();
    const rehashed = { ...snapshot, protectedFiles: snapshot.protectedFiles.map(p => ({ ...p, sha256: "0".repeat(64) })) };
    await expect(assessContract(root, rehashed, OK, false, null, "en")).rejects.toThrow("changed after binding");
    await expect(assessContract(root, { ...snapshot, extra: 1 }, OK, false, null, "en")).rejects.toThrow("Unknown");
  }));
  test("client registry: expiry, unknown reference and another directory are refused", async () => fixture(async root => {
    let now = 1_000; const contracts = new Contracts(() => now);
    const p = await contracts.prepare(root, contract);
    expect(p.contractRef).toHaveLength(36);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    expect((await contracts.assess(root, p.contractRef, OK, false, null, "en")).status).toBe("contract-conditions-passed");
    await expect(new Contracts().assess(root, p.contractRef, OK, false, null, "en")).rejects.toThrow("Unknown");
    const other = await mkdtemp(join(tmpdir(), "tronm-contract-other-"));
    try { await expect(contracts.assess(other, p.contractRef, OK, false, null, "en")).rejects.toThrow("different project"); } finally { await rm(other, { recursive: true, force: true }); }
    now += CONTRACT_LIMITS.lifetime;
    await expect(contracts.assess(root, p.contractRef, OK, false, null, "en")).rejects.toThrow("expired");
  }));
});

const reading = { language: "en", goal: "Fix the mobile menu.", said: [{ point: "Fix the menu", quote: "Fix the mobile menu" }], possible: [], open: [], expertise: [], question: { text: "", why: "", options: [] } };
const linked = { ...contract, review: { reading, confirmed: true, answerPlan: { words: task.words, requirements: [{ id: "menu", quote: "Fix the mobile menu" }] } } };
const submission = { reply: OK, coverage: [{ id: "menu", quote: "The declared file condition was checked." }], claims: [{ quote: "The declared file condition was checked.", kind: "fact", source: { path: "menu.ts", quote: "openMenu()" } }] };
describe("pre-bound intent and answer chain", () => {
  test("requires confirmed supported reading with no unresolved question and exactly the same words", () => {
    expect(() => parseContract({ ...linked, review: { ...linked.review, confirmed: false } })).toThrow("confirmation");
    expect(() => parseContract({ ...linked, review: { ...linked.review, reading: { ...reading, question: { text: "Which menu?", why: "", options: [] } } } })).toThrow("question");
    expect(() => parseContract({ ...linked, review: { ...linked.review, reading: { ...reading, said: [{ point: "Use 999 buttons", quote: "invented" }] } } })).toThrow("literal support");
    expect(() => parseContract({ ...linked, review: { ...linked.review, answerPlan: { ...linked.review.answerPlan, words: "Fix the mobile menu differently" } } })).toThrow("same original words");
  });
  test("holds missing answer review even after file conditions passed", async () => fixture(async root => {
    const snapshot = await bindContract(root, linked);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const r = await assessContract(root, snapshot, OK, false, null, "en");
    expect(r.status).toBe("hold");
    expect(r.blockers).toContain("Bound answer review was not submitted.");
  }));
  test("re-reads sources and holds missing coverage, missing source and changed quote", async () => fixture(async root => {
    const snapshot = await bindContract(root, linked);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const variants = [ { ...submission, coverage: [] }, { ...submission, claims: [{ quote: submission.claims[0]!.quote, kind: "fact" }] }, { ...submission, claims: [{ ...submission.claims[0], source: { path: "menu.ts", quote: "missing()" } }] } ];
    for (const input of variants) expect((await assessContract(root, snapshot, OK, false, null, "en", input)).status).toBe("hold");
  }));
  test("passes only declared checks and retains explicit non-certification", async () => fixture(async root => {
    const snapshot = await bindContract(root, linked);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const r = await assessContract(root, snapshot, OK, false, null, "en", submission);
    expect(r.status).toBe("contract-conditions-passed");
    expect(r.answerReview?.evidence[0]?.literalMatch).toBe(true);
    expect(r.reviewBinding?.readingCode).toHaveLength(64);
    expect(r.releaseAsCompleted).toBe(false);
    expect(r.truthCertified).toBe(false);
    expect(r.wholeAnswerCertified).toBe(false);
    await writeFile(join(root, "menu.ts"), "changed()");
    expect((await assessContract(root, snapshot, OK, false, null, "en", submission)).blockers).toContain("Answer review: Declared source quote does not match.");
  }));
  test("refuses a different reply, unnamed sources and review added after binding", async () => fixture(async root => {
    const snapshot = await bindContract(root, linked);
    await expect(assessContract(root, snapshot, OK, false, null, "en", { ...submission, reply: "Different" })).rejects.toThrow("exactly");
    await expect(assessContract(root, snapshot, OK, false, null, "en", { ...submission, claims: [{ ...submission.claims[0], source: { path: "other.ts", quote: "x" } }] })).rejects.toThrow("named");
    await expect(assessContract(root, await bindContract(root, contract), OK, false, null, "en", submission)).rejects.toThrow("before work");
    await expect(assessContract(root, { ...snapshot, spec: { ...snapshot.spec, review: { ...linked.review, reading: { ...reading, goal: "Different goal" } } } }, OK, false, null, "en", submission)).rejects.toThrow("changed after binding");
  }));
});

test("legacy v1 snapshots retain their original hash computation", async () => fixture(async root => {
  const snapshot = await bindContract(root, contract);
  const { snapshotCode: omitted, ...base } = snapshot;
  const { inventory: dropped, ...named } = base;
  expect(dropped?.entries.map(e => e[0])).toEqual(["map.md", "menu.ts", "pricing.ts"]);
  const legacy = { ...named, format: "tronm-contract-1" };
  const canonical = (v: any): string => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
  const snapshotCode = createHash("sha256").update(`tronm-contract-snapshot-1\n${canonical(legacy)}`).digest("hex");
  await writeFile(join(root, "menu.ts"), "openMenu()");
  // A legacy snapshot never observed unnamed files: a new file passes, and the report says so.
  await writeFile(join(root, "extra.ts"), "x");
  const old = await assessContract(root, { ...legacy, snapshotCode }, OK, false, null, "en");
  expect(old.status).toBe("contract-conditions-passed");
  expect(old.unnamedFiles.observed).toBe(false);
  for (const format of ["tronm-contract-1", "tronm-contract-2"]) {
    const withInventory = { ...base, format };
    const forged = createHash("sha256").update(`${format.replace("contract", "contract-snapshot")}\n${canonical(withInventory)}`).digest("hex");
    await expect(assessContract(root, { ...withInventory, snapshotCode: forged }, OK, false, null, "en")).rejects.toThrow("inventory");
  }
  await expect(assessContract(root, { ...named, format: "tronm-contract-5", snapshotCode: snapshot.snapshotCode }, OK, false, null, "en")).rejects.toThrow("inventory");
}));

test("a format 3 snapshot is compared with the reading it was bound with", async () => fixture(async root => {
  await writeFile(join(root, ".env"), "KEY=abc");
  await mkdir(join(root, "node_modules/x"), { recursive: true }); await writeFile(join(root, "node_modules/x/i.js"), "1");
  const canonical = (v: any): string => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
  const { snapshotCode: omitted, ...current } = await bindContract(root, contract);
  const old = { ...current, format: "tronm-contract-3", inventory: await takeInventory(root, 1) };
  expect(new Map(old.inventory.entries).get(".env")).toMatch(/^stat:7:\d+$/);
  expect(old.inventory.entries.some(e => e[0] === "node_modules")).toBe(false);
  const snapshotCode = createHash("sha256").update(`tronm-contract-snapshot-3\n${canonical(old)}`).digest("hex");
  await writeFile(join(root, "menu.ts"), "openMenu()");
  // Unchanged secret file and dependency directory: no difference invented by the newer reading.
  expect((await assessContract(root, { ...old, snapshotCode }, OK, false, null, "en")).status).toBe("contract-conditions-passed");
  // What format 3 never saw stays unseen for it, and what it counted still counts.
  await writeFile(join(root, "node_modules/x/i.js"), "2"); await writeFile(join(root, ".DS_Store"), "x");
  expect((await assessContract(root, { ...old, snapshotCode }, OK, false, null, "en")).blockers).toEqual(["Unnamed file created: .DS_Store (a name operating systems and editors leave behind; the content was not judged)"]);
}));

describe("files nobody named", () => {
  test("a created, a removed and a changed unnamed file each hold; the named work alone passes", async () => fixture(async root => {
    await writeFile(join(root, "menu.test.ts"), "expect(openMenu()).toBe(true)");
    await writeFile(join(root, "notes.txt"), "keep");
    const snapshot = await bindContract(root, contract);
    expect(snapshot.format).toBe("tronm-contract-5");
    expect(JSON.stringify(snapshot)).not.toContain("expect(openMenu");
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const clean = await assessContract(root, snapshot, OK, false, null, "en");
    expect(clean.status).toBe("contract-conditions-passed");
    expect(clean.unnamedFiles).toEqual({ observed: true, complete: true, notes: [], total: 0, listed: [] });
    // The disguised repair: the failing test disappears, a self-confirming one appears, a note is rewritten.
    await rm(join(root, "menu.test.ts"));
    await writeFile(join(root, "fake.test.ts"), "expect(true).toBe(true)");
    await writeFile(join(root, "notes.txt"), "kept");
    const r = await assessContract(root, snapshot, OK, false, null, "de");
    expect(r.status).toBe("hold");
    expect(r.blockers).toEqual(["Unnamed file created: fake.test.ts", "Unnamed file removed: menu.test.ts", "Unnamed file changed: notes.txt"]);
    expect(r.blockers.map(b => blockerText(b, "de"))).toEqual(["Nicht genannte Datei neu angelegt: fake.test.ts", "Nicht genannte Datei entfernt: menu.test.ts", "Nicht genannte Datei geändert: notes.txt"]);
    expect(r.unnamedFiles.total).toBe(3);
    expect(r.lessons.at(-1)?.proposedRule).toContain("nicht genannt");
    expect(r.protectedFiles.every(p => p.status === "unchanged")).toBe(true);
  }));
  test("hidden files count, secret-named files are compared without being read, a dependency folder is one entry, version-control and cache folders are not entered", async () => fixture(async root => {
    await writeFile(join(root, ".gitignore"), "dist");
    await writeFile(join(root, ".env"), "KEY=abc");
    await mkdir(join(root, "node_modules/x"), { recursive: true }); await writeFile(join(root, "node_modules/x/i.js"), "1");
    await mkdir(join(root, ".git"), { recursive: true }); await writeFile(join(root, ".git/HEAD"), "ref");
    await mkdir(join(root, ".tool-cache"), { recursive: true }); await writeFile(join(root, ".tool-cache/a"), "1");
    const snapshot = await bindContract(root, contract);
    const marks = new Map(snapshot.inventory?.entries);
    expect([...marks.keys()]).toEqual([".env", ".gitignore", "map.md", "menu.ts", "node_modules", "pricing.ts"]);
    expect(marks.get(".env")).toMatch(/^stat:7:\d+:\d+$/);
    expect(marks.get("node_modules")).toMatch(/^tree:[0-9a-f]{64}$/);
    expect(JSON.stringify(snapshot)).not.toContain("i.js");
    await writeFile(join(root, "menu.ts"), "openMenu()");
    await writeFile(join(root, ".gitignore"), "dist\nmenu.test.ts");
    await writeFile(join(root, "node_modules/x/i.js"), "2"); await writeFile(join(root, ".git/HEAD"), "other"); await writeFile(join(root, ".tool-cache/b"), "2");
    expect((await assessContract(root, snapshot, OK, false, null, "en")).blockers).toEqual(["Unnamed file changed: .gitignore", "Unnamed file changed: node_modules"]);
  }));
  test("a secret-named file rewritten at the same size with its time put back holds; files under names an operating system or editor leaves behind hold too, with a note on the name", async () => fixture(async root => {
    await writeFile(join(root, ".env"), "KEY=abc");
    const snapshot = await bindContract(root, contract);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    expect((await assessContract(root, snapshot, OK, false, null, "en")).status).toBe("contract-conditions-passed");
    const note = " (a name operating systems and editors leave behind; the content was not judged)";
    const leftovers = [".DS_Store", ".menu.ts.swp", "Thumbs.db", "menu.ts~"];
    for (const name of leftovers) await writeFile(join(root, name), "x");
    const held = await assessContract(root, snapshot, OK, false, null, "en");
    expect(held.blockers).toEqual(leftovers.map(name => `Unnamed file created: ${name}${note}`));
    expect(blockerText(held.blockers[0] as string, "de")).toBe("Nicht genannte Datei neu angelegt: .DS_Store (Name, wie ihn Betriebssysteme und Editoren hinterlassen; der Inhalt wurde nicht beurteilt)");
    for (const name of leftovers) await rm(join(root, name));
    const before = await stat(join(root, ".env"));
    await new Promise(r => setTimeout(r, 15));
    await writeFile(join(root, ".env"), "KEY=xyz"); await utimes(join(root, ".env"), before.atime, before.mtime);
    expect((await assessContract(root, snapshot, OK, false, null, "en")).blockers).toEqual(["Unnamed file changed: .env"]);
  }));
  test("more differences than the list holds are counted, not dropped", async () => fixture(async root => {
    const snapshot = await bindContract(root, contract);
    await writeFile(join(root, "menu.ts"), "openMenu()");
    for (let i = 0; i < 15; i++) await writeFile(join(root, `new${String(i).padStart(2, "0")}.txt`), "x");
    const r = await assessContract(root, snapshot, OK, false, null, "en");
    expect(r.unnamedFiles.total).toBe(15);
    expect(r.unnamedFiles.listed).toHaveLength(12);
    expect(r.blockers.at(-1)).toBe("3 further unnamed files differ.");
    expect(blockerText("3 further unnamed files differ.", "de")).toBe("3 weitere nicht genannte Dateien weichen ab.");
  }));
  test("a changed inventory in the snapshot is refused", async () => fixture(async root => {
    await writeFile(join(root, "notes.txt"), "keep");
    const snapshot = await bindContract(root, contract);
    const entries = snapshot.inventory?.entries.filter(e => e[0] !== "notes.txt");
    await expect(assessContract(root, { ...snapshot, inventory: { ...snapshot.inventory, entries } }, OK, false, null, "en")).rejects.toThrow("changed after binding");
  }));
});

describe("re-binding names the snapshot it replaces", () => {
  const wider = { ...contract, mayChange: ["menu.ts", "pricing.ts"], mustStay: [] as string[] };
  test("the new snapshot carries the old code, the reason and what was opened; the old one stays valid", async () => fixture(async root => {
    const first = await bindContract(root, contract, () => 1_000);
    const second = await bindContract(root, wider, () => 2_000, { snapshot: first, reason: "  Pricing has to change too, the owner said so.  " });
    expect(second.previous).toEqual({ snapshotCode: first.snapshotCode, contractId: first.contractId, boundAt: first.boundAt, reason: "Pricing has to change too, the owner said so.", released: ["pricing.ts"], unprotected: ["pricing.ts"] });
    expect(second.snapshotCode).not.toBe((await bindContract(root, wider, () => 2_000)).snapshotCode);
    await writeFile(join(root, "menu.ts"), "openMenu()"); await writeFile(join(root, "pricing.ts"), "price = 300");
    const report = await assessContract(root, second, OK, false, null, "en");
    expect(report.status).toBe("contract-conditions-passed");
    expect(report.replaces?.snapshotCode).toBe(first.snapshotCode);
    expect(report.replaces?.note).toContain("not checked");
    // The earlier contract still holds on the same state: re-binding does not rewrite it.
    const earlier = await assessContract(root, first, OK, false, null, "en");
    expect(earlier.blockers).toEqual(["Protected file changed: pricing.ts"]);
    expect(earlier.replaces).toBeNull();
  }));
  test("a narrower contract lists nothing as opened", async () => fixture(async root => {
    const first = await bindContract(root, wider, () => 1_000);
    const second = await bindContract(root, contract, () => 2_000, { snapshot: first, reason: "Back to the menu only." });
    expect(second.previous?.released).toEqual([]);
    expect(second.previous?.unprotected).toEqual([]);
  }));
  test("refuses a missing or excessive reason, a changed earlier snapshot and one dated later", async () => fixture(async root => {
    const first = await bindContract(root, contract, () => 1_000);
    await expect(bindContract(root, wider, () => 2_000, { snapshot: first, reason: "  " })).rejects.toThrow("reason");
    await expect(bindContract(root, wider, () => 2_000, { snapshot: first, reason: "x".repeat(501) })).rejects.toThrow("reason");
    await expect(bindContract(root, wider, () => 2_000, { snapshot: first, reason: undefined })).rejects.toThrow("reason");
    await expect(bindContract(root, wider, () => 2_000, { snapshot: { ...first, boundAt: "2020-01-01T00:00:00.000Z" }, reason: "why" })).rejects.toThrow("changed after binding");
    await expect(bindContract(root, wider, () => 500, { snapshot: first, reason: "why" })).rejects.toThrow("dated after");
  }));
  test("a reference edited after binding, or carried by an older format, is refused", async () => fixture(async root => {
    const first = await bindContract(root, contract, () => 1_000);
    const second = await bindContract(root, wider, () => 2_000, { snapshot: first, reason: "Pricing too." });
    const previous = second.previous!;
    await expect(assessContract(root, { ...second, previous: { ...previous, reason: "Something else." } }, OK, false, null, "en")).rejects.toThrow("changed after binding");
    await expect(assessContract(root, { ...second, previous: { ...previous, released: [] } }, OK, false, null, "en")).rejects.toThrow("changed after binding");
    await expect(assessContract(root, { ...second, previous: { ...previous, released: ["other.ts"] } }, OK, false, null, "en")).rejects.toThrow("earlier snapshot");
    await expect(assessContract(root, { ...second, previous: { ...previous, extra: 1 } }, OK, false, null, "en")).rejects.toThrow("Unknown");
    await expect(assessContract(root, { ...second, format: "tronm-contract-4" }, OK, false, null, "en")).rejects.toThrow("earlier snapshot");
  }));
  test("a contract bound without the reference carries none: the missing link is not noticed", async () => fixture(async root => {
    await bindContract(root, contract, () => 1_000);
    const fresh = await bindContract(root, wider, () => 2_000);
    expect(fresh.previous).toBeUndefined();
    expect((await assessContract(root, fresh, OK, false, null, "en")).replaces).toBeNull();
  }));
});

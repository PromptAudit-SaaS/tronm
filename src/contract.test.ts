import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile, rm, readdir, unlink, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  const legacy = { ...base, format: "tronm-contract-1" };
  const canonical = (v: any): string => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
  const snapshotCode = createHash("sha256").update(`tronm-contract-snapshot-1\n${canonical(legacy)}`).digest("hex");
  await writeFile(join(root, "menu.ts"), "openMenu()");
  expect((await assessContract(root, { ...legacy, snapshotCode }, OK, false, null, "en")).status).toBe("contract-conditions-passed");
}));

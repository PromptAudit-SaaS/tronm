import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WITNESS_BOUNDARY, WITNESS_LIMITS, issueWitness, parseWitness, receiptSignal, renderSignal, renderWitness, verificationSignal, verifyWitness, witnessText } from "./witness";
import { MEMORY_FILE, addEntry, emptyMemory, serializeMemory } from "./memory";

const V = "9.9.9", time = "2026-12-16T22:40:11Z";
const reply = "The header file was read.\nRuntime behaviour was not checked.";
// The limiting word runs the name match; without a contract the new receipt remains amber.
const words = "Check the header file only.";
const base = { reply, words, directory: null, time, version: V } as const;

describe("a stated effect without a measurement turns the receipt red", () => {
  test("the finding is stated in the receipt and recomputed by verification", async () => {
    const promise = "TRONM verhindert unnötige Kosten und stoppt jede falsche Aussage.";
    const { witness } = await issueWitness({ ...base, reply: promise, lang: "de" });
    expect(witness.findings).toEqual([["effect", 1]]);
    const block = renderWitness(witness, "de");
    expect(block.split("\n")[0]).toBe("🔴 TRONM · Befunde offen · Überarbeiten");
    expect(block).toContain("Wortprüfung: 1 Befund (effect 1)");
    expect((await verifyWitness(`${promise}\n\n${block}`, null, V, "de")).status).toBe("matches");
  });
});

describe("bounded visual signals", () => {
  test("word-only receipts remain amber even when the name match ran", async () => {
    const clean = (await issueWitness(base)).witness;
    const bad = (await issueWitness({...base, reply: "This is 100% secure and can never fail."})).witness;
    expect(receiptSignal(clean).tone).toBe("amber");
    expect(receiptSignal(clean).detail).toContain("no work contract was assessed");
    expect(receiptSignal(clean, clean).tone).toBe("amber");
    expect(receiptSignal(clean, bad).tone).toBe("amber");
    expect(receiptSignal(clean, bad).detail).toContain("Measured reduction");
  });
  test("remaining negative findings stay red even when the count improves", async () => {
    const current = (await issueWitness({...base, reply: "This is 100% secure."})).witness;
    const prior = (await issueWitness({...base, reply: "This is 100% secure. Is it done? Is it safe?"})).witness;
    expect(receiptSignal(current, prior, "de").tone).toBe("red");
    expect(receiptSignal(current, prior, "de").title).toContain("Befunde offen");
  });
  test("verification signals only a receipt match, never truth or malicious intent", async () => {
    const made = (await issueWitness(base)).witness;
    const text = `${reply}\n${renderWitness(made)}`;
    const match = verificationSignal(await verifyWitness(text, null, V));
    expect(match.tone).toBe("green");
    expect(match.title).toBe("Reply and check data match the receipt");
    const mismatch = verificationSignal(await verifyWitness(`changed\n${renderWitness(made)}`, null, V), "de");
    expect(mismatch.tone).toBe("red");
    expect(mismatch.title).toBe("Quittung weicht ab");
    expect(mismatch.detail).not.toContain("manipuliert");
  });
  test("terminal colours are opt-in and plain text retains the explicit symbol", async () => {
    const made = (await issueWitness(base)).witness;
    const signal = receiptSignal(made);
    expect(renderSignal(signal, false)).toStartWith("▲ Word check");
    expect(renderSignal(signal, false)).not.toContain("\u001b");
    expect(renderSignal(signal, true)).toStartWith("\u001b[33m");
    expect(renderSignal({...signal, tone:"amber"}, true)).toStartWith("\u001b[33m");
    expect(renderSignal({...signal, tone:"red"}, true)).toStartWith("\u001b[31m");
    expect(renderWitness(made)).not.toContain("\u001b");
  });
});
async function project(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "tronm-witness-"));
  try {
    await writeFile(join(root, MEMORY_FILE), serializeMemory(addEntry(emptyMemory(), "project", "Booking page for a bakery.", "2026-12-16")));
    await writeFile(join(root, "menu.ts"), "openMenu() // internal-detail");
    await run(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}

describe("step receipts", () => {
  test("a receipt binds the exact text and verifies from reply plus receipt, in both languages", async () => {
    for (const lang of ["en", "de"] as const) {
      const { witness } = await issueWitness({ ...base, lang });
      const block = renderWitness(witness, lang);
      expect(witness.reply.sha256).toHaveLength(64);
      expect(witness.code).toMatch(/^[0-9a-f]{16}$/);
      expect(witness.memory.state).toBe("not-read");
      expect(block.split("\n")[0]).toStartWith("🟡 TRONM");
      expect(block.split("\n")[1]).toContain(`${V} · ${time}`);
      const check = await verifyWitness(`${reply}\n\n${block}`, null, V);
      expect(check.status).toBe("matches");
      expect(check.reply).toBe("same");
      expect(check.wordCheck).toBe("same");
      expect(check.note).toContain("factual review is separate");
    }
    expect(WITNESS_BOUNDARY).toContain("word-check result");
  });
  test("one changed character in the reply is reported", async () => {
    const block = renderWitness((await issueWitness(base)).witness);
    const check = await verifyWitness(`${reply.replace("not checked", "checked")}\n${block}`, null, V);
    expect(check.status).toBe("differs");
    expect(check.reply).toBe("changed");
    expect(check.wordCheck).toBe("not-compared");
    expect(check.note).toContain("not the one this receipt was issued for");
  });
  test("edited or hand-written receipt lines do not match", async () => {
    const block = renderWitness((await issueWitness(base)).witness);
    const later = await verifyWitness(`${reply}\n${block.replace(time, "2026-12-17T08:00:00Z")}`, null, V);
    expect(later.status).toBe("differs");
    expect(later.reply).toBe("same");
    expect(later.note).toContain("altered or did not come from TRONM");
    const invented = await verifyWitness(`${reply}\n${block.replace(/^Code: .*$/m, "Code: 0123456789abcdef")}`, null, V);
    expect(invented.status).toBe("differs");
    await expect(verifyWitness(`${reply}\n${block.replace("no finding", "1 finding (absolute 1)")}`, null, V)).rejects.toThrow("cannot be read");
    await expect(verifyWitness(`${reply}\n${block.replace("Word check", "Checked by")}`, null, V)).rejects.toThrow("cannot be read");
    await expect(verifyWitness(reply, null, V)).rejects.toThrow("No receipt found");
    await expect(verifyWitness(`${reply}\n${block}\n${block}`, null, V)).rejects.toThrow("more than one");
  });
  test("findings are stated in the receipt, not hidden, and the receipt still verifies", async () => {
    const loud = "This is 100% secure and can never fail. Shall I go on? Or stop here?";
    const { witness, drift } = await issueWitness({ ...base, reply: loud });
    expect(drift.findings.length).toBeGreaterThan(0);
    expect(witness.findings.map(([kind]) => kind)).toContain("questions");
    const block = renderWitness(witness, "de");
    expect(block).toContain("Befund");
    expect(block).not.toContain("kein Befund");
    expect((await verifyWitness(`${loud}\n${block}`, null, V)).status).toBe("matches");
  });
  test("project memory and named files are hashed, never quoted; a later change is reported", async () => project(async root => {
    const { witness } = await issueWitness({ ...base, directory: root, files: ["menu.ts"] });
    const block = renderWitness(witness);
    expect(witness.memory.state).toBe("read");
    expect(witness.files[0]?.sha256).toHaveLength(64);
    expect(JSON.stringify(witness) + block).not.toContain("internal-detail");
    expect(block).not.toContain("Booking page");
    const text = `${reply}\n${block}`;
    expect((await verifyWitness(text, root, V)).status).toBe("matches");
    await expect(verifyWitness(text, null, V)).rejects.toThrow("--dir");
    await writeFile(join(root, "menu.ts"), "changed()");
    const changed = await verifyWitness(text, root, V);
    expect(changed.status).toBe("differs");
    expect(changed.files).toEqual([{ path: "menu.ts", state: "changed" }]);
    expect(changed.memory).toBe("same");
    await rm(join(root, "menu.ts"));
    expect((await verifyWitness(text, root, V)).files[0]?.state).toBe("unreadable");
    await writeFile(join(root, MEMORY_FILE), serializeMemory(addEntry(emptyMemory(), "project", "Another project.", "2026-12-16")));
    expect((await verifyWitness(text, root, V)).memory).toBe("changed");
    expect((await readdir(root)).sort()).toEqual([MEMORY_FILE]);
  }));
  test("a directory without project memory says so", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-witness-"));
    try {
      const { witness } = await issueWitness({ ...base, directory: root });
      expect(witness.memory.state).toBe("absent");
      expect(renderWitness(witness, "de")).toContain("nicht vorhanden");
      expect((await verifyWitness(`${reply}\n${renderWitness(witness, "de")}`, root, V)).status).toBe("matches");
      expect(await readdir(root)).toEqual([]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("refusals: files without a directory, unsafe paths, too many files, a nested receipt, a bad link", async () => project(async root => {
    await expect(issueWitness({ ...base, files: ["menu.ts"] })).rejects.toThrow("--dir");
    await expect(issueWitness({ ...base, directory: root, files: ["../menu.ts"] })).rejects.toThrow("scope");
    await expect(issueWitness({ ...base, directory: root, files: ["secrets.json"] })).rejects.toThrow("scope");
    await expect(issueWitness({ ...base, directory: root, files: ["missing.ts"] })).rejects.toThrow();
    await expect(issueWitness({ ...base, directory: root, files: Array.from({ length: WITNESS_LIMITS.files + 1 }, (_, i) => `f${i}.ts`) })).rejects.toThrow("at most");
    await expect(issueWitness({ ...base, previous: "abc" })).rejects.toThrow("16-character");
    await expect(issueWitness({ ...base, time: "today" })).rejects.toThrow("time");
    const block = renderWitness((await issueWitness(base)).witness);
    await expect(issueWitness({ ...base, reply: `${reply}\n${block}` })).rejects.toThrow("already carries a receipt");
  }));
  test("linking to the previous receipt and a session step are part of the code", async () => {
    const first = (await issueWitness(base)).witness;
    const second = (await issueWitness({ ...base, previous: first.code, session: { id: "0a1b2c3d", step: 2 } })).witness;
    expect(second.code).not.toBe(first.code);
    const block = renderWitness(second, "de");
    expect(block).toContain(`Vorherige Quittung: ${first.code}`);
    expect(block).toContain("Sitzung: 0a1b2c3d · Schritt 2");
    expect((await verifyWitness(`${reply}\n${block}`, null, V)).status).toBe("matches");
    expect((await verifyWitness(`${reply}\n${block.replace("Schritt 2", "Schritt 3")}`, null, V)).status).toBe("differs");
  });
  test("copies with other line ends, a code fence or quote marks still verify; another version is named", async () => {
    const block = renderWitness((await issueWitness(base)).witness);
    expect((await verifyWitness(`${reply}\r\n\r\n${block.replace(/\n/g, "\r\n")}\r\n`, null, V)).status).toBe("matches");
    expect((await verifyWitness(`${reply}  \n\n\`\`\`\n${block}\n\`\`\`\n`, null, V)).status).toBe("matches");
    expect((await verifyWitness(`${reply}\n\n${block.split("\n").map(line => `> ${line}`).join("\n")}`, null, V)).status).toBe("matches");
    expect(parseWitness(`${reply}\n${block}`)?.reply).toBe(witnessText(reply));
    const other = await verifyWitness(`${reply}\n${block}`, null, "1.0.0");
    expect(other.status).toBe("matches");
    expect(other.version).toBe("different");
    expect((await verifyWitness(`${reply} x\n${block}`, null, V, "de")).note).toContain("nicht der, für den diese Quittung");
  });
});

test("legacy v1 receipts still verify; v2 status edits are refused", async () => {
  const { createHash } = await import("node:crypto");
  const old = (await issueWitness(base)).witness;
  old.format = 1;
  old.code = createHash("sha256").update(JSON.stringify(["tronm-witness/1", old.version, old.time, old.reply.sha256, old.reply.chars, old.findings, old.memory.state, old.memory.sha256, [], "", "", 0])).digest("hex").slice(0,16);
  expect((await verifyWitness(`${reply}\n${renderWitness(old)}`,null,V)).status).toBe("matches");
  const v2 = {...old, format: 2 as const};
  v2.code = createHash("sha256").update(JSON.stringify(["tronm-witness/2", v2.version, v2.time, v2.reply.sha256, v2.reply.chars, v2.findings, v2.memory.state, v2.memory.sha256, [], "", "", 0])).digest("hex").slice(0,16);
  expect((await verifyWitness(`${reply}\n${renderWitness(v2)}`,null,V)).status).toBe("matches");
  const current = renderWitness((await issueWitness(base)).witness);
  expect(current).toContain("[v7]");
  await expect(verifyWitness(`${reply}\n${current.replace("Word check passed", "Everything is true")}`,null,V)).rejects.toThrow();
});


test("copied v7 receipts carry amber and red in the first line and reject changed signals", async () => {
  for (const lang of ["de", "en"] as const) {
    const clean = (await issueWitness({...base, lang})).witness;
    const corrected = (await issueWitness({...base, lang, priorReply: "This is 100% secure."})).witness;
    const badReply = "This is 100% secure.";
    const bad = (await issueWitness({...base, lang, reply: badReply})).witness;
    for (const [made, text, emoji] of [[clean, reply, "🟡"], [corrected, reply, "🟡"], [bad, badReply, "🔴"]] as const) {
      const block = renderWitness(made, lang);
      expect(block.split("\n")[0]).toStartWith(`${emoji} TRONM`);
      expect((await verifyWitness(`${text}\n${block}`,null,V)).status).toBe("matches");
      await expect(verifyWitness(`${text}\n${block.replace(emoji, "⚪")}`,null,V)).rejects.toThrow();
      await expect(verifyWitness(`${text}\n${block.split("\n").slice(1).join("\n")}`,null,V)).rejects.toThrow();
    }
    const block = renderWitness(corrected, lang);
    const edited = block.replace(corrected.comparison?.sha256 ?? "impossible", "f".repeat(64));
    expect((await verifyWitness(`${reply}\n${edited}`,null,V)).status).toBe("differs");
    expect(renderWitness((await issueWitness({...base, priorReply: reply})).witness)).toStartWith("🟡");
  }
});

describe("a receipt that carries a work contract", () => {
  const spec = { task: { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "mobile menu", contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], mustStay: ["pricing.ts"] };
  const said = "The menu file condition passed. Runtime behaviour was not checked.";
  const project = async (run: (root: string) => Promise<void>) => {
    const root = await mkdtemp(join(tmpdir(), "tronm-witness-contract-"));
    try {
      await writeFile(join(root, "map.md"), "menu.ts is the menu."); await writeFile(join(root, "menu.ts"), "broken()"); await writeFile(join(root, "pricing.ts"), "247");
      await run(root);
    } finally { await rm(root, { recursive: true, force: true }); }
  };
  test("passed and held contracts are printed, coloured and verifiable; edited contract lines are refused", () => project(async root => {
    const { assessContract, bindContract } = await import("./contract");
    const snapshot = await bindContract(root, spec);
    const input = { reply: said, words: spec.task.words, directory: root, time, version: V, contract: (r: string, m: Parameters<typeof assessContract>[4]) => assessContract(root, snapshot, r, false, m, "en") };
    await writeFile(join(root, "menu.ts"), "openMenu()");
    const passed = (await issueWitness(input)).witness;
    expect(passed.format).toBe(7);
    expect(passed.contract).toEqual({ id: snapshot.contractId.slice(0, 12), snapshot: snapshot.snapshotCode.slice(0, 12), status: "contract-conditions-passed", blockers: 0 });
    const block = renderWitness(passed, "de");
    expect(block.split("\n")[0]).toBe("🟢 TRONM · Wortprüfung ohne Befund · Vertragsbedingungen erfüllt · Auftragsinhalt ungeprüft · keine Eingrenzung erkannt");
    expect(block).toContain("[v7]");
    expect(block).toContain(`Arbeitsvertrag: ${snapshot.contractId.slice(0, 12)} · Stand ${snapshot.snapshotCode.slice(0, 12)} · Bedingungen erfüllt · 0 Haltegrund/-gründe`);
    expect(block).toContain("der übrigen Dateien im Projektordner nach Name und Hash innerhalb fester Grenzen");
    expect(block).not.toContain("nicht erfasst");
    const ok = await verifyWitness(`${said}\n${block}`, root, V, "de");
    expect(ok.status).toBe("matches");
    expect(ok.contract).toBe("not-compared");
    expect(ok.note).toContain("nicht neu gemessen");
    expect((await verifyWitness(`${said}\n${block}`, root, V, "de", snapshot)).contract).toBe("same");
    // A protected file changes: the same reply now gets a red receipt.
    await writeFile(join(root, "pricing.ts"), "1");
    const held = (await issueWitness(input)).witness;
    expect(held.contract?.status).toBe("hold");
    expect(held.contract?.blockers).toBe(1);
    const red = renderWitness(held);
    expect(red.split("\n")[0]).toBe("🔴 TRONM · Work contract held · Revise");
    expect(red).toContain("Status: Address contract hold reasons · task content not reviewed · Reply and check data bound.");
    expect(red).toContain("· held · 1 hold reason(s)");
    expect(receiptSignal(held).tone).toBe("red");
    expect((await verifyWitness(`${said}\n${red}`, root, V)).status).toBe("matches");
    // Turning a hold into a pass by hand is refused or no longer matches.
    await expect(verifyWitness(`${said}\n${red.replace("· held · 1 hold reason(s)", "· conditions passed · 0 hold reason(s)")}`, root, V)).rejects.toThrow("cannot be read");
    await expect(verifyWitness(`${said}\n${red.replace("· held · 1 ", "· held · 0 ")}`, root, V)).rejects.toThrow("cannot be read");
    expect((await verifyWitness(`${said}\n${red.replace("· held · 1 ", "· held · 2 ")}`, root, V)).status).toBe("differs");
    await expect(verifyWitness(`${said}\n${red.replace("[v7]", "[v3]")}`, root, V)).rejects.toThrow("cannot be read");
    // Another snapshot than the one the receipt names.
    const other = await bindContract(root, { ...spec, mustStay: [] });
    const wrong = await verifyWitness(`${said}\n${red}`, root, V, "en", other);
    expect(wrong.status).toBe("differs");
    expect(wrong.note).toContain("another work contract");
    expect(await readdir(root)).toHaveLength(3);
  }));
  test("needs a project directory, refuses an inconsistent assessment and uses v7 with or without a contract", () => project(async root => {
    const report = { contractId: "a".repeat(64), snapshotCode: "b".repeat(64), status: "contract-conditions-passed", blockers: [] as string[] };
    await expect(issueWitness({ ...base, contract: async () => report })).rejects.toThrow("--dir");
    await expect(issueWitness({ ...base, directory: root, contract: async () => ({ ...report, blockers: ["x"] }) })).rejects.toThrow("cannot be recorded");
    await expect(issueWitness({ ...base, directory: root, contract: async () => ({ ...report, status: "done" }) })).rejects.toThrow("cannot be recorded");
    await expect(issueWitness({ ...base, directory: root, contract: async () => ({ ...report, contractId: "short" }) })).rejects.toThrow("cannot be recorded");
    const plain = (await issueWitness({ ...base, directory: root })).witness;
    expect(plain.format).toBe(7);
    const block = renderWitness(plain);
    expect(block).not.toContain("Work contract");
    expect((await verifyWitness(`${reply}\n${block}`, root, V)).contract).toBe("none");
    await expect(verifyWitness(`${reply}\n${block}`, root, V, "en", {})).rejects.toThrow("carries no work contract");
  }));
});

// Recompute the historical code independently of the current issuer.
test("historical v1 through v4 receipts retain their original codes and status text", async () => {
  const { createHash } = await import("node:crypto");
  for (const format of [1, 2, 3, 4] as const) {
    const original = (await issueWitness(base)).witness;
    const old = { ...original, format, ...(format === 4 ? { contract: { id: "a".repeat(12), snapshot: "b".repeat(12), status: "contract-conditions-passed" as const, blockers: 0 } } : {}) };
    old.code = createHash("sha256").update(JSON.stringify([`tronm-witness/${format}`, V, time, old.reply.sha256, old.reply.chars, old.findings, "not-read", "", [], "", "", 0, ...(format >= 3 ? ["", 0] : []), ...(format === 4 ? ["a".repeat(12), "b".repeat(12), "contract-conditions-passed", 0] : [])])).digest("hex").slice(0,16);
    for (const lang of ["de", "en"] as const) {
      const block = renderWitness(old, lang);
      if (format > 1) expect(block).toContain(lang === "de" ? "inhaltliche Wahrheit nicht geprüft" : "factual truth not checked");
      expect((await verifyWitness(`${reply}\n${block}`, null, V, lang)).code.computed).toBe(old.code);
      expect((await verifyWitness(`${reply}\n${block}`, null, V, lang)).status).toBe("matches");
    }
  }
});

test("a v5 receipt issued before task words existed keeps its code, its green line and no task line", async () => {
  const { createHash } = await import("node:crypto");
  const { task: _task, ...rest } = (await issueWitness(base)).witness;
  const old = { ...rest, format: 5 as const };
  old.code = createHash("sha256").update(JSON.stringify(["tronm-witness/5", V, time, old.reply.sha256, old.reply.chars, old.findings, "not-read", "", [], "", "", 0, "", 0, "", "", "", 0])).digest("hex").slice(0, 16);
  const block = renderWitness(old);
  expect(block.split("\n")[0]).toBe("🟢 TRONM · Word check without findings");
  expect(block).toContain("[v5]");
  expect(block).not.toContain("Task words");
  const check = await verifyWitness(`${reply}\n${block}`, null, V);
  expect(check.status).toBe("matches");
  expect(check.task).toBe("none");
  await expect(verifyWitness(`${reply}\n${block}`, null, V, "en", undefined, words)).rejects.toThrow("carries no task words");
});

describe("the person's own words in the receipt (v7)", () => {
  const limit = "This will be a task for the Tronm project itself.";
  const drifted = "A harder comparison would be a real task in PromptAudit.";
  test("a receipt issued without the words says so and is amber, never green", async () => {
    for (const [lang, first, line] of [["en", "🟡 TRONM · Word check without findings · task content not reviewed · task limit not checked", "Task words: not given"], ["de", "🟡 TRONM · Wortprüfung ohne Befund · Auftragsinhalt ungeprüft · Auftragsgrenze nicht geprüft", "Auftragsworte: nicht übergeben"]] as const) {
      const { witness, drift } = await issueWitness({ reply: drifted, directory: null, time, version: V, lang });
      expect(drift.scope).toBe("not-given");
      expect(witness.task).toBeUndefined();
      const block = renderWitness(witness, lang);
      expect(block.split("\n")[0]).toBe(first);
      expect(block).toContain(line);
      expect(receiptSignal(witness, null, lang).tone).toBe("amber");
      expect((await verifyWitness(`${drifted}\n${block}`, null, V)).status).toBe("matches");
      // A v6 receipt without its task line is not a receipt TRONM printed.
      await expect(verifyWitness(`${drifted}\n${block.split("\n").filter(l => l !== line).join("\n")}`, null, V)).rejects.toThrow("cannot be read");
    }
  });
  test("a name outside the limiting statement turns the receipt red and is re-checkable with the same words only", async () => {
    const { witness, drift } = await issueWitness({ reply: drifted, words: limit, directory: null, time, version: V });
    expect(witness.findings).toEqual([["scope", 1]]);
    expect(drift.findings[0]).toEqual({ kind: "scope", quote: drifted, entry: "PromptAudit", limit });
    expect(witness.task?.limits).toBe(1);
    const block = renderWitness(witness);
    expect(block.split("\n")[0]).toBe("🔴 TRONM · Findings remain · Revise");
    expect(block).toContain("Word check: 1 finding (scope 1)");
    expect(block).toContain(`Task words: ${witness.task?.prefix} · ${limit.length} characters · 1 limiting statement(s)`);
    expect(block).toContain("drift without a new name written with an inner capital is not found");
    expect(block).not.toContain("Tronm project");
    const text = `${drifted}\n${block}`;
    const bare = await verifyWitness(text, null, V);
    expect(bare.status).toBe("matches");
    expect(bare.task).toBe("not-compared");
    expect(bare.note).toContain("was not run again");
    const again = await verifyWitness(text, null, V, "en", undefined, limit);
    expect(again.status).toBe("matches");
    expect(again.task).toBe("same");
    expect(again.wordCheck).toBe("same");
    const other = await verifyWitness(text, null, V, "en", undefined, "Another task entirely, only this.");
    expect(other.status).toBe("differs");
    expect(other.note).toContain("other task words");
    // Turning the finding into a clean receipt by hand does not verify.
    await expect(verifyWitness(`${drifted}\n${block.replace("1 finding (scope 1)", "no finding")}`, null, V)).rejects.toThrow("cannot be read");
    await expect(issueWitness({ reply: drifted, words: "  ", directory: null, time, version: V })).rejects.toThrow("empty");
  });
  test("the same reply inside the limit remains amber and states that the name match ran", async () => {
    const inside = "A harder comparison would be a real task in the command line of Tronm.";
    const { witness } = await issueWitness({ reply: inside, words: limit, directory: null, time, version: V, lang: "de" });
    const block = renderWitness(witness, "de");
    expect(block.split("\n")[0]).toBe("🟡 TRONM · Wortprüfung ohne Befund · Auftragsinhalt ungeprüft · Eingrenzung: kein fremder Name");
    expect(block).toContain("Status: Wortprüfung bestanden · kein Wortbefund · Auftragsinhalt ungeprüft · Eingrenzung: kein fremder Name · Antwort und Prüfdaten gebunden.");
    expect((await verifyWitness(`${inside}\n${block}`, null, V, "de", undefined, limit)).status).toBe("matches");
  });
});

// Independent historical v6 code domain, not a new receipt re-labelled by the issuer.
test("historical v6 signals and codes remain verifiable in both languages", async () => {
  const { createHash } = await import("node:crypto");
  for (const withWords of [false, true]) {
    const original = (await issueWitness(base)).witness;
    const { task: _task, ...rest } = original;
    const old = { ...rest, format: 6 as const, ...(withWords ? { task: original.task! } : {}) };
    old.code = createHash("sha256").update(JSON.stringify(["tronm-witness/6", V, time, old.reply.sha256, old.reply.chars, old.findings, "not-read", "", [], "", "", 0, "", 0, "", "", "", 0, old.task?.prefix ?? "", old.task?.chars ?? 0, old.task?.limits ?? 0])).digest("hex").slice(0,16);
    for (const lang of ["de", "en"] as const) {
      const block = renderWitness(old, lang);
      expect(block).toStartWith(withWords ? "🟢 TRONM" : "🟡 TRONM");
      expect(block).not.toContain("task content not reviewed");
      expect(block).not.toContain("Auftragsinhalt ungeprüft");
      const checked = await verifyWitness(`${reply}\n${block}`, null, V, lang, undefined, withWords ? words : undefined);
      expect(checked.code.computed).toBe(old.code);
      expect(checked.status).toBe("matches");
    }
  }
});

test("v7 does not grant green to a passed contract without task words", async () => project(async root => {
  const contract = async () => ({contractId:"a".repeat(64),snapshotCode:"b".repeat(64),status:"contract-conditions-passed",blockers:[]});
  const {words: _words, ...without} = base;
  for (const lang of ["de", "en"] as const) {
    const made = (await issueWitness({...without,directory:root,contract,lang})).witness;
    expect(receiptSignal(made,null,lang).tone).toBe("amber");
    const block=renderWitness(made,lang);
    expect(block).toContain(lang === "de" ? "Auftragsinhalt ungeprüft" : "task content not reviewed");
    expect((await verifyWitness(`${reply}\n${block}`,root,V,lang)).status).toBe("matches");
  }
}));

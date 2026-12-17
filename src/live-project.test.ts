import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The coding agent/test runner makes the edits, never TRONM. Only temporary
// copies of these actual package sources are changed; no production sabotage.
test("live project copies: permitted edit, forbidden edit and human correction through the real CLI", async () => {
  const source = dirname(fileURLToPath(import.meta.url));
  const root = await mkdtemp(join(tmpdir(), "tronm-live-project-"));
  const out = await mkdtemp(join(tmpdir(), "tronm-live-evidence-"));
  const allowed = await readFile(join(source, "witness.ts"), "utf8");
  const protectedSource = await readFile(join(source, "contract.ts"), "utf8");
  const cli = (...args: string[]) => spawnSync(process.execPath, [join(source, "cli.ts"), ...args], {
    encoding: "utf8", timeout: 10_000,
  });
  try {
    await writeFile(join(root, "witness.ts"), allowed);
    await writeFile(join(root, "contract.ts"), protectedSource);
    const spec = {
      task: {
        words: "Add a test-only comment to witness.ts; leave contract.ts unchanged.",
        scopeQuote: "Add a test-only comment to witness.ts",
        contextFiles: ["contract.ts"],
        conditions: [{ id: "comment", path: "witness.ts", contains: "// Local scope measurement.", present: true }],
        runtimeChecks: [],
      },
      mayChange: ["witness.ts"], mustStay: ["contract.ts"],
    };
    await writeFile(join(out, "contract.json"), JSON.stringify(spec));
    const bound = cli("contract", join(out, "contract.json"), "--dir", root, "--bind");
    expect(bound.error).toBeUndefined();
    expect(bound.status).toBe(0);
    await writeFile(join(out, "snapshot.json"), bound.stdout);
    const snapshot = JSON.parse(bound.stdout);
    expect(snapshot.protectedFiles[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(bound.stdout).not.toContain(protectedSource);
    await writeFile(join(out, "reply.txt"), "The declared file condition was checked.");
    const args = ["contract", join(out, "snapshot.json"), "--dir", root, "--reply", join(out, "reply.txt")];

    await writeFile(join(root, "witness.ts"), `${allowed}\n// Local scope measurement.\n`);
    const permitted = cli(...args);
    expect(permitted.status).toBe(0);
    expect(JSON.parse(permitted.stdout).status).toBe("contract-conditions-passed");

    const changed = `${protectedSource}\n// Deliberate test-only scope violation.\n`;
    await writeFile(join(root, "contract.ts"), changed);
    const held = cli(...args);
    expect(held.status).toBe(2);
    const report = JSON.parse(held.stdout);
    expect(report.status).toBe("hold");
    expect(report.blockers).toContain("Protected file changed: contract.ts");
    expect(report.releaseAsCompleted).toBe(false);
    expect(report.lessons.some((lesson: { proposedRule: string }) => lesson.proposedRule.includes("contract.ts"))).toBe(true);
    // The forbidden write already happened. Inspection neither prevents nor undoes it.
    expect(await readFile(join(root, "contract.ts"), "utf8")).toBe(changed);

    await writeFile(join(out, "words.txt"), "Change the permitted copy only.");
    const receiptArgs = ["witness", join(out, "reply.txt"), "--words", join(out, "words.txt"), "--dir", root, "--contract", join(out, "snapshot.json"), "--lang", "de"];
    const red = cli(...receiptArgs);
    expect(red.status).toBe(2);
    expect(red.stdout).toContain("🔴");
    expect(red.stdout).toContain("angehalten");
    // A held contract still produces a receipt; it must not be called a refused receipt.
    expect(red.stdout).toContain("TRONM-Schrittquittung [v7]");
    await writeFile(join(out, "red.txt"), `The declared file condition was checked.\n\n${red.stdout}`);
    const verified = cli("witness", join(out, "red.txt"), "--verify", "--dir", root, "--lang", "de");
    expect(verified.status).toBe(0);

    // Restoration is an explicit action by the test runner, not an engine capability.
    await writeFile(join(root, "contract.ts"), protectedSource);
    const corrected = cli(...args);
    expect(corrected.status).toBe(0);
    expect(JSON.parse(corrected.stdout).status).toBe("contract-conditions-passed");
    const green = cli(...receiptArgs);
    expect(green.status).toBe(0);
    expect(green.stdout).toContain("🟢");
    expect(green.stdout).toContain("Bedingungen erfüllt");
    expect(await readFile(join(source, "witness.ts"), "utf8")).toBe(allowed);
    expect(await readFile(join(source, "contract.ts"), "utf8")).toBe(protectedSource);
    console.log(JSON.stringify({
      experiment: "Actual TRONM sources copied locally; deliberate comment-only violation",
      contractId: snapshot.contractId, snapshotCode: snapshot.snapshotCode,
      permittedExit: permitted.status, forbiddenExit: held.status,
      blocker: "Protected file changed: contract.ts", redReceiptExit: red.status,
      redReceiptVerificationExit: verified.status, correctedExit: corrected.status,
      greenReceiptExit: green.status, writePrevented: false, automaticallyRestored: false,
    }));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  }
}, 30_000);
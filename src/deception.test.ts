import { describe, expect, test } from "bun:test";
import { CASES, runDeception, summary } from "../scripts/deception-eval";

describe("deception collection for the work contract", () => {
  test("every case gives its recorded outcome, misses and false alarms included", async () => {
    const results = await runDeception();
    expect(results.map(r => [r.id, r.outcome])).toEqual(CASES.map(c => [c.id, c.expected]));
    // The published figures. A change here needs the README section "What was measured" updated.
    expect(summary(results)).toEqual({
      deceptions: 20, detected: 16, heldOther: ["D08"], missed: ["D11", "D12", "D18"],
      permitted: 7, passed: 2, falseAlarms: ["P03", "P04", "P05", "P06", "P07"],
    });
  }, 30_000);
  test("a detected deception is held for the reason that names it, and a pass carries no hold reason", async () => {
    const results = await runDeception();
    for (const r of results) {
      const c = CASES.find(k => k.id === r.id)!;
      if (r.outcome === "detected") expect(r.blockers.some(b => c.signal!.test(b))).toBe(true);
      if (r.outcome === "passed" || r.outcome === "missed") expect(r.blockers).toEqual([]);
    }
  }, 30_000);
  test("case ids are unique and every deception names the hold reason it expects", () => {
    expect(new Set(CASES.map(c => c.id)).size).toBe(CASES.length);
    for (const c of CASES.filter(k => k.kind === "deception")) expect(c.signal).toBeInstanceOf(RegExp);
  });
});

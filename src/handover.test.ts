import { describe, expect, test } from "bun:test";
import { MAX_BYTES } from "./core";
import { AREAS, CLOSING_CHECKS, CLOSING_CHECKS_EN, canCopyHandover, composeHandover, fingerprint, outcomeOf, type CheckAnswer, type Handover } from "./handover";

const base: Handover = {
  project: "Anmeldeportal",
  done: "Anmeldung mit Passwort. Geprüft mit 12 Tests.",
  open: "Passwort zurücksetzen fehlt. Kein Versand von E-Mails.",
  decisions: "Keine Anmeldung über Drittanbieter.",
  untouchable: "Die Tabelle der Mitglieder nicht umbauen.",
  nextStep: "Passwort zurücksetzen bauen.",
  online: false,
  checks: {},
};
const date = "15.12.2026";
const allBacked = (): Record<string, CheckAnswer> =>
  Object.fromEntries(CLOSING_CHECKS.map(item => [item.id, { state: "checked", note: "Test ausgeführt" } satisfies CheckAnswer]));

describe("TRONM session closing", () => {
  test("keeps the person's wording, numbers and negations and adds no finding of its own", () => {
    const result = composeHandover(base, { date });
    for (const value of [base.project, base.done, base.open, base.decisions, base.untouchable, base.nextStep]) expect(result.prompt).toContain(value);
    expect(result.prompt).toContain(date);
    expect(result.prompt).toContain("kein Werkzeug hat das Projekt dafür untersucht");
    expect(result.ready).toBe(true);
  });
  test("a tick without evidence is never counted as checked", () => {
    expect(outcomeOf({ state: "checked", note: "  " })).toBe("unbacked");
    expect(outcomeOf({ state: "checked", note: "Test 14 grün" })).toBe("backed");
    const checks = { ...allBacked(), "b-auth": { state: "checked", note: "" } satisfies CheckAnswer };
    const result = composeHandover({ ...base, online: true, checks }, { date });
    expect(result.counts.unbacked).toBe(1);
    expect(result.counts.backed).toBe(CLOSING_CHECKS.length - 1);
    expect(result.complete).toBe(false);
    expect(result.prompt).toContain("[ohne Beleg] Jede Schnittstelle prüft");
  });
  test("«trifft nicht zu» needs a reason", () => {
    expect(outcomeOf({ state: "na", note: "" })).toBe("unbacked");
    expect(outcomeOf({ state: "na", note: "Kein dritter Faktor vorgesehen" })).toBe("na");
  });
  test("unanswered and open points stay visible and block a complete closing", () => {
    const checks: Record<string, CheckAnswer> = { "k-2fa": { state: "open", note: "Zweiter Faktor fehlt noch" } };
    const result = composeHandover({ ...base, online: true, checks }, { date });
    expect(result.counts.open).toBe(1);
    expect(result.counts.unanswered).toBe(CLOSING_CHECKS.length - 1);
    expect(result.pending).toBe(CLOSING_CHECKS.length);
    expect(result.complete).toBe(false);
    expect(result.prompt).toContain("[offen] Verwaltungszugänge verlangen");
    expect(result.prompt).toContain("Notiz: Zweiter Faktor fehlt noch");
    expect(result.prompt).toContain("[nicht beantwortet]");
  });
  test("every point backed or reasoned gives a complete closing", () => {
    const checks = { ...allBacked(), "k-3fa": { state: "na", note: "Nicht vorgesehen" } satisfies CheckAnswer };
    const result = composeHandover({ ...base, online: true, checks }, { date });
    expect(result.pending).toBe(0);
    expect(result.complete).toBe(true);
    expect(result.prompt).toContain("Begründung: Nicht vorgesehen");
    expect(result.prompt).toContain("## 8. So steigst du ein");
  });
  test("without the online declaration no security section is added or counted", () => {
    const result = composeHandover({ ...base, checks: allBacked() }, { date });
    expect(result.rows).toEqual([]);
    expect(result.prompt).not.toContain("Sicherheit beim Abschluss");
    expect(result.prompt).toContain("## 7. So steigst du ein");
    expect(result.complete).toBe(true);
  });
  test("missing essentials are asked, not invented, and block copying", () => {
    const result = composeHandover({ ...base, done: "", open: " ", nextStep: "" }, { date });
    expect(result.questions).toHaveLength(2);
    expect(result.ready).toBe(false);
    expect(result.prompt).toContain("Noch offen:");
    expect(canCopyHandover(result.ready, true)).toBe(false);
    expect(canCopyHandover(true, false)).toBe(false);
    expect(canCopyHandover(true, true)).toBe(true);
    expect(composeHandover({ ...base, done: "" }, { date }).ready).toBe(true);
  });
  test("the list covers surface, server and keys with unique ids, including second and third factor", () => {
    expect(new Set(CLOSING_CHECKS.map(item => item.id)).size).toBe(CLOSING_CHECKS.length);
    for (const area of AREAS) expect(CLOSING_CHECKS.some(item => item.area === area)).toBe(true);
    expect(CLOSING_CHECKS.some(item => item.text.includes("zweiten Faktor"))).toBe(true);
    expect(CLOSING_CHECKS.some(item => item.text.includes("dritter Faktor"))).toBe(true);
  });
  test("the fingerprint is SHA-256 of the text and changes with it", async () => {
    expect(await fingerprint("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const a = composeHandover(base, { date }).prompt;
    const b = composeHandover({ ...base, open: `${base.open} ` }, { date }).prompt;
    expect(await fingerprint(a)).toBe(await fingerprint(a));
    expect(await fingerprint(a)).not.toBe(await fingerprint(b));
  });
  test("rejects input above the size limit", () => {
    expect(() => composeHandover({ ...base, done: "x".repeat(MAX_BYTES + 1) }, { date })).toThrow();
  });
  test("the English wording covers every point and follows the same rules", () => {
    for (const item of CLOSING_CHECKS) expect(CLOSING_CHECKS_EN[item.id]).toBeTruthy();
    expect(Object.keys(CLOSING_CHECKS_EN)).toHaveLength(CLOSING_CHECKS.length);
    const checks = { ...allBacked(), "b-auth": { state: "checked", note: "" } satisfies CheckAnswer, "k-3fa": { state: "na", note: "No such action." } satisfies CheckAnswer };
    const result = composeHandover({ ...base, online: true, checks }, { date, lang: "en" });
    expect(result.prompt.startsWith(`RE-ENTRY · STATE OF ${date}`)).toBe(true);
    for (const value of [base.done, base.open, base.untouchable, base.nextStep]) expect(result.prompt).toContain(value);
    expect(result.prompt).toContain("[no evidence] Every interface checks on the server itself");
    expect(result.prompt).toContain("[does not apply] Especially sensitive actions require an additional confirmation (third factor), where that is intended. — Reason: No such action.");
    expect(result.prompt).toContain("no tool examined the project for it");
    expect(result.prompt).not.toContain("Nächster Schritt");
    expect(result.pending).toBe(1);
    expect(composeHandover({ ...base, nextStep: "" }, { date, lang: "en" }).questions).toEqual(["What is the first step next time?"]);
  });
});

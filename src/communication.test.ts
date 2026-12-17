import { describe, expect, test } from "bun:test";
import { canCopyBrief, composeBrief, type CommunicationBrief } from "./communication";
import { MAX_BYTES } from "./core";
import { ONLINE_SAFEGUARDS } from "./safeguards";
const example: CommunicationBrief = {
  idea: "Ich möchte Ballspiele für eine Gruppe planen.",
  goal: "Gemeinsam bewegen, ohne Wettkampfdruck.",
  firstResult: "Drei Spielvorschläge für 20 Minuten.",
  exclusions: "Kein Ausscheiden. Keine zusätzlichen Geräte.",
  acceptance: "Jeder Vorschlag nennt Regeln, Dauer und eine einfache Variante.",
};
describe("TRONM communication brief", () => {
  test("preserves the user's original task, numbers, negations and constraints", () => {
    const input = { ...example, idea: "  Kein Shop. Budget 12'480. Drei Texte, nicht Code.  " };
    const result = composeBrief(input);
    for (const value of Object.values(input)) expect(result.prompt).toContain(value);
    expect(result.readyForReview).toBe(true);
    expect(result.questions).toEqual([]);
  });
  test("does not invent goals, deliverables or success criteria from a vague idea", () => {
    const result = composeBrief({ idea: "Mach etwas Schönes", goal: "", firstResult: "", exclusions: "", acceptance: "" });
    expect(result.readyForReview).toBe(false);
    expect(result.questions).toHaveLength(3);
    expect(result.prompt).toContain("Noch offen:");
    expect(result.prompt).not.toContain("Online-Shop");
  });
  test("only asks for missing essentials, optional limits do not block review", () => {
    const result = composeBrief({ ...example, firstResult: "  ", exclusions: "" });
    expect(result.questions).toEqual(["Was soll die KI als Erstes konkret liefern?"]);
    expect(composeBrief({ ...example, exclusions: "" }).readyForReview).toBe(true);
  });
  test("supports non-coding tasks without imposing country, provider or privacy rules", () => {
    const result = composeBrief(example);
    for (const word of ["Schweiz", "US-Server", "Zero-Knowledge", "WORM", "Datenbank", "Login"]) expect(result.prompt).not.toContain(word);
    expect(result.prompt).toContain("Ballspiele");
  });
  test("keeps conflicting requirements visible instead of silently resolving them", () => {
    const result = composeBrief({ ...example, goal: "Zehn Spiele", firstResult: "Genau drei Spiele" });
    expect(result.prompt).toContain("Zehn Spiele");
    expect(result.prompt).toContain("Genau drei Spiele");
    expect(result.prompt).toContain("Widersprüche");
  });
  test("copy requires both complete essentials and explicit human confirmation", () => {
    expect(canCopyBrief(false, false)).toBe(false);
    expect(canCopyBrief(false, true)).toBe(false);
    expect(canCopyBrief(true, false)).toBe(false);
    expect(canCopyBrief(true, true)).toBe(true);
  });
  test("adds the security baseline and the five specialists only when the user declares the result goes online", () => {
    const offline = composeBrief({ ...example, idea: "Eine Website mit Login und Shop" });
    expect(offline.specialists).toEqual([]);
    expect(offline.prompt).not.toContain("Sicherheit, weil das Ergebnis online geht");
    expect(offline.prompt).toContain("6. So arbeiten wir zusammen");
    const online = composeBrief(example, { online: true });
    for (const item of ONLINE_SAFEGUARDS) expect(online.prompt).toContain(item);
    expect(online.prompt).toContain("7. So arbeiten wir zusammen");
    expect(online.prompt).toContain("nicht vollständig");
    expect(online.specialists.map(s => s.name)).toEqual(["NVIDIA SkillSpector", "Claude Code Security Review (Anthropic)", "Cloudflare Security Audit Skill", "TruffleHog", "Strix"]);
    for (const s of online.specialists) { expect(s.state).toBe("recommended-not-run"); expect(s.url.startsWith("https://github.com/")).toBe(true); }
    for (const value of Object.values(example)) expect(online.prompt).toContain(value);
  });
  test("requires questions before execution and limits the clarification round", () => {
    const result = composeBrief(example);
    expect(result.prompt).toContain("stelle zuerst höchstens drei entscheidende Fragen und warte auf meine Antwort");
    expect(result.prompt).toContain("Beginne in diesem Fall noch nicht mit Entwurf, Planung oder Umsetzung");
    expect(result.prompt).toContain("Wenn Klärung nötig ist, antworte nur mit:");
  });
  test("requires evidence for each acceptance criterion and leaves unavailable context open", () => {
    const result = composeBrief(example);
    expect(result.prompt).toContain("Kriterium | konkreter Beleg | Status (geprüft / nicht geprüft / offen)");
    expect(result.prompt).toContain("Hast du keinen Zugriff, fordere die benötigten Ausschnitte an");
    expect(result.prompt).toContain("gespeicherten Erinnerungen ohne Nachweis");
  });
  test("keeps scope and exclusions binding without silently replacing negative instructions", () => {
    const result = composeBrief({ ...example, exclusions: "NICHT veröffentlichen. Nur 2 Varianten." });
    expect(result.prompt).toContain("NICHT veröffentlichen. Nur 2 Varianten.");
    expect(result.prompt).toContain("Bewahre genannte Zahlen, Namen, Bedingungen und Verneinungen");
    expect(result.prompt).toContain("Bearbeite nur das erste konkrete Ergebnis");
    expect(result.prompt).toContain("benenne den Konflikt und frage nach");
  });
  test("numbers the answer schema after the optional online baseline", () => {
    expect(composeBrief(example).prompt).toContain("## 7. Antwortschema");
    expect(composeBrief(example, { online: true }).prompt).toContain("## 8. Antwortschema");
  });
  test("refuses empty ideas and oversized combined input", () => {
    expect(() => composeBrief({ ...example, idea: " " })).toThrow();
    expect(() => composeBrief({ ...example, goal: "x".repeat(MAX_BYTES) })).toThrow();
  });
  test("the English frame keeps the same statements, questions and baseline", () => {
    const vague = composeBrief({ idea: "Make something nice", goal: "", firstResult: "", exclusions: "", acceptance: "" }, { lang: "en" });
    expect(vague.questions).toHaveLength(3);
    expect(vague.readyForReview).toBe(false);
    expect(vague.prompt).toContain("Still open: What do you want to achieve with your idea?");
    const online = composeBrief(example, { online: true, lang: "en" });
    for (const value of Object.values(example)) expect(online.prompt).toContain(value);
    expect(online.prompt.startsWith("MY ORDER FOR THE AI")).toBe(true);
    expect(online.prompt).toContain("6. Security, because the result goes online");
    expect(online.prompt).toContain("8. Answer format");
    expect(online.prompt).not.toContain("Sicherheit");
    expect(online.specialists.map(s => s.name)).toEqual(composeBrief(example, { online: true }).specialists.map(s => s.name));
    expect(composeBrief(example, { lang: "en" }).prompt).toContain("6. How we work together");
  });
});

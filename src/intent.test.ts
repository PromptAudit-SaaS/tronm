import { describe, expect, test } from "bun:test";
import { assembleIntentBrief, buildUnderstanding, checkWords, extractJson, intentRequest, parseReading, quoteInWords, readingWarnings, validateReading, type IntentModel } from "./intent";

const words = "Ich will eine Seite für meine Kuchen. Leute sollen bestellen, aber ich will nicht immer am Handy sein.";
const model: IntentModel = {
  language: "de",
  goal: "Die Person möchte eine Seite, auf der Leute ihre Kuchen bestellen können.",
  said: [
    { point: "Eine Seite für die eigenen Kuchen", quote: "eine Seite für meine Kuchen" },
    { point: "Bezahlung mit einer Bezahl-App", quote: "mit der App bezahlen" },
  ],
  possible: [{ point: "Möglicherweise sollen Bestellungen gesammelt eintreffen.", quote: "nicht immer am Handy" }],
  open: ["Abholung oder Lieferung"],
  expertise: ["Bestellabläufe"],
  question: { text: "", why: "", options: [] },
};

describe("intent reading", () => {
  test("a quote counts only if it stands in the person's own words", () => {
    expect(quoteInWords(words, "«nicht immer am  Handy»")).toBe(true);
    expect(quoteInWords(words, "mit der App bezahlen")).toBe(false);
    expect(quoteInWords(words, "")).toBe(false);
  });
  test("a point called said without a literal quote is moved to possible meaning", () => {
    const u = buildUnderstanding(words, model);
    expect(u.said.map(s => s.point)).toEqual(["Eine Seite für die eigenen Kuchen"]);
    expect(u.downgraded).toBe(1);
    expect(u.possible.find(p => p.point === "Bezahlung mit einer Bezahl-App")?.quoteFound).toBe(false);
    expect(readingWarnings(u)).toHaveLength(1);
  });
  test("numbers the person never wrote are reported", () => {
    const u = buildUnderstanding("20 T-Shirts für 35 Franken", { ...model, goal: "20 T-Shirts für 35 Franken und 7 Franken Versand verkaufen.", said: [], possible: [] });
    expect(u.inventedNumbers).toEqual(["7"]);
  });
  test("the order carries the original words unchanged and says whether the person confirmed", () => {
    const u = buildUnderstanding(words, model);
    expect(u.question).toBeNull();
    const unconfirmed = assembleIntentBrief(words, u, null);
    expect(unconfirmed).toContain(words);
    expect(unconfirmed).toContain("noch nicht bestätigt");
    expect(unconfirmed).toContain("Abholung oder Lieferung");
    expect(assembleIntentBrief(words, u, null, { confirmed: true })).toContain("durchgesehen und bestätigt");
  });
  test("at most one question: it needs an answer or an explicit skip, never a second round", () => {
    const u = buildUnderstanding(words, { ...model, question: { text: "Holen die Leute ab?", why: "Ablauf", options: ["Ja", "Ja", " ", "Nein", "a", "b", "c"] } });
    expect(u.question?.options).toEqual(["Ja", "Nein", "a", "b"]);
    expect(() => assembleIntentBrief(words, u, null)).toThrow();
    expect(assembleIntentBrief(words, u, { kind: "answered", answer: "Nur abholen" })).toContain("Antwort: Nur abholen");
    const skipped = assembleIntentBrief(words, u, { kind: "skipped" });
    expect(skipped).not.toContain("Antwort:");
    expect(skipped.indexOf("Holen die Leute ab?")).toBeGreaterThan(skipped.indexOf("Offen"));
  });
  test("other languages get the English frame", () => {
    expect(assembleIntentBrief(words, buildUnderstanding(words, { ...model, language: "other" }), null)).toContain("UNDERSTOOD INTENT");
  });
  test("the request contains the words as data and the reply is found in prose, fences or plain JSON", () => {
    const request = intentRequest(`  ${words}  `);
    expect(request.text).toContain(JSON.stringify({ words }));
    const json = JSON.stringify(model);
    for (const reply of [json, `Here you go:\n\`\`\`json\n${json}\n\`\`\`\nDone.`, `Sure. ${json} Hope it helps.`]) expect(parseReading(reply).goal).toBe(model.goal);
    expect(() => extractJson("no object here")).toThrow();
  });
  test("limits: words too short or long, wrong shapes refused, surplus entries dropped, unknown language becomes other", () => {
    expect(() => checkWords("a")).toThrow();
    expect(() => checkWords("x".repeat(4001))).toThrow();
    expect(() => validateReading({ ...model, goal: "" })).toThrow();
    expect(() => validateReading({ ...model, said: "none" })).toThrow();
    expect(() => validateReading([])).toThrow();
    expect(validateReading({ ...model, open: Array.from({ length: 9 }, () => "x") }).open).toHaveLength(6);
    expect(validateReading({ ...model, language: "pt", extra: 1 }).language).toBe("other");
    expect(validateReading({ language: "en", goal: "g" }).question.text).toBe("");
  });
});

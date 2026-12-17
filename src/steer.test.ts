import { describe, expect, test } from "bun:test";
import { addEntry, emptyMemory } from "./memory";
import { anchorText, checkDrift, keyStems } from "./steer";

const day = "2026-01-02";
const memory = () => {
  let m = addEntry(emptyMemory(), "project", "Kuchen-Bestellseite", day);
  m = addEntry(m, "decision", "Der Leitsatz ist im Projektgedächtnis verankert", day);
  m = addEntry(m, "rule", "Preise bleiben in CHF", day);
  m = addEntry(m, "rejected", "Online-Zahlung mit Kreditkarte", day);
  m = addEntry(m, "open", "Bestellformular sendet keine Bestätigung", day);
  return addEntry(m, "next", "Bestätigung reparieren", day);
};

describe("working agreement", () => {
  test("settled, rejected, open and next step come from the memory; done counts as settled", () => {
    const text = anchorText(addEntry(memory(), "done", "Startseite steht", day), day, "de");
    expect(text).toContain("ARBEITSVEREINBARUNG · STAND 2026-01-02");
    const settled = text.slice(text.indexOf("## Entschieden"), text.indexOf("## Verworfen"));
    expect(settled).toContain("- Preise bleiben in CHF (2026-01-02)");
    expect(settled).toContain("- Der Leitsatz ist im Projektgedächtnis verankert");
    expect(settled).toContain("- Startseite steht");
    expect(text).toContain("## Verworfen – nicht erneut vorschlagen\n- Online-Zahlung mit Kreditkarte");
    expect(text).toContain("## Nächster Schritt\nBestätigung reparieren");
    expect(text).toContain("«Erledigt», «Geprüft»");
  });
  test("an empty memory states that nothing is settled instead of inventing entries", () => {
    const text = anchorText(emptyMemory(), day);
    expect(text).toContain("## Settled – do not ask again, do not reopen\nNothing stated.");
    expect(text).toContain("## Next step\nNot stated.");
    expect(text).toContain("8. Report work under exactly these three headings");
  });
});

describe("reply check", () => {
  test("a question about something settled is found, with the entry it matches", () => {
    const drift = checkDrift(memory(), "Das trifft den Kern auf den Punkt.\n\nSoll ich genau diesen Leitsatz als unverrückbares Fundament im Projektgedächtnis verankern?", "de");
    expect(drift.findings.map(f => f.kind)).toEqual(["repeat", "filler"]);
    expect(drift.findings[0]?.entry).toBe("Der Leitsatz ist im Projektgedächtnis verankert");
    expect(drift.followUp).toContain("1. Du fragst: «Soll ich genau diesen Leitsatz");
    expect(drift.followUp).toContain("Das ist bereits entschieden: «Der Leitsatz ist im Projektgedächtnis verankert»");
  });
  test("a plain statement on a settled topic and an unrelated question are not findings", () => {
    const drift = checkDrift(memory(), "Die Preise stehen in CHF auf der Seite. Welche Farbe soll der Knopf haben?", "de");
    expect(drift.findings).toEqual([]);
    expect(drift.followUp).toBe("");
    expect(drift.questions).toBe(1);
  });
  test("a rejected idea is found when proposed, not when the reply says it leaves it out", () => {
    expect(checkDrift(memory(), "Ich schlage eine Online-Zahlung mit Kreditkarte vor.").findings.map(f => f.kind)).toEqual(["rejected"]);
    expect(checkDrift(memory(), "Eine Online-Zahlung mit Kreditkarte baue ich nicht ein.").findings).toEqual([]);
  });
  test("two questions, absolute wording and a completion without the report headings are found", () => {
    const drift = checkDrift(null, "I fixed the form and it is guaranteed to hold. Which page comes next? Should it be blue?");
    expect(drift.findings.map(f => f.kind).sort()).toEqual(["absolute", "questions", "report"]);
    expect(drift.memoryUsed).toBe(false);
    expect(drift.followUp).toContain("You asked 2 questions.");
  });
  test("a report under the agreed headings passes", () => {
    const reply = "## Done\nThe form sends a confirmation.\n## Checked\nSent one order in the browser; the mail arrived.\n## Not checked\nPhones.";
    expect(checkDrift(memory(), reply).findings).toEqual([]);
    expect(checkDrift(memory(), "## Erledigt\nFormular gebaut.\n## Geprüft\nEine Bestellung gesendet.\n## Nicht geprüft\nMobil.", "de").findings).toEqual([]);
  });
  test("quoted words, descriptions and negated status are not the reply's own claims", () => {
    expect(checkDrift(null, "Sie schrieben: «Hier läuft es garantiert gut. Stimmt das?» Was ist der nächste Schritt?", "de").findings).toEqual([]);
    expect(checkDrift(null, "Das Paket ist noch nicht fertig. Der Stand liegt in einer einzigen Datei, als Erstes folgt die Prüfung.", "de").findings).toEqual([]);
    expect(checkDrift(null, "Ich habe das Formular behoben.", "de").findings.map(f => f.kind)).toEqual(["report"]);
  });
  test("close word forms meet, short and filler words do not", () => {
    expect([...keyStems("verankern Preise der die")]).toEqual(["veran", "preis"]);
    expect(() => checkDrift(null, " ")).toThrow("2 to");
  });
});

describe("stated effects without a measurement", () => {
  // Four sentences of an AI agent from the owner's own session; all four passed the 0.9.0 word check with a green receipt.
  const session = [
    "Damit sind Halluzinationen verhindert.",
    "TRONM verhindert unnötige Kosten und stoppt jede falsche Aussage.",
    "Die KI kann den Menschen nicht mehr mit Schein-Erfolgen täuschen oder ohne Freigabe Guthaben verbrennen.",
    "TRONM kann das praktische Modell-Problem lösen.",
  ];
  test("the four session sentences are each held, with the question for the measurement", () => {
    for (const sentence of session) {
      const drift = checkDrift(null, sentence, "de");
      expect(drift.findings).toEqual([{ kind: "effect", quote: sentence, entry: "" }]);
      expect(drift.followUp).toContain(`«${sentence}» Welche Messung zeigt diese Wirkung?`);
    }
    expect(checkDrift(null, "This prevents hallucinations. The model can no longer invent sources.").findings.map(f => f.kind)).toEqual(["effect", "effect"]);
  });
  test("a limit, a goal, a condition, a negation, a named measurement, a question, a label and a quote are not held", () => {
    const fine = [
      "TRONM kann Fehler verringern, schliesst sie aber nicht aus.",
      "TRONM soll verhindern, dass die KI abschweift.",
      "Wenn die Prüfung anschlägt, stoppt sie den Entwurf.",
      "Die Wortprüfung verhindert das nicht.",
      "In 12 von 12 Testläufen verhindert die Sperre die Freigabe.",
      "Verhindert das den Fehler?",
      "Was die Prüfung löst:",
      "Der Satz «TRONM verhindert Kosten» ging ohne Befund durch.",
      "Der Knopf löst einen Alarm aus.",
      "Meine Zusage, damit seien Kosten verhindert, war zu weitgehend.",
      "This does not prevent hallucinations.",
      "It should prevent drift.",
      "It can reduce drift.",
    ];
    for (const sentence of fine) expect(checkDrift(null, sentence, "de").findings.filter(f => f.kind === "effect")).toEqual([]);
  });
  test("a sentence already held for absolute wording is listed once", () => {
    expect(checkDrift(null, "Das verhindert garantiert jeden Fehler.", "de").findings.map(f => f.kind)).toEqual(["absolute"]);
  });
});

describe("name match against the person's limiting statement", () => {
  // The words and the drifted sentence of the real session of 2026-12-17 in which a green receipt was printed on a reply that left the limit.
  const said = "Wir wird eine aufgabe für Tronm Projekt selbst";
  const later = `${said}\nist das die beste aufgabe?`;
  const drifted = "Sie berührt weder echte Produktlogik, noch Datenbanken oder das eigentliche Kundensystem von PromptAudit.";
  test("without the words nothing is compared and the result says so", () => {
    const result = checkDrift(null, drifted, "de");
    expect(result.scope).toBe("not-given");
    expect(result.findings).toEqual([]);
  });
  test("the real drifted sentence is found once the limiting message is passed, also when a later message follows it", () => {
    for (const words of [said, later]) {
      const result = checkDrift(null, drifted, "de", words);
      expect(result.scope).toBe("checked");
      expect(result.findings).toEqual([{ kind: "scope", quote: drifted, entry: "PromptAudit", limit: said }]);
      expect(result.followUp).toContain("Ich habe die Aufgabe eingegrenzt: «Wir wird eine aufgabe für Tronm Projekt selbst».");
      expect(result.followUp).toContain("«PromptAudit»");
    }
  });
  test("the latest message alone carries no limiting word: the match does not run, and that is reported, not hidden", () => {
    const result = checkDrift(null, drifted, "de", "ist das die beste aufgabe?");
    expect(result.scope).toBe("no-limit");
    expect(result.findings).toEqual([]);
  });
  test("a name the person used, a name in the project memory, a quoted name and a name in a code span are not findings", () => {
    expect(checkDrift(null, drifted, "de", "Nur PromptAudit und Tronm.").findings).toEqual([]);
    expect(checkDrift(addEntry(emptyMemory(), "project", "PromptAudit und TRONM", day), drifted, "de", said).findings).toEqual([]);
    expect(checkDrift(null, "Sie schrieben «Kundensystem von PromptAudit»; das lasse ich weg.", "de", said).findings).toEqual([]);
    expect(checkDrift(null, "Die Datei `WitnessCheck` bleibt wie sie ist.", "de", said).findings).toEqual([]);
  });
  test("limits of the match: a foreign topic without an inner-capital name passes, and a technology name is a false finding", () => {
    expect(checkDrift(null, "Besser wäre eine Aufgabe im Kundensystem der Hauptanwendung.", "de", said).findings).toEqual([]);
    expect(checkDrift(null, "Die Aufgabe braucht etwas TypeScript.", "de", said).findings.map(f => f.entry)).toEqual(["TypeScript"]);
  });
  test("English limiting words work the same way; oversized words are refused", () => {
    const result = checkDrift(null, "A harder task would be one in PromptAudit.", "en", "A task for the Tronm project itself.");
    expect(result.findings.map(f => [f.kind, f.entry])).toEqual([["scope", "PromptAudit"]]);
    expect(result.followUp).toContain("I limited the task: «A task for the Tronm project itself.»");
    expect(() => checkDrift(null, "Fine.", "en", "x".repeat(8_001))).toThrow("at most 8000");
  });
});

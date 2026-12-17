import { bounded } from "./core";
import { ONLINE_SAFEGUARDS, ONLINE_SAFEGUARDS_EN, SPECIALISTS, SPECIALISTS_EN, type Specialist } from "./safeguards";
import type { Lang } from "./steer";

/** Local, explicit brief assembly. No semantic inference or model execution. */
export interface CommunicationBrief {
  idea: string;
  goal: string;
  firstResult: string;
  exclusions: string;
  acceptance: string;
}
export const BRIEF_QUESTIONS = {
  goal: "Was möchten Sie mit Ihrer Idee erreichen?",
  firstResult: "Was soll die KI als Erstes konkret liefern?",
  acceptance: "Woran erkennen Sie, dass dieses erste Ergebnis passt?",
} as const;

export const BRIEF_QUESTIONS_EN: Record<keyof typeof BRIEF_QUESTIONS, string> = {
  goal: "What do you want to achieve with your idea?",
  firstResult: "What should the AI deliver first, concretely?",
  acceptance: "How will you recognise that this first result fits?",
};

/** `online` is the user's own declaration; it is never inferred from the text. `lang` chooses the frame; the default is the original German wording. */
export function composeBrief(brief: CommunicationBrief, options: { online?: boolean; lang?: Lang } = {}) {
  const online = options.online === true;
  bounded(brief.idea);
  bounded(Object.values(brief).join("\n"));
  if (options.lang === "en") return composeBriefEn(brief, online);
  const missing = (Object.keys(BRIEF_QUESTIONS) as Array<keyof typeof BRIEF_QUESTIONS>)
    .filter(key => !brief[key].trim());
  const questions = missing.map(key => BRIEF_QUESTIONS[key]);
  const section = (title: string, value: string, question: string) =>
    `## ${title}\n${value.trim() ? value : `Noch offen: ${question}`}`;
  const prompt = [
    "MEIN AUFTRAG AN DIE KI",
    "Arbeite als sorgfältiger fachlicher Partner für diese Aufgabe. Bei Softwareaufgaben beachte Architektur, Umsetzung und Prüfung; bei anderen Themen richte deine Arbeitsweise am genannten Ziel aus. Ein Rollentitel ersetzt keinen Nachweis. Die Angaben beschreiben meine Absicht; ersetze sie nicht durch ein anderes Vorhaben.",
    section("1. Meine ursprüngliche Idee", brief.idea, ""),
    section("2. Mein Ziel", brief.goal, BRIEF_QUESTIONS.goal),
    section("3. Dein erstes konkretes Ergebnis", brief.firstResult, BRIEF_QUESTIONS.firstResult),
    `## 4. Meine Grenzen\n${brief.exclusions.trim() ? brief.exclusions : "Keine zusätzlichen Grenzen angegeben. Frage nach, wenn eine Entscheidung den Umfang wesentlich verändert."}`,
    section("5. Daran prüfe ich das Ergebnis", brief.acceptance, BRIEF_QUESTIONS.acceptance),
    ...(online ? [`## 6. Sicherheit, weil das Ergebnis online geht\nDiese Punkte gehören von Anfang an dazu, auch wenn ich sie oben nicht erwähnt habe:\n${ONLINE_SAFEGUARDS.map(item => `- ${item}`).join("\n")}\nSag mir vor der Umsetzung zu jedem Punkt, ob er hier zutrifft und wie du ihn löst. Begründe, wenn ein Punkt nicht zutrifft. Melde nichts als erledigt, was du nicht geprüft hast. Diese Liste ist eine Grundlage und nicht vollständig; nenne weitere Risiken, die zu meinem Vorhaben gehören.`] : []),
    `## ${online ? 7 : 6}. So arbeiten wir zusammen
- Verständnis zuerst: Gib mein Ziel und dein erstes Ergebnis in höchstens drei Sätzen wieder.
- Fragen vor Ausführung: Fehlen notwendige Angaben oder bestehen Widersprüche, stelle zuerst höchstens drei entscheidende Fragen und warte auf meine Antwort. Beginne in diesem Fall noch nicht mit Entwurf, Planung oder Umsetzung. Weitere offene Punkte klären wir danach.
- Umfang begrenzen: Bearbeite nur das erste konkrete Ergebnis. Nötige Erweiterungen stellst du mit Begründung separat zur Zustimmung vor; führe sie erst danach aus.
- Angaben erhalten: Bewahre genannte Zahlen, Namen, Bedingungen und Verneinungen. Verwende nur bereitgestellte oder nachweislich geprüfte Fakten; fehlende Fakten bleiben offen.
- Bestehendes prüfen: Bei Änderungen lies zuerst den aktuellen Stand, soweit du Zugriff hast. Hast du keinen Zugriff, fordere die benötigten Ausschnitte an und kennzeichne die Grenze. Behaupte keine gelesenen Dateien, ausgeführten Tests oder gespeicherten Erinnerungen ohne Nachweis.
- Grenzen anwenden: Behandle meine Ausschlüsse als verbindliche Bedingungen. Ist eine Bedingung nicht erfüllbar, benenne den Konflikt und frage nach, statt sie stillschweigend zu umgehen.
- Ergebnis belegen: Prüfe jedes meiner Kriterien anhand einer konkreten Stelle im Ergebnis oder eines tatsächlich ausgeführten Tests. Trenne geprüfte Ergebnisse, Annahmen und offene Punkte. Versprich keine ungemessenen Einsparungen oder garantierten Erfolge.`,
    `## ${online ? 8 : 7}. Antwortschema
Wenn Klärung nötig ist, antworte nur mit:
1. Verständnis: Ziel und erstes Ergebnis.
2. Offene Fragen: höchstens drei notwendige Fragen; danach auf meine Antwort warten.

Wenn die nötigen Angaben vorliegen, antworte mit:
1. Verständnis: Ziel und begrenzter Umfang.
2. Ergebnis: nur das vereinbarte erste Ergebnis.
3. Prüfung: Kriterium | konkreter Beleg | Status (geprüft / nicht geprüft / offen). Nenne eine Prüfung nur als ausgeführt, wenn du sie tatsächlich ausgeführt hast.
4. Offene Punkte: fehlende Nachweise und Entscheidungen; weitere Schritte nur als Vorschlag.`,
  ].join("\n\n");
  const specialists: readonly Specialist[] = online ? SPECIALISTS : [];
  return { prompt, questions, readyForReview: missing.length === 0, specialists };
}

function composeBriefEn(brief: CommunicationBrief, online: boolean) {
  const missing = (Object.keys(BRIEF_QUESTIONS_EN) as Array<keyof typeof BRIEF_QUESTIONS_EN>).filter(key => !brief[key].trim());
  const questions = missing.map(key => BRIEF_QUESTIONS_EN[key]);
  const section = (title: string, value: string, question: string) => `## ${title}\n${value.trim() ? value : `Still open: ${question}`}`;
  const prompt = [
    "MY ORDER FOR THE AI",
    "Work as a careful, knowledgeable partner on this task. For software tasks consider architecture, implementation and checking; for other subjects align your way of working with the stated goal. A role title is no evidence. The statements describe my intent; do not replace it with a different undertaking.",
    section("1. My original idea", brief.idea, ""),
    section("2. My goal", brief.goal, BRIEF_QUESTIONS_EN.goal),
    section("3. Your first concrete result", brief.firstResult, BRIEF_QUESTIONS_EN.firstResult),
    `## 4. My limits\n${brief.exclusions.trim() ? brief.exclusions : "No further limits stated. Ask when a decision changes the scope substantially."}`,
    section("5. How I check the result", brief.acceptance, BRIEF_QUESTIONS_EN.acceptance),
    ...(online ? [`## 6. Security, because the result goes online\nThese points belong to it from the start, even if I did not mention them above:\n${ONLINE_SAFEGUARDS_EN.map(item => `- ${item}`).join("\n")}\nBefore you build, tell me for each point whether it applies here and how you solve it. Give the reason when a point does not apply. Report nothing as done that you did not check. This list is a baseline and not complete; name further risks that belong to my undertaking.`] : []),
    `## ${online ? 7 : 6}. How we work together
- Understanding first: restate my goal and your first result in at most three sentences.
- Questions before execution: if necessary statements are missing or contradict each other, first ask at most three decisive questions and wait for my answer. In that case do not yet start drafting, planning or building. We clear further open points afterwards.
- Limit the scope: work only on the first concrete result. Put necessary extensions to me separately, with a reason, and carry them out only after my consent.
- Keep my statements: preserve the numbers, names, conditions and negations I gave. Use only facts that were provided or demonstrably checked; missing facts stay open.
- Check what exists: for changes, first read the current state as far as you have access. Without access, ask for the excerpts you need and mark the limit. Do not claim files read, tests run or memories stored without evidence.
- Apply the limits: treat my exclusions as binding conditions. If a condition cannot be met, name the conflict and ask instead of working around it silently.
- Back the result: check each of my criteria against a concrete place in the result or a test you actually ran. Separate checked results, assumptions and open points. Promise no unmeasured savings and no guaranteed success.`,
    `## ${online ? 8 : 7}. Answer format
If clarification is needed, answer only with:
1. Understanding: goal and first result.
2. Open questions: at most three necessary questions; then wait for my answer.

If the necessary statements are there, answer with:
1. Understanding: goal and bounded scope.
2. Result: only the agreed first result.
3. Check: criterion | concrete evidence | status (checked / not checked / open). Name a check as run only if you actually ran it.
4. Open points: missing evidence and decisions; further steps only as a proposal.`,
  ].join("\n\n");
  const specialists: readonly Specialist[] = online ? SPECIALISTS_EN : [];
  return { prompt, questions, readyForReview: missing.length === 0, specialists };
}

export function canCopyBrief(readyForReview: boolean, confirmed: boolean): boolean {
  return readyForReview && confirmed;
}

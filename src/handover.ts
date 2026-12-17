import { MAX_BYTES } from "./core";
import type { Lang } from "./steer";

/** Local session-closing record. It states what the person entered; it inspects nothing. */
export type CheckArea = "frontend" | "backend" | "keys";
export interface CheckItem {
  id: string;
  area: CheckArea;
  text: string;
}
export const AREA_LABEL: Record<CheckArea, string> = {
  frontend: "Oberfläche",
  backend: "Server und Daten",
  keys: "Schlüssel und Anmeldung",
};
export const AREAS: readonly CheckArea[] = ["frontend", "backend", "keys"];

/** Fixed reminder list for work that is online. Not an audit and not complete. */
export const CLOSING_CHECKS: readonly CheckItem[] = [
  { id: "f-secrets", area: "frontend", text: "Im Code der Oberfläche und im Browser-Speicher liegen keine Zugangsdaten oder Schlüssel." },
  { id: "f-input", area: "frontend", text: "Eingaben werden geprüft und begrenzt; eingegebener Text wird nie als Programmcode ausgeführt." },
  { id: "f-leak", area: "frontend", text: "Die Oberfläche zeigt keine internen Fehlermeldungen und keine Daten anderer Personen." },
  { id: "b-auth", area: "backend", text: "Jede Schnittstelle prüft auf dem Server selbst, wer anfragt und was diese Person darf." },
  { id: "b-data", area: "backend", text: "Jede Datenablage hat Zugriffsregeln; fremde Einträge lassen sich weder lesen noch ändern." },
  { id: "b-fail", area: "backend", text: "Im Fehlerfall wird abgelehnt statt freigegeben." },
  { id: "b-new", area: "backend", text: "Heute neu angelegte Schnittstellen, Tabellen und Ablagen sind in dieser Prüfung enthalten." },
  { id: "k-store", area: "keys", text: "Schlüssel liegen nur als geschützte Einstellung auf dem Server, nicht im Code und nicht in der Versionsverwaltung, auch nicht in älteren Ständen." },
  { id: "k-shown", area: "keys", text: "Schlüssel, die in einem Chat, Bildschirmfoto oder Protokoll sichtbar wurden, sind ersetzt." },
  { id: "k-2fa", area: "keys", text: "Verwaltungszugänge verlangen neben dem Passwort einen zweiten Faktor." },
  { id: "k-3fa", area: "keys", text: "Besonders heikle Handlungen verlangen eine zusätzliche Bestätigung (dritter Faktor), sofern das vorgesehen ist." },
  { id: "k-session", area: "keys", text: "Test- und Verwaltungssitzungen sind abgemeldet; nicht mehr benötigte Testzugänge sind gesperrt." },
];

export type CheckState = "" | "checked" | "open" | "na";
export interface CheckAnswer {
  state: CheckState;
  note: string;
}
export interface Handover {
  project: string;
  done: string;
  open: string;
  decisions: string;
  untouchable: string;
  nextStep: string;
  online: boolean;
  checks: Record<string, CheckAnswer>;
}
/** `backed` needs evidence, `na` needs a reason; a bare tick is never counted as checked. */
export type Outcome = "backed" | "unbacked" | "open" | "na" | "unanswered";
export function outcomeOf(answer: CheckAnswer | undefined): Outcome {
  if (!answer || answer.state === "") return "unanswered";
  if (answer.state === "open") return "open";
  if (!answer.note.trim()) return "unbacked";
  return answer.state === "checked" ? "backed" : "na";
}
export const OUTCOME_LABEL: Record<Outcome, string> = {
  backed: "geprüft, Beleg genannt",
  unbacked: "ohne Beleg",
  open: "offen",
  na: "trifft nicht zu",
  unanswered: "nicht beantwortet",
};
export const HANDOVER_QUESTIONS = {
  state: "Was ist heute fertig geworden, und was ist noch offen?",
  nextStep: "Was ist beim nächsten Mal der erste Schritt?",
} as const;

/** One standing instruction for the building AI, so the closing step is asked for, not remembered. */
export const STANDING_RULE =
  "Bevor wir eine Arbeitssitzung beenden oder sobald ich Feierabend ankündige, nenne mir: (1) was heute fertig ist und womit du es geprüft hast, (2) was offen oder ungeprüft ist, (3) was sich an Zugängen, Schlüsseln, Schnittstellen oder Datenablagen geändert hat, (4) den nächsten Schritt. Melde nichts als erledigt, was du nicht geprüft hast. Erinnere mich an den Tagesabschluss, wenn ich ihn auslasse.";

export interface HandoverRow {
  item: CheckItem;
  outcome: Outcome;
  note: string;
}
function germanHandover(input: Handover, date: string, rows: HandoverRow[]): string {
  const section = (title: string, value: string, empty: string) => `## ${title}\n${value.trim() ? value : empty}`;
  const security = input.online
    ? [`## 6. Sicherheit beim Abschluss\nMeine Angaben zu jedem Punkt. Nur «geprüft, Beleg genannt» gilt als geprüft.\n${AREAS.map(area =>
        `### ${AREA_LABEL[area]}\n${rows.filter(row => row.item.area === area).map(row =>
          `- [${OUTCOME_LABEL[row.outcome]}] ${row.item.text}${row.note ? ` — ${row.outcome === "backed" ? "Beleg" : row.outcome === "na" ? "Begründung" : "Notiz"}: ${row.note}` : ""}`).join("\n")}`).join("\n")}`]
    : [];
  const n = input.online ? 7 : 6;
  const prompt = [
    `WIEDEREINSTIEG · STAND VOM ${date}`,
    "Dieser Stand stammt aus meinem Abschluss der letzten Arbeitssitzung. Er gibt meine eigenen Angaben wieder; kein Werkzeug hat das Projekt dafür untersucht. Seither kann sich etwas geändert haben.",
    section("1. Projekt", input.project, "Nicht angegeben."),
    section("2. Fertig und geprüft (meine Angabe)", input.done, "Nichts als fertig angegeben."),
    section("3. Offen", input.open, "Nichts als offen angegeben."),
    section("4. Entscheide dieser Sitzung", input.decisions, "Keine angegeben."),
    section("5. Nicht verändern", input.untouchable, "Keine Angabe. Frage nach, bevor du Bestehendes umbaust."),
    ...security,
    section(`${n}. Nächster Schritt`, input.nextStep, `Noch offen: ${HANDOVER_QUESTIONS.nextStep}`),
    `## ${n + 1}. So steigst du ein
- Stand prüfen: Lies zuerst den aktuellen Stand, soweit du Zugriff hast, und vergleiche ihn mit diesen Angaben. Nenne Abweichungen, bevor du etwas änderst. Hast du keinen Zugriff, sag das und fordere die benötigten Ausschnitte an.
- Verständnis zuerst: Gib in höchstens drei Sätzen wieder, wo wir stehen und was der nächste Schritt ist. Warte auf meine Bestätigung.
- Ungeprüftes bleibt ungeprüft: Behandle alles unter «Offen» sowie jeden Punkt mit «offen», «ohne Beleg» oder «nicht beantwortet» als nicht erledigt. Melde nichts davon als geprüft.
- Grenzen anwenden: Ändere nichts, was unter «Nicht verändern» steht. Ist das für den nächsten Schritt nötig, benenne den Konflikt und frage nach.
- Umfang begrenzen: Bearbeite nur den nächsten Schritt. Weitere Arbeiten schlägst du separat vor.
- Nichts ergänzen: Fehlt hier eine Angabe, frage nach, statt sie anzunehmen.`,
  ].join("\n\n");
  return prompt;
}
function englishHandover(input: Handover, date: string, rows: HandoverRow[]): string {
  const section = (title: string, value: string, empty: string) => `## ${title}\n${value.trim() ? value : empty}`;
  const security = input.online
    ? [`## 6. Security at closing\nMy statements on each point. Only "checked, evidence named" counts as checked.\n${AREAS.map(area =>
        `### ${AREA_LABEL_EN[area]}\n${rows.filter(row => row.item.area === area).map(row =>
          `- [${OUTCOME_LABEL_EN[row.outcome]}] ${checkText(row.item, "en")}${row.note ? ` — ${row.outcome === "backed" ? "Evidence" : row.outcome === "na" ? "Reason" : "Note"}: ${row.note}` : ""}`).join("\n")}`).join("\n")}`]
    : [];
  const n = input.online ? 7 : 6;
  return [
    `RE-ENTRY · STATE OF ${date}`,
    "This state comes from my closing of the last working session. It gives my own statements; no tool examined the project for it. Something may have changed since.",
    section("1. Project", input.project, "Not stated."),
    section("2. Finished and checked (my statement)", input.done, "Nothing stated as finished."),
    section("3. Open", input.open, "Nothing stated as open."),
    section("4. Decisions of this session", input.decisions, "None stated."),
    section("5. Do not change", input.untouchable, "Not stated. Ask before you rebuild something that exists."),
    ...security,
    section(`${n}. Next step`, input.nextStep, `Still open: ${HANDOVER_QUESTIONS_EN.nextStep}`),
    `## ${n + 1}. How you start
- Check the state: first read the current state as far as you have access and compare it with these statements. Name differences before you change anything. Without access, say so and ask for the excerpts you need.
- Understanding first: say in at most three sentences where we stand and what the next step is. Wait for my confirmation.
- Unchecked stays unchecked: treat everything under "Open" and every point marked "open", "no evidence" or "not answered" as not done. Report none of it as checked.
- Apply the limits: change nothing listed under "Do not change". If the next step needs it, name the conflict and ask.
- Limit the scope: work only on the next step. Propose further work separately.
- Add nothing: where a statement is missing here, ask instead of assuming it.`,
  ].join("\n\n");
}
/** English wording. The German constants above stay the original wording and the default. */
export const AREA_LABEL_EN: Record<CheckArea, string> = { frontend: "Screen", backend: "Server and data", keys: "Keys and sign-in" };
export const CLOSING_CHECKS_EN: Record<string, string> = {
  "f-secrets": "The code of the screen and the browser storage hold no credentials or keys.",
  "f-input": "Input is checked and limited; entered text is never run as program code.",
  "f-leak": "The screen shows no internal error messages and no data of other people.",
  "b-auth": "Every interface checks on the server itself who is asking and what that person may do.",
  "b-data": "Every data store has access rules; someone else's entries can neither be read nor changed.",
  "b-fail": "On a fault the request is refused instead of let through.",
  "b-new": "Interfaces, tables and stores created today are included in this check.",
  "k-store": "Keys exist only as a protected setting on the server, not in code and not in version control, also not in older states.",
  "k-shown": "Keys that became visible in a chat, screenshot or log have been replaced.",
  "k-2fa": "Administration access requires a second factor besides the password.",
  "k-3fa": "Especially sensitive actions require an additional confirmation (third factor), where that is intended.",
  "k-session": "Test and administration sessions are signed out; test accounts no longer needed are blocked.",
};
export const OUTCOME_LABEL_EN: Record<Outcome, string> = { backed: "checked, evidence named", unbacked: "no evidence", open: "open", na: "does not apply", unanswered: "not answered" };
export const HANDOVER_QUESTIONS_EN = { state: "What was finished today, and what is still open?", nextStep: "What is the first step next time?" } as const;
export const STANDING_RULE_EN =
  "Before we end a working session, or as soon as I say I am stopping for the day, tell me: (1) what is finished today and how you checked it, (2) what is open or unchecked, (3) what changed in access, keys, interfaces or data stores, (4) the next step. Report nothing as done that you did not check. Remind me of the closing if I skip it.";
export const checkText = (item: CheckItem, lang: Lang): string => (lang === "en" ? CLOSING_CHECKS_EN[item.id] ?? item.text : item.text);

export function composeHandover(input: Handover, options: { date: string; lang?: Lang }) {
  const en = options.lang === "en";
  const notes = Object.values(input.checks).map(answer => answer.note);
  const all = [input.project, input.done, input.open, input.decisions, input.untouchable, input.nextStep, ...notes].join("\n");
  if (new TextEncoder().encode(all).byteLength > MAX_BYTES) throw new Error("Input exceeds 1 MiB.");
  const questions: string[] = [];
  if (!input.done.trim() && !input.open.trim()) questions.push((en ? HANDOVER_QUESTIONS_EN : HANDOVER_QUESTIONS).state);
  if (!input.nextStep.trim()) questions.push((en ? HANDOVER_QUESTIONS_EN : HANDOVER_QUESTIONS).nextStep);
  const rows: HandoverRow[] = input.online
    ? CLOSING_CHECKS.map(item => {
        const answer = input.checks[item.id];
        return { item, outcome: outcomeOf(answer), note: answer?.note.trim() ?? "" };
      })
    : [];
  const counts: Record<Outcome, number> = { backed: 0, unbacked: 0, open: 0, na: 0, unanswered: 0 };
  for (const row of rows) counts[row.outcome] += 1;
  const pending = counts.unbacked + counts.open + counts.unanswered;
  const prompt = en ? englishHandover(input, options.date, rows) : germanHandover(input, options.date, rows);
  return { prompt, questions, rows, counts, pending, ready: questions.length === 0, complete: questions.length === 0 && pending === 0 };
}

export function canCopyHandover(ready: boolean, confirmed: boolean): boolean {
  return ready && confirmed;
}

/** SHA-256 of the text. It shows whether the text was changed later; it proves nothing about the project. */
export async function fingerprint(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

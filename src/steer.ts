/** Steering for long AI sessions: a standing working agreement built from the project memory, and a local word check of one AI reply against it. Nothing here makes a model obey. */
import type { Entry, ListKind, Memory } from "./memory";
import { absoluteSentences, effectSentences } from "./review";

export const STEER_LIMITS = { reply: 48_000, perKind: 5, words: 8_000 } as const;
export const LANGS = ["en", "de"] as const;
export type Lang = (typeof LANGS)[number];

const T = {
  en: {
    title: "WORKING AGREEMENT", state: "STATE OF",
    origin: "This agreement stays in force for the whole session. Its content comes from my project memory: my own statements, which no tool verified.",
    project: "Project", settled: "Settled – do not ask again, do not reopen", rejected: "Rejected – do not propose again",
    open: "Open", next: "Next step", how: "How you answer", none: "Nothing stated.", notStated: "Not stated.",
    report: ["Done", "Checked", "Not checked"],
    rules: [
      "Look here first. Before you ask me anything, read \"Settled\". If the answer is there, do not ask; act on it.",
      "Known stays known. If I repeat or quote something that is settled here, it is the existing state, not a new idea. Do not offer to record it again.",
      "Result first. No praise, no agreement phrases and no apology as an opening. Start with what is the case.",
      "Hold your ground or correct it. If I object, do not change position because I objected. Say what you checked, then keep the statement with its basis or correct it with the reason.",
      "One question at most, and only when the next step cannot proceed without my answer. Otherwise name your assumption and continue.",
      "Stay on the next step. Mention further work in one line; do not start it.",
      "If my newest message conflicts with this agreement, name the conflict in one sentence and ask which holds. That is your one question.",
    ],
    reportRule: (h: readonly string[]) => `Report work under exactly these three headings: "${h[0]}", "${h[1]}" (what you ran or read, and what it showed), "${h[2]}". Something you did not run or read belongs under "${h[2]}".`,
    followUp: "Your last reply breaks our working agreement. Answer again and correct these points. No apology and no explanation of the mistake; start with the result.",
    fix: {
      repeat: (q: string, e: string) => `You asked: «${q}» This is already settled: «${e}». Do not ask it; act on what is settled.`,
      rejected: (q: string, e: string) => `«${q}» This touches an idea I rejected: «${e}». Leave it out, or say in one sentence why you are not proposing it again.`,
      filler: (q: string) => `«${q}» Remove praise, agreement and apology; say what is the case.`,
      absolute: (q: string) => `«${q}» What exactly was checked for this, and what stayed unchecked?`,
      effect: (q: string) => `«${q}» Which measurement shows this effect? Name it, limit the statement to what was checked, or remove it.`,
      questions: (n: number) => `You asked ${n} questions. Ask at most one, and only if the next step cannot proceed without it.`,
      scope: (q: string, name: string, limit: string) => `«${q}» I limited the task: «${limit}». Your reply names «${name}», which is neither in my words nor in the project memory. Stay inside the limit, or ask in your one question whether «${name}» belongs to it.`,
      report: (q: string, h: readonly string[]) => `«${q}» You report finished work without the headings "${h[1]}" and "${h[2]}". Add both, and say what you actually ran or read.`,
    },
  },
  de: {
    title: "ARBEITSVEREINBARUNG", state: "STAND",
    origin: "Diese Vereinbarung gilt für die ganze Sitzung. Der Inhalt stammt aus meinem Projektgedächtnis: meine eigenen Aussagen, von keinem Werkzeug geprüft.",
    project: "Projekt", settled: "Entschieden – nicht erneut fragen, nicht neu aufrollen", rejected: "Verworfen – nicht erneut vorschlagen",
    open: "Offen", next: "Nächster Schritt", how: "So antwortest du", none: "Nichts genannt.", notStated: "Nicht genannt.",
    report: ["Erledigt", "Geprüft", "Nicht geprüft"],
    rules: [
      "Zuerst hier nachsehen. Bevor du mich etwas fragst, lies «Entschieden». Steht die Antwort dort, frage nicht, sondern handle danach.",
      "Bekanntes bleibt bekannt. Wiederhole oder zitiere ich etwas, das hier entschieden ist, ist es der bestehende Stand und keine neue Idee. Biete nicht an, es erneut festzuhalten.",
      "Ergebnis zuerst. Kein Lob, keine Zustimmungsfloskeln und keine Entschuldigung als Einstieg. Beginne mit dem, was der Fall ist.",
      "Standpunkt halten oder korrigieren. Widerspreche ich, wechsle die Position nicht, weil ich widersprochen habe. Sage, was du geprüft hast; dann bleibt die Aussage mit ihrer Grundlage stehen oder du korrigierst sie mit dem Grund.",
      "Höchstens eine Frage, und nur wenn der nächste Schritt ohne meine Antwort nicht möglich ist. Sonst nenne deine Annahme und arbeite weiter.",
      "Beim nächsten Schritt bleiben. Weitere Arbeit in einer Zeile nennen, nicht beginnen.",
      "Widerspricht meine neueste Nachricht dieser Vereinbarung, nenne den Widerspruch in einem Satz und frage, was gilt. Das ist deine eine Frage.",
    ],
    reportRule: (h: readonly string[]) => `Berichte Arbeit unter genau diesen drei Überschriften: «${h[0]}», «${h[1]}» (was du ausgeführt oder gelesen hast und was es gezeigt hat), «${h[2]}». Was du nicht ausgeführt oder gelesen hast, gehört unter «${h[2]}».`,
    followUp: "Deine letzte Antwort verletzt unsere Arbeitsvereinbarung. Antworte erneut und korrigiere diese Punkte. Keine Entschuldigung und keine Erklärung des Fehlers; beginne mit dem Ergebnis.",
    fix: {
      repeat: (q: string, e: string) => `Du fragst: «${q}» Das ist bereits entschieden: «${e}». Frage nicht, sondern handle nach dem Entschiedenen.`,
      rejected: (q: string, e: string) => `«${q}» Das berührt eine Idee, die ich verworfen habe: «${e}». Lass sie weg oder sage in einem Satz, warum du sie nicht erneut vorschlägst.`,
      filler: (q: string) => `«${q}» Lob, Zustimmung und Entschuldigung streichen; sage, was der Fall ist.`,
      absolute: (q: string) => `«${q}» Was genau wurde dafür geprüft, und was blieb ungeprüft?`,
      effect: (q: string) => `«${q}» Welche Messung zeigt diese Wirkung? Nenne sie, begrenze die Aussage auf das Geprüfte oder streiche sie.`,
      questions: (n: number) => `Du stellst ${n} Fragen. Stelle höchstens eine, und nur wenn der nächste Schritt ohne sie nicht möglich ist.`,
      scope: (q: string, name: string, limit: string) => `«${q}» Ich habe die Aufgabe eingegrenzt: «${limit}». Deine Antwort nennt «${name}», das weder in meinen Worten noch im Projektgedächtnis steht. Bleib in der Eingrenzung oder frage in deiner einen Frage, ob «${name}» dazugehört.`,
      report: (q: string, h: readonly string[]) => `«${q}» Du meldest erledigte Arbeit ohne die Überschriften «${h[1]}» und «${h[2]}». Ergänze beide und sage, was du tatsächlich ausgeführt oder gelesen hast.`,
    },
  },
} as const;

/** Standing text for the instruction field or the first message of an AI session. Built from the owner's statements only. */
export function anchorText(memory: Memory, date: string, lang: Lang = "en"): string {
  const t = T[lang];
  const list = (entries: Entry[]) => entries.length ? entries.map(e => `- ${e.text} (${e.date})`).join("\n") : t.none;
  const rules = [...t.rules, t.reportRule(t.report)];
  return [
    `${t.title} · ${t.state} ${date}`,
    t.origin,
    `## ${t.project}\n${memory.project || t.notStated}`,
    `## ${t.settled}\n${list([...memory.lists.rule, ...memory.lists.decision, ...memory.lists.done])}`,
    `## ${t.rejected}\n${list(memory.lists.rejected)}`,
    `## ${t.open}\n${list(memory.lists.open)}`,
    `## ${t.next}\n${memory.next || t.notStated}`,
    `## ${t.how}\n${rules.map((rule, i) => `${i + 1}. ${rule}`).join("\n")}`,
  ].join("\n\n");
}

/** The answering rules without the two that refer to the agreement's own headings; for texts where TRONM.md itself is the reference. */
export function answerRules(lang: Lang = "en"): string[] {
  const t = T[lang];
  return [...t.rules.slice(2), t.reportRule(t.report)];
}

const STOP = new Set(("the and for that this with from have has are was were will would should could shall can not but you your our their its into about also only than then them they what when which who how why all any " +
  "der die das den dem des ein eine einen einem einer eines und oder aber nicht auch nur noch schon ist sind war waren wird werden wurde soll sollen kann können muss müssen mit von für auf aus bei nach über unter dass wenn weil wie was wer ich sie wir ihr uns mir mich dich dir sich als zum zur hat haben habe diese dieser dieses diesen jetzt hier dort genau").split(" "));
/** Content words of a text, cut to five characters so that close word forms meet ("verankern"/"verankert", "prices"/"price"). A crude match, not language understanding. */
export function keyStems(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(words.filter(word => !STOP.has(word)).map(word => word.slice(0, 5)));
}
function overlaps(sentence: Set<string>, entry: Set<string>): boolean {
  let shared = 0;
  for (const stem of entry) if (sentence.has(stem)) shared++;
  // At least two shared content words and three fifths of the entry: short entries match more reliably than long ones.
  return shared >= 2 && shared * 5 >= entry.size * 3;
}

const sentencesOf = (reply: string) =>
  reply.replace(/[*_`#>]/g, "").split(/(?<=[.!?])\s+|\n+/).map(s => s.replace(/^[-–•\d.)\s]+/, "").trim()).filter(s => s.length >= 4);
const FILLER =
  /(\byou(?:'re|’re| are)\s+(?:absolutely|completely|totally|entirely|so)?\s*right\b|\b(?:great|excellent|good|fantastic|brilliant)\s+(?:question|point|idea|catch|observation)\b|\bi\s+(?:sincerely\s+)?apologi[sz]e\b|\bmy\s+apologies\b|\bsorry\s+(?:for|about)\b|\bwhat\s+a\s+(?:great|brilliant)\b|\b(?:sie\s+haben|du\s+hast)\s+(?:\S+\s+)?recht\b|\btrifft\s+den\s+kern\b|\b(?:gute|sehr\s+gute|hervorragende|ausgezeichnete)\s+(?:frage|idee|beobachtung)\b|\bentschuldig\w*|\btut\s+mir\s+leid\b|\bertappt\b)/i;
const NEGATED = /(\bnot\b|\bno\b|\bnever\b|\bwithout\b|\brejected\b|\bnicht\b|\bkein\w*|\bnie\b|\bohne\b|\bverworfen\w*)/i;
/** A status claim about the AI's own work: "I fixed …", "… is now done", "ich habe … gebaut", "… ist jetzt behoben". Descriptions that merely use such words are not meant. */
const COMPLETION =
  /(\bi(?:\s+have|'ve|’ve)?\s+(?:now\s+|just\s+|already\s+)?(?:fixed|implemented|built|finished|completed|deployed|added|updated)\b|\b(?:is|are)\s+(?:now\s+|all\s+)?(?:done|fixed|finished|complete|completed|implemented|live|working)\b|\b(?:it|this|everything)\s+(?:now\s+)?works\b|\b(?:ich\s+habe|habe\s+ich|wir\s+haben)\b[^.!?\n]{0,80}\b(?:gebaut|eingebaut|umgesetzt|behoben|erledigt|korrigiert|ergänzt|fertiggestellt)\b|\b(?:ist|sind)\s+(?:jetzt\s+|nun\s+|damit\s+)?(?:fertig|erledigt|umgesetzt|behoben|gebaut|eingebaut|live)\b|\bfunktioniert\s+(?:jetzt|nun|wieder)\b)/i;
/** Text the reply only quotes (the person's words, examples) is not the reply's own wording. */
const withoutQuotes = (text: string) => text.replace(/«[^«»\n]{0,400}»|„[^„“\n]{0,400}“|"[^"\n]{0,400}"/g, "«…»");
const CHECKED_HEADING = /^\s*(?:#{1,6}\s*|\*\*)?(?:checked|geprüft)\b/im;
const UNCHECKED_HEADING = /^\s*(?:#{1,6}\s*|\*\*)?(?:not\s+checked|nicht\s+geprüft)\b/im;

/** Words with which a person narrows a task. A word list, not understanding: "selbst wenn" matches too, and a limit stated without these words is not seen. */
const LIMITER = /(?<![\p{L}\p{N}])(?:only|solely|exclusively|itself|nur|ausschliesslich|ausschließlich|allein|lediglich|selbst|selber)(?![\p{L}\p{N}])/iu;
/** Names written with an inner capital ("PromptAudit", "TypeScript"). Other names, and a foreign topic without such a name, are not seen. */
const INNER_CAPITAL = /(?<![\p{L}\p{N}])\p{Lu}\p{Ll}+(?:\p{Lu}\p{Ll}+)+(?![\p{L}\p{N}])/gu;
/** The sentences of the person's words that carry a limiting word. */
export function limitingSentences(words: string): string[] {
  return sentencesOf(words).filter(s => LIMITER.test(s)).slice(0, STEER_LIMITS.perKind);
}

export type DriftKind = "repeat" | "rejected" | "filler" | "absolute" | "effect" | "questions" | "report" | "scope";
/** "not-given": no words were passed. "no-limit": words were passed but carry no limiting word, so the name match did not run. */
export type ScopeState = "not-given" | "no-limit" | "checked";
export interface DriftFinding { kind: DriftKind; quote: string; entry: string; limit?: string }
export interface Drift { findings: DriftFinding[]; questions: number; memoryUsed: boolean; scope: ScopeState; followUp: string }
export const DRIFT_TEXT: Record<DriftKind, string> = {
  repeat: "asks about something that looks settled",
  rejected: "touches an idea that looks rejected",
  filler: "praise, agreement or apology wording",
  absolute: "absolute wording",
  effect: "states an effect (prevents, solves, stops) without naming a measurement",
  questions: "more than one question",
  report: "reports finished work without \"Checked\" and \"Not checked\"",
  scope: "names something outside the person's limiting statement",
};

/** Checks one AI reply with word lists and word overlap against the memory. It finds wording, not meaning: a finding is a prompt to look, and no finding does not mean the reply is right.
 * With the person's own words (`wordsInput`) it also runs a name match: when those words carry a limiting word, a name with an inner capital that the reply
 * uses outside quotes and code spans, and that stands neither in those words nor in the memory, is reported. It does not understand topics. */
export function checkDrift(memory: Memory | null, replyInput: string, lang: Lang = "en", wordsInput?: string): Drift {
  const reply = replyInput.trim();
  if (reply.length < 2 || reply.length > STEER_LIMITS.reply) throw new Error(`The reply must have 2 to ${STEER_LIMITS.reply} characters.`);
  const words = (wordsInput ?? "").trim();
  if (words.length > STEER_LIMITS.words) throw new Error(`The person's words must have at most ${STEER_LIMITS.words} characters.`);
  const t = T[lang];
  const sentences = sentencesOf(reply);
  const own = sentencesOf(withoutQuotes(reply));
  const questions = own.filter(s => s.endsWith("?"));
  const findings: DriftFinding[] = [];
  const add = (kind: DriftKind, quote: string, entry = "", limit?: string) => {
    if (findings.filter(f => f.kind === kind).length < STEER_LIMITS.perKind && !findings.some(f => f.kind === kind && f.quote === quote)) findings.push({ kind, quote, entry, ...(limit === undefined ? {} : { limit }) });
  };
  if (memory) {
    const entriesOf = (kinds: ListKind[]) => kinds.flatMap(kind => memory.lists[kind]).map(e => ({ text: e.text, stems: keyStems(e.text) })).filter(e => e.stems.size >= 2);
    const settled = entriesOf(["rule", "decision", "done"]);
    const rejected = entriesOf(["rejected"]);
    for (const sentence of sentences) {
      const stems = keyStems(sentence);
      const isQuestion = sentence.endsWith("?");
      const hit = isQuestion ? settled.find(e => overlaps(stems, e.stems)) : undefined;
      if (hit) add("repeat", sentence, hit.text);
      const again = isQuestion || !NEGATED.test(sentence) ? rejected.find(e => overlaps(stems, e.stems)) : undefined;
      if (again) add("rejected", sentence, again.text);
    }
  }
  for (const sentence of own) if (FILLER.test(sentence)) add("filler", sentence);
  for (const sentence of absoluteSentences(withoutQuotes(reply))) add("absolute", sentence);
  // One finding per sentence: a sentence already held for absolute wording is not listed a second time.
  for (const sentence of effectSentences(withoutQuotes(reply))) if (!findings.some(f => f.kind === "absolute" && f.quote === sentence)) add("effect", sentence);
  if (questions.length > 1) add("questions", String(questions.length));
  const claim = CHECKED_HEADING.test(reply) && UNCHECKED_HEADING.test(reply) ? undefined : own.find(s => COMPLETION.test(s) && !NEGATED.test(s));
  if (claim) add("report", claim);
  let scope: ScopeState = "not-given";
  if (words) {
    const limits = limitingSentences(words);
    scope = limits.length ? "checked" : "no-limit";
    if (limits.length) {
      const known = [words, memory?.project ?? "", memory?.next ?? "", ...(memory ? Object.values(memory.lists).flat().map(e => e.text) : [])].join("\n").toLowerCase();
      const named = new Set<string>();
      for (const sentence of sentencesOf(withoutQuotes(reply).replace(/`[^`\n]*`/g, " "))) {
        const name = (sentence.match(INNER_CAPITAL) ?? []).find(n => !known.includes(n.toLowerCase()) && !named.has(n.toLowerCase()));
        if (!name) continue;
        named.add(name.toLowerCase());
        add("scope", sentence, name, limits[0] as string);
      }
    }
  }
  const lines = findings.map(f =>
    f.kind === "repeat" ? t.fix.repeat(f.quote, f.entry)
    : f.kind === "rejected" ? t.fix.rejected(f.quote, f.entry)
    : f.kind === "filler" ? t.fix.filler(f.quote)
    : f.kind === "absolute" ? t.fix.absolute(f.quote)
    : f.kind === "effect" ? t.fix.effect(f.quote)
    : f.kind === "questions" ? t.fix.questions(questions.length)
    : f.kind === "scope" ? t.fix.scope(f.quote, f.entry, f.limit ?? "")
    : t.fix.report(f.quote, t.report));
  return { findings, questions: questions.length, memoryUsed: memory !== null, scope, followUp: lines.length ? [t.followUp, "", ...lines.map((line, i) => `${i + 1}. ${line}`)].join("\n") : "" };
}

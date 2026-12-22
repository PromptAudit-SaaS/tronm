/** Step receipts: a short, re-checkable record that one reply went through a local TRONM call.
 * A receipt binds the exact reply text, the word-check result and file hashes of that moment. It is neither a seal nor a signature:
 * it does not show who ran the call, and it says nothing about steps that carry no receipt. */
import { createHash } from "node:crypto";
import { checkedPath, projectRoot, readSource, type FileReceipt } from "./checkpoint";
import { parseSnapshot } from "./contract";
import { MEMORY_FILE, parseMemory, type Memory } from "./memory";
import { STEER_LIMITS, checkDrift, limitingSentences, type Drift, type DriftKind, type Lang } from "./steer";

export const WITNESS_LIMITS = { files: 12, reply: STEER_LIMITS.reply } as const;
const LEGACY_BOUNDARY = "Records one local call: a word check of this exact text and hashes of the named files at that moment. It does not show that the text is true, that other steps were checked, or who ran the call; anyone with TRONM can issue one.";
const BOUNDARY_DE = "Hält einen lokalen Aufruf fest: die Wortprüfung genau dieses Textes und die Hashes der genannten Dateien in diesem Moment. Sie zeigt nicht, dass der Text stimmt, dass andere Schritte geprüft wurden oder wer den Aufruf ausgeführt hat; jeder mit TRONM kann eine ausstellen.";

export const WITNESS_BOUNDARY = "Records the local word-check result and binds this reply and the named file snapshots with SHA-256. Scope: wording and text/file matching; factual review is separate.";
const EVIDENCE_DE = "Dokumentiert das lokale Wortprüfergebnis und bindet diese Antwort und die genannten Dateistände mit SHA-256. Prüfumfang: Wortmuster und Text-/Dateiabgleich; die fachliche Prüfung erfolgt separat.";

export type MemoryState = "read" | "absent" | "not-read";
export type ContractStatus = "hold" | "contract-conditions-passed";
/** What a receipt carries of a work contract: both ids shortened to twelve characters and the result of one fresh assessment of the named files. */
export interface ContractStand { id: string; snapshot: string; status: ContractStatus; blockers: number }
/** The part of a contract assessment (contract.ts) a receipt records. */
export interface ContractReport { contractId: string; snapshotCode: string; status: string; blockers: readonly string[] }
/** What a receipt carries of the person's own words (format v6): hash prefix, length and how many of their sentences carry a limiting word. */
export interface TaskStand { prefix: string; chars: number; limits: number }
export interface Witness {
  format: 1 | 2 | 3 | 4 | 5 | 6 | 7; version: string; time: string;
  reply: { sha256: string; chars: number };
  findings: Array<[DriftKind, number]>;
  memory: { state: MemoryState; sha256: string };
  files: FileReceipt[];
  previous: string; session: string; step: number;
  comparison?: { sha256: string; findings: number };
  contract?: ContractStand;
  task?: TaskStand;
  code: string;
}
/** `contract` runs the assessment of a bound work contract on the exact text being witnessed; the receipt then carries its result (format v5). */
export interface WitnessInput { reply: string; directory: string | null; files?: readonly string[]; previous?: string; session?: { id: string; step: number }; priorReply?: string; /** The person's own words for this step; with them the name match against their limiting statement runs. */ words?: string; contract?: (reply: string, memory: Memory | null) => Promise<ContractReport>; time: string; version: string; lang?: Lang }

/** Presentation only: never changes receipt codes or certifies a correction's meaning. */
export interface ReceiptSignal { tone: "green" | "amber" | "red"; symbol: string; title: string; detail: string }
type Signalled = Pick<Witness, "findings" | "comparison" | "reply" | "contract"> & { format?: number; task?: TaskStand };
const taskNote = (task: TaskStand | undefined, de: boolean) => !task ? (de ? "Auftragsgrenze nicht geprüft" : "task limit not checked") : task.limits ? (de ? "Eingrenzung: kein fremder Name" : "limit: no foreign name") : (de ? "keine Eingrenzung erkannt" : "no limit found");
export function receiptSignal(current: Signalled, prior: Witness | null = null, lang: Lang = "en"): ReceiptSignal {
  const count = current.findings.reduce((sum, [, n]) => sum + n, 0);
  const before = current.comparison?.findings ?? prior?.findings.reduce((sum, [, n]) => sum + n, 0) ?? 0;
  const de = lang === "de";
  const v7 = (current.format ?? 0) >= 7;
  const unreviewed = de ? "Auftragsinhalt ungeprüft" : "task content not reviewed";
  if (count) return { tone: "red", symbol: "✕", title: de ? "Befunde offen · Überarbeiten" : "Findings remain · Revise", detail: de ? `${count} Wortbefund(e) prüfen und die Antwort überarbeiten.` : `${count} word finding(s): review and revise the reply.` };
  const held = current.contract?.status === "hold", n = current.contract?.blockers ?? 0;
  if (held) return { tone: "red", symbol: "✕", title: de ? "Arbeitsvertrag angehalten · Überarbeiten" : "Work contract held · Revise", detail: de ? `${n} Haltegrund/Haltegründe in den benannten Vertragsdateien bearbeiten.` : `${n} hold reason(s) in the named contract files need attention.` };
  if (before > 0 && !(current.comparison?.sha256 ?? prior?.reply.sha256 ?? "").startsWith(current.reply.sha256)) return { tone: "amber", symbol: "▲", title: `${de ? "Wortbefunde im Vergleich beseitigt" : "Word findings removed in comparison"}${v7 ? ` · ${unreviewed}` : ""}`, detail: de ? `Vorher ${before}, jetzt 0 Wortbefunde. Gemessener Rückgang der Wortbefunde in zwei vorgelegten Texten.` : `Previously ${before}, now 0 word findings. Measured reduction in word findings across two supplied texts.` };
  const v6 = (current.format ?? 0) >= 6, more = v6 ? ` · ${taskNote(current.task, de)}` : "";
  if (v7 && !current.contract) return { tone: "amber", symbol: "▲", title: `${de ? "Wortprüfung ohne Befund" : "Word check without findings"} · ${unreviewed}${more}`, detail: de ? "Nur Wortmuster wurden geprüft; ein Arbeitsvertrag wurde nicht geprüft. Antwort und Prüfdaten sind gebunden, nicht die inhaltliche Auftragstreue." : "Only word patterns were checked; no work contract was assessed. Reply and check data are bound, not semantic task compliance." };
  // From v6 on a receipt without the person's words is never green: whether the reply stays inside their limit was not looked at.
  if (v6 && !current.task) return { tone: "amber", symbol: "▲", title: `${de ? "Wortprüfung ohne Befund" : "Word check without findings"}${more}`, detail: de ? "Die Worte der Person wurden nicht übergeben; ob die Antwort in ihrer Eingrenzung bleibt, wurde nicht geprüft." : "The person's words were not passed; whether the reply stays inside their limit was not checked." };
  if (current.contract) return { tone: "green", symbol: "✓", title: `${de ? "Wortprüfung ohne Befund · Vertragsbedingungen erfüllt" : "Word check without findings · contract conditions passed"}${v7 ? ` · ${unreviewed}` : ""}${more}`, detail: de ? "Wortprüfung und deklarierte Bedingungen der benannten Vertragsdateien bestanden. Antwort und Prüfdaten gebunden." : "Word check and declared conditions of the named contract files passed. Reply and check data bound." };
  return { tone: "green", symbol: "✓", title: `${de ? "Wortprüfung ohne Befund" : "Word check without findings"}${more}`, detail: de ? "Lokale Wortprüfung abgeschlossen; Antwort und Prüfdaten mit SHA-256 gebunden." : "Local word check completed; reply and check data bound with SHA-256." };
}
export function verificationSignal(check: WitnessCheck, lang: Lang = "en"): ReceiptSignal {
  const de = lang === "de";
  return { tone: check.status === "matches" ? "green" : "red", symbol: check.status === "matches" ? "✓" : "✕", title: check.status === "matches" ? (de ? "Antwort und Prüfdaten passen zur Quittung" : "Reply and check data match the receipt") : (de ? "Quittung weicht ab" : "Receipt differs"), detail: check.note };
}
/** ANSI is terminal-only; copied receipt lines stay plain and unchanged. */
export function renderSignal(signal: ReceiptSignal, colour: boolean): string {
  const line = `${signal.symbol} ${signal.title}: ${signal.detail}`;
  const code = signal.tone === "green" ? 32 : signal.tone === "amber" ? 33 : 31;
  return colour ? `\u001b[${code}m${line}\u001b[0m` : line;
}

const L = {
  en: { title: "TRONM step receipt", reply: "Reply", chars: "characters", check: "Word check", none: "no finding", findings: (n: number) => n === 1 ? "1 finding" : `${n} findings`, memory: "Project memory", absent: "not present", notRead: "not read", file: "File", previous: "Previous receipt", session: "Session", step: "step", code: "Code", limit: "Limit", task: "Task words", notGiven: "not given", limits: "limiting statement(s)", taskLimit: "Task limit: only a name match against the passed words; drift without a new name written with an inner capital is not found.", contract: "Work contract", stand: "snapshot", held: "held", passed: "conditions passed", holds: "hold reason(s)", contractLimit: "The contract result comes from re-reading at that moment: the files named in the contract and, from contract format 3, the other files below the project directory by name and hash within fixed limits; no write was blocked.", boundary: LEGACY_BOUNDARY, verify: "Check it yourself: tronm witness <file with reply and receipt> --verify" },
  de: { title: "TRONM-Schrittquittung", reply: "Antwort", chars: "Zeichen", check: "Wortprüfung", none: "kein Befund", findings: (n: number) => n === 1 ? "1 Befund" : `${n} Befunde`, memory: "Projektgedächtnis", absent: "nicht vorhanden", notRead: "nicht gelesen", file: "Datei", previous: "Vorherige Quittung", session: "Sitzung", step: "Schritt", code: "Code", limit: "Grenze", task: "Auftragsworte", notGiven: "nicht übergeben", limits: "Eingrenzung(en)", taskLimit: "Auftragsgrenze: nur Namensabgleich mit den übergebenen Worten; ein Abweichen ohne neuen Namen mit Binnengrossbuchstaben wird nicht erkannt.", contract: "Arbeitsvertrag", stand: "Stand", held: "angehalten", passed: "Bedingungen erfüllt", holds: "Haltegrund/-gründe", contractLimit: "Der Vertragsstand stammt aus einem erneuten Lesen in diesem Moment: der im Vertrag genannten Dateien und, ab Vertragsformat 3, der übrigen Dateien im Projektordner nach Name und Hash innerhalb fester Grenzen; kein Schreibzugriff wurde gesperrt.", boundary: BOUNDARY_DE, verify: "Selbst nachprüfen: tronm witness <Datei mit Antwort und Quittung> --verify" },
} as const;
const TITLE = /^(?:TRONM step receipt|TRONM-Schrittquittung)( \[v[234567]\])? · (\S+) · (\S+)$/;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
const CODE = /^[0-9a-f]{16}$/;
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const bare = (line: string) => line.replace(/^[\s>]+/, "").trimEnd();
/** One wording for the status line, used when printing and when reading a receipt back. */
function quickLine(total: number, de: boolean, contract?: ContractStand, format: Witness["format"] = 5, task?: TaskStand): string {
  if (format >= 5) {
    const state = total ? (de ? "Wortbefunde bearbeiten" : "Review word findings") : contract?.status === "hold" ? (de ? "Vertragsgründe bearbeiten" : "Address contract hold reasons") : contract ? (de ? "Wortprüfung und deklarierte Vertragsbedingungen bestanden" : "Word check and declared contract conditions passed") : (de ? "Wortprüfung bestanden · kein Wortbefund" : "Word check passed · no word findings");
    return `Status: ${state}${format >= 7 ? ` · ${de ? "Auftragsinhalt ungeprüft" : "task content not reviewed"}` : ""}${format >= 6 && !total && contract?.status !== "hold" ? ` · ${taskNote(task, de)}` : ""} · ${de ? "Antwort und Prüfdaten gebunden" : "Reply and check data bound"}.`;
  }
  const state = total ? (de ? "Befunde prüfen" : "Review findings") : contract?.status === "hold" ? (de ? "Arbeitsvertrag angehalten" : "Work contract held") : (de ? "Wortprüfung ohne Befund" : "Word check without findings");
  return `${de ? "Kurzstatus" : "Quick status"}: ${state}; ${de ? "inhaltliche Wahrheit nicht geprüft" : "factual truth not checked"}.`;
}
const isFence = (line: string | undefined) => line !== undefined && /^\s*(?:```|~~~)/.test(line);

/** The text that is hashed and word-checked: Unicode NFC, Unix line ends, no trailing blanks, no outer blank lines. Nothing else is changed. */
export function witnessText(reply: string): string {
  return reply.normalize("NFC").replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/[ \t]+$/, "")).join("\n").trim();
}
function codeOf(w: Omit<Witness, "code">): string {
  return sha(JSON.stringify([`tronm-witness/${w.format}`, w.version, w.time, w.reply.sha256, w.reply.chars, w.findings, w.memory.state, w.memory.sha256, w.files.map(f => [f.path, f.sha256]), w.previous, w.session, w.step, ...(w.format >= 3 ? [w.comparison?.sha256 ?? "", w.comparison?.findings ?? 0] : []), ...(w.format >= 4 ? [w.contract?.id ?? "", w.contract?.snapshot ?? "", w.contract?.status ?? "", w.contract?.blockers ?? 0] : []), ...(w.format >= 6 ? [w.task?.prefix ?? "", w.task?.chars ?? 0, w.task?.limits ?? 0] : [])])).slice(0, 16);
}
function countKinds(drift: Drift): Array<[DriftKind, number]> {
  const counts = new Map<DriftKind, number>();
  for (const f of drift.findings) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
}
async function memoryAt(root: string): Promise<{ memory: Memory; sha256: string } | null> {
  try {
    const source = await readSource(root, MEMORY_FILE);
    return { memory: parseMemory(source.text), sha256: source.receipt.sha256 };
  } catch (error) {
    if (error !== null && typeof error === "object" && (error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}
function fileList(files: readonly string[] | undefined): string[] {
  const list = (files ?? []).map(checkedPath);
  if (list.length > WITNESS_LIMITS.files || new Set(list).size !== list.length) throw new Error(`Name at most ${WITNESS_LIMITS.files} distinct files.`);
  return list;
}

/** Runs the word check on the reply, reads the project memory and the named files, and returns the receipt. Reads only. */
export async function issueWitness(input: WitnessInput): Promise<{ witness: Witness; drift: Drift }> {
  if (findBlock(input.reply)) throw new Error("This text already carries a receipt. Pass the reply without it.");
  const text = witnessText(input.reply);
  if (!TIME.test(input.time)) throw new Error("Invalid receipt time.");
  const previous = input.previous ?? "";
  if (previous && !CODE.test(previous)) throw new Error("The previous receipt is named by its 16-character code.");
  const session = input.session;
  if (session && (!/^[0-9a-f]{8}$/.test(session.id) || !Number.isInteger(session.step) || session.step < 1)) throw new Error("Invalid session.");
  const paths = fileList(input.files);
  if (paths.length && !input.directory) throw new Error("Files need an explicit project directory (--dir).");
  const root = input.directory ? await projectRoot(input.directory) : null;
  const stored = root ? await memoryAt(root) : null;
  const words = input.words === undefined ? "" : witnessText(input.words);
  if (input.words !== undefined && !words) throw new Error("The person's words are empty.");
  const drift = checkDrift(stored?.memory ?? null, text, input.lang ?? "en", words || undefined);
  const task: TaskStand | undefined = words ? { prefix: sha(words).slice(0, 12), chars: words.length, limits: limitingSentences(words).length } : undefined;
  const files: FileReceipt[] = [];
  for (const path of paths) files.push((await readSource(root as string, path)).receipt);
  let comparison: Witness["comparison"];
  if (input.priorReply?.trim()) {
    if (findBlock(input.priorReply)) throw new Error("Previous draft must not carry a receipt.");
    const prior = witnessText(input.priorReply);
    const priorDrift = checkDrift(stored?.memory ?? null, prior, input.lang ?? "en", words || undefined);
    comparison = { sha256: sha(prior), findings: priorDrift.findings.length };
  }
  let contract: ContractStand | undefined;
  if (input.contract) {
    if (!root) throw new Error("A work contract needs an explicit project directory (--dir).");
    const report = await input.contract(text, stored?.memory ?? null);
    const status = report.status === "hold" || report.status === "contract-conditions-passed" ? report.status : null;
    // A stand that says "passed" with open hold reasons, or the reverse, is never printed.
    if (!status || !/^[0-9a-f]{64}$/.test(report.contractId) || !/^[0-9a-f]{64}$/.test(report.snapshotCode) || report.blockers.length > 999 || (status === "hold") !== (report.blockers.length > 0)) throw new Error("The contract assessment cannot be recorded.");
    contract = { id: report.contractId.slice(0, 12), snapshot: report.snapshotCode.slice(0, 12), status, blockers: report.blockers.length };
  }
  const base = {
    format: 7 as const, version: input.version, time: input.time, reply: { sha256: sha(text), chars: text.length }, findings: countKinds(drift),
    memory: { state: (stored ? "read" : root ? "absent" : "not-read") as MemoryState, sha256: stored?.sha256 ?? "" },
    files, previous, session: session?.id ?? "", step: session?.step ?? 0, ...(comparison ? { comparison } : {}), ...(contract ? { contract } : {}), ...(task ? { task } : {}),
  };
  return { witness: { ...base, code: codeOf(base) }, drift };
}

/** The receipt as a short text block to put below the reply. Hashes are shortened to twelve characters; the code covers the full values. */
export function renderWitness(w: Witness, lang: Lang = "en"): string {
  const t = L[lang];
  const total = w.findings.reduce((sum, [, n]) => sum + n, 0);
  return [
    ...(w.format >= 3 ? [inlineSignal(w, lang)] : []),
    `${t.title}${w.format > 1 ? ` [v${w.format}]` : ""} · ${w.version} · ${w.time}`,
    ...(w.format >= 3 && w.comparison ? [`Comparison: ${w.comparison.sha256} · ${w.comparison.findings}`] : []),
    ...(w.format > 1 ? [quickLine(total, lang === "de", w.contract, w.format, w.task)] : []),
    `${t.reply}: ${w.reply.sha256.slice(0, 12)} · ${w.reply.chars} ${t.chars}`,
    `${t.check}: ${total ? `${t.findings(total)} (${w.findings.map(([kind, n]) => `${kind} ${n}`).join(", ")})` : t.none}`,
    `${t.memory}: ${w.memory.state === "read" ? `${MEMORY_FILE} ${w.memory.sha256.slice(0, 12)}` : w.memory.state === "absent" ? t.absent : t.notRead}`,
    ...w.files.map(f => `${t.file}: ${f.path} ${f.sha256.slice(0, 12)}`),
    ...(w.format >= 6 ? [`${t.task}: ${w.task ? `${w.task.prefix} · ${w.task.chars} ${t.chars} · ${w.task.limits} ${t.limits}` : t.notGiven}`] : []),
    ...(w.format >= 4 && w.contract ? [`${t.contract}: ${w.contract.id} · ${t.stand} ${w.contract.snapshot} · ${w.contract.status === "hold" ? t.held : t.passed} · ${w.contract.blockers} ${t.holds}`] : []),
    ...(w.previous ? [`${t.previous}: ${w.previous}`] : []),
    ...(w.session ? [`${t.session}: ${w.session} · ${t.step} ${w.step}`] : []),
    `${t.code}: ${w.code}`,
    `${w.format >= 5 ? (lang === "de" ? "Nachweis" : "Evidence") : t.limit}: ${w.format >= 5 ? (lang === "de" ? EVIDENCE_DE : WITNESS_BOUNDARY) : t.boundary}${w.format >= 6 && w.task ? ` ${t.taskLimit}` : ""}${w.format >= 4 && w.contract ? ` ${t.contractLimit}` : ""} ${t.verify}`,
  ].join("\n");
}

function inlineSignal(w: Signalled, lang: Lang): string {
  const signal = receiptSignal(w, null, lang);
  return `${signal.tone === "red" ? "🔴" : signal.tone === "amber" ? "🟡" : "🟢"} TRONM · ${signal.title}`;
}

export interface StatedWitness {
  format: 1 | 2 | 3 | 4 | 5 | 6 | 7; version: string; time: string; replyPrefix: string; chars: number; findings: Array<[string, number]>;
  memory: { state: MemoryState; prefix: string }; files: Array<{ path: string; prefix: string }>;
  previous: string; session: string; step: number; comparison?: { sha256: string; findings: number }; contract?: ContractStand; task?: TaskStand; code: string;
}
interface Block { stated: StatedWitness; reply: string }
const LABELS = new Map<string, string>([["Nachweis", "limit"], ["Evidence", "limit"], ...Object.values(L).flatMap(t => [[t.reply, "reply"], [t.check, "check"], [t.memory, "memory"], [t.file, "file"], [t.previous, "previous"], [t.session, "session"], [t.code, "code"], [t.limit, "limit"], [t.contract, "contract"], [t.task, "task"]] as Array<[string, string]>)]);
function findBlock(text: string): { start: number; end: number; lines: string[] } | null {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const starts = lines.flatMap((line, i) => TITLE.test(bare(line)) ? [i] : []);
  if (!starts.length) return null;
  if (starts.length > 1) throw new Error("The text carries more than one receipt. Check one reply with its own receipt.");
  const start = starts[0] as number;
  const end = lines.findIndex((line, i) => i > start && LABELS.get(bare(line).split(": ")[0] ?? "") === "limit");
  if (end < 0) throw new Error("The receipt is incomplete: its last line is missing.");
  return { start, end, lines };
}
/** Reads a receipt block out of a text and returns the stated values and the reply without the block. Returns null when there is none. */
export function parseWitness(text: string): Block | null {
  const found = findBlock(text);
  if (!found) return null;
  const { start, end, lines } = found;
  const bad = () => new Error("The receipt lines cannot be read. They must be the unchanged lines TRONM printed.");
  const title = TITLE.exec(bare(lines[start] as string)) as RegExpExecArray;
  const stated: StatedWitness = { format: title[1]?.includes("v7") ? 7 : title[1]?.includes("v6") ? 6 : title[1]?.includes("v5") ? 5 : title[1]?.includes("v4") ? 4 : title[1]?.includes("v3") ? 3 : title[1] ? 2 : 1, version: title[2] as string, time: title[3] as string, replyPrefix: "", chars: -1, findings: [], memory: { state: "not-read", prefix: "" }, files: [], previous: "", session: "", step: 0, code: "" };
  if (!TIME.test(stated.time)) throw bad();
  const seen = new Set<string>();
  for (const raw of lines.slice(start + 1, end)) {
    const line = bare(raw);
    const cut = line.indexOf(": ");
    const key = LABELS.get(line.slice(0, Math.max(cut, 0)));
    const value = line.slice(cut + 2);
    if (stated.format >= 3 && line.startsWith("Comparison: ")) {
      if (seen.has("comparison")) throw bad();
      const match = /^Comparison: ([0-9a-f]{64}) · (\d{1,6})$/.exec(line);
      if (!match) throw bad();
      stated.comparison = { sha256: match[1] as string, findings: Number(match[2]) };
      seen.add("comparison"); continue;
    }
    if (stated.format > 1 && (line.startsWith("Kurzstatus: ") || line.startsWith("Quick status: ") || line.startsWith("Status: "))) {
      if (seen.has("quick")) throw bad(); seen.add("quick"); continue;
    }
    if (!key || cut < 0 || (key !== "file" && seen.has(key))) throw bad();
    seen.add(key);
    if (key === "reply") {
      const m = /^([0-9a-f]{12}) · (\d{1,6}) \S+$/.exec(value);
      if (!m) throw bad();
      stated.replyPrefix = m[1] as string; stated.chars = Number(m[2]);
    } else if (key === "check") {
      const m = /^[^(]+(?:\(([a-z]+ \d+(?:, [a-z]+ \d+)*)\))?$/.exec(value);
      if (!m) throw bad();
      stated.findings = (m[1] ?? "").split(", ").filter(Boolean).map(part => { const [kind, n] = part.split(" "); return [kind as string, Number(n)]; });
    } else if (key === "memory") {
      const m = new RegExp(`^${MEMORY_FILE.replace(".", "\\.")} ([0-9a-f]{12})$`).exec(value);
      if (m) stated.memory = { state: "read", prefix: m[1] as string };
      else if (value === L.en.absent || value === L.de.absent) stated.memory = { state: "absent", prefix: "" };
      else if (value === L.en.notRead || value === L.de.notRead) stated.memory = { state: "not-read", prefix: "" };
      else throw bad();
    } else if (key === "file") {
      const m = /^(\S+) ([0-9a-f]{12})$/.exec(value);
      if (!m) throw bad();
      stated.files.push({ path: checkedPath(m[1]), prefix: m[2] as string });
    } else if (key === "previous") {
      if (!CODE.test(value)) throw bad();
      stated.previous = value;
    } else if (key === "session") {
      const m = /^([0-9a-f]{8}) · \S+ (\d{1,6})$/.exec(value);
      if (!m) throw bad();
      stated.session = m[1] as string; stated.step = Number(m[2]);
    } else if (key === "contract") {
      const m = /^([0-9a-f]{12}) · \S+ ([0-9a-f]{12}) · (.+?) · (\d{1,3}) .+$/.exec(value);
      const status: ContractStatus | null = !m ? null : m[3] === L.en.held || m[3] === L.de.held ? "hold" : m[3] === L.en.passed || m[3] === L.de.passed ? "contract-conditions-passed" : null;
      if (stated.format < 4 || !m || !status || (status === "hold") !== (Number(m[4]) > 0)) throw bad();
      stated.contract = { id: m[1] as string, snapshot: m[2] as string, status, blockers: Number(m[4]) };
    } else if (key === "task") {
      if (stated.format < 6) throw bad();
      if (value !== L.en.notGiven && value !== L.de.notGiven) {
        const m = /^([0-9a-f]{12}) · (\d{1,6}) \S+ · (\d{1,2}) .+$/.exec(value);
        if (!m) throw bad();
        stated.task = { prefix: m[1] as string, chars: Number(m[2]), limits: Number(m[3]) };
      }
    } else if (key === "code") {
      if (!CODE.test(value)) throw bad();
      stated.code = value;
    } else throw bad();
  }
  // From v6 on every receipt says whether the person's words were passed.
  if (stated.format >= 6 && !seen.has("task")) throw bad();
  // A v4 receipt exists only to carry a contract; older formats never carry one.
  if ((stated.format === 4 && !stated.contract) || (stated.format < 4 && stated.contract)) throw bad();
  if (stated.format > 1) {
    const de = bare(lines[start] as string).startsWith("TRONM-Schrittquittung");
    const quick = quickLine(stated.findings.reduce((sum, [, n]) => sum + n, 0), de, stated.contract, stated.format, stated.task);
    if (!lines.slice(start + 1, end).some(line => bare(line) === quick)) throw bad();
  }
  if (!stated.replyPrefix || !stated.code || !seen.has("check") || !seen.has("memory") || stated.files.length > WITNESS_LIMITS.files) throw bad();
  const receiptStart = stated.format >= 3 ? start - 1 : start;
  if (stated.format >= 3) {
    const de = bare(lines[start] as string).startsWith("TRONM-Schrittquittung");
    if (receiptStart < 0 || bare(lines[receiptStart] as string) !== inlineSignal({ findings: stated.findings as Witness["findings"], reply: { sha256: stated.replyPrefix, chars: stated.chars }, ...(stated.comparison ? {comparison: stated.comparison} : {}), ...(stated.contract ? {contract: stated.contract} : {}), format: stated.format, ...(stated.task ? {task: stated.task} : {}) }, de ? "de" : "en")) throw bad();
  }
  // A block pasted inside a code fence leaves the two fence lines behind; they are not part of the reply.
  const fenced = isFence(lines[receiptStart - 1]) && isFence(lines[end + 1]);
  const rest = [...lines.slice(0, fenced ? receiptStart - 1 : receiptStart), ...lines.slice(fenced ? end + 2 : end + 1)].join("\n");
  return { stated, reply: witnessText(rest) };
}

const NOTES = {
  en: { matches: "Reply, word-check result and named file snapshots match the receipt. Scope: text and file matching; factual review is separate.", reply: "The text is not the one this receipt was issued for.", file: "A project file changed since the receipt was issued, or is not readable here.", check: "The stated word-check result is not what TRONM finds for this text.", checkVersion: "The word check gives another result; the receipt came from another TRONM version, whose word lists may differ.", lines: "Text and files match, but the receipt lines were altered or did not come from TRONM.", contractNote: " The contract result was not measured again.", contract: "The receipt names another work contract than the snapshot passed here.", taskNote: " The name match against the person's words was not run again; pass them with --words to repeat it.", task: "The receipt names other task words than the ones passed here." },
  de: { matches: "Antwort, Wortprüfergebnis und genannte Dateistände stimmen mit der Quittung überein. Prüfumfang: Text- und Dateiabgleich; die fachliche Prüfung erfolgt separat.", reply: "Der Text ist nicht der, für den diese Quittung ausgestellt wurde.", file: "Eine Projektdatei wurde seit der Quittung geändert oder ist hier nicht lesbar.", check: "Das angegebene Ergebnis der Wortprüfung ist nicht das, was TRONM für diesen Text findet.", checkVersion: "Die Wortprüfung ergibt etwas anderes; die Quittung stammt aus einer anderen TRONM-Version, deren Wortlisten abweichen können.", lines: "Text und Dateien stimmen, aber die Quittungszeilen wurden verändert oder stammen nicht von TRONM.", contractNote: " Der Vertragsstand wurde dabei nicht neu gemessen.", contract: "Die Quittung nennt einen anderen Arbeitsvertrag als den hier vorgelegten Stand.", taskNote: " Der Namensabgleich mit den Worten der Person wurde dabei nicht wiederholt; mit --words lässt er sich nachrechnen.", task: "Die Quittung nennt andere Auftragsworte als die hier vorgelegten." },
} as const;
type Same = "same" | "changed";
export interface WitnessCheck {
  status: "matches" | "differs";
  code: { stated: string; computed: string };
  reply: Same; wordCheck: Same | "not-compared"; version: "same" | "different";
  memory: Same | "not-read";
  files: Array<{ path: string; state: Same | "unreadable" }>;
  /** "same" only says the receipt names the snapshot passed in; the contract is not assessed again. */
  contract: "none" | "not-compared" | Same;
  /** "same": the words passed here are the ones the receipt names, and the name match was run again on them. */
  task: "none" | "not-compared" | Same;
  note: string;
}
/** Recomputes a receipt from the text and the current files and says what still matches. Reads only. */
export async function verifyWitness(text: string, directory: string | null, version: string, lang: Lang = "en", snapshot?: unknown, words?: string): Promise<WitnessCheck> {
  const n = NOTES[lang];
  const block = parseWitness(text);
  if (!block) throw new Error("No receipt found in this text. Pass the reply together with the receipt lines below it.");
  const { stated, reply } = block;
  if (snapshot !== undefined && !stated.contract) throw new Error("This receipt carries no work contract.");
  let contractState: WitnessCheck["contract"] = stated.contract ? "not-compared" : "none";
  if (stated.contract && snapshot !== undefined) {
    const held = parseSnapshot(snapshot);
    contractState = held.contractId.startsWith(stated.contract.id) && held.snapshotCode.startsWith(stated.contract.snapshot) ? "same" : "changed";
  }
  const given = words === undefined ? undefined : witnessText(words);
  if (given !== undefined && !stated.task) throw new Error("This receipt carries no task words.");
  const taskState: WitnessCheck["task"] = !stated.task ? "none" : given === undefined ? "not-compared" : sha(given).startsWith(stated.task.prefix) && given.length === stated.task.chars ? "same" : "changed";
  const needsProject = stated.memory.state !== "not-read" || stated.files.length > 0;
  if (needsProject && !directory) throw new Error("This receipt names project files. Pass the project directory with --dir.");
  const root = needsProject ? await projectRoot(directory as string) : null;
  const stored = root && stated.memory.state !== "not-read" ? await memoryAt(root) : null;
  const memoryNow: { state: MemoryState; sha256: string } = stated.memory.state === "not-read" ? { state: "not-read", sha256: "" } : stored ? { state: "read", sha256: stored.sha256 } : { state: "absent", sha256: "" };
  const files: FileReceipt[] = [];
  const fileStates: WitnessCheck["files"] = [];
  for (const file of stated.files) {
    try {
      const receipt = (await readSource(root as string, file.path)).receipt;
      files.push(receipt);
      fileStates.push({ path: file.path, state: receipt.sha256.startsWith(file.prefix) ? "same" : "changed" });
    } catch { fileStates.push({ path: file.path, state: "unreadable" }); }
  }
  let findings: Array<[DriftKind, number]> = [];
  let checkable = reply.length >= 2 && reply.length <= WITNESS_LIMITS.reply;
  if (checkable) findings = countKinds(checkDrift(stored?.memory ?? null, reply, "en", taskState === "same" ? given : undefined));
  // Without the same words the name match cannot be repeated; its stated count is taken over and reported as not compared.
  const statedScope = stated.findings.find(([kind]) => kind === "scope");
  if (checkable && stated.task && taskState !== "same" && statedScope) findings = [...findings, ["scope", statedScope[1]] as [DriftKind, number]].sort(([a], [b]) => a.localeCompare(b));
  const replySha = sha(reply);
  const base = { format: stated.format, version: stated.version, time: stated.time, reply: { sha256: replySha, chars: reply.length }, findings, memory: memoryNow, files, previous: stated.previous, session: stated.session, step: stated.step, ...(stated.comparison ? { comparison: stated.comparison } : {}), ...(stated.contract ? { contract: stated.contract } : {}), ...(stated.task ? { task: stated.task } : {}) };
  const computed = codeOf(base);
  const replyState: Same = replySha.startsWith(stated.replyPrefix) && reply.length === stated.chars ? "same" : "changed";
  const memoryState: WitnessCheck["memory"] = stated.memory.state === "not-read" ? "not-read" : memoryNow.state === stated.memory.state && memoryNow.sha256.startsWith(stated.memory.prefix) ? "same" : "changed";
  const sameVersion = stated.version === version;
  if (replyState !== "same" || memoryState === "changed") checkable = false;
  const wordCheck: WitnessCheck["wordCheck"] = !checkable ? "not-compared" : JSON.stringify(findings) === JSON.stringify(stated.findings) ? "same" : "changed";
  const matches = computed === stated.code && contractState !== "changed" && taskState !== "changed";
  const note = matches ? `${n.matches}${stated.contract ? n.contractNote : ""}${taskState === "not-compared" ? n.taskNote : ""}`
    : contractState === "changed" ? n.contract
    : taskState === "changed" ? n.task
    : replyState === "changed" ? n.reply
    : memoryState === "changed" || fileStates.some(f => f.state !== "same") ? n.file
    : wordCheck === "changed" ? (sameVersion ? n.check : n.checkVersion)
    : n.lines;
  return { status: matches ? "matches" : "differs", code: { stated: stated.code, computed }, reply: replyState, wordCheck, version: sameVersion ? "same" : "different", memory: memoryState, files: fileStates, contract: contractState, task: taskState, note };
}

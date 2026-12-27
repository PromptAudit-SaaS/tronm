/**
 * Figures in a reply, checked by value against one data file the person named.
 * Plain arithmetic and text matching: no model, no network, no write. A figure counted as found says where the same value
 * stands or how it was computed; it does not say the data is right, that the figure was meant that way or that the reply is true.
 */
import { createHash } from "node:crypto";
import { checkTotals, parseTotals, readTree, type Both, type TotalResult, type TotalRule } from "./tree";
import { MATRIX_LIMITS, checkMatrix, parseMatrix, type MatrixResult, type MatrixRule } from "./matrix";
import { RATE_LIMITS, checkRates, parseRates, type RateResult, type RateRule } from "./rates";
import { checkFooter, footerShape, parseFooter, type FooterResult, type FooterRule } from "./footer";

export const DATA_FORMAT = "tronm-data-13";
export const DATA_LIMITS = { bytes: 1_048_576, rows: 20_000, columns: 100, reply: 48_000, figures: 400, labels: 50_000, terms: 50, watch: 20, measures: 20, statements: 100 } as const;
export const DATA_BOUNDARY = "Figures written in digits were compared by value with the named data file. Not checked: whether the data itself is right, sentences without figures, numbers written as words, dates, causes and conclusions. A figure that equals a value by coincidence counts as found; each line says where, so that a person can read it. A figure is tied to the names and column words of its own part of the sentence, to a unit written directly after it when a column name ends with that unit, and to the one row whose distinct key the sentence names; said in other words or placed in another sentence, that tie is not seen. A statement without a figure is checked only in two written forms: «no <column word>» and «<column word>-free» for named rows or with «all»; any other statement without a figure, and any conclusion drawn from one, is not checked. A percentage counts as found only as a share computed from the data or in a column that holds percentages. «per <column word>» after a figure is recomputed as a quotient of two column sums. Which denominator a rate needs is known only from a measure declared in the rules file. A restriction (a value of the data, «without …» before one, a month) is read only from the words of the sentence and its heading; said in other words, it is not seen.";
export const DATA_BOUNDARY_DE = "Mit Ziffern geschriebene Zahlen wurden dem Wert nach mit der genannten Datendatei verglichen. Nicht geprüft: ob die Daten selbst stimmen, Sätze ohne Zahlen, ausgeschriebene Zahlwörter, Datumsangaben, Ursachen und Schlussfolgerungen. Eine Zahl, die zufällig einem Wert entspricht, zählt als gefunden; jede Zeile nennt die Fundstelle, damit ein Mensch sie lesen kann. Eine Zahl wird an die Namen und Spaltenwörter ihres eigenen Satzteils gebunden, an eine direkt danach geschriebene Einheit, wenn ein Spaltenname mit dieser Einheit endet, und an die eine Zeile, deren eindeutigen Schlüssel der Satz nennt; anders ausgedrückt oder in einem anderen Satz, wird diese Bindung nicht erkannt. Eine Aussage ohne Zahl wird nur in zwei Schreibweisen geprüft: «kein <Spaltenwort>» und «<Spaltenwort>frei» für genannte Zeilen oder mit «alle»; jede andere Aussage ohne Zahl und jeder daraus gezogene Schluss bleibt ungeprüft. Eine Prozentzahl gilt nur als gefunden, wenn sie als Anteil aus den Daten berechnet ist oder in einer Spalte mit Prozentwerten steht. «pro <Spaltenwort>» nach einer Zahl wird als Quotient zweier Spaltensummen nachgerechnet. Welchen Nenner eine Quote braucht, ist nur aus einer in der Regeldatei erklärten Kennzahl bekannt. Eine Einschränkung (ein Wert der Daten, «ohne …» davor, ein Monat) wird nur aus den Worten des Satzes und seiner Überschrift gelesen; anders ausgedrückt, wird sie nicht erkannt.";

export type DataLang = "en" | "de";
export interface Cell { text: string; value: number | null }
export interface Table {
  columns: string[]; rows: Cell[][]; kind: "csv" | "json"; notes: string[];
  /** Nested JSON only: path of the list that was read ("" when the document is the list). */
  list?: string;
  /** Nested JSON only: parts of the document that were not read. Never empty silently: the report lists each as not checkable. */
  unread?: Both[];
  /** Nested JSON only: numbers outside the list; null when a text can be read as two different numbers. */
  outside?: { path: string; value: number | null }[];
  /** CSV only: the header was not the first line. `header` is its line number in the file, `lines` the non-empty lines above it, `declared` whether the person named it (--header) or it was recognised. */
  above?: { header: number; lines: number; declared: boolean };
}
export interface TableOptions { /** Accept nested JSON: an object that holds the list, and objects inside a row. */ nested?: boolean; /** Path of the list inside a JSON object. */ path?: string; /** CSV only: recognise a header line that stands below lines printed above the table. */ preamble?: boolean; /** CSV only: line number of the header line, as the person declares it. */ header?: number }
export interface DataRules { terms: { term: string; column: string }[]; watch: { column: string; value: string }[]; measures: { name: string; numerator: string; denominator: string }[]; totals: TotalRule[]; matrix: MatrixRule | null; rates: RateRule | null; footer: FooterRule | "none" | null }
interface Reading { value: number; unit: number; zeros: number; digits: number }
export interface Figure { token: string; line: number; readings: Reading[]; percent: boolean; scope: number; paragraph: number; unit: string; pos: number; end: number }
export type FigureStatus = "exact" | "rounded" | "derived" | "context" | "not-found" | "other-row" | "other-column" | "calc";
export interface FigureResult { token: string; line: number; status: FigureStatus; where: string; hint: string }
export interface Statement { text: string; line: number; status: "confirmed" | "contradicted" | "unverifiable"; where: string }
export interface Skipped { token: string; line: number; reason: "date" | "list" | "name" | "unreadable" }
export interface DataReport {
  format: typeof DATA_FORMAT;
  /** Three outcomes: "findings" (something differs), "not-checkable" (nothing differs, but part was not compared; `open` says what), "no-finding" (everything that was read was compared and found). */
  status: "findings" | "not-checkable" | "no-finding";
  /** Why the result is not a "no-finding": each entry names one part that was not compared. Empty for the other two outcomes only when nothing was left open. */
  open: string[];
  complete: boolean;
  data: { sha256: string; kind: "csv" | "json"; rows: number; columns: string[]; list: string | null; above: { header: number; lines: number; declared: boolean } | null };
  reply: { sha256: string; characters: number };
  rules: { sha256: string | null; terms: number; watch: number; measures: number };
  counts: Record<FigureStatus, number> & { figures: number; skipped: number; watch: number; statements: number; contradicted: number; totals: number; totalsDiffer: number; matrix: number; matrixDiffer: number; rates: number; ratesDiffer: number; ratesPlain: number; footer: number; footerDiffer: number };
  figures: FigureResult[];
  /** Totals the rules file declares, recomputed from their column. */
  totals: TotalResult[];
  /** One entry per row and per declared sum of a declared period table. */
  matrix: MatrixResult[];
  /** One entry per line that carries a rate and a base, and per declared sum of a declared rate statement. */
  rates: RateResult[];
  /** One entry per column of a declared summary line under the table. */
  footer: FooterResult[];
  statements: Statement[];
  watch: string[];
  notices: string[];
  skipped: Skipped[];
  notes: string[];
  code: string;
  truthCertified: false;
  boundary: string;
}

const sha = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
const say = (lang: DataLang, en: string, de: string) => (lang === "de" ? de : en);
const SPACE = /[\u00a0\u202f\u2009 ]/g;
const QUOTE = /['’`]/g;
const CURRENCY = /^(?:CHF|EUR|USD|GBP|Fr\.|SFr\.|€|\$|£)\s*|\s*(?:CHF|EUR|USD|GBP|Fr\.|€|\$|£|%)$/gi;
const LETTER = /[\p{L}\p{N}_]/u;

/** Thousands with an apostrophe, at most four decimals, no trailing zeros. */
export function formatNumber(value: number): string {
  const fixed = Math.abs(value).toFixed(4).replace(/\.?0+$/, "");
  const [whole = "0", fraction] = fixed.split(".");
  return `${value < 0 && Number(fixed) !== 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, "'")}${fraction ? `.${fraction}` : ""}`;
}

/**
 * Possible values of a digit string. One separator followed by exactly three digits can be a decimal or a grouping mark
 * ("1.234", "1,234"); both readings are returned and the caller decides. Returns [] when the grouping is not in threes.
 */
export function numberReadings(raw: string): Reading[] {
  const negative = /^[-−]/.test(raw);
  const grouped = /['’`\u00a0\u202f\u2009 ]/.test(raw);
  const body = raw.replace(/^[-−+]/, "").replace(QUOTE, "").replace(SPACE, "");
  if (!/^\d[\d.,]*$/.test(body) || /[.,]$/.test(body)) return [];
  const dots = body.split(".").length - 1;
  const commas = body.split(",").length - 1;
  const build = (whole: string, fraction: string): Reading | null => {
    const parts = whole.split(/[.,]/);
    if (parts.some((part, index) => !part || (index > 0 && part.length !== 3)) || (parts.length > 1 && (parts[0] as string).length > 3)) return null;
    const digits = parts.join("");
    const value = Number(`${digits}.${fraction || "0"}`);
    if (!Number.isFinite(value)) return null;
    const zeros = fraction ? 0 : (/0+$/.exec(digits)?.[0].length ?? 0);
    return { value: negative ? -value : value, unit: 10 ** -fraction.length, zeros: digits.length === zeros ? 0 : zeros, digits: digits.replace(/^0+/, "").length };
  };
  const out: (Reading | null)[] = [];
  if (!dots && !commas) out.push(build(body, ""));
  else if (dots && commas) {
    const at = Math.max(body.lastIndexOf("."), body.lastIndexOf(","));
    const mark = body[at] as string;
    if (body.split(mark).length - 1 === 1) out.push(build(body.slice(0, at), body.slice(at + 1)));
  } else {
    const mark = dots ? "." : ",";
    if (dots + commas > 1) out.push(build(body, ""));
    else {
      const at = body.indexOf(mark);
      const before = body.slice(0, at);
      const after = body.slice(at + 1);
      out.push(build(before, after));
      if (!grouped && after.length === 3 && before.length <= 3 && !/^0/.test(before)) out.push(build(body, ""));
    }
  }
  return out.filter((reading): reading is Reading => reading !== null);
}

const DELIMITERS = [";", "\t", ",", "|"] as const;
const HEADER_SCAN = { lines: 200, above: 40, width: 3 } as const;
/** Separators of one line outside quoted cells. */
function separators(line: string, candidate: string): number {
  let count = 0;
  let quoted = false;
  for (const char of line) { if (char === '"') quoted = !quoted; else if (!quoted && char === candidate) count++; }
  return count;
}

/**
 * Lines printed above a table (client, period, export date) are not its header. Recognised only by shape: most lines
 * share one cell count of three or more, the first line has fewer, and the first line with exactly that count holds
 * distinct texts without a number and is followed by a line of the same width that holds a number. Anything less clear returns null and
 * the file is read as before. The result is an assumption; the report names it as not checkable until --header declares it.
 */
function findHeader(lines: string[]): { index: number; delimiter: string } | null {
  const filled = lines.map((line, index) => ({ line, index })).filter(entry => entry.line.trim());
  const first = filled[0];
  if (!first) return null;
  let chosen: { delimiter: string; width: number; support: number } | null = null;
  for (const delimiter of DELIMITERS) {
    const tally = new Map<number, number>();
    for (const entry of filled.slice(0, HEADER_SCAN.lines)) {
      const width = separators(entry.line, delimiter) + 1;
      if (width >= HEADER_SCAN.width) tally.set(width, (tally.get(width) ?? 0) + 1);
    }
    for (const [width, support] of tally) if (support >= 2 && (!chosen || support > chosen.support)) chosen = { delimiter, width, support };
  }
  if (!chosen || separators(first.line, chosen.delimiter) + 1 >= chosen.width) return null;
  for (let position = 1; position < Math.min(filled.length - 1, HEADER_SCAN.above + 1); position++) {
    const entry = filled[position] as { line: string; index: number };
    const width = separators(entry.line, chosen.delimiter) + 1;
    if (width < chosen.width) continue;
    if (width > chosen.width) return null;
    const cells = (splitCsv(entry.line, chosen.delimiter)[0] ?? []).map(cell => cell.trim());
    const texts = cells.length === chosen.width && cells.every(cell => cell && !numberReadings(cell.replace(CURRENCY, "").trim()).length) && new Set(cells).size === cells.length;
    // The line below must be a row of that table: same width and at least one number, so that text with commas is not taken for columns.
    const next = (splitCsv((filled[position + 1] as { line: string; index: number }).line, chosen.delimiter)[0] ?? []).map(cell => cell.trim());
    const row = next.length === chosen.width && next.some(cell => numberReadings(cell.replace(CURRENCY, "").trim()).length > 0);
    return texts && row ? { index: entry.index, delimiter: chosen.delimiter } : null;
  }
  return null;
}

function splitCsv(text: string, forced?: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  // No separator in the header line: one column, and a comma inside a cell stays part of its value.
  let delimiter = "";
  let best = 0;
  for (const candidate of forced === undefined ? DELIMITERS : []) {
    const count = separators(first, candidate);
    if (count > best) { best = count; delimiter = candidate; }
  }
  if (forced !== undefined) delimiter = forced;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] as string;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (quoted) throw new Error("Data file ends inside a quoted cell.");
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

/**
 * Reads a CSV/TSV table with a header line, or a JSON array of flat objects. Cell numbers follow one reading per column.
 * With `nested` a JSON object that holds one list of objects is read too, and objects inside a row become columns named by
 * their path; what was not read is returned in `unread`.
 */
export function parseTable(input: string, options: TableOptions = {}): Table {
  if (new TextEncoder().encode(input).byteLength > DATA_LIMITS.bytes) throw new Error("Data file exceeds 1 MiB.");
  const text = input.replace(/^\ufeff/, "");
  if (!text.trim()) throw new Error("Data file is empty.");
  const notes: string[] = [];
  let columns: string[];
  let raw: (string | number)[][];
  let kind: "csv" | "json";
  let tree: Pick<Table, "list" | "unread" | "outside"> = {};
  let above: Table["above"];
  if (/^\s*[[{]/.test(text) && options.header !== undefined) throw new Error("--header names the header line of a CSV/TSV file; this data file is JSON.");
  if (/^\s*[[{]/.test(text) && options.nested) {
    kind = "json";
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error("Data file looks like JSON but cannot be read as JSON."); }
    const reading = readTree(parsed, options.path ?? "");
    columns = reading.columns;
    raw = reading.records.map(record => columns.map(column => {
      const value = record.get(column);
      if (value === null || value === undefined) return "";
      return typeof value === "number" ? value : String(value);
    }));
    const outside: { path: string; value: number | null }[] = [];
    for (const entry of reading.outside) {
      if (typeof entry.value === "number") { outside.push({ path: entry.path, value: entry.value }); continue; }
      const readings = numberReadings(entry.value.trim().replace(CURRENCY, "").trim());
      if (readings.length) outside.push({ path: entry.path, value: readings.length === 1 ? (readings[0] as Reading).value : null });
    }
    tree = { list: reading.list, unread: reading.unread, outside };
  } else if (/^\s*[[{]/.test(text)) {
    kind = "json";
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error("Data file looks like JSON but cannot be read as JSON."); }
    if (!Array.isArray(parsed) || !parsed.length) throw new Error("JSON data must be a non-empty list of flat objects.");
    columns = [];
    const objects = parsed.map(item => {
      if (item === null || typeof item !== "object" || Array.isArray(item)) throw new Error("JSON data must be a list of flat objects.");
      for (const key of Object.keys(item)) if (!columns.includes(key)) columns.push(key);
      return item as Record<string, unknown>;
    });
    raw = objects.map(item => columns.map(column => {
      const value = item[column];
      if (value === null || value === undefined) return "";
      if (typeof value === "number") return value;
      if (typeof value === "string" || typeof value === "boolean") return String(value);
      throw new Error("JSON data must be flat: a value is a list or an object.");
    }));
  } else {
    if (options.path) throw new Error("--path names a list inside JSON data; this data file is not JSON.");
    kind = "csv";
    // The header is the first line unless the person names another one, or (figure check only) the shape shows lines above the table.
    let body = text;
    let delimiter: string | undefined;
    const physical = text.split(/\r\n|\n|\r/);
    let start = 0;
    if (options.header !== undefined) {
      if (!Number.isInteger(options.header) || options.header < 1 || options.header > physical.length || !(physical[options.header - 1] as string).trim()) throw new Error(`--header must be the line number of the header line (1 to ${physical.length}); line ${options.header} is empty or does not exist.`);
      start = options.header - 1;
      if ((physical.slice(0, start).join("\n").match(/"/g) ?? []).length % 2) throw new Error("--header points into a quoted cell that spans several lines.");
    } else if (options.preamble) {
      const found = findHeader(physical);
      if (found) { start = found.index; delimiter = found.delimiter; }
    }
    if (start > 0) {
      body = physical.slice(start).join("\n");
      above = { header: start + 1, lines: physical.slice(0, start).filter(line => line.trim()).length, declared: options.header !== undefined };
    }
    const lines = splitCsv(body, delimiter);
    const header = lines[0];
    if (!header || lines.length < 2) throw new Error("Data file needs a header line and at least one row.");
    columns = header.map(name => name.trim());
    const width = columns.length;
    let uneven = 0;
    raw = lines.slice(1).map(line => {
      if (line.length !== width) uneven++;
      return Array.from({ length: width }, (_, index) => line[index] ?? "");
    });
    if (uneven) notes.push(`${uneven} row(s) have a different number of cells than the header; missing cells count as empty, surplus cells were not read.`);
  }
  if (columns.some(name => !name) || new Set(columns).size !== columns.length) throw new Error("Column names must be present and distinct.");
  if (columns.length > DATA_LIMITS.columns) throw new Error(`Data file has more than ${DATA_LIMITS.columns} columns.`);
  if (raw.length > DATA_LIMITS.rows) { notes.push(`Only the first ${DATA_LIMITS.rows} of ${raw.length} rows were read.`); raw = raw.slice(0, DATA_LIMITS.rows); }
  // One pass per column: is "." or "," shown as a decimal mark by a cell that can only be read one way?
  const decimal = columns.map((_, column) => {
    const proven = new Set<string>();
    for (const row of raw) {
      const value = row[column];
      if (typeof value !== "string") continue;
      const body = value.trim().replace(CURRENCY, "").trim();
      const readings = numberReadings(body);
      const mark = /[.,](?=\d+$)/.exec(body.replace(QUOTE, "").replace(SPACE, ""))?.[0];
      if (readings.length === 1 && mark && (readings[0] as Reading).unit < 1) proven.add(mark);
    }
    return proven;
  });
  const unclear = new Set<string>();
  const rows = raw.map(row => row.map((value, column): Cell => {
    if (typeof value === "number") return { text: String(value), value };
    const trimmed = value.trim();
    const body = trimmed.replace(CURRENCY, "").trim();
    const readings = body ? numberReadings(body) : [];
    if (!readings.length) return { text: trimmed, value: null };
    if (readings.length === 1) return { text: trimmed, value: (readings[0] as Reading).value };
    const mark = body.includes(".") ? "." : ",";
    const asDecimal = (decimal[column] as Set<string>).has(mark) || (mark === "." && !(decimal[column] as Set<string>).has(","));
    if (!(decimal[column] as Set<string>).size) unclear.add(columns[column] as string);
    return { text: trimmed, value: (readings[asDecimal ? 0 : 1] as Reading).value };
  }));
  for (const name of unclear) notes.push(`Column «${name}»: a separator followed by three digits can be read two ways and no other cell settles it; a point was read as decimal mark, a comma as grouping.`);
  return { columns, rows, kind, notes, ...tree, ...(above ? { above } : {}) };
}

const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
/** The person's own declarations: which word means which column, and which values a reply about this data has to name. */
export function parseRules(input: unknown, table: Table): DataRules {
  if (!object(input) || Object.keys(input).some(key => key !== "terms" && key !== "watch" && key !== "measures" && key !== "totals" && key !== "matrix" && key !== "rates" && key !== "footer")) throw new Error("Rules must be an object with \"terms\", \"watch\", \"measures\", \"totals\", \"matrix\", \"rates\" and/or \"footer\".");
  const column = (value: unknown): string => {
    if (typeof value !== "string" || !table.columns.includes(value)) throw new Error(`Rules name a column the data does not have: ${typeof value === "string" ? value : "?"}`);
    return value;
  };
  const terms = input["terms"] === undefined ? {} : input["terms"];
  if (!object(terms) || Object.keys(terms).length > DATA_LIMITS.terms) throw new Error("\"terms\" must map up to 50 words to column names.");
  const watch = input["watch"] === undefined ? [] : input["watch"];
  if (!Array.isArray(watch) || watch.length > DATA_LIMITS.watch) throw new Error("\"watch\" must be a list of up to 20 {column, value} entries.");
  const measures = input["measures"] === undefined ? [] : input["measures"];
  if (!Array.isArray(measures) || measures.length > DATA_LIMITS.measures) throw new Error("\"measures\" must be a list of up to 20 {name, numerator, denominator} entries.");
  const numbers = (name: string) => table.rows.some(row => (row[table.columns.indexOf(name)] as Cell).value !== null);
  const totals = parseTotals(input["totals"]).map(rule => {
    const stated = (table.outside ?? []).find(entry => entry.path === rule.total);
    if (!stated) throw new Error(`Rules name a total the data does not hold as a number outside its list: ${rule.total}`);
    if (stated.value === null) throw new Error(`The total at ${rule.total} can be read as two different numbers.`);
    if (!numbers(column(rule.column))) throw new Error(`A total names a column without numbers: ${rule.column}`);
    if (rule.where) column(rule.where.column);
    return rule;
  });
  const matrix = parseMatrix(input["matrix"], table.columns, name => table.rows.map(row => (row[table.columns.indexOf(name)] as Cell).text), numbers);
  const rates = parseRates(input["rates"], table.columns, name => table.rows.map(row => (row[table.columns.indexOf(name)] as Cell).text), numbers);
  const footer = parseFooter(input["footer"], table.columns, table.rows);
  return {
    totals, matrix, rates, footer,
    measures: measures.map(entry => {
      if (!object(entry) || Object.keys(entry).some(key => key !== "name" && key !== "numerator" && key !== "denominator") || typeof entry["name"] !== "string" || entry["name"].trim().length < 3 || entry["name"].length > 80) throw new Error("A measure needs {name, numerator, denominator}; the name has 3 to 80 characters.");
      const pair = { name: entry["name"].trim(), numerator: column(entry["numerator"]), denominator: column(entry["denominator"]) };
      for (const name of [pair.numerator, pair.denominator]) if (!table.rows.some(row => (row[table.columns.indexOf(name)] as Cell).value !== null)) throw new Error(`A measure names a column without numbers: ${name}`);
      return pair;
    }),
    terms: Object.entries(terms).map(([term, value]) => {
      if (term.trim().length < 3 || term.length > 80) throw new Error("A term needs 3 to 80 characters.");
      return { term: term.trim(), column: column(value) };
    }),
    watch: watch.map(entry => {
      if (!object(entry) || Object.keys(entry).some(key => key !== "column" && key !== "value") || typeof entry["value"] !== "string" || !entry["value"].trim() || entry["value"].length > 80) throw new Error("A watch entry needs {column, value}.");
      return { column: column(entry["column"]), value: entry["value"].trim() };
    }),
  };
}

const MULTIPLIER: [RegExp, number][] = [
  [/^\s?(?:Mio\.?|Millionen|Million|millions?)(?![\p{L}\p{N}])/u, 1e6],
  [/^\s?(?:Mrd\.?|Milliarden|Milliarde|billions?)(?![\p{L}\p{N}])/u, 1e9],
  [/^\s?(?:Tsd\.?|Tausend|thousand)(?![\p{L}\p{N}])/u, 1e3],
  [/^[kK](?![\p{L}\p{N}])/u, 1e3],
];
/** A full stop after one of these does not end a sentence. */
const ABBREVIATION = /(?:^|[^\p{L}])(?:inkl|exkl|bzw|ca|nr|vgl|z\.\s?b|u\.\s?a|d\.\s?h|incl|excl|approx|e\.g|i\.e|vs|mio|mrd|tsd|fr|sfr|abs|art|ziff)\.$/iu;
/** «3. Quartal», «1. Juli»: an ordinal before a period word is part of a date, and its full stop ends no sentence. */
const ORDINAL = /(?<![\p{L}\p{N}.,'’])\d{1,2}\.(?=\s?(?:Quartal|Halbjahr|Semester|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)(?![\p{L}]))/u;
const ORDINALS = new RegExp(ORDINAL.source, "gu");
const NUMBER = /\d{1,3}(?:['’`\u00a0\u202f\u2009 ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)*/g;
const DIGITS = "\\d{1,3}(?:['’`\\u00a0\\u202f\\u2009]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?";
const FRACTION = new RegExp(`(?<![\\p{L}\\p{N}_/.,'’-])(?:(?:${DIGITS})\\s?/\\s?(?:${DIGITS})(?=\\s*=)()|\\((?:${DIGITS})\\s?/\\s?(?:${DIGITS})\\))`, "gu");
const blank = (text: string, pattern: RegExp, found: (token: string, index: number) => void) => text.replace(pattern, (token: string, ...rest: unknown[]) => {
  found(token, rest[rest.length - 2] as number);
  return " ".repeat(token.length);
});

/** Every digit string of the reply with its line, sentence scope and paragraph; dates, list numbers and parts of names are set aside and listed. */
export function extractFigures(reply: string): { figures: Figure[]; skipped: Skipped[]; scopes: string[]; sentences: string[]; contexts: string[]; scopeLines: number[]; paragraphs: number[]; complete: boolean } {
  const lines = reply.split(/\r?\n/);
  const figures: Figure[] = [];
  const skipped: Skipped[] = [];
  const scopes: string[] = [];
  const sentences: string[] = [];
  const contexts: string[] = [];
  const scopeLines: number[] = [];
  const paragraphs: number[] = [];
  let paragraph = 0;
  let tableHead = "";
  let complete = true;
  // A heading applies to the lines below it: a markdown heading until the next one, a plain first line within its block.
  let section = "";
  let title = "";
  let lead = "";
  let blockStart = true;
  lines.forEach((original, index) => {
    const line = index + 1;
    if (!original.trim()) { paragraph++; tableHead = ""; lead = ""; title = ""; blockStart = true; return; }
    const table = /^\s*\|/.test(original);
    const trimmed = original.trim();
    const item = /^(?:[-*•–]\s+|\d{1,3}[.)]\s)/.test(trimmed);
    const marked = /^#{1,6}\s/.test(trimmed) || /^\*\*[^*]+\*\*:?$/.test(trimmed);
    const plain = !marked && blockStart && !item && !table && trimmed.length <= 100 && !/[.!?,;]$/.test(trimmed) && !/[.!?]\s+\p{Lu}/u.test(trimmed);
    const context = marked ? "" : [section, plain ? "" : title, item ? lead : ""].filter(Boolean).join(" · ");
    if (marked) { section = trimmed; title = ""; lead = ""; } else if (plain) { title = trimmed; lead = ""; } else if (!item) lead = /:\s*$/.test(trimmed) ? trimmed : "";
    blockStart = false;
    if (table && !tableHead) tableHead = original;
    if (!table) tableHead = "";
    let text = blank(original, /\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?|\b\d{1,2}\.\s?\d{1,2}\.\s?(?:\d{4}|\d{2})\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g, token => skipped.push({ token, line, reason: "date" }));
    text = blank(text, /(?<=(?:^|[^\p{L}])(?:jahr(?:e|es)?|years?|fy|seit|since|anno|ende|anfang|mitte|q[1-4]|quartal|quarter|halbjahr|geschäftsjahr|kalenderjahr|januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december)\s)(?:19|20)\d{2}(?![\p{L}\p{N}'’.,]\d|[\p{L}_])/giu, token => skipped.push({ token, line, reason: "date" }));
    text = blank(text, ORDINALS, token => skipped.push({ token: token.trim(), line, reason: "date" }));
    text = blank(text, /^(\s*(?:#{1,6}\s*|[-*]\s+)?)\d{1,3}[.)](?=\s)/, token => skipped.push({ token: token.trim(), line, reason: "list" }));
    // Sentences of one line share nothing; a table row also sees its header line, where the column words stand.
    const starts = [0];
    for (const match of text.matchAll(/[.!?]\s+(?=[\p{Lu}«"„(])/gu)) if (!ABBREVIATION.test(text.slice(0, (match.index ?? 0) + 1)) && !ORDINAL.test(original.slice(Math.max(0, (match.index ?? 0) - 2), (match.index ?? 0) + match[0].length + 12))) starts.push((match.index ?? 0) + match[0].length);
    const scopeOf = starts.map((start, i) => {
      scopes.push(`${table && tableHead !== original ? `${tableHead} ` : ""}${original.slice(start, starts[i + 1] ?? original.length)}`);
      sentences.push(original.slice(start, starts[i + 1] ?? original.length));
      contexts.push(context);
      scopeLines.push(line);
      paragraphs.push(paragraph);
      return scopes.length - 1;
    });
    // A quotient the reply writes out («32/329 = 9.7 %», «9.7 % (32/329)») is two figures, not a name.
    const fractions: [number, number][] = [];
    for (const found of text.matchAll(FRACTION)) if (found[1] !== undefined || /%\s*$/.test(text.slice(0, found.index ?? 0))) fractions.push([found.index ?? 0, (found.index ?? 0) + found[0].length]);
    for (const match of text.matchAll(NUMBER)) {
      const at = match.index ?? 0;
      const quotient = fractions.some(([low, high]) => at >= low && at < high);
      let token = match[0];
      const before = text.slice(0, at);
      const after = text.slice(at + token.length);
      const previous = before.slice(-1);
      const minus = !quotient && /[-−]$/.test(before) && !/[\p{L}\p{N}_)][-−]$/u.test(before);
      const partOfName = quotient ? false : LETTER.test(previous) || /[\p{L}\p{N}_][-−/.]$/u.test(before) || previous === "#";
      const multiplier = MULTIPLIER.find(([pattern]) => pattern.test(after));
      const unit = multiplier ? (multiplier[0].exec(after) as RegExpExecArray)[0] : "";
      if (partOfName || (!multiplier && LETTER.test(after.slice(0, 1))) || (!quotient && /^[-−/]\d/.test(after))) { skipped.push({ token, line, reason: "name" }); continue; }
      const factor = multiplier ? multiplier[1] : 1;
      // Trailing zeros alone never declare a coarser precision. Only a local approximation word does.
      const approximate = /(?:^|[^\p{L}])(?:rund|etwa|ungefähr|ca\.?|circa|about|around|approximately|approx\.?)\s*(?:(?:CHF|EUR|USD|GBP|€|\$|£)\s*)?$/iu.test(before.slice(-60));
      const readings = numberReadings(`${minus ? "-" : ""}${token}`).map(reading => ({ value: reading.value * factor, unit: reading.unit * factor, zeros: factor === 1 && approximate ? reading.zeros : 0, digits: reading.digits }));
      if (!readings.length) { skipped.push({ token, line, reason: "unreadable" }); continue; }
      const percent = /^\s?(?:%|Prozent|percent)/.test(after.slice(unit.length));
      token = `${minus ? "-" : ""}${token}${unit}${percent ? " %" : ""}`;
      if (figures.length >= DATA_LIMITS.figures) { complete = false; continue; }
      let scope = scopeOf[0] as number;
      let begin = 0;
      starts.forEach((start, i) => { if (at >= start) { scope = scopeOf[i] as number; begin = start; } });
      // The unit word directly after the figure, or a currency sign before it.
      const word = percent ? "" : (/(CHF|EUR|USD|GBP|Fr\.|€|\$|£)\s?[-−]?$/.exec(before)?.[1] ?? /^\s?([\p{L}µμ€$£°]+(?:\/\p{L}+)?)/u.exec(after.slice(unit.length))?.[1] ?? "");
      figures.push({ token, line, readings, percent, scope, paragraph, unit: word, pos: at - begin, end: at - begin + match[0].length });
    }
  });
  return { figures, skipped, scopes, sentences, contexts, scopeLines, paragraphs, complete };
}

const EXCLUDE = /(?:^|[^\p{L}])(?:nicht|ohne|keine[nrms]?|kein|exkl\.?|exklusive|ausser|außer|abzüglich|ausgenommen|bereinigt um|not|without|excluding|excl\.?|except|non|no)[\s-]+(?:(?:die|der|den|dem|das|alle[nr]?|the|any|all)\s+)?$/u;
const INCLUDE = /(?:^|[^\p{L}])(?:inkl\.?|inklusive|einschliesslich|einschließlich|samt|incl\.?|including)\s+(?:(?:die|der|den|dem|das|alle[nr]?|the|any|all)\s+)?$/u;
const FILLED = /^[^\d;.!?]{0,40}?(?:beleg|bewertet|ausgefüllt|gefüllt|hinterlegt|mit\s+(?:\p{L}+[- ])?(?:\p{L}*wert|\p{L}*angabe|\p{L}*betrag)|filled|populated|non-empty|with a value)/iu;
const ALLWORD = /(?:^|[^\p{L}])(?:sämtliche[nr]?|alle[nr]?|insgesamt|gesamthaft|total|all|overall)[:\s]+(?:\p{L}+\s+)?$/iu;
const ROWWORD = /^\s?(?:\p{L}*(?:zeilen?|datensätzen?|datensatz|einträgen?)|eintrag|rows?|records?|entries|entry)(?!\p{L})/iu;
const VALUECOLUMN = /wert|betrag|value|amount/i;
const QUANTITY = /^\s?(?:\p{L}+\s){0,2}?(?:stück|stk\.?|einheiten|exemplare?n?|units?|pieces|pcs)(?!\p{L})/iu;
const SAMEWORD = /(?:^|[^\p{L}])(?:exakt|genau|entspr\p{L}*|gleich\p{L}*|identisch\p{L}*|übereinstimm\p{L}*|unverändert|deckungsgleich|voll\p{L}*|ungekürzt\p{L}*|equal\p{L}*|match\p{L}*|same|identical)(?!\p{L})/iu;
const DIFFERWORD = /(?:^|[^\p{L}])(?:abweich\p{L}*|reduziert\p{L}*|teilweise\p{L}*|weniger|mehr|höher\p{L}*|niedriger\p{L}*|tiefer\p{L}*|kleiner\p{L}*|grösser\p{L}*|größer\p{L}*|unterschritt\p{L}*|überschritt\p{L}*|übersteig\p{L}*|abzug|abzüge\p{L}*|kürz\p{L}*|gekürzt\p{L}*|deduct\p{L}*|differ\p{L}*|below|above|less|more|partial\p{L}*|lower|higher|exceed\p{L}*)(?!\p{L})/iu;
const BOTHWORD = /(?:^|[^\p{L}])(?:beide\p{L}*|sowohl|vollständig\p{L}*|komplett\p{L}*|both|complete\p{L}*)(?!\p{L})/iu;
const LACK = /(?:^|[^\p{L}])(?:fehl\p{L}*|kein\p{L}*|ohne|missing|without|no)(?!\p{L})/iu;
const MEANWORD = /(?:^|[^\p{L}])(?:ø|durchschnitt\p{L}*|mittel\p{L}*|average|mean|im schnitt)/iu;
const EXTREME = /(?:^|[^\p{L}])(?:höchst|grösst|größt|maxim|kleinst|tiefst|niedrigst|geringst|minim|spitze|rekord|largest|highest|biggest|greatest|smallest|lowest|least|top|peak|max|min)/u;
const ENDINGS = new Set(["e", "en", "er", "es", "em", "n", "s", "te", "ten", "ter", "tes", "tem", "ung", "ungen", "d", "ed", "ing", "ion", "ions", "ation", "ations"]);
const MONTH_NAMES = [["januar", "january"], ["februar", "february"], ["märz", "march"], ["april"], ["mai", "may"], ["juni", "june"], ["juli", "july"], ["august"], ["september"], ["oktober", "october"], ["november"], ["dezember", "december"]];
const MONTH = new RegExp(`(?<![\\p{L}\\p{N}])(${MONTH_NAMES.flat().join("|")})(?![\\p{L}])(?:\\s+((?:19|20)\\d{2})(?!\\d))?`, "gu");
const QUARTER = /(?<![\p{L}\p{N}])q([1-4])(?![\p{L}\p{N}])(?:\s+((?:19|20)\d{2})(?!\d))?|(?<![\d.])([1-4])\.\s?quartal(?![\p{L}])(?:\s+((?:19|20)\d{2})(?!\d))?/gu;
/** Year and month of a cell written as 2026-07-03 or 3.7.2026. */
function dateOf(text: string): { year: number; month: number; day: number } | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/.exec(text);
  const swiss = iso ? null : /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(text);
  const year = Number(iso ? iso[1] : swiss?.[3]);
  const month = Number(iso ? iso[2] : swiss?.[2]);
  const day = Number(iso ? iso[3] : swiss?.[1]);
  return (iso || swiss) && month >= 1 && month <= 12 ? { year, month, day } : null;
}
/** Words that end one part of a sentence: a figure is tied to the names of its own part first. */
const BOUNDARY = /[;():]|,\s|\s[–—/]\s|\s(?:und|sowie|bzw\.?|gegenüber|während|abzüglich|and|versus|vs\.?|while)\s/gu;
const MISSING = /(?:^|[^\p{L}])(?:ohne|kein\p{L}*|fehl\p{L}*|missing|without|no)\s+(?:(?:die|der|den|dem|das|ein\p{L}*|the|an?)\s+)?$/u;
const SUMS = /(?:^|[^\p{L}])(?:\p{L}*summe|sums?|total\p{L}*|gesamt\p{L}*|insgesamt|overall|altogether|zusammen)(?!\p{L})/u;
const umlaut = (text: string) => text.replace(/ae/g, "ä").replace(/oe/g, "ö").replace(/ue/g, "ü");
const digraph = (text: string) => text.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
const spellings = (word: string) => [...new Set([word, umlaut(word), digraph(word)])];
const fold = (text: string) => text.replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u");
interface Hit { unit: number; exact: boolean }
/** Does the stated figure equal this value, exactly or as its rounding? Rounding keeps at least two leading digits of the stated figure. */
function near(reading: Reading, value: number): Hit | null {
  const tolerance = 1e-9 * Math.max(1, Math.abs(value));
  if (Math.abs(value - reading.value) <= tolerance) return { unit: reading.unit, exact: true };
  const widest = reading.unit >= 1 ? Math.min(reading.zeros, Math.max(0, reading.digits - 2)) : 0;
  for (let step = 0; step <= widest; step++) {
    const unit = reading.unit * 10 ** step;
    // Half-way values round away from zero, not toward both neighbouring values.
    const scaled = Math.abs(value) / unit;
    const roundedValue = Math.sign(value) * Math.floor(scaled + 0.5 + Number.EPSILON * Math.max(1, scaled) * 4) * unit;
    if (Math.abs(roundedValue - reading.value) <= tolerance) return { unit, exact: false };
  }
  return null;
}
const normal = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
function names(scope: string, word: string): boolean {
  let from = 0;
  for (;;) {
    const at = scope.indexOf(word, from);
    if (at < 0) return false;
    if (!LETTER.test(scope[at - 1] ?? " ") && !LETTER.test(scope[at + word.length] ?? " ")) return true;
    from = at + 1;
  }
}

interface Candidate { value: number; where: string; scoped: boolean; cmp?: "same" | "differ" | "both"; nonZero?: true; distinct?: number; all?: true; mean?: true; sum?: true; incompleteSum?: number; pct?: true; extreme?: true; column?: number; whole?: true; count?: true; columns?: number[] }
interface CellRef extends Candidate { row: number; column: number }

/** The check itself. `dataBytes` and `rulesText` only feed the hashes of the report. */
export function checkFigures(table: Table, reply: string, rules: DataRules | null, lang: DataLang, hashes: { data: string; rules: string | null }): DataReport {
  if (!reply.trim()) throw new Error("Reply is empty.");
  if (reply.length > DATA_LIMITS.reply) throw new Error(`Reply exceeds ${DATA_LIMITS.reply} characters.`);
  const t = (en: string, de: string) => say(lang, en, de);
  // A declared summary line is not a data line: it is taken out before anything is counted or summed, and recomputed further down.
  const fullRows = table.rows;
  const footRule = rules?.footer && rules.footer !== "none" ? rules.footer : null;
  if (footRule) table = { ...table, rows: fullRows.slice(0, -1) };
  const { figures, skipped, scopes, sentences, contexts, scopeLines, paragraphs, complete: allFigures } = extractFigures(reply);
  const notes = [...table.notes];
  let complete = allFigures && !table.notes.some(note => note.startsWith("Only the first"));
  if (!allFigures) notes.push(`Only the first ${DATA_LIMITS.figures} figures of the reply were checked.`);
  const rowCount = table.rows.length;
  const numeric = table.columns.map((_, column) => table.rows.some(row => (row[column] as Cell).value !== null));
  const columnName = (column: number) => table.columns[column] as string;
  // A percentage is confirmed by a plain cell only in a column that holds percentages: by its name, or by a «%» in its cells.
  const percentColumn = table.columns.map((name, column) => /%|prozent|percent|pct|quote|anteil|rate|satz|share|ratio|marge|margin/i.test(name) || table.rows.some(row => (row[column] as Cell).text.includes("%")));
  const rowName = (row: number) => t(`data row ${row + 1}`, `Datenzeile ${row + 1}`);
  const cellWhere = (row: number, column: number) => `${rowName(row)}, ${t("column", "Spalte")} «${columnName(column)}»`;

  // Text values that can name a row, by column.
  const labels = new Map<string, { column: number; rows: number[]; text: string; set?: Set<number> }[]>();
  let labelCount = 0;
  table.rows.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.value !== null) return;
    // A value of one or two characters names a row only directly after its column name («Probe A»).
    const plain = normal(cell.text);
    const head = normal(columnName(c)).replace(/[_-]+/g, " ");
    const key = plain.length >= 3 ? plain : plain && head.length >= 3 ? `${head} ${plain}` : "";
    if (!key || key.length > 80) return;
    let entries = labels.get(key);
    if (!entries) { if (labelCount >= DATA_LIMITS.labels) { complete = false; return; } entries = []; labels.set(key, entries); labelCount++; }
    let entry = entries.find(e => e.column === c);
    if (!entry) { entry = { column: c, rows: [], text: plain.length >= 3 ? cell.text : `${columnName(c)} ${cell.text}` }; entries.push(entry); }
    entry.rows.push(r);
  }));
  if (labelCount >= DATA_LIMITS.labels) notes.push(`More than ${DATA_LIMITS.labels} different text values: later ones were not used to tell rows apart.`);
  const columnWords: { word: string; column: number }[] = [];
  table.columns.forEach((name, column) => {
    for (const word of new Set([normal(name), normal(name.replace(/[_-]+/g, " "))].flatMap(spellings))) if (word.length >= 3) columnWords.push({ word, column });
  });
  for (const { term, column } of rules?.terms ?? []) columnWords.push({ word: normal(term), column: table.columns.indexOf(column) });
  // A part of a column name that no other column carries («netto» in «Netto_CHF») names that column too, also at the start of a compound.
  const partsOf = (name: string) => [...new Set(normal(name).split(/[^\p{L}\p{N}]+/u).filter(part => part.length >= 4 && !/^\d+$/.test(part)))];
  const partCount = new Map<string, number>();
  for (const name of table.columns) for (const part of partsOf(name)) partCount.set(part, (partCount.get(part) ?? 0) + 1);
  const columnParts: { part: string; column: number }[] = [];
  table.columns.forEach((name, column) => { for (const part of partsOf(name)) if (partCount.get(part) === 1) for (const form of spellings(part)) columnParts.push({ part: form, column }); });
  const startsWord = (text: string, part: string): boolean => {
    for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
      if (!LETTER.test(text[at - 1] ?? " ") && (part.length >= 5 || !LETTER.test(text[at + part.length] ?? " "))) return true;
    }
    return false;
  };
  // Inflected forms of a one-word value («stornierte», «Stornierungen» for «Storniert»).
  const stems = new Map<string, string[]>();
  for (const key of labels.keys()) {
    if (key.length < 5 || !/^\p{L}+$/u.test(key)) continue;
    const stem = fold(key).slice(0, Math.max(5, key.length - 2));
    const list = stems.get(stem);
    if (list) list.push(key); else stems.set(stem, [key]);
  }
  // A value of several words whose first word ends in «e» is also read with an adjective ending («Inneren Medizin» for «Innere Medizin»).
  const inflected = new Map<string, string>();
  for (const key of labels.keys()) {
    const cut = key.indexOf(" ");
    if (cut >= 4 && key[cut - 1] === "e" && inflected.size < 4000) for (const ending of ["n", "r", "s", "m"]) { const form = `${key.slice(0, cut)}${ending}${key.slice(cut)}`; if (!labels.has(form)) inflected.set(form, key); }
  }
  // «Süd» in the reply names «Sued» in the data, and the other way round.
  for (const key of labels.keys()) for (const form of spellings(key)) if (form !== key && !labels.has(form) && inflected.size < 8000) inflected.set(form, key);
  const variantsOf = (word: string): string[] => {
    const out = new Set<string>();
    const token = fold(word);
    for (let length = 5; length <= token.length; length++) for (const key of stems.get(token.slice(0, length)) ?? []) {
      const folded = fold(key);
      let shared = 0;
      while (shared < key.length && folded[shared] === token[shared]) shared++;
      if (shared >= Math.max(5, key.length - 2) && ENDINGS.has(token.slice(shared))) out.add(key);
    }
    return [...out];
  };
  // One date column lets a month or quarter named in the reply select rows.
  const dated = table.columns.map((_, column) => {
    let filled = 0;
    let dates = 0;
    for (const row of table.rows) { const text = (row[column] as Cell).text; if (!text) continue; filled++; if (dateOf(text)) dates++; }
    return filled > 0 && dates / filled >= 0.8;
  });
  const dateColumn = dated.filter(Boolean).length === 1 ? dated.indexOf(true) : -1;
  if (dated.filter(Boolean).length > 1) notes.push("Several date columns: a month or quarter named in the reply was not used to select rows.");
  const rowDates = dateColumn < 0 ? [] : table.rows.map(row => dateOf((row[dateColumn] as Cell).text));

  // A row is named by its key when one text column holds a different value in every row.
  const keyColumn = table.columns.map((_, column) => !numeric[column] && !dated[column] && rowCount >= 2 && table.rows.every(row => (row[column] as Cell).text) && new Set(table.rows.map(row => normal((row[column] as Cell).text))).size === rowCount);
  const emptyRows = table.columns.map((_, column) => { const rows = new Set<number>(); table.rows.forEach((row, r) => { if (!(row[column] as Cell).text) rows.add(r); }); return rows; });
  /** The unit a column name ends with («Wert_mg_L» ends with mg/L); a figure written with that unit belongs to those columns. */
  const unitName = (text: string) => normal(text).replace(/[µμ]/g, "u").replace(/\.$/, "").replace(/[^\p{L}\p{N}€$£°]+/gu, "_");
  const columnUnits = table.columns.map(name => unitName(name));
  const unitCache = new Map<string, Set<number> | null>();
  const unitColumns = (word: string): Set<number> | null => {
    if (!word) return null;
    const unit = unitName(word);
    let known = unitCache.get(unit);
    if (known === undefined) {
      const found = new Set<number>();
      if (unit.length <= 5) columnUnits.forEach((name, column) => { if (numeric[column] && name.endsWith(`_${unit}`)) found.add(column); });
      // A unit written out («Minuten») names the column that carries its short form of three letters or more («Dauer_min»).
      else columnUnits.forEach((name, column) => { const short = unitOf(column); if (numeric[column] && short.length >= 3 && short.length <= 5 && unit.startsWith(short)) found.add(column); });
      known = found.size ? found : null;
      unitCache.set(unit, known);
    }
    return known;
  };
  const unitOf = (column: number) => { const name = columnUnits[column] as string; const at = name.indexOf("_"); return at < 0 ? "" : name.slice(at + 1); };

  interface ColumnFilter { labels: Map<string, Set<number>>; neg: Set<number>; negWords: string[] }
  interface Filters { by: Map<number, ColumnFilter>; columns: Set<number>; sums: boolean; extremes: boolean; excludes: boolean; rowWords: string[] }
  interface Scan { text: string; marks: { key: string; at: number; neg: boolean; incl: boolean }[]; periods: { word: string; rows: Set<number>; at: number }[]; empties: { column: number; at: number }[]; hits: { column: number; at: number }[]; cache: Map<string, Filters> }
  const scanCache = new Map<string, Scan>();
  const occurrences = (text: string, word: string, prefix: boolean): number[] => {
    const out: number[] = [];
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
      if (!LETTER.test(text[at - 1] ?? " ") && (prefix || !LETTER.test(text[at + word.length] ?? " "))) out.push(at);
    }
    return out;
  };
  /** Every name of the data a piece of text carries, with its place: values, a month or day, column words, «without <column>». */
  const scan = (raw: string): Scan => {
    const text = normal(raw);
    const known = scanCache.get(text);
    if (known) return known;
    const marks: Scan["marks"] = [];
    const mark = (key: string, at: number) => {
      const before = text.slice(Math.max(0, at - 48), at);
      marks.push({ key, at, neg: EXCLUDE.test(before), incl: INCLUDE.test(before) });
    };
    for (const word of labels.keys()) for (const at of occurrences(text, word, false)) mark(word, at);
    for (const [form, word] of inflected) for (const at of occurrences(text, form, false)) mark(word, at);
    if (stems.size) for (const found of text.matchAll(/\p{L}{5,}/gu)) {
      if (!labels.has(found[0])) for (const key of variantsOf(found[0])) mark(key, found.index ?? 0);
    }
    const periods: Scan["periods"] = [];
    if (dateColumn >= 0) {
      const within = (low: number, high: number, year: number | null) => {
        const rows = new Set<number>();
        rowDates.forEach((date, row) => {
          if (!date || (year !== null && date.year !== year)) return;
          const key = date.month * 100 + date.day;
          if (low <= high ? key >= low && key <= high : key >= low || key <= high) rows.add(row);
        });
        return rows;
      };
      const months = [...text.matchAll(MONTH)].map(found => {
        const start = found.index ?? 0;
        const day = /(?<![\d.,'’])(\d{1,2})\.\s?$/.exec(text.slice(Math.max(0, start - 5), start));
        return { month: MONTH_NAMES.findIndex(names => names.includes(found[1] as string)) + 1, year: found[2] ? Number(found[2]) : null, day: day ? Number(day[1]) : null, start: start - (day ? day[0].length : 0), end: start + found[0].length, word: `${day ? day[0] : ""}${found[0]}`, name: found[1] as string };
      }).filter(m => m.month > 0 && (m.name === "may" ? m.year !== null : true));
      for (let i = 0; i < months.length; i++) {
        const first = months[i] as (typeof months)[number];
        const next = months[i + 1];
        let high = first.month * 100 + (first.day ?? 31);
        let year = first.year;
        let word = first.word;
        if (next && /^\s*(?:bis|to|through|until|[-–—])\s*$/.test(text.slice(first.end, next.start))) { high = next.month * 100 + (next.day ?? 31); year = year ?? next.year; word = `${first.word} – ${next.word}`; i++; }
        const rows = within(first.month * 100 + (first.day ?? 1), high, year);
        if (rows.size) periods.push({ word, rows, at: first.start });
      }
      for (const found of text.matchAll(QUARTER)) {
        const quarter = Number(found[1] ?? found[3]);
        const year = found[2] ?? found[4];
        const rows = within((quarter * 3 - 2) * 100 + 1, quarter * 300 + 31, year ? Number(year) : null);
        if (rows.size) periods.push({ word: found[0], rows, at: found.index ?? 0 });
      }
    }
    const hits: Scan["hits"] = [];
    for (const { word, column } of columnWords) if (numeric[column]) for (const at of occurrences(text, word, false)) hits.push({ column, at });
    for (const { part, column } of columnParts) if (numeric[column]) for (const at of occurrences(text, part, part.length >= 5)) hits.push({ column, at });
    // A word that carries the stem of a column part («Erstattung», «Einzelerstattung» for «Erstattet_CHF») names that column too.
    const long = columnParts.filter(({ part, column }) => numeric[column] && part.length >= 7);
    if (long.length) for (const found of text.matchAll(/\p{L}{6,}/gu)) for (const { part, column } of long) {
      if (found[0].includes(part.slice(0, Math.max(6, part.length - 2))) && !found[0].startsWith(part)) hits.push({ column, at: found.index ?? 0 });
    }
    const empties: Scan["empties"] = [];
    table.columns.forEach((name, column) => {
      if (!(emptyRows[column] as Set<number>).size) return;
      for (const word of new Set([normal(name).replace(/[_-]+/g, " "), ...partsOf(name)])) for (const at of occurrences(text, word, word.length >= 5)) {
        if (MISSING.test(text.slice(Math.max(0, at - 40), at))) empties.push({ column, at });
      }
    });
    const result = { text, marks, periods, empties, hits, cache: new Map<string, Filters>() };
    scanCache.set(text, result);
    return result;
  };
  /** Which rows and columns the stretch [low, high) of a scanned text names. `empty` adds «without <column>» as the rows where that column is empty. */
  const filtersFrom = (found: Scan, low: number, high: number, empty = false): Filters => {
    const id = `${low}:${high}:${empty}`;
    const known = found.cache.get(id);
    if (known) return known;
    const by = new Map<number, ColumnFilter>();
    const slot = (column: number) => { let filter = by.get(column); if (!filter) { filter = { labels: new Map(), neg: new Set(), negWords: [] }; by.set(column, filter); } return filter; };
    const seen = new Map<string, { plain: boolean; neg: boolean }>();
    for (const entry of found.marks) {
      if (entry.at < low || entry.at >= high) continue;
      const state = seen.get(entry.key) ?? { plain: false, neg: false };
      if (entry.neg) state.neg = true; else if (!entry.incl) state.plain = true;
      seen.set(entry.key, state);
    }
    const rowWords: string[] = [];
    for (const [key, state] of seen) {
      const entries = labels.get(key) as { column: number; rows: number[]; text: string; set?: Set<number> }[];
      for (const entry of entries) {
        const filter = slot(entry.column);
        if (state.plain) filter.labels.set(entry.text, (entry.set ??= new Set(entry.rows)));
        else if (state.neg) { for (const row of entry.rows) filter.neg.add(row); filter.negWords.push(entry.text); }
      }
      if (state.plain) rowWords.push((entries[0] as { text: string }).text);
    }
    for (const period of found.periods) if (period.at >= low && period.at < high) slot(dateColumn).labels.set(period.word, period.rows);
    if (empty) for (const entry of found.empties) if (entry.at >= low && entry.at < high) by.set(entry.column, { labels: new Map([[t(`${columnName(entry.column)} empty`, `${columnName(entry.column)} leer`), emptyRows[entry.column] as Set<number>]]), neg: new Set(), negWords: [] });
    const columns = new Set<number>();
    for (const hit of found.hits) if (hit.at >= low && hit.at < high) columns.add(hit.column);
    const part = found.text.slice(low, high);
    const filters = { by, columns, rowWords, extremes: EXTREME.test(part), excludes: [...by.values()].some(filter => !filter.labels.size && filter.neg.size > 0), sums: SUMS.test(part) };
    found.cache.set(id, filters);
    return filters;
  };
  const readFilters = (raw: string): Filters => { const found = scan(raw); return filtersFrom(found, 0, found.text.length + 1); };

  interface Base { rows: Set<number> | null; desc: string }
  interface Group { rows: Set<number>; desc: string; bases: Base[] }
  interface Selection { rows: Set<number> | null; groups: Group[]; columns: Set<number>; carried: string; values?: Candidate[] }
  const resolved = new Map<ColumnFilter, Set<number> | null>();
  const rowsOf = (filter: ColumnFilter): Set<number> | null => {
    let rows = resolved.get(filter);
    if (rows === undefined) { rows = resolve(filter); resolved.set(filter, rows); }
    return rows;
  };
  const resolve = (filter: ColumnFilter): Set<number> | null => {
    if (filter.labels.size) {
      if (filter.labels.size === 1 && !filter.neg.size) return [...filter.labels.values()][0] as Set<number>;
      const named = new Set([...filter.labels.values()].flatMap(set => [...set]));
      const kept = [...named].filter(row => !filter.neg.has(row));
      return kept.length ? new Set(kept) : named;
    }
    if (!filter.neg.size) return null;
    const rest = new Set<number>();
    for (let row = 0; row < rowCount; row++) if (!filter.neg.has(row)) rest.add(row);
    return rest;
  };
  const describe = (filter: ColumnFilter) => (filter.labels.size ? [...filter.labels.keys()].map(label => `«${label}»`).join(" + ") : `${t("without", "ohne")} ${filter.negWords.map(word => `«${word}»`).join(", ")}`);
  const meet = (sets: Set<number>[]): Set<number> => new Set([...(sets[0] as Set<number>)].filter(row => sets.every(set => set.has(row))));
  const everyRow: Base = { rows: null, desc: t(`all ${rowCount} rows`, `alle ${rowCount} Zeilen`) };
  /** Rows a set of column filters selects, plus one group per value where a column names several. `legacy` keeps the union when filters share no row. */
  // The same names select the same rows wherever they stand in the reply; the work is done once.
  const selected = new Map<string, { rows: Set<number> | null; groups: Group[] }>();
  const select = (by: Map<number, ColumnFilter>, columns: Set<number>, legacy: boolean, carried = ""): Selection => {
    const id = `${legacy ? 1 : 0}${[...by].map(([column, filter]) => `\u0002${column}|${[...filter.labels.keys()].join("\u0001")}|${filter.negWords.join("\u0001")}`).join("")}`;
    let core = selected.get(id);
    if (!core) { core = rowsFor(by, legacy); selected.set(id, core); }
    return { rows: core.rows, groups: core.groups, columns, carried };
  };
  const rowsFor = (by: Map<number, ColumnFilter>, legacy: boolean): { rows: Set<number> | null; groups: Group[] } => {
    const parts = [...by.values()].flatMap(filter => { const rows = rowsOf(filter); return rows ? [{ filter, rows, desc: describe(filter) }] : []; });
    if (!parts.length) return { rows: null, groups: [] };
    const base = (list: typeof parts): Base => { const rows = meet(list.map(part => part.rows)); return { rows, desc: t(`${rows.size} row(s): ${list.map(part => part.desc).join(", ")}`, `${rows.size} Zeile(n): ${list.map(part => part.desc).join(", ")}`) }; };
    let rows = meet(parts.map(part => part.rows));
    let desc = parts.map(part => part.desc).join(", ");
    const groups: Group[] = [];
    if (!rows.size && legacy && parts.length > 1) { rows = new Set(parts.flatMap(part => [...part.rows])); desc = ""; groups.push({ rows, desc, bases: [everyRow] }); }
    else groups.push({ rows, desc, bases: [everyRow, ...(parts.length > 1 ? parts.map((_, i) => base(parts.filter((_, j) => j !== i))) : [])] });
    parts.forEach((part, i) => {
      if (part.filter.labels.size < 2) return;
      const rest = parts.filter((_, j) => j !== i);
      for (const [label, own] of part.filter.labels) {
        if (groups.length >= 25) return;
        const kept = new Set([...own].filter(row => !part.filter.neg.has(row)));
        groups.push({ rows: meet([kept, ...rest.map(other => other.rows)]), desc: [`«${label}»`, ...rest.map(other => other.desc)].join(", "), bases: [everyRow, ...(rest.length ? [base(rest)] : []), base(parts)] });
      }
    });
    return { rows, groups };
  };

  const numericCount = numeric.filter(Boolean).length;
  const sumCache = new Map<Set<number> | null, Map<number, number>>();
  const columnSum = (rows: Set<number> | null, column: number): number => {
    let known = sumCache.get(rows);
    if (!known) { known = new Map(); sumCache.set(rows, known); }
    let sum = known.get(column);
    if (sum === undefined) {
      sum = 0;
      if (rows) for (const row of rows) sum += ((table.rows[row] as Cell[])[column] as Cell).value ?? 0;
      else for (const row of table.rows) sum += (row[column] as Cell).value ?? 0;
      known.set(column, sum);
    }
    return sum;
  };
  const different: (number | undefined)[] = [];
  const overall = new Map<number, Candidate[]>();
  const pairs: [number, number][] = [];
  if (numericCount >= 2 && numericCount <= 6) table.columns.forEach((_, a) => table.columns.forEach((__, b) => { if (a < b && numeric[a] && numeric[b]) pairs.push([a, b]); }));
  const computed = new Map<Set<number>, Map<string, Candidate[]>>();
  const aggregates = (rows: Set<number> | null, columns: Set<number>, desc = ""): Candidate[] => {
    if (!rows) return compute(rows, columns, desc);
    let known = computed.get(rows);
    if (!known) { known = new Map(); computed.set(rows, known); }
    const id = `${[...columns].sort((a, b) => a - b).join(",")}#${desc}`;
    let list = known.get(id);
    if (!list) { list = compute(rows, columns, desc); known.set(id, list); }
    return list;
  };
  const compute = (rows: Set<number> | null, columns: Set<number>, desc: string): Candidate[] => {
    const out: Candidate[] = [];
    const scoped = rows !== null;
    const within = scoped ? `${t(` over the ${rows.size} named row(s)`, ` über die ${rows.size} genannte(n) Zeile(n)`)}${desc ? ` (${desc})` : ""}` : t(` over all ${rowCount} rows`, ` über alle ${rowCount} Zeilen`);
    const size = scoped ? rows.size : rowCount;
    out.push({ value: size, where: scoped ? `${t("number of data rows with the named value", "Anzahl Datenzeilen mit dem genannten Wert")}${desc ? ` (${desc})` : ""}` : t("number of data rows", "Anzahl Datenzeilen"), scoped, count: true, ...(scoped ? {} : { all: true as const }) });
    const order = scoped ? rows : null;
    const emptyIn = (column: number) => { const empty = emptyRows[column] as Set<number>; if (!order) return empty.size; let count = 0; for (const row of order) if (empty.has(row)) count++; return count; };
    table.columns.forEach((name, column) => {
      const of = `«${name}»${within}`;
      if (!numeric[column]) {
        if (!scoped) out.push({ value: (different[column] ??= new Set(table.rows.map(row => normal((row[column] as Cell).text)).filter(Boolean)).size), where: t(`number of different values in column «${name}»`, `Anzahl verschiedener Werte in Spalte «${name}»`), scoped, count: true, distinct: column });
        const empty = emptyIn(column);
        if (empty) out.push({ value: empty, where: t(`number of empty cells in column ${of}`, `Anzahl leerer Zellen in Spalte ${of}`), scoped, count: true });
        return;
      }
      if (columns.size && !columns.has(column)) return;
      const ready = scoped ? undefined : overall.get(column);
      if (ready) { out.push(...ready); return; }
      const start = out.length;
      const empty = emptyIn(column);
      if (empty) out.push({ value: empty, where: t(`number of empty cells in column ${of}`, `Anzahl leerer Zellen in Spalte ${of}`), scoped, count: true, column });
      const values: number[] = [];
      if (order) for (const r of order) { const value = ((table.rows[r] as Cell[])[column] as Cell).value; if (value !== null) values.push(value); }
      else for (const row of table.rows) { const value = (row[column] as Cell).value; if (value !== null) values.push(value); }
      if (values.length !== size || scoped) out.push({ value: values.length, where: t(`number of numeric cells in column ${of}`, `Anzahl Zahlenzellen in Spalte ${of}`), scoped, count: true, column });
      const nonZero = values.filter(value => value !== 0).length;
      if (nonZero && nonZero !== values.length) out.push({ value: nonZero, where: t(`number of rows with a value other than 0 in column ${of}`, `Anzahl Zeilen mit einem Wert ungleich 0 in Spalte ${of}`), scoped, count: true, column, nonZero: true });
      if (!values.length || (scoped && values.length < 2)) { if (!scoped) overall.set(column, out.slice(start)); return; }
      const sum = values.reduce((a, b) => a + b, 0);
      let low = values[0] as number;
      let high = low;
      for (const value of values) { if (value < low) low = value; if (value > high) high = value; }
      const filled = values.length === size ? "" : t(` · ${values.length} filled cell(s), empty ones left out`, ` · ${values.length} belegte Zelle(n), leere nicht mitgezählt`);
      out.push({ value: sum, where: t(`sum of column ${of}`, `Summe der Spalte ${of}`), scoped, sum: true, column, whole: true, ...(values.length < size ? { incompleteSum: size - values.length } : {}) });
      out.push({ value: sum / values.length, where: `${t(`mean of column ${of}`, `Mittelwert der Spalte ${of}`)}${filled}`, scoped, whole: true, column, mean: true });
      out.push({ value: low, where: t(`smallest value of column ${of}`, `kleinster Wert der Spalte ${of}`), scoped, column, extreme: true, whole: true });
      out.push({ value: high, where: t(`largest value of column ${of}`, `grösster Wert der Spalte ${of}`), scoped, column, extreme: true, whole: true });
      if (!scoped) overall.set(column, out.slice(start));
    });
    // Two number columns of the same unit side by side: in how many rows they agree, and their sums against each other.
    for (const [a, b] of pairs) {
      if ((columns.size && !columns.has(a) && !columns.has(b)) || unitOf(a) !== unitOf(b)) continue;
      let both = 0, same = 0, more = 0, less = 0;
      const look = (row: Cell[]) => {
        const x = (row[a] as Cell).value;
        const y = (row[b] as Cell).value;
        if (x === null || y === null) return;
        both++;
        if (Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x))) same++; else if (x > y) more++; else less++;
      };
      if (order) for (const r of order) look(table.rows[r] as Cell[]); else for (const row of table.rows) look(row);
      if (!both) continue;
      const A = `«${columnName(a)}»`;
      const B = `«${columnName(b)}»`;
      if (both !== size) out.push({ value: both, where: t(`number of rows that hold both ${A} and ${B}${within}`, `Anzahl Zeilen mit ${A} und ${B}${within}`), scoped, count: true, columns: [a, b], cmp: "both" });
      const kinds: [number, string, string][] = [[same, `${A} = ${B}`, `${A} = ${B}`], [more, `${A} above ${B}`, `${A} über ${B}`], [less, `${A} below ${B}`, `${A} unter ${B}`]];
      for (const [count, en, de] of kinds) {
        if (!count) continue;
        out.push({ value: count, where: t(`number of rows with ${en}${within}`, `Anzahl Zeilen mit ${de}${within}`), scoped, count: true, columns: [a, b], cmp: en.includes(" = ") ? "same" : "differ" });
        if (count !== both) out.push({ value: (count / both) * 100, where: t(`${count} row(s) with ${en} as a share of ${both} rows that hold both${within}`, `${count} Zeile(n) mit ${de} als Anteil an ${both} Zeilen mit beiden Werten${within}`), scoped, pct: true, columns: [a, b] });
      }
      const x = columnSum(rows, a);
      const y = columnSum(rows, b);
      out.push({ value: x + y, where: t(`sum of columns ${A} and ${B}${within}`, `Summe der Spalten ${A} und ${B}${within}`), scoped, sum: true, whole: true, columns: [a, b] });
      if (Math.abs(x - y) > 1e-9) out.push({ value: Math.abs(x - y), where: t(`difference between the sums of ${A} and ${B}${within}`, `Differenz der Summen von ${A} und ${B}${within}`), scoped, whole: true, columns: [a, b] });
      for (const [top, base, topName, baseName] of [[x, y, A, B], [y, x, B, A]] as [number, number, string, string][]) {
        if (!base) continue;
        out.push({ value: (top / base) * 100, where: t(`sum of ${topName} as a share of the sum of ${baseName}${within}`, `Summe von ${topName} als Anteil an der Summe von ${baseName}${within}`), scoped, pct: true, columns: [a, b] });
        if (Math.abs(x - y) > 1e-9) out.push({ value: (Math.abs(x - y) / Math.abs(base)) * 100, where: t(`difference between the sums of ${A} and ${B} as a share of the sum of ${baseName}${within}`, `Differenz der Summen von ${A} und ${B} als Anteil an der Summe von ${baseName}${within}`), scoped, pct: true, columns: [a, b] });
      }
    }
    return out;
  };
  /** What one row gives by itself: the difference of two of its numbers and one as a share of the other. */
  const rowValues = (row: number): Candidate[] => {
    const out: Candidate[] = [];
    const own = table.columns.flatMap((_, column) => { const value = ((table.rows[row] as Cell[])[column] as Cell).value; return value === null ? [] : [{ column, value }]; });
    if (own.length > 8) return out;
    for (const x of own) for (const y of own) {
      if (x.column === y.column) continue;
      const X = `«${columnName(x.column)}»`;
      const Y = `«${columnName(y.column)}»`;
      const gap = Math.abs(x.value - y.value);
      if (x.column < y.column && gap > 1e-9) out.push({ value: gap, where: t(`${rowName(row)}: difference between ${X} and ${Y}`, `${rowName(row)}: Differenz zwischen ${X} und ${Y}`), scoped: true, columns: [x.column, y.column] });
      if (!y.value) continue;
      out.push({ value: (x.value / y.value) * 100, where: t(`${rowName(row)}: ${X} as a share of ${Y}`, `${rowName(row)}: ${X} als Anteil an ${Y}`), scoped: true, pct: true, columns: [x.column, y.column] });
      if (gap > 1e-9) out.push({ value: (gap / Math.abs(y.value)) * 100, where: t(`${rowName(row)}: difference between ${X} and ${Y} as a share of ${Y}`, `${rowName(row)}: Differenz zwischen ${X} und ${Y} als Anteil an ${Y}`), scoped: true, pct: true, columns: [x.column, y.column] });
    }
    return out;
  };
  /** A group as a share of the rows around it, by row count and by column sum. Compared with percent figures only. */
  const shares = (group: Group, columns: Set<number>): Candidate[] => {
    const out: Candidate[] = [];
    const named = group.desc || t("named rows", "genannte Zeilen");
    for (const base of group.bases) {
      const size = base.rows ? base.rows.size : rowCount;
      if (!size || size === group.rows.size) continue;
      out.push({ value: (group.rows.size / size) * 100, where: t(`${group.rows.size} row(s) (${named}) as a share of ${base.desc}`, `${group.rows.size} Zeile(n) (${named}) als Anteil an: ${base.desc}`), scoped: true, pct: true });
      if (!columns.size && numericCount > 12) continue;
      table.columns.forEach((name, column) => {
        if (!numeric[column] || (columns.size && !columns.has(column))) return;
        const whole = columnSum(base.rows, column);
        if (whole) out.push({ value: (columnSum(group.rows, column) / whole) * 100, where: t(`sum of column «${name}» (${named}) as a share of the same sum over ${base.desc}`, `Summe der Spalte «${name}» (${named}) als Anteil an derselben Summe über: ${base.desc}`), scoped: true, pct: true, column });
      });
    }
    return out;
  };
  const valuesOf = (selection: Selection): Candidate[] => (selection.values ??= selection.groups.flatMap(group => [...aggregates(group.rows, selection.columns, group.desc), ...shares(group, selection.columns)]));
  const globalAggregates = aggregates(null, new Set());

  // «Without …» stated anywhere in the reply; tried last for sentences that name no value of that column.
  const excluded = new Map<number, { filter: ColumnFilter; line: number }>();
  scopes.forEach((scope, index) => {
    for (const [column, filter] of readFilters(scope).by) if (!filter.labels.size && filter.neg.size && !excluded.has(column)) excluded.set(column, { filter, line: scopeLines[index] as number });
  });
  interface ScopeInfo { rows: Set<number> | null; rowWords: string[]; columns: Set<number>; sums: boolean; extremes: boolean; excludes: boolean; own: Selection; attempts: Selection[]; named: Map<string, Candidate[]> }
  const scopeCache = new Map<number, ScopeInfo>();
  const scopeInfo = (index: number): ScopeInfo => {
    let info = scopeCache.get(index);
    if (info) return info;
    const sentence = readFilters(scopes[index] ?? "");
    const around = contexts[index] ? readFilters(contexts[index] as string) : null;
    const merged = new Map(sentence.by);
    let wider = false;
    if (around) for (const [column, filter] of around.by) if (!merged.has(column)) { merged.set(column, filter); wider = true; }
    const columns = sentence.columns.size || !around ? sentence.columns : around.columns;
    const own = select(sentence.by, sentence.columns, true);
    const attempts: Selection[] = [];
    if (wider || columns !== sentence.columns) attempts.push(select(merged, columns, false));
    attempts.push(own);
    const carriedBy = new Map(merged);
    const from: string[] = [];
    for (const [column, { filter, line }] of excluded) if (!carriedBy.has(column)) { carriedBy.set(column, filter); from.push(`${describe(filter)} (${t("reply line", "Antwortzeile")} ${line})`); }
    if (from.length) attempts.push(select(carriedBy, columns, false, from.join("; ")));
    info = { rows: own.rows, rowWords: sentence.rowWords, columns: sentence.columns, sums: sentence.sums, extremes: sentence.extremes, excludes: sentence.excludes, own, attempts, named: new Map() };
    scopeCache.set(index, info);
    return info;
  };
  // Computed values per sentence scope are built once, however many figures the sentence carries.
  const scopedValues = (scope: number, kind: "named" | "named-columns" | "named-rows") => {
    const info = scopeInfo(scope);
    let list = info.named.get(kind);
    if (!list) {
      list = kind === "named" ? valuesOf(info.own) : kind === "named-columns" ? (info.columns.size ? aggregates(null, info.columns) : globalAggregates) : info.rows ? aggregates(info.rows, new Set()) : [];
      info.named.set(kind, list);
    }
    return list;
  };
  const rounded = (hit: Hit) => (hit.exact ? "" : t(` (rounded to ${formatNumber(hit.unit)})`, ` (gerundet auf ${formatNumber(hit.unit)})`));
  const match = (figure: Figure, candidates: Candidate[]): { candidate: Candidate; hit: Hit } | null => {
    let best: { candidate: Candidate; hit: Hit } | null = null;
    for (const reading of figure.readings) for (const candidate of candidates) {
      const plain = !figure.percent || (candidate.column !== undefined && !candidate.count && percentColumn[candidate.column]);
      const hit = candidate.pct ? (figure.percent ? near(reading, candidate.value) : null) : (plain ? near(reading, candidate.value) : null) ?? (figure.percent && !candidate.count ? near(reading, candidate.value * 100) : null);
      if (hit && (!candidate.count || hit.exact) && (!best || (hit.exact && !best.hit.exact) || (hit.exact === best.hit.exact && hit.unit < best.hit.unit))) best = { candidate, hit };
    }
    return best;
  };

  // Numeric cells sorted by value, so that each figure looks only at the cells near it.
  const cells: CellRef[] = [];
  table.rows.forEach((row, r) => row.forEach((cell, c) => { if (cell.value !== null) cells.push({ value: cell.value, where: "", scoped: false, row: r, column: c }); }));
  cells.sort((x, y) => x.value - y.value);
  const from = (value: number) => { let low = 0; let high = cells.length; while (low < high) { const mid = (low + high) >> 1; if ((cells[mid] as CellRef).value < value) low = mid + 1; else high = mid; } return low; };
  const cellHits = (figure: Figure) => {
    const found = new Map<CellRef, Hit>();
    for (const reading of figure.readings) for (const scale of figure.percent ? [1, 0.01] : [1]) {
      const centre = reading.value * scale;
      const reach = (reading.unit * 10 ** reading.zeros * scale) / 2 + 1e-6 * Math.max(1, Math.abs(centre));
      for (let i = from(centre - reach); i < cells.length && (cells[i] as CellRef).value <= centre + reach; i++) {
        const cell = cells[i] as CellRef;
        if (figure.percent && scale === 1 && !percentColumn[cell.column]) continue;
        const hit = near(reading, cell.value / scale);
        const known = found.get(cell);
        if (hit && (!known || (hit.exact && !known.exact) || (hit.exact === known.exact && hit.unit < known.unit))) found.set(cell, hit);
      }
    }
    return [...found].map(([candidate, hit]) => ({ candidate, hit })).sort((a, b) => Number(b.hit.exact) - Number(a.hit.exact) || a.hit.unit - b.hit.unit || a.candidate.row - b.candidate.row || a.candidate.column - b.candidate.column);
  };

  // Where each figure stands in its sentence, in the lower-cased text the names were read from.
  const place = new Map<Figure, number>();
  for (const figure of figures) {
    const at = normal(`${(sentences[figure.scope] ?? "").slice(0, figure.pos)}|`).length - 1;
    place.set(figure, at);
  }
  /**
   * The part of the sentence a figure stands in. What that part says itself is binding: its names, its column words, the one key it names.
   * Names from earlier parts and from the heading are tried too, but only ever to find a figure, never to refuse one.
   */
  interface Local { low: number; high: number; marksAt: number[]; excludes: boolean; attempts: Selection[]; loose: Selection[]; words: Set<number> | null; bound: number | null; boundText: string; labelled: boolean; sums: boolean; rowWords: string[]; rows: Set<number> | null; columns: Set<number>; empties: number }
  interface Sentence { found: Scan; cuts: number[]; groups: number[]; keys: { at: number; row: number; text: string }[]; locals: Map<number, Local> }
  const sentenceCache = new Map<number, Sentence | null>();
  const localOf = (figure: Figure): Local | null => {
    const index = figure.scope;
    let sentence = sentenceCache.get(index);
    if (sentence === undefined) {
      const raw = sentences[index] ?? "";
      if (scopes[index] !== raw) sentence = null;
      else {
        const found = scan(raw);
        const groups: number[] = [];
        const open: number[] = [];
        for (let i = 0; i <= found.text.length; i++) {
          if (found.text[i] === "(") open.push(i);
          groups.push(open.length ? (open[open.length - 1] as number) : -1);
          if (found.text[i] === ")") open.pop();
        }
        const marks: { at: number; colon: boolean }[] = [{ at: 0, colon: false }];
        for (const cut of found.text.matchAll(BOUNDARY)) marks.push({ at: (cut.index ?? 0) + cut[0].length, colon: cut[0] === ":" });
        marks.push({ at: found.text.length + 1, colon: false });
        // A part without a figure belongs to the next part that has one («Zürich, Bern und Basel zusammen 300»), after the last figure to that one.
        // Inside brackets it stays with the figure before it («1 Eintrag (Basel, 23. August)»), unless it ends with a colon («Differenz: 950»).
        const places = figures.filter(other => other.scope === index).map(other => place.get(other) as number);
        const cuts = [0];
        let seen = false;
        let forward = -1;
        for (let i = 0; i < marks.length - 1; i++) {
          const low = (marks[i] as { at: number }).at;
          const high = marks[i + 1] as { at: number; colon: boolean };
          if (places.some(at => at >= low && at < high.at)) {
            if (seen) cuts.push(forward >= 0 ? forward : low);
            seen = true;
            forward = -1;
          } else if (seen && forward < 0) {
            const last = Math.max(...places.filter(at => at < low));
            const bracket = groups[low] ?? -1;
            if (high.colon || bracket === -1 || !(bracket > last || groups[last] === bracket)) forward = low;
          }
        }
        cuts.push(found.text.length + 1);
        const keys = found.marks.filter(entry => !entry.neg).flatMap(entry => (labels.get(entry.key) ?? []).filter(label => keyColumn[label.column]).map(label => ({ at: entry.at, row: label.rows[0] as number, text: label.text })));
        sentence = { found, cuts, groups, keys, locals: new Map() };
      }
      sentenceCache.set(index, sentence);
    }
    if (!sentence) return null;
    const at = place.get(figure) as number;
    let part = 0;
    while (part + 2 < sentence.cuts.length && (sentence.cuts[part + 1] as number) <= at) part++;
    // Column words of an earlier part carry on to a figure without its own, unless the figure is written with another unit.
    // A column word inside brackets carries on only within those brackets.
    const group = sentence.groups[Math.min(at, sentence.groups.length - 1)] ?? -1;
    const eligible = sentence.found.hits.filter(hit => hit.at < (sentence.cuts[part] as number) && ((sentence.groups[hit.at] ?? -1) === -1 || sentence.groups[hit.at] === group));
    const carried = new Set<number>();
    if (eligible.length) {
      const last = Math.max(...eligible.map(hit => hit.at));
      let from = 0;
      for (const cut of sentence.cuts) if (cut <= last) from = cut;
      for (const hit of eligible) if (hit.at >= from) carried.add(hit.column);
    }
    const unit = unitName(figure.unit);
    const drop = carried.size > 0 && unit.length > 0 && unit.length <= 5 && ![...carried].some(column => !unitOf(column) || unitOf(column) === unit);
    const slot = part * 2 + (drop ? 1 : 0);
    const known = sentence.locals.get(slot);
    if (known) return known;
    const low = sentence.cuts[part] as number;
    const high = sentence.cuts[part + 1] as number;
    const own = filtersFrom(sentence.found, low, high);
    const earlier = new Map<number, ColumnFilter>();
    // A name inside brackets holds within those brackets; it does not carry on to a figure that stands outside them.
    const carries = (other: number) => { const bracket = sentence.groups[Math.min(sentence.cuts[other] as number, sentence.groups.length - 1)] ?? -1; return bracket === -1 || bracket === group; };
    for (let other = part - 1; other >= 0; other--) if (carries(other)) for (const [column, filter] of filtersFrom(sentence.found, sentence.cuts[other] as number, sentence.cuts[other + 1] as number).by) if (!own.by.has(column) && !earlier.has(column)) earlier.set(column, filter);
    const around = contexts[index] ? readFilters(contexts[index] as string) : null;
    const columns = own.columns.size ? own.columns : carried.size && !drop ? carried : !sentence.found.hits.length && around ? around.columns : new Set<number>();
    const merge = (...maps: (Map<number, ColumnFilter> | undefined)[]) => { const out = new Map<number, ColumnFilter>(); for (const map of maps) if (map) for (const [column, filter] of map) if (!out.has(column)) out.set(column, filter); return out; };
    const attempts: Selection[] = [];
    const emptyHere = sentence.found.empties.filter(entry => entry.at >= low && entry.at < high);
    if (emptyHere.length) {
      const withEmpty = filtersFrom(sentence.found, low, high, true).by;
      attempts.push(select(merge(withEmpty, around?.by), columns, false));
      attempts.push(select(merge(new Map(emptyHere.map(entry => [entry.column, withEmpty.get(entry.column) as ColumnFilter])), around?.by), columns, false));
    }
    attempts.push(select(merge(own.by, earlier, around?.by), columns, false));
    // «without <column>» said in an earlier part: the rows where that column is empty.
    if (sentence.found.empties.some(entry => entry.at < low)) {
      const empty = new Map<number, ColumnFilter>();
      for (let other = part - 1; other >= 0; other--) for (const [column, filter] of filtersFrom(sentence.found, sentence.cuts[other] as number, sentence.cuts[other + 1] as number, true).by) if (!own.by.has(column) && !empty.has(column)) empty.set(column, filter);
      attempts.push(select(merge(own.by, empty, around?.by), columns, false));
    }
    if (earlier.size > 1) for (const [column, filter] of earlier) attempts.push(select(merge(own.by, new Map([[column, filter]]), around?.by), columns, false));
    if (earlier.size) attempts.push(select(merge(own.by, around?.by), columns, false));
    if (around?.by.size) attempts.push(select(own.by, columns, false));
    // Names of the sentences before it in the same paragraph, tried last and marked as taken from elsewhere.
    for (let other = index - 1, tried = 0; other >= 0 && tried < 3 && paragraphs[other] === paragraphs[index]; other--, tried++) {
      const before = readFilters(scopes[other] ?? "");
      if (!before.by.size) continue;
      const said = `${[...before.by.values()].map(describe).join(", ")} (${t("reply line", "Antwortzeile")} ${scopeLines[other]})`;
      // A name of an earlier part of this sentence stands before a name of the same column from another sentence when the two share no row.
      const clash = [...before.by].some(([column, filter]) => { const mine = earlier.get(column); if (!mine) return false; const a = rowsOf(mine); const b = rowsOf(filter); return !!a && !!b && ![...a].some(row => b.has(row)); });
      attempts.push(select(clash ? merge(own.by, earlier, before.by, around?.by) : merge(own.by, before.by, around?.by), columns, false, said));
      // One name of that sentence alone: «Das Team Vertrag bearbeitete 13 Tickets, von denen 8 gelöst sind. Die Dauer …».
      if (!clash && before.by.size > 1) for (const [column, filter] of before.by) { attempts.push(select(merge(own.by, new Map([[column, filter]]), around?.by), columns, false, `${describe(filter)} (${t("reply line", "Antwortzeile")} ${scopeLines[other]})`)); }
    }
    // A sentence that names no column at all is also read with the column words of the sentence before it in the same paragraph.
    if (!columns.size && !sentence.found.hits.length) for (let other = index - 1, tried = 0; other >= 0 && tried < 2 && paragraphs[other] === paragraphs[index]; other--, tried++) {
      const before = readFilters(sentences[other] ?? "").columns;
      if (!before.size) continue;
      attempts.push(select(merge(own.by, earlier, around?.by), before, false));
      if (earlier.size) attempts.push(select(merge(own.by, around?.by), before, false));
      break;
    }
    const carriedBy = merge(own.by, earlier, around?.by);
    const from: string[] = [];
    for (const [column, { filter, line }] of excluded) if (!carriedBy.has(column)) { carriedBy.set(column, filter); from.push(`${describe(filter)} (${t("reply line", "Antwortzeile")} ${line})`); }
    if (from.length) attempts.push(select(carriedBy, columns, false, from.join("; ")));
    // Sums and counts may also follow from one of the part's own names alone; a single cell needs all of them.
    const loose: Selection[] = [];
    if (own.by.size > 1) for (const [column, filter] of own.by) loose.push(select(merge(new Map([[column, filter]]), around?.by), columns, false));
    const inPart = [...new Map(sentence.keys.filter(key => key.at >= low && key.at < high).map(key => [key.row, key.text])).entries()];
    // The one key of the sentence also holds for a later part that names no row of its own, up to the next semicolon.
    const since = sentence.found.text.lastIndexOf(";", low) + 1;
    const until = sentence.found.text.indexOf(";", low);
    const inAll = own.by.size ? [] : [...new Map(sentence.keys.filter(key => key.at >= since && (until < 0 || key.at < until)).map(key => [key.row, key.text])).entries()];
    const key = inPart.length === 1 ? inPart[0] : !inPart.length && inAll.length === 1 && sentence.keys.every(other => other.row === (inAll[0] as [number, string])[0] || other.at < since || (until >= 0 && other.at >= until)) ? inAll[0] : undefined;
    const marksAt = [...sentence.found.marks.filter(entry => entry.at >= low && entry.at < high).map(entry => entry.at), ...sentence.found.periods.filter(period => period.at >= low && period.at < high).map(period => period.at)];
    const local = { low, high, marksAt, excludes: own.excludes, attempts, loose, words: own.columns.size ? own.columns : null, bound: key ? key[0] : null, boundText: key ? key[1] : "", labelled: own.by.size > 0, sums: own.sums, rowWords: own.rowWords, rows: select(own.by, columns, false).rows, columns, empties: emptyHere.length ? 2 : 0 };
    sentence.locals.set(slot, local);
    return local;
  };
  const poolOf = (selection: Selection): Candidate[] => (selection.groups.length ? valuesOf(selection) : (selection.values ??= aggregates(null, selection.columns)));
  const tableWide = globalAggregates.filter(candidate => candidate.count && candidate.column === undefined && !candidate.columns);

  const here0 = (figure: Figure) => normal(`${(sentences[figure.scope] ?? "").slice(0, figure.end)}|`).length - 1;
  interface Found { status: FigureStatus; where: string; value: number | null; column?: number; counted?: true; reading?: "full" | "loose"; full?: Set<number>; incompleteSum?: number; cell?: true }
  const results: (FigureResult & { value: number | null; figure: Figure; column?: number; strict?: true; counted?: true; reading?: "full" | "loose"; full?: Set<number>; plain?: true; incompleteSum?: number; cell?: true })[] = [];
  // «6 Tickets mit Dauer»: a noun, «mit» and a word of a number column say that the filled cells of that column are counted.
  const withColumn = (after: string): boolean => {
    const found = /^\s?\p{L}+\s+(?:mit|with)\s+((?:\p{L}+[- ]?){1,2})/u.exec(after);
    return !!found && scan(found[1] as string).hits.some(hit => numeric[hit.column]);
  };
  const columnAfter = (after: string): number | null => {
    const head = (/^\s?((?:[\p{L}_]+\s?){1,2})/u.exec(after)?.[1] ?? "").trim();
    if (!head) return null;
    const named = new Set(scan(head).hits.map(hit => hit.column).filter(column => numeric[column]));
    if (named.size !== 1) return null;
    const column = [...named][0] as number;
    // «10 Tests positiv»: where the words up to the next figure name a second number column, the figure is not tied to the first.
    const stop = after.search(/[\d;.!?]/u);
    const rest = stop < 0 ? after : after.slice(0, stop);
    return scan(rest).hits.some(hit => numeric[hit.column] && hit.column !== column) ? null : column;
  };
  const settle = (figure: Figure): Found | null => {
    const info = scopeInfo(figure.scope);
    const local = localOf(figure);
    const units = unitColumns(figure.unit);
    // A unit and a column word bind together; where they contradict each other, the unit written at the figure stands.
    const words = local?.words && (!units || [...local.words].some(column => units.has(column))) ? local.words : null;
    const bound = local?.bound ?? null;
    const whole = !figure.percent && figure.readings.every(reading => reading.unit >= 1 && Number.isInteger(reading.value));
    const plain = whole && units === null;
    // A count is tied to what its sentence says: how many different values a column holds needs a word of that column,
    // and the number of all rows is not offered to a whole number that stands directly at a name or a «without …» of its own part.
    const sentenceText = normal(sentences[figure.scope] ?? "");
    const said = local ? sentenceText.slice(local.low, local.high) : normal(`${contexts[figure.scope] ?? ""} ${sentences[figure.scope] ?? ""}`);
    // «39 bewertete Verkäufe», «13 belegte Zeilen», «16 mit Warenwert»: a count said to be of filled rows is compared with filled-cell counts only.
    const filledOnly = plain && (FILLED.test(sentenceText.slice(here0(figure), here0(figure) + 48)) || withColumn(sentenceText.slice(here0(figure), here0(figure) + 48)));
    const meanWord = MEANWORD.test(local ? said : sentenceText);
    const extremeWord = local ? EXTREME.test(said) : info.extremes;
    // «12 Zeilen», «3 Einträge»: a whole number directly before a word for rows is a count, never a sum or a cell.
    const rowWord = plain && ROWWORD.test(sentenceText.slice(here0(figure), here0(figure) + 16));
    const lack = LACK.test(said);
    // A small whole number followed by a word that is neither a currency nor a conjunction, in a part without a word for a total:
    // that part has to name a column before a column sum or extreme is offered.
    const small = plain && Math.abs((figure.readings[0] as Reading).value) < 100 && !/^(?:CHF|EUR|USD|GBP|Fr\.|SFr\.|€|\$|£|und|oder|sowie|bzw|and|or|)$/i.test(figure.unit) && !SUMS.test(said);
    // «Bei 2 Tickets fehlt die Zahl der Kontakte»: the figure counts where something is missing; it is not a value of that column.
    const lackAfter = plain && !!local && LACK.test(sentenceText.slice(here0(figure), Math.min(local.high, here0(figure) + 60)).split(/\d/u)[0] as string);
    const after = sentenceText.slice(here0(figure), here0(figure) + 48);
    // «6 Stück», «16 abgesetzte Einheiten»: a quantity, never a number of rows or cells.
    const quantity = plain && QUANTITY.test(after);
    // «39 bewertete Verkäufe»: counted are the filled cells of a column of values, where the data has one.
    const valued = filledOnly && /^[^\d;.!?]{0,24}?bewertet/u.test(after) && table.columns.some((name, column) => numeric[column] && VALUECOLUMN.test(name));
    // «0 positive Ergebnisse», «100 Tests»: the words directly after a whole number name one number column; the value is of that column.
    const nextColumn = plain && !rowWord && !filledOnly && !quantity ? columnAfter(after) : null;
    // In how many rows two columns agree or differ is offered only where the sentence, up to its semicolons, says so.
    const segment = (() => { const at = here0(figure); const low = sentenceText.lastIndexOf(";", at) + 1; const high = sentenceText.indexOf(";", at); return sentenceText.slice(low, high < 0 ? undefined : high); })();
    // «unter dem Mindestbestand», «above the limit»: a preposition of comparison directly before a word of a number column.
    const beyond = [...segment.matchAll(/(?:^|[^\p{L}])(?:unter|über|unterhalb|oberhalb|below|above|under|over)\s+(?:(?:dem|der|den|die|das|des|the)\s+)?((?:\p{L}+[- ]?){1,2})/giu)].some(found => scan(found[1] as string).hits.some(hit => numeric[hit.column]));
    const compares = { same: SAMEWORD.test(segment), differ: DIFFERWORD.test(segment) || beyond, both: BOTHWORD.test(segment) || FILLED.test(after) || SAMEWORD.test(segment) || DIFFERWORD.test(segment) };
    const namesColumn = (column: number) => columnWords.some(entry => entry.column === column && occurrences(said, entry.word, false).length > 0) || columnParts.some(entry => entry.column === column && occurrences(said, entry.part, entry.part.length >= 5).length > 0);
    const here = place.get(figure) as number;
    const beside = local ? figures.filter(other => other !== figure && other.scope === figure.scope).map(other => place.get(other) as number).filter(at => at >= local.low && at < local.high) : [];
    const ownLabel = !!local && local.labelled && !ALLWORD.test(sentenceText.slice(Math.max(0, here - 24), here)) && local.marksAt.some(at => at > here - 30 && at < here + 36 && beside.every(other => Math.abs(other - at) > Math.abs(here - at)));
    const fits = (candidate: Candidate): boolean => {
      if (candidate.distinct !== undefined && (lack || !namesColumn(candidate.distinct))) return false;
      if (rowWord && !candidate.count) return false;
      if ((units || quantity) && candidate.count) return false;
      if (filledOnly && !candidate.count) return false;
      if (plain && (local?.empties || lackAfter) && !candidate.count) return false;
      if (candidate.count && candidate.cmp && !compares[candidate.cmp]) return false;
      // How many rows hold a value other than 0 is not offered where the sentence compares two columns.
      if (candidate.nonZero && (compares.same || compares.differ)) return false;
      if (nextColumn !== null && (candidate.count || (candidate.column !== undefined ? candidate.column !== nextColumn : !!candidate.columns && !candidate.columns.includes(nextColumn)))) return false;
      if (valued && candidate.count && candidate.column !== undefined && !VALUECOLUMN.test(columnName(candidate.column))) return false;
      if (filledOnly && candidate.count && candidate.column !== undefined && local && local.columns.size && !local.columns.has(candidate.column)) return false;
      if (candidate.all && plain && ownLabel) return false;
      if (filledOnly && candidate.count && candidate.column === undefined && !candidate.columns) return false;
      if (bound !== null && candidate.extreme && !info.extremes) return false;
      if (units && !(candidate.column !== undefined ? units.has(candidate.column) : !!candidate.columns && candidate.columns.every(column => units.has(column)))) return false;
      if (words && !(candidate.column !== undefined ? words.has(candidate.column) : !candidate.columns || (candidate.pct && words.size > 1 ? candidate.columns.every(column => words.has(column)) : candidate.columns.some(column => words.has(column))))) return false;
      return true;
    };
    const hits = cellHits(figure).filter(h => (bound === null || h.candidate.row === bound) && (!units || units.has(h.candidate.column)) && (!words || words.has(h.candidate.column)) && (nextColumn === null || h.candidate.column === nextColumn));
    const where = (cell: CellRef) => cellWhere(cell.row, cell.column);
    interface Plan { attempt: Selection; cells: boolean; pool: () => Candidate[] }
    const plans: Plan[] = [];
    if (local) {
      // «bei 9 Einträgen ist kein Versand eingetragen»: a whole number in a part that names an empty column is read on those rows only.
      for (const attempt of plain && local.empties ? local.attempts.slice(0, local.empties) : local.attempts) plans.push({ attempt, cells: true, pool: () => [...poolOf(attempt), ...(local.labelled ? [...tableWide, ...(local.sums ? globalAggregates.filter(candidate => candidate.whole && !candidate.extreme) : []), ...(info.extremes ? globalAggregates.filter(candidate => candidate.extreme) : [])] : [])] });
      if (!(plain && local.empties)) for (const attempt of local.loose) plans.push({ attempt, cells: false, pool: () => poolOf(attempt).filter(candidate => !candidate.extreme) });
    }
    // The whole sentence is read as before when the figure's own part names no row.
    if (!local || (!local.labelled && !(plain && local.empties))) for (const attempt of info.attempts) {
      const overall = () => scopedValues(figure.scope, "named-columns").filter(candidate => !(candidate.extreme && info.rows !== null && !info.extremes) && !(candidate.whole && info.excludes && !info.sums));
      plans.push({ attempt, cells: true, pool: () => (attempt === info.own ? [...scopedValues(figure.scope, "named"), ...overall()] : valuesOf(attempt)) });
    }
    const inRow = bound === null ? [] : rowValues(bound);
    const tied = units !== null || words !== null;
    // Which rows the fullest reading of the figure's place names, and whether a match rests on exactly those rows or on a wider choice.
    const full = plans[0]?.attempt.rows ?? null;
    const holdsFull = (rows: Set<number>) => { for (const row of full as Set<number>) if (!rows.has(row)) return false; return true; };
    const readingOf = (rows: Set<number> | null, carried: string): { reading?: "full" | "loose"; full?: Set<number> } => {
      if (full === null || !full.size || carried) return {};
      if (rows !== null && rows.size === full.size && holdsFull(rows)) return { reading: "full", full };
      if (rows === null || (rows.size > full.size && holdsFull(rows))) return { reading: "loose", full };
      return {};
    };
    for (const exact of [true, false]) {
      for (const plan of plans) {
        const attempt = plan.attempt;
        const taken = attempt.carried ? t(` · restriction stated elsewhere: ${attempt.carried}`, ` · Einschränkung von anderer Stelle: ${attempt.carried}`) : "";
        // A whole number without a unit or column word is first read as the number of rows the part names, before any cell that happens to hold it.
        const counted = exact && !tied && !filledOnly && !quantity && nextColumn === null && attempt.rows !== null && whole ? match(figure, plan.pool().filter(candidate => candidate.count && candidate.column === undefined && !candidate.columns && candidate.scoped)) : null;
        if (counted?.hit.exact) return { status: attempt.carried ? "context" : "exact", where: `${counted.candidate.where} = ${formatNumber(counted.candidate.value)}${taken}`, value: counted.candidate.value, counted: true, ...readingOf(attempt.rows, attempt.carried) };
        // A whole number is the rounding of a cell with decimals only when the figure is tied to that column by its unit or a column word.
        const direct = plan.cells && !filledOnly && !rowWord && !(plain && (local?.empties || lackAfter)) && !(plain && words === null && bound === null && (attempt.rows === null || attempt.rows.size > 1) && (figure.readings[0] as Reading).value < 100) ? hits.find(h => h.hit.exact === exact && (exact || tied || h.hit.unit !== 1 || Number.isInteger(h.candidate.value)) && (attempt.rows === null || attempt.rows.has(h.candidate.row)) && (!attempt.columns.size || attempt.columns.has(h.candidate.column))) : undefined;
        if (direct) {
          const more = hits.filter(h => h.hit.exact === direct.hit.exact).length - 1;
          return { status: attempt.carried ? "context" : exact ? "exact" : "rounded", where: `${where(direct.candidate)}${rounded(direct.hit)}${more > 0 ? t(` · same value in ${more} more cell(s)`, ` · gleicher Wert in ${more} weiteren Zelle(n)`) : ""}${taken}`, value: direct.candidate.value, column: direct.candidate.column, cell: true as const, ...readingOf(attempt.rows, attempt.carried) };
        }
        // How many cells of a column are filled, empty or equal to another column is offered only where the sentence names a column.
        const usable = [...inRow, ...plan.pool().filter(candidate => !(candidate.count && (candidate.column !== undefined || candidate.columns) && !attempt.columns.size && !words && !(filledOnly && candidate.column !== undefined)) && !(plain && !exact && ((candidate.extreme && !extremeWord) || (candidate.mean && !meanWord))))].filter(fits).filter(candidate => !(small && !quantity && words === null && bound === null && candidate.column !== undefined && !candidate.count && !attempt.columns.has(candidate.column)));
        // Two column words in one part: what compares exactly those two columns is read first.
        const computed = match(figure, words && words.size > 1 ? [...usable.filter(candidate => candidate.columns?.every(column => words.has(column))), ...usable] : usable);
        const quantified = quantity && exact && !words && !computed ? match(figure, aggregates(attempt.rows, new Set(), attempt.groups.length === 1 ? (attempt.groups[0] as Group).desc : "").filter(candidate => candidate.sum && candidate.column !== undefined && !unitOf(candidate.column) && !percentColumn[candidate.column])) : null;
        if (quantified?.hit.exact) return { status: attempt.carried ? "context" : "exact", where: `${quantified.candidate.where} = ${formatNumber(quantified.candidate.value)}${taken}`, value: quantified.candidate.value, column: quantified.candidate.column as number, ...(quantified.candidate.incompleteSum ? { incompleteSum: quantified.candidate.incompleteSum } : {}), ...readingOf(attempt.rows, attempt.carried) };
        if (computed && computed.hit.exact === exact) {
          const column = computed.candidate.column;
          return { status: attempt.carried ? "context" : exact ? "exact" : "rounded", where: `${computed.candidate.where} = ${formatNumber(computed.candidate.value)}${computed.candidate.pct ? " %" : ""}${rounded(computed.hit)}${taken}`, value: computed.candidate.pct ? null : computed.candidate.value, ...(column === undefined ? {} : { column }), ...(computed.candidate.count ? { counted: true as const } : {}), ...(computed.candidate.incompleteSum ? { incompleteSum: computed.candidate.incompleteSum } : {}), ...(inRow.includes(computed.candidate) || (computed.candidate.all && !ownLabel && local?.labelled) ? {} : readingOf(computed.candidate.scoped ? attempt.rows : null, attempt.carried)) };
        }
      }
    }
    return null;
  };
  for (const figure of figures) {
    const info = scopeInfo(figure.scope);
    const local = localOf(figure);
    const add = (status: FigureStatus, where: string, value: number | null, hint = "", column?: number, strict = false) => results.push({ token: figure.token, line: figure.line, status, where, hint, value, figure, ...(column === undefined ? {} : { column }), ...(strict ? { strict: true as const } : {}) });
    const place = (cell: CellRef) => cellWhere(cell.row, cell.column);
    let found = settle(figure);
    // A positive figure may be the amount of a value the data holds with a minus sign; the line says so.
    if (!found && figure.readings.every(reading => reading.value > 0)) {
      const turned = settle({ ...figure, readings: figure.readings.map(reading => ({ ...reading, value: -reading.value })) });
      if (turned) found = { ...turned, where: `${turned.where}${t(" · the data holds it with a minus sign", " · in den Daten mit Minuszeichen")}` };
    }
    if (found) {
      add(found.status, found.where, found.value, "", found.column);
      const last = results[results.length - 1] as (typeof results)[number];
      if (found.counted) last.counted = true;
      if (found.reading) { last.reading = found.reading; last.full = found.full as Set<number>; }
      if (found.incompleteSum) last.incompleteSum = found.incompleteSum;
      if (found.cell) last.cell = true;
      if (!figure.percent && !unitColumns(figure.unit) && figure.readings.every(reading => reading.unit >= 1 && Number.isInteger(reading.value))) last.plain = true;
      continue;
    }
    const hits = cellHits(figure);
    const inRows = (row: number) => info.rows === null || info.rows.has(row);
    const inColumns = (column: number) => !info.columns.size || info.columns.has(column);
    // What the figure's own words tie it to, and what the data holds there.
    const units = unitColumns(figure.unit);
    const bound = local?.bound ?? null;
    const holds = (row: number, columns: Set<number> | null) => {
      const own = cells.filter(c => c.row === row && (!columns || columns.has(c.column))).sort((x, y) => x.column - y.column);
      return own.length && own.length <= 4 ? t(`${rowName(row)} holds: ${own.map(c => `«${columnName(c.column)}» ${formatNumber(c.value)}`).join(", ")}.`, `${rowName(row)} enthält: ${own.map(c => `«${columnName(c.column)}» ${formatNumber(c.value)}`).join(", ")}.`) : "";
    };
    const shown = (list: typeof hits) => list.slice(0, 3).map(h => place(h.candidate)).join("; ");
    if (units && hits.length && !hits.some(h => units.has(h.candidate.column))) {
      const named = [...units].map(column => `«${columnName(column)}»`).join(", ");
      add("other-column", t(`The figure carries the unit «${figure.unit}» (column ${named}); the value stands only in: ${shown(hits)}.`, `Die Zahl trägt die Einheit «${figure.unit}» (Spalte ${named}); der Wert steht nur in: ${shown(hits)}.`), null, bound === null ? "" : holds(bound, units), undefined, true);
      continue;
    }
    if (bound !== null && hits.length && !hits.some(h => h.candidate.row === bound)) {
      add("other-row", t(`The sentence names «${local?.boundText ?? ""}» (${rowName(bound)}); the value stands only elsewhere: ${shown(hits)}.`, `Der Satz nennt «${local?.boundText ?? ""}» (${rowName(bound)}); der Wert steht nur anderswo: ${shown(hits)}.`), null, holds(bound, units ?? local?.words ?? null), undefined, true);
      continue;
    }
    const words = local?.words ?? null;
    if (words && hits.length && !hits.some(h => words.has(h.candidate.column))) {
      const inBound = bound === null ? hits : hits.filter(h => h.candidate.row === bound);
      add("other-column", t(`This part of the sentence names column «${[...words].map(columnName).join("», «")}»; the value stands only in: ${shown(inBound.length ? inBound : hits)}.`, `Dieser Satzteil nennt Spalte «${[...words].map(columnName).join("», «")}»; der Wert steht nur in: ${shown(inBound.length ? inBound : hits)}.`), null, bound === null ? "" : holds(bound, words), undefined, true);
      continue;
    }
    if (local?.labelled && local.rowWords.length && hits.length && local.rows && !hits.some(h => (local.rows as Set<number>).has(h.candidate.row))) {
      add("other-row", t(`This part of the sentence names «${local.rowWords.join("», «")}»; the value stands only elsewhere: ${shown(hits)}.`, `Dieser Satzteil nennt «${local.rowWords.join("», «")}»; der Wert steht nur anderswo: ${shown(hits)}.`), null, local.rows.size === 1 ? holds([...local.rows][0] as number, local.columns.size ? local.columns : null) : "");
      continue;
    }
    const unrestricted = info.excludes && !info.sums ? match(figure, scopedValues(figure.scope, "named-columns").filter(candidate => candidate.whole)) : null;
    if (unrestricted) {
      const said = info.own.groups[0]?.desc ?? "";
      add("other-row", t(`The sentence says ${said}; the value is found only without that restriction: ${unrestricted.candidate.where}.`, `Der Satz sagt ${said}; der Wert findet sich nur ohne diese Einschränkung: ${unrestricted.candidate.where}.`), null);
      continue;
    }
    // What the data holds at the place the sentence names, when that is one cell.
    const named = info.rows !== null && info.rows.size === 1 && info.columns.size === 1 ? cells.find(c => (info.rows as Set<number>).has(c.row) && info.columns.has(c.column)) : undefined;
    const stated = (figure.readings[0] as Reading).value;
    const difference = (value: number) => `${stated - value >= 0 ? "+" : "-"}${formatNumber(Math.abs(stated - value))}`;
    let there = named ? t(`The data holds ${formatNumber(named.value)} at ${place(named)} (difference ${difference(named.value)}).`, `In den Daten steht ${formatNumber(named.value)} in ${place(named)} (Abweichung ${difference(named.value)}).`) : "";
    if (!there && bound !== null) there = holds(bound, units ?? words);
    if (!there && info.rows !== null && info.rows.size === 1) {
      const own = cells.filter(c => (info.rows as Set<number>).has(c.row) && inColumns(c.column)).sort((x, y) => x.column - y.column);
      if (own.length && own.length <= 4) there = t(`${rowName((own[0] as CellRef).row)} holds: ${own.map(c => `«${columnName(c.column)}» ${formatNumber(c.value)}`).join(", ")}.`, `${rowName((own[0] as CellRef).row)} enthält: ${own.map(c => `«${columnName(c.column)}» ${formatNumber(c.value)}`).join(", ")}.`);
    }
    const elsewhere = info.columns.size ? match(figure, [...scopedValues(figure.scope, "named-rows"), ...globalAggregates]) : null;
    if (hits.length || elsewhere) {
      const otherRow = hits.length > 0 && info.rows !== null && !hits.some(h => inRows(h.candidate.row));
      const places = hits.length ? hits.slice(0, 3).map(h => place(h.candidate)).join("; ") : `${(elsewhere as { candidate: Candidate }).candidate.where}`;
      if (!otherRow && !info.columns.size) { add("not-found", t(`The value stands only where the sentence does not point: ${places}.`, `Der Wert steht nur dort, wohin der Satz nicht zeigt: ${places}.`), null, there); continue; }
      add(otherRow ? "other-row" : "other-column",
        otherRow
          ? t(`The sentence names «${info.rowWords.join("», «")}»; the value stands only elsewhere: ${places}.`, `Der Satz nennt «${info.rowWords.join("», «")}»; der Wert steht nur anderswo: ${places}.`)
          : t(`The sentence names column «${[...info.columns].map(columnName).join("», «")}»; the value is found only as: ${places}.`, `Der Satz nennt Spalte «${[...info.columns].map(columnName).join("», «")}»; der Wert findet sich nur als: ${places}.`),
        null, there);
      continue;
    }
    add("not-found", t("No cell and no computed value of the data equals it.", "Keine Zelle und kein berechneter Wert der Daten entspricht ihr."), null, there);
  }

  // One sentence, one reading: a whole number without unit or column word that is found only on a wider choice of rows,
  // while another figure of the same sentence is found on exactly the rows that sentence names, is reported.
  for (const result of results) {
    if (result.reading !== "loose" || !result.plain || !result.counted || !result.full) continue;
    const full = result.full;
    const local = localOf(result.figure);
    if (scopeInfo(result.figure.scope).excludes && !local?.excludes) continue;
    const same = (rows: Set<number>) => { if (rows.size !== full.size) return false; for (const row of full) if (!rows.has(row)) return false; return true; };
    const witness = results.find(other => other !== result && other.figure.scope === result.figure.scope && other.reading === "full" && !!other.full && same(other.full));
    if (!witness) continue;
    // What the named rows themselves hold as a count stands before any wider choice.
    const stated = (result.figure.readings[0] as Reading).value;
    const afterIt = normal(sentences[result.figure.scope] ?? "").slice(here0(result.figure), here0(result.figure) + 48);
    const closer = FILLED.test(afterIt) || QUANTITY.test(afterIt) ? undefined : aggregates(full, new Set()).find(candidate => candidate.count && !candidate.cmp && candidate.value === stated);
    if (closer) { result.where = `${closer.where} = ${formatNumber(closer.value)}`; result.status = "exact"; result.reading = "full"; continue; }
    result.hint = t(`The value itself is found as: ${result.where}`, `Der Wert selbst findet sich als: ${result.where}`);
    result.status = "other-row";
    result.where = t(`The value is found only on a wider choice of rows than the ${full.size} row(s) on which «${witness.token}» of the same sentence is found.`, `Der Wert findet sich nur über eine weitere Zeilenauswahl als die ${full.size} Zeile(n), mit denen «${witness.token}» desselben Satzes belegt ist.`);
    result.value = null;
  }

  // Second pass: a figure nothing in the data equals may follow from figures of the same paragraph that were found.
  // A figure refused only by the names of its sentence may follow from the found figures of that sentence. A refusal by unit, key or column word stays.
  type Result = (typeof results)[number];
  const label = (other: Result) => other.token;
  for (let round = 0; round < 3; round++) {
    let changed = false;
    for (const result of results) {
      const refused = (result.status === "other-row" || result.status === "other-column") && !result.strict;
      if (result.status !== "not-found" && !refused) continue;
      const others = results.filter(other => other !== result && other.value !== null && !other.figure.percent && (refused ? other.figure.scope === result.figure.scope : other.figure.paragraph === result.figure.paragraph));
      const info = scopeInfo(result.figure.scope);
      const candidates: Candidate[] = [];
      // Two figures are combined only when they stand on the same reply line and are of one kind: two amounts or two counts.
      const sentenceText = sentences[result.figure.scope] ?? "";
      const countShare = result.figure.percent && /^\s*(?:%|Prozent|percent)\s*(?:der|of(?: the)?)\s*(?:Zeilen|Proben|Fälle|Vorgänge|rows|samples|cases|records)(?!\p{L})/iu.test(sentenceText.slice(result.figure.end));
      const beside = others.filter(other => other.figure.line === result.figure.line);
      const hasUnit = unitColumns(result.figure.unit) !== null;
      const wholeFigure = !result.figure.percent && !hasUnit && result.figure.readings.every(reading => reading.unit >= 1 && Number.isInteger(reading.value));
      const normalSentence = normal(sentenceText);
      const afterFigure = normalSentence.slice(here0(result.figure), here0(result.figure) + 48);
      const countLike = wholeFigure && (ROWWORD.test(afterFigure.slice(0, 24)) || FILLED.test(afterFigure) || QUANTITY.test(afterFigure));
      const ownPart = localOf(result.figure);
      const meanHere = !wholeFigure || (!countLike && MEANWORD.test(ownPart ? normalSentence.slice(ownPart.low, ownPart.high) : normalSentence));
      const akin = (a: Result, b: Result) => !a.counted === !b.counted;
      if (result.figure.percent) {
        for (const a of beside) for (const b of beside) {
          if (a === b || !b.value || !akin(a, b) || (countShare && (!a.counted || !b.counted))) continue;
          const share = ((a.value as number) / b.value) * 100;
          const change = (((a.value as number) - b.value) / Math.abs(b.value)) * 100;
          candidates.push({ value: share, where: t(`${label(a)} as a share of ${label(b)}`, `${label(a)} als Anteil an ${label(b)}`), scoped: true });
          if (share < 0) candidates.push({ value: -share, where: t(`${label(a)} as a share of ${label(b)}, without the sign`, `${label(a)} als Anteil an ${label(b)}, ohne Vorzeichen`), scoped: true });
          candidates.push({ value: change, where: t(`change from ${label(b)} to ${label(a)}`, `Veränderung von ${label(b)} auf ${label(a)}`), scoped: true });
          if (change < 0) candidates.push({ value: -change, where: t(`change from ${label(b)} to ${label(a)}, without the sign`, `Veränderung von ${label(b)} auf ${label(a)}, ohne Vorzeichen`), scoped: true });
        }
        if (info.rows) candidates.push({ value: (info.rows.size / rowCount) * 100, where: t(`${info.rows.size} named row(s) as a share of ${rowCount} rows`, `${info.rows.size} genannte Zeile(n) als Anteil an ${rowCount} Zeilen`), scoped: true });
        // A found figure as a share of its whole column, and one column sum against another (a tax rate between net and gross).
        for (const a of others) {
          if (a.column === undefined || countShare) continue;
          const whole = columnSum(null, a.column);
          if (whole) candidates.push({ value: ((a.value as number) / whole) * 100, where: t(`${label(a)} as a share of the sum of column «${columnName(a.column)}» over all ${rowCount} rows`, `${label(a)} als Anteil an der Summe der Spalte «${columnName(a.column)}» über alle ${rowCount} Zeilen`), scoped: true });
        }
        if (!countShare && numericCount >= 2 && numericCount <= 8) {
          const first = info.attempts[0] as Selection;
          for (const rows of first.rows && first.rows.size ? [null, first.rows] : [null]) table.columns.forEach((upper, a) => table.columns.forEach((lower, b) => {
            if (a === b || !numeric[a] || !numeric[b]) return;
            const base = columnSum(rows, b);
            const more = columnSum(rows, a) - base;
            if (base > 0 && more > 0) candidates.push({ value: (more / base) * 100, where: t(`sum of column «${upper}» above the sum of column «${lower}»${rows ? ` over the ${rows.size} named row(s)` : ` over all ${rowCount} rows`}`, `Summe der Spalte «${upper}» über der Summe der Spalte «${lower}»${rows ? ` über die ${rows.size} genannte(n) Zeile(n)` : ` über alle ${rowCount} Zeilen`}`), scoped: true });
          }));
        }
        // A total of the shares the reply itself lists: the other percentages of this line, or the same place in each line below.
        const stated = (figure: Figure) => (figure.readings[0] as Reading).value;
        const shares = figures.filter(figure => figure.percent && figure !== result.figure && figure.line === result.figure.line);
        if (shares.length >= 2) candidates.push({ value: shares.reduce((sum, figure) => sum + stated(figure), 0), where: t(`sum of the ${shares.length} other percentages of this reply line`, `Summe der ${shares.length} übrigen Prozentangaben dieser Antwortzeile`), scoped: true });
        const below: Figure[][] = [];
        for (let line = result.figure.line + 1; ; line++) {
          const list = figures.filter(figure => figure.line === line && figure.paragraph === result.figure.paragraph);
          if (!list.length) break;
          below.push(list.filter(figure => figure.percent));
        }
        if (below.length >= 2) for (let place = 0; place < 4 && below.every(list => list.length > place); place++) {
          candidates.push({ value: below.reduce((sum, list) => sum + stated(list[place] as Figure), 0), where: t(`sum of percentage ${place + 1} of each of the ${below.length} reply lines below`, `Summe der ${place + 1}. Prozentangabe der ${below.length} Antwortzeilen darunter`), scoped: true });
        }
      } else {
        for (let i = 0; i < beside.length; i++) for (let j = i + 1; j < beside.length; j++) {
          const a = beside[i] as Result;
          const b = beside[j] as Result;
          if (!akin(a, b)) continue;
          // A sum or a difference is built from figures of the figure's own sentence; an amount with a unit never from two counts,
          // and a count of rows, of filled cells or of pieces never from other figures at all.
          if (a.figure.scope !== result.figure.scope || b.figure.scope !== result.figure.scope || (hasUnit && (a.counted || b.counted)) || countLike) continue;
          // Do not invent addition or subtraction to rescue a value that claims a mean or another measure.
          if (SUMS.test(normal(sentenceText)) || /\+|(?:^|[^\p{L}])(?:addiert|added)(?!\p{L})/iu.test(sentenceText)) candidates.push({ value: (a.value as number) + (b.value as number), where: `${label(a)} + ${label(b)}`, scoped: true });
          if (/(?:^|[^\p{L}])(?:differenz|zwischen|difference|between)(?!\p{L})|\s[-−]\s/iu.test(sentenceText)) candidates.push({ value: Math.abs((a.value as number) - (b.value as number)), where: t(`difference between ${label(a)} and ${label(b)}`, `Differenz zwischen ${label(a)} und ${label(b)}`), scoped: true });
        }
        // A mean the sentence marks as one: an amount of the same sentence divided by a count of the same sentence.
        if (!refused && meanHere && /(?:^|[^\p{L}])(?:ø|durchschnitt\p{L}*|mittel\p{L}*|average|mean|im schnitt)/iu.test(sentences[result.figure.scope] ?? "")) for (const a of beside) for (const b of beside) {
          if (a !== b && !a.counted && b.counted && a.figure.scope === result.figure.scope && b.figure.scope === result.figure.scope && Math.abs(b.value as number) >= 2) candidates.push({ value: (a.value as number) / (b.value as number), where: t(`${label(a)} divided by ${label(b)}`, `${label(a)} geteilt durch ${label(b)}`), scoped: true });
        }
      }
      const sumOf = (list: typeof others, where: string): Candidate | null => (list.length > 2 ? { value: list.reduce((sum, other) => sum + (other.value as number), 0), where, scoped: true } : null);
      const sentence = others.filter(other => other.figure.scope === result.figure.scope);
      const totals = result.figure.percent ? [] : [
        info.sums ? sumOf(sentence, t(`sum of the ${sentence.length} other figures found in this sentence`, `Summe der ${sentence.length} übrigen gefundenen Zahlen dieses Satzes`)) : null,
        info.sums && others.length > sentence.length ? sumOf(others, t(`sum of the ${others.length} other figures found in this paragraph`, `Summe der ${others.length} übrigen gefundenen Zahlen dieses Absatzes`)) : null,
      ].filter((candidate): candidate is Candidate => candidate !== null);
      candidates.push(...totals);
      const found = match(result.figure, result.figure.percent ? candidates.map(candidate => ({ ...candidate, pct: true as const })) : candidates);
      if (found) {
        result.status = "derived";
        result.where = `${found.candidate.where} = ${formatNumber(found.candidate.value)}${result.figure.percent ? " %" : ""}${rounded(found.hit)}`;
        result.hint = "";
        if (!result.figure.percent) result.value = found.candidate.value;
        changed = true;
        continue;
      }
      if (result.hint || refused) continue;
      // Nearest computed value, shown only when the sentence asks for a total or the distance is small.
      const stated = (result.figure.readings[0] as Reading).value;
      const pool = [...totals, ...info.attempts.filter(attempt => !attempt.carried).flatMap(valuesOf), ...(info.columns.size ? scopedValues(result.figure.scope, "named-columns") : []), ...(info.sums ? globalAggregates.filter(c => c.sum) : [])].filter(candidate => !candidate.pct && !candidate.count);
      let closest: Candidate | null = null;
      for (const candidate of pool) if (!closest || Math.abs(candidate.value - stated) < Math.abs(closest.value - stated)) closest = candidate;
      if (closest && Math.abs(closest.value - stated) <= 0.25 * Math.max(Math.abs(closest.value), 1)) {
        const gap = `${stated - closest.value >= 0 ? "+" : "-"}${formatNumber(Math.abs(stated - closest.value))}`;
        result.hint = t(`Closest computed value: ${closest.where} = ${formatNumber(closest.value)} (difference ${gap}).`, `Nächster berechneter Wert: ${closest.where} = ${formatNumber(closest.value)} (Abweichung ${gap}).`);
      }
    }
    if (!changed) break;
  }

  // Third pass: a calculation the sentence itself states («A divided by B gives C», «the ratio of A to B») is recomputed from its own figures.
  const byScope = new Map<number, Result[]>();
  for (const result of results) { const list = byScope.get(result.figure.scope); if (list) list.push(result); else byScope.set(result.figure.scope, [result]); }
  for (const [scope, list] of byScope) {
    if (list.length < 3) continue;
    const text = (sentences[scope] ?? "").toLowerCase();
    const first = (result: Result) => (result.figure.readings[0] as Reading).value;
    const verify = (a: Result | undefined, b: Result | undefined, c: Result | undefined, ratio: boolean) => {
      if (!a || !b || !c || c.status === "calc" || !first(b)) return;
      const quotient = first(a) / first(b);
      const expected = c.figure.percent ? Math.abs(quotient) * 100 : quotient;
      if (c.figure.readings.some(reading => near(reading, expected) !== null || (!c.figure.percent && !ratio && near(reading, quotient * 100) !== null))) return;
      const was = c.status === "exact" || c.status === "rounded" || c.status === "derived" || c.status === "context" ? c.where : "";
      c.status = "calc";
      c.where = t(`The sentence computes ${a.token} / ${b.token}; that gives ${formatNumber(expected)}${c.figure.percent ? " %" : ""}, not ${c.token}.`, `Der Satz rechnet ${a.token} / ${b.token}; das ergibt ${formatNumber(expected)}${c.figure.percent ? " %" : ""}, nicht ${c.token}.`);
      c.hint = was ? t(`The value itself is found as: ${was}`, `Der Wert selbst findet sich als: ${was}`) : "";
      c.value = null;
    };
    for (const found of text.matchAll(/geteilt durch|dividiert durch|divided by/g)) {
      const at = found.index ?? 0;
      const after = list.filter(result => result.figure.pos > at);
      verify([...list].reverse().find(result => result.figure.pos < at), after[0], after[1], false);
    }
    // «A/B = C» and «C % (A/B)»: the quotient the reply writes out is recomputed, and the line names where its denominator stands.
    const raw = sentences[scope] ?? "";
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i] as Result;
      const b = list[i + 1] as Result;
      if (!/^\s?\/\s?$/.test(raw.slice(a.figure.end, b.figure.pos))) continue;
      const before = list[i - 1];
      const c = /^\s*=/.test(raw.slice(b.figure.end)) ? list[i + 2] : before && /^\s*(?:%|Prozent|percent)\s*\(\s*$/.test(raw.slice(before.figure.end, a.figure.pos)) ? before : undefined;
      verify(a, b, c, false);
      if (c && c.status === "derived" && b.value !== null) c.where = `${c.where}${t(` · denominator ${b.token}: ${b.where}`, ` · Nenner ${b.token}: ${b.where}`)}`;
    }
    for (const found of text.matchAll(/verhältnis|ratio of/g)) {
      const at = found.index ?? 0;
      const after = list.filter(result => result.figure.pos > at && !result.figure.percent);
      const a = after[0];
      const b = after[1];
      if (!a || !b || !/(?:^|[^\p{L}])(?:zum|zur|zu|to)(?![\p{L}])/u.test(text.slice(a.figure.end, b.figure.pos))) continue;
      verify(a, b, [...list].reverse().find(result => result.figure.percent && result.figure.pos < at) ?? list.find(result => result.figure.percent && result.figure.pos > b.figure.pos), true);
    }
  }

  // Fourth pass: «per <column word>» directly after a figure states a quotient of two column sums over the rows the figure is tied to.
  const columnsNamed = (word: string): number[] => {
    const out = new Set<number>();
    for (const form of [word, `${word}s`, `${word}e`, `${word}en`, `${word}n`]) for (const hit of scan(form).hits) out.add(hit.column);
    return [...out];
  };
  const rowsOfFigure = (figure: Figure): { rows: Set<number> | null; desc: string } => {
    const local = localOf(figure);
    if (local && local.bound !== null) return { rows: new Set([local.bound]), desc: rowName(local.bound) };
    const rows = local?.rows ?? null;
    return { rows, desc: rows ? t(`the ${rows.size} named row(s)`, `die ${rows.size} genannte(n) Zeile(n)`) : t(`all ${rowCount} rows`, `alle ${rowCount} Zeilen`) };
  };
  const good = (status: FigureStatus) => status === "exact" || status === "rounded" || status === "derived" || status === "context";
  for (const result of results) {
    if (result.figure.percent || result.status === "calc") continue;
    const per = /^\s?(?:[\p{L}µμ€$£°.]+\s)?(pro|je|per)\s+(\p{L}{3,})/iu.exec((sentences[result.figure.scope] ?? "").slice(result.figure.end));
    if (!per) continue;
    const below = columnsNamed(normal(per[2] as string));
    if (below.length !== 1) continue;
    const base = below[0] as number;
    const words = [...(localOf(result.figure)?.words ?? [])].filter(column => column !== base);
    const top = result.column !== undefined ? result.column : words.length === 1 ? (words[0] as number) : undefined;
    if (top === undefined || top === base) continue;
    const { rows, desc } = rowsOfFigure(result.figure);
    const divisor = columnSum(rows, base);
    if (!divisor) continue;
    const expected = columnSum(rows, top) / divisor;
    const way = t(`sum of «${columnName(top)}» divided by sum of «${columnName(base)}» over ${desc}`, `Summe «${columnName(top)}» geteilt durch Summe «${columnName(base)}» über ${desc}`);
    const hit = result.figure.readings.map(reading => near(reading, expected)).find(found => found !== null);
    if (hit) {
      if (!good(result.status)) { result.status = hit.exact ? "exact" : "rounded"; result.where = `${way} = ${formatNumber(expected)}${rounded(hit)}`; result.hint = ""; result.value = expected; }
      continue;
    }
    const was = good(result.status) ? result.where : "";
    result.status = "calc";
    result.where = t(`The reply says «${per[1]} ${per[2]}»: ${way} gives ${formatNumber(expected)}, not ${result.token}.`, `Die Antwort sagt «${per[1]} ${per[2]}»: ${way} ergibt ${formatNumber(expected)}, nicht ${result.token}.`);
    result.hint = was ? t(`The value itself is found as: ${was}`, `Der Wert selbst findet sich als: ${was}`) : "";
    result.value = null;
  }

  // Fifth pass: a rate the rules file declares is computed from its two columns, whatever the reply states, and then compared.
  for (const measure of rules?.measures ?? []) {
    const top = table.columns.indexOf(measure.numerator);
    const base = table.columns.indexOf(measure.denominator);
    const word = normal(measure.name);
    for (const [scope, list] of byScope) {
      const text = normal(sentences[scope] ?? "");
      const at = occurrences(text, word, true)[0];
      if (at === undefined) continue;
      for (const result of list) {
        if (!result.figure.percent || (place.get(result.figure) as number) < at) continue;
        const { rows, desc } = rowsOfFigure(result.figure);
        const divisor = columnSum(rows, base);
        if (!divisor) continue;
        const expected = (columnSum(rows, top) / divisor) * 100;
        const way = t(`rule «${measure.name}» = sum of «${measure.numerator}» / sum of «${measure.denominator}» over ${desc}`, `Regel «${measure.name}» = Summe «${measure.numerator}» / Summe «${measure.denominator}» über ${desc}`);
        const hit = result.figure.readings.map(reading => near(reading, expected)).find(found => found !== null);
        if (hit) { result.status = hit.exact ? "exact" : "rounded"; result.where = `${way} = ${formatNumber(expected)} %${rounded(hit)}`; result.hint = ""; result.value = null; continue; }
        const was = good(result.status) ? result.where : "";
        result.status = "calc";
        result.where = t(`${way} gives ${formatNumber(expected)} %, not ${result.token}.`, `${way} ergibt ${formatNumber(expected)} %, nicht ${result.token}.`);
        result.hint = was ? t(`The value itself is found as: ${was}`, `Der Wert selbst findet sich als: ${was}`) : "";
        result.value = null;
      }
    }
  }

  // Statements without a figure, in two written forms only: «no <column word>» and «<column word>-free».
  const statements: Statement[] = [];
  const numericWords = [...columnWords.filter(({ column }) => numeric[column]).map(({ word, column }) => ({ part: word, column })), ...columnParts.filter(({ column }) => numeric[column])];
  const columnOfWord = (word: string, compound: boolean): number | null => {
    const out = new Set<number>();
    for (const { part, column } of numericWords) {
      if (word === part || (part.length >= 4 && word.startsWith(part) && word.length - part.length <= 3) || (word.length >= 4 && part.startsWith(word) && part.length - word.length <= 2)) out.add(column);
      else if (compound && part.length >= 5 && (word.startsWith(part) || word.endsWith(part))) out.add(column);
    }
    return out.size === 1 ? ([...out][0] as number) : null;
  };
  const EVERY = /(?:^|[^\p{L}])(?:alle[nrsm]?|sämtliche[nrsm]?|jede[nrsm]?|überall|ausnahmslos|durchwegs|stets|immer|nirgends|all|every|each|always|nowhere)(?![\p{L}])/u;
  const DENIED = /(?:^|[^\p{L}])(?:nicht|not|kaum|nie|niemals|never|kein\p{L}{0,2}|no)\s+(?:\p{L}+\s+){0,2}$/u;
  const ONLYWORD = /(?:^|[^\p{L}])(nur|ausschliesslich|ausschließlich|einzig|allein|lediglich|only|solely|exclusively)\s+(?:(?:in|im|bei|für|der|die|das|den|dem|at|for|the)\s+){0,2}$/u;
  sentences.forEach((raw, index) => {
    if (statements.length >= DATA_LIMITS.statements || scopes[index] !== raw || /\?\s*$/.test(raw)) return;
    const found = scan(raw);
    const text = found.text;
    const claims: { at: number; words: string; column: number }[] = [];
    for (const none of text.matchAll(/(?<![\p{L}])(?:kein(?:e[nrms]?)?|no)\s+((?:\p{L}+\s+)?)(\p{L}+)/gu)) {
      const first = (none[1] ?? "").trim();
      const column = (first ? columnOfWord(first, false) : null) ?? columnOfWord(none[2] as string, false);
      // «kein Warenwert hinterlegt» speaks of an empty cell, not of a 0; a column with empty cells is left to the «without <column>» reading.
      const rest = text.slice((none.index ?? 0) + none[0].length);
      if (column !== null && !(emptyRows[column] as Set<number>).size && !/^\s*\d/.test(rest) && !/^\s+(?:hinterlegt|angegeben|erfasst|vorhanden|eingetragen|bekannt|recorded|given|entered|available|known)(?![\p{L}])/u.test(rest)) claims.push({ at: none.index ?? 0, words: none[0], column });
    }
    for (const free of text.matchAll(/(?<![\p{L}])(\p{L}{4,}?)(?:frei|los|free)(?![\p{L}])/gu)) {
      const column = columnOfWord((free[1] as string).replace(/-$/, ""), true);
      if (column !== null && !DENIED.test(text.slice(Math.max(0, (free.index ?? 0) - 40), free.index ?? 0))) claims.push({ at: free.index ?? 0, words: free[0], column });
    }
    for (const claim of claims) {
      const low = text.lastIndexOf(";", claim.at) + 1;
      const end = text.indexOf(";", claim.at);
      const high = end < 0 ? text.length + 1 : end;
      const named = select(filtersFrom(found, low, high).by, new Set(), false).rows;
      if (!named && !EVERY.test(text.slice(low, high))) continue;
      const rows = named ? [...named] : table.rows.map((_, row) => row);
      if (!rows.length) continue;
      const over = named ? t(`the ${rows.length} named row(s)`, `die ${rows.length} genannte(n) Zeile(n)`) : t(`all ${rowCount} rows`, `alle ${rowCount} Zeilen`);
      const other = rows.filter(row => { const value = ((table.rows[row] as Cell[])[claim.column] as Cell).value; return value !== null && Math.abs(value) > 1e-9; });
      const empty = rows.filter(row => ((table.rows[row] as Cell[])[claim.column] as Cell).value === null).length;
      const head = t(`column «${columnName(claim.column)}» over ${over}`, `Spalte «${columnName(claim.column)}» über ${over}`);
      const line = scopeLines[index] as number;
      if (other.length) {
        const first = other[0] as number;
        statements.push({ text: claim.words, line, status: "contradicted", where: t(`${head}: ${other.length} row(s) hold a value other than 0, first ${cellWhere(first, claim.column)} = ${formatNumber(((table.rows[first] as Cell[])[claim.column] as Cell).value as number)}.`, `${head}: ${other.length} Zeile(n) mit einem Wert ungleich 0, zuerst ${cellWhere(first, claim.column)} = ${formatNumber(((table.rows[first] as Cell[])[claim.column] as Cell).value as number)}.`) });
      } else if (empty) statements.push({ text: claim.words, line, status: "unverifiable", where: t(`${head}: ${empty} cell(s) are empty; an empty cell is not a 0.`, `${head}: ${empty} Zelle(n) sind leer; eine leere Zelle ist keine 0.`) });
      else {
        // «Nur Süd ist kostenfrei»: an exclusivity word directly before a named row also says that no other row holds a 0.
        const exclusive = named ? found.marks.filter(mark => mark.at >= low && mark.at < high).map(mark => ONLYWORD.exec(text.slice(Math.max(0, mark.at - 32), mark.at))).find(hit => hit !== null) : undefined;
        const rest = exclusive ? table.rows.map((_, row) => row).filter(row => !(named as Set<number>).has(row)) : [];
        const zero = rest.filter(row => { const value = ((table.rows[row] as Cell[])[claim.column] as Cell).value; return value !== null && Math.abs(value) <= 1e-9; });
        const blank = rest.filter(row => ((table.rows[row] as Cell[])[claim.column] as Cell).value === null).length;
        if (exclusive && zero.length) statements.push({ text: claim.words, line, status: "contradicted", where: t(`${head}: every value is 0, but the sentence says «${exclusive[1]}» and ${zero.length} other row(s) hold 0 as well, first ${cellWhere(zero[0] as number, claim.column)}.`, `${head}: jeder Wert ist 0, der Satz sagt aber «${exclusive[1]}» und ${zero.length} weitere Zeile(n) enthalten ebenfalls 0, zuerst ${cellWhere(zero[0] as number, claim.column)}.`) });
        else if (exclusive && blank) statements.push({ text: claim.words, line, status: "unverifiable", where: t(`${head}: every value is 0; the sentence says «${exclusive[1]}» and ${blank} cell(s) of other rows are empty; an empty cell is not a 0.`, `${head}: jeder Wert ist 0; der Satz sagt «${exclusive[1]}» und ${blank} Zelle(n) anderer Zeilen sind leer; eine leere Zelle ist keine 0.`) });
        else statements.push({ text: claim.words, line, status: "confirmed", where: t(`${head}: every value is 0.`, `${head}: jeder Wert ist 0.`) });
      }
    }
  });

  const replyText = normal(reply);
  const watch = (rules?.watch ?? []).flatMap(({ column, value }) => {
    const index = table.columns.indexOf(column);
    const count = table.rows.filter(row => normal((row[index] as Cell).text) === normal(value)).length;
    return count && !names(replyText, normal(value)) ? [t(`Column «${column}» holds «${value}» in ${count} row(s); the reply does not name it.`, `Spalte «${column}» enthält «${value}» in ${count} Zeile(n); die Antwort nennt es nicht.`)] : [];
  });
  const notices: string[] = [];
  const statedValues = results.filter(result => result.value !== null).map(result => Math.abs(result.value as number));
  const unnamed = table.rows.filter(row => {
    const negatives = row.map(cell => cell.value).filter((value): value is number => value !== null && value < 0);
    return negatives.length > 0 && !negatives.some(value => statedValues.some(stated => Math.abs(Math.abs(value) - stated) < 1e-9));
  }).length;
  if (unnamed) notices.push(t(`${unnamed} data row(s) hold a negative value that does not appear in the reply. Whether that matters is for a person to judge.`, `${unnamed} Datenzeile(n) enthalten einen negativen Wert, der in der Antwort nicht vorkommt. Ob das von Belang ist, beurteilt ein Mensch.`));

  // Totals the person declared: the number the document states against the sum of its column. Nothing is guessed from key names.
  const allRows = !table.notes.some(note => note.startsWith("Only the first"));
  const totals = checkTotals((rules?.totals ?? []).map(rule => {
    const at = table.columns.indexOf(rule.column);
    const filter = rule.where ? { at: table.columns.indexOf(rule.where.column), value: normal(rule.where.value) } : null;
    const rows = filter ? table.rows.filter(row => normal((row[filter.at] as Cell).text) === filter.value) : table.rows;
    return { rule, stated: ((table.outside ?? []).find(entry => entry.path === rule.total) as { value: number }).value, cells: rows.map(row => (row[at] as Cell).value), allRows };
  }), formatNumber, lang);
  // A period table the person declared: each row against its stated total, and declared sums of rows in every column.
  const matrix = rules?.matrix ? checkMatrix(rules.matrix, table.columns, fullRows, allRows, formatNumber, lang) : [];
  // A statement with rate and base the person declared: each such line recomputed, and declared sums of lines.
  const rated = rules?.rates ? checkRates(rules.rates, table.columns, fullRows, allRows, formatNumber, lang) : { results: [], plain: 0 };
  const rates = rated.results;
  // A summary line the person declared: each named column against the sum of the lines above it.
  const footed = footRule ? checkFooter(footRule, table.columns, table.rows, fullRows[fullRows.length - 1] as Cell[], allRows, formatNumber, lang) : { results: [], undeclared: [] };
  const footer = footed.results;
  const counts = { exact: 0, rounded: 0, derived: 0, context: 0, "not-found": 0, "other-row": 0, "other-column": 0, calc: 0, figures: results.length, skipped: skipped.length, watch: watch.length, statements: statements.length, contradicted: statements.filter(statement => statement.status === "contradicted").length, totals: totals.length, totalsDiffer: totals.filter(total => total.status === "contradicted").length, matrix: matrix.length, matrixDiffer: matrix.filter(entry => entry.status === "contradicted").length, rates: rates.length, ratesDiffer: rates.filter(entry => entry.status === "contradicted").length, ratesPlain: rated.plain, footer: footer.length, footerDiffer: footer.filter(entry => entry.status === "contradicted").length };
  for (const result of results) counts[result.status]++;
  const findings = counts["not-found"] + counts["other-row"] + counts["other-column"] + counts.calc + watch.length + statements.filter(statement => statement.status === "contradicted").length + counts.totalsDiffer + counts.matrixDiffer + counts.ratesDiffer + counts.footerDiffer;
  const shown = results.map(({ token, line, status, where, hint }) => ({ token, line, status, where, hint }));
  const replyHash = sha(reply.replace(/\r\n/g, "\n").trim());
  // What was not compared is named, never folded into a pass: a missing basis is neither a match nor a difference.
  const open: string[] = [];
  const confirmed = statements.filter(statement => statement.status === "confirmed").length;
  const unverifiable = statements.filter(statement => statement.status === "unverifiable").length;
  if (!results.length && !confirmed && !totals.some(total => total.status === "confirmed") && !matrix.some(entry => entry.status === "confirmed") && !rates.some(entry => entry.status === "confirmed") && !footer.some(entry => entry.status === "confirmed")) open.push(t("The reply carries no figure and no statement that could be compared with the data.", "Die Antwort enthält keine Zahl und keine Aussage, die sich mit den Daten vergleichen liess."));
  if (unverifiable) open.push(t(`${unverifiable} statement(s) without a figure meet empty cells; an empty cell is not a 0.`, `${unverifiable} Aussage(n) ohne Zahl treffen auf leere Zellen; eine leere Zelle ist keine 0.`));
  // A found value settles only the value. What the words around it claim beyond it is named as not compared, never passed over.
  const NEGATED = /(?:^|[^\p{L}])(nicht|keine[nrms]?|kein|nie|niemals|not|never)\s+(?:(?:genau|exakt|ganz|exactly|quite)\s+)?(?:(?:CHF|EUR|USD|GBP|Fr\.|SFr\.|€|\$|£)\s?)?$/iu;
  const COMPARED = /(?:^|[^\p{L}])(mehr als|weniger als|mindestens|höchstens|knapp unter|knapp über|more than|less than|fewer than|at least|at most)\s+(?:(?:CHF|EUR|USD|GBP|Fr\.|SFr\.|€|\$|£)\s?)?$/iu;
  const SUBUNIT = /^(?:rappen|rp|cents?|ct|pence|penny)$/;
  const SUBJECT = /^(?:(?:[Ii]n|[Ii]m|[Bb]ei|[Ff]ür|[Aa]t|[Ff]or)\s+)?(\p{Lu}[\p{L}-]{1,40})\s+(?:hatte[n]?|hat|haben|verzeichnete[n]?|meldete[n]?|zählte[n]?|erreichte[n]?|erzielte[n]?|gab|gibt|kam|kamen|lag|lagen|had|has|have|recorded|reported|reached|counted)(?![\p{L}])/u;
  const NOSUBJECT = new Set(["es", "sie", "er", "wir", "man", "das", "dies", "diese", "dieser", "dieses", "alle", "jede", "jeder", "jedes", "beide", "davon", "dabei", "damit", "dort", "hier", "zudem", "insgesamt", "gesamthaft", "total", "it", "they", "he", "she", "we", "there", "this", "that", "these", "those", "all", "each", "both", "overall"]);
  const knownWord = (word: string) => labels.has(word) || inflected.has(word) || variantsOf(word).length > 0 || columnWords.some(entry => entry.word === word || entry.word.startsWith(word) || word.startsWith(entry.word)) || columnParts.some(entry => entry.part === word || word.startsWith(entry.part)) || [...labels.keys()].some(key => key.split(" ").includes(word));
  const line = (result: (typeof results)[number]) => `«${result.token}» (${t("reply line", "Antwortzeile")} ${result.line})`;
  const periodWords = new Set<string>();
  for (const result of results) {
    if (!good(result.status)) continue;
    const sentence = sentences[result.figure.scope] ?? "";
    const before = sentence.slice(0, result.figure.pos);
    const denied = NEGATED.exec(before);
    const compared = denied ? null : COMPARED.exec(before);
    if (denied) open.push(t(`${line(result)} stands after «${denied[1]}»: the value was found in the data, the denial was not compared.`, `${line(result)} steht nach «${denied[1]}»: Der Wert wurde in den Daten gefunden, die Verneinung wurde nicht verglichen.`));
    if (compared) open.push(t(`${line(result)} stands after «${compared[1]}»: the value was found in the data, the comparison was not recomputed.`, `${line(result)} steht nach «${compared[1]}»: Der Wert wurde in den Daten gefunden, der Vergleich wurde nicht nachgerechnet.`));
    if (SUBUNIT.test(unitName(result.figure.unit)) && result.column !== undefined && !unitName(columnName(result.column)).includes(unitName(result.figure.unit))) open.push(t(`${line(result)} is written with «${result.figure.unit}»; column «${columnName(result.column)}» names no such unit, so the unit was not compared.`, `${line(result)} ist mit «${result.figure.unit}» geschrieben; Spalte «${columnName(result.column)}» nennt keine solche Einheit, die Einheit wurde also nicht verglichen.`));
    if (result.incompleteSum) open.push(t(`${line(result)} equals a column sum that leaves out ${result.incompleteSum} empty cell(s); an empty cell is not a 0.`, `${line(result)} entspricht einer Spaltensumme, bei der ${result.incompleteSum} leere Zelle(n) fehlen; eine leere Zelle ist keine 0.`));
    // «Ost hatte 8 Tests»: the sentence opens with a name the data does not hold, and the value was found in some row.
    if (result.cell && keyColumn.some(Boolean)) {
      const info = scopeInfo(result.figure.scope);
      const local = localOf(result.figure);
      const subject = SUBJECT.exec(sentence.trim())?.[1];
      const word = subject ? normal(subject) : "";
      if (word && info.rows === null && !local?.labelled && (info.attempts[0] as Selection).rows === null && !NOSUBJECT.has(word) && !knownWord(word)) open.push(t(`${line(result)}: the sentence opens with «${subject}», which the data does not hold as a value; the row the figure was found in is not the one the sentence names.`, `${line(result)}: Der Satz beginnt mit «${subject}», das in den Daten nicht als Wert vorkommt; die Zeile der Fundstelle ist nicht die, die der Satz nennt.`));
    }
    // A month or quarter in the sentence of a found figure, while the data has no date column to select rows by.
    if (dateColumn < 0 && !dated.some(Boolean)) {
      const text = normal(sentence);
      for (const found of [...text.matchAll(MONTH), ...text.matchAll(QUARTER)]) {
        const name = (found[1] as string | undefined) ?? "";
        if (name === "may" && !found[2]) continue;
        if (name && knownWord(name)) continue;
        periodWords.add(found[0]);
      }
    }
  }
  if (periodWords.size) open.push(t(`The reply names a period (${[...periodWords].slice(0, 5).map(word => `«${word}»`).join(", ")}); the data has no date column, so no figure was restricted to it.`, `Die Antwort nennt einen Zeitraum (${[...periodWords].slice(0, 5).map(word => `«${word}»`).join(", ")}); die Daten haben keine Datumsspalte, keine Zahl wurde also darauf eingeschränkt.`));
  if (!complete) open.push(t("The reply or the data was not read in full; the part beyond the limit was not compared.", "Die Antwort oder die Daten wurden nicht vollständig gelesen; der Teil jenseits der Grenze wurde nicht verglichen."));
  const openTotals = totals.filter(total => total.status === "unverifiable").length;
  if (openTotals) open.push(t(`${openTotals} declared total(s) could not be recomputed.`, `${openTotals} erklärte Summe(n) liessen sich nicht nachrechnen.`));
  const openMatrix = matrix.filter(entry => entry.status === "unverifiable").length;
  if (openMatrix) open.push(t(`${openMatrix} row(s) or declared sum(s) of the matrix could not be recomputed.`, `${openMatrix} Zeile(n) oder erklärte Summe(n) der Matrix liessen sich nicht nachrechnen.`));
  const openRates = rates.filter(entry => entry.status === "unverifiable").length;
  if (openRates) open.push(t(`${openRates} line(s) or declared sum(s) of the rate statement could not be recomputed.`, `${openRates} Zeile(n) oder erklärte Summe(n) der Satzrechnung liessen sich nicht nachrechnen.`));
  const openFooter = footer.filter(entry => entry.status === "unverifiable").length;
  if (openFooter) open.push(t(`${openFooter} column(s) of the declared summary line could not be recomputed.`, `${openFooter} Spalte(n) der erklärten Summenzeile liessen sich nicht nachrechnen.`));
  if (footed.undeclared.length) open.push(t(`The summary line holds a number in ${footed.undeclared.map(name => `«${name}»`).join(", ")} that "footer" does not name; it was not compared.`, `Die Summenzeile enthält eine Zahl in ${footed.undeclared.map(name => `«${name}»`).join(", ")}, die "footer" nicht nennt; sie wurde nicht verglichen.`));
  if (footRule) notices.push(t(`The last line («${footRule.row}») was declared as the summary line: it is not counted as a data line and was recomputed from the ${rowCount} lines above it.`, `Die letzte Zeile («${footRule.row}») wurde als Summenzeile erklärt: Sie zählt nicht als Datenzeile und wurde aus den ${rowCount} Zeilen darüber nachgerechnet.`));
  // No declaration: a last line that equals the sum above it was read as a data line and is counted twice in every column sum. Named, never left out on a guess.
  const shaped = rules?.footer || !allRows ? [] : footerShape(table.columns, table.rows);
  if (shaped.length) open.push(t(`The last line (data row ${rowCount}) equals the sum of all lines above it in ${shaped.map(name => `«${name}»`).join(", ")}. It was read as a data line, so column sums count it twice; whether it is a summary line is an assumption. Declare it in the rules file with "footer": {"label": …, "row": …, "columns": […]}, or with "footer": "none" if it is a data line.`, `Die letzte Zeile (Datenzeile ${rowCount}) entspricht in ${shaped.map(name => `«${name}»`).join(", ")} der Summe aller Zeilen darüber. Sie wurde als Datenzeile gelesen, Spaltensummen zählen sie also doppelt; ob sie eine Summenzeile ist, ist eine Annahme. Erklären Sie sie in der Regeldatei mit "footer": {"label": …, "row": …, "columns": […]} oder mit "footer": "none", wenn sie eine Datenzeile ist.`));
  // Lines above the table: a recognised header is an assumption and stays open; a declared one is the person's statement and gets a notice.
  if (table.above && !table.above.declared) open.push(t(`${table.above.lines} line(s) above the table were not compared. Line ${table.above.header} was read as the header because most lines below it have the same number of cells; that is an assumption. Declare it with --header ${table.above.header} when it is right.`, `${table.above.lines} Zeile(n) über der Tabelle wurden nicht verglichen. Zeile ${table.above.header} wurde als Kopfzeile gelesen, weil die meisten Zeilen darunter gleich viele Zellen haben; das ist eine Annahme. Erklären Sie sie mit --header ${table.above.header}, wenn sie stimmt.`));
  if (table.above?.declared) notices.push(t(`${table.above.lines} line(s) above the declared header (line ${table.above.header}) are not part of the table and were not compared.`, `${table.above.lines} Zeile(n) über der erklärten Kopfzeile (Zeile ${table.above.header}) gehören nicht zur Tabelle und wurden nicht verglichen.`));
  // Nested data: every part that was not read is named. A figure that stands only there is reported as not found in what was read.
  for (const entry of table.unread ?? []) open.push(lang === "de" ? entry.de : entry.en);
  const declared = new Set((rules?.totals ?? []).map(rule => rule.total));
  const loose = (table.outside ?? []).filter(entry => !declared.has(entry.path)).map(entry => entry.path);
  if (loose.length) {
    const named = `${loose.slice(0, 5).map(path => `«${path}»`).join(", ")}${loose.length > 5 ? ", …" : ""}`;
    open.push(t(`${loose.length} number(s) outside the list were not compared: ${named}. A total among them is recomputed only when the rules file declares it under "totals".`, `${loose.length} Zahl(en) ausserhalb der Liste wurden nicht verglichen: ${named}. Eine Summe darunter wird nur nachgerechnet, wenn die Regeldatei sie unter "totals" erklärt.`));
  }
  const status = findings ? "findings" : open.length ? "not-checkable" : "no-finding";
  const code = sha(JSON.stringify([DATA_FORMAT, hashes.data, replyHash, hashes.rules, status, complete, shown.map(f => [f.token, f.line, f.status]), watch.length, statements.map(f => [f.text, f.line, f.status]), totals.map(f => [f.total, f.column, f.status]), matrix.map(f => [f.kind, f.name, f.status]), rates.map(f => [f.kind, f.name, f.status]), footer.map(f => [f.column, f.status]), shaped, table.above ? [table.above.header, table.above.lines, table.above.declared] : null, table.list ?? null, open.length])).slice(0, 16);
  return {
    format: DATA_FORMAT, status, open, complete,
    data: { sha256: hashes.data, kind: table.kind, rows: rowCount, columns: table.columns, list: table.list ?? null, above: table.above ?? null },
    reply: { sha256: replyHash, characters: reply.length },
    rules: { sha256: hashes.rules, terms: rules?.terms.length ?? 0, watch: rules?.watch.length ?? 0, measures: rules?.measures.length ?? 0 },
    counts, figures: shown, totals, matrix, rates, footer, statements, watch, notices, skipped, notes, code, truthCertified: false,
    boundary: say(lang, DATA_BOUNDARY, DATA_BOUNDARY_DE),
  };
}

/** Reads the three texts and runs the check. Hashes are taken over the texts exactly as passed. */
export function checkData(dataText: string, reply: string, rulesText: string | null, lang: DataLang, path = "", header?: number): DataReport {
  const table = parseTable(dataText, { nested: true, path, preamble: true, ...(header === undefined ? {} : { header }) });
  let rules: DataRules | null = null;
  if (rulesText !== null) {
    let parsed: unknown;
    try { parsed = JSON.parse(rulesText); } catch { throw new Error("Rules file is not JSON."); }
    rules = parseRules(parsed, table);
  }
  return checkFigures(table, reply, rules, lang, { data: sha(dataText), rules: rulesText === null ? null : sha(rulesText) });
}

const MARK: Record<FigureStatus, string> = { exact: "✓", rounded: "≈", derived: "∑", context: "◐", "not-found": "✗", "other-row": "✗", "other-column": "✗", calc: "✗" };
/** Lines for the terminal: the receipt block first, then one line per figure. Plain text, no colour. */
export function renderData(report: DataReport, version: string, lang: DataLang): string {
  const t = (en: string, de: string) => say(lang, en, de);
  const c = report.counts;
  const wrong = c["not-found"] + c["other-row"] + c["other-column"] + c.calc;
  const label: Record<FigureStatus, string> = {
    exact: t("found", "gefunden"), rounded: t("found, rounded", "gefunden, gerundet"), derived: t("computed from figures of the reply", "aus Zahlen der Antwort berechnet"), context: t("found with a restriction stated elsewhere in the reply", "gefunden mit einer Einschränkung von anderer Stelle der Antwort"),
    "not-found": t("NOT FOUND", "NICHT GEFUNDEN"), "other-row": t("OTHER ROW", "ANDERE ZEILE"), "other-column": t("OTHER COLUMN", "ANDERE SPALTE"), calc: t("STATED CALCULATION GIVES ANOTHER VALUE", "GENANNTER RECHENWEG ERGIBT ETWAS ANDERES"),
  };
  const lines = [
    report.status === "findings"
      ? t(`🔴 TRONM · Data check · ${wrong + c.watch + c.contradicted + c.totalsDiffer + c.matrixDiffer + c.ratesDiffer + c.footerDiffer} finding(s) · read each one`, `🔴 TRONM · Datenprüfung · ${wrong + c.watch + c.contradicted + c.totalsDiffer + c.matrixDiffer + c.ratesDiffer + c.footerDiffer} Befund(e) · jeden lesen`)
      : report.status === "not-checkable"
        ? (c.figures || c.statements
          ? t(`🟡 TRONM · Data check · not checkable in ${report.open.length} point(s) · nothing differs in what was compared · not a pass`, `🟡 TRONM · Datenprüfung · in ${report.open.length} Punkt(en) nicht prüfbar · im Verglichenen weicht nichts ab · keine Freigabe`)
          : t("🟡 TRONM · Data check · not checkable · the reply carries no figure to compare · not a pass", "🟡 TRONM · Datenprüfung · nicht prüfbar · die Antwort enthält keine vergleichbare Zahl · keine Freigabe"))
        : t("🟢 TRONM · Data check · every figure found in the data · data and meaning unchecked", "🟢 TRONM · Datenprüfung · jede Zahl in den Daten gefunden · Daten und Aussage ungeprüft"),
    t(`TRONM data check [${report.format}] · ${version}`, `TRONM-Datenprüfung [${report.format}] · ${version}`),
    t(`Data: ${report.data.sha256.slice(0, 12)} · ${report.data.rows} rows · ${report.data.columns.length} columns · ${report.complete ? "read in full" : "NOT read in full"}`, `Daten: ${report.data.sha256.slice(0, 12)} · ${report.data.rows} Zeilen · ${report.data.columns.length} Spalten · ${report.complete ? "vollständig gelesen" : "NICHT vollständig gelesen"}`),
    t(`Reply: ${report.reply.sha256.slice(0, 12)} · ${report.reply.characters} characters`, `Antwort: ${report.reply.sha256.slice(0, 12)} · ${report.reply.characters} Zeichen`),
    t(`Figures: ${c.figures} · ${c.exact} found · ${c.rounded} rounded · ${c.derived} computed · ${c.context} with a restriction from elsewhere · ${wrong} without a match · ${c.skipped} set aside (dates, list numbers, parts of names)`, `Zahlen: ${c.figures} · ${c.exact} gefunden · ${c.rounded} gerundet · ${c.derived} berechnet · ${c.context} mit Einschränkung von anderer Stelle · ${wrong} ohne Treffer · ${c.skipped} ausgenommen (Datum, Listennummern, Namensteile)`),
    report.rules.sha256 ? t(`Rules: ${report.rules.sha256.slice(0, 12)} · ${report.rules.terms} term(s) · ${report.rules.measures} measure(s) · ${report.rules.watch} value(s) to name · ${c.watch} not named`, `Regeln: ${report.rules.sha256.slice(0, 12)} · ${report.rules.terms} Begriff(e) · ${report.rules.measures} Kennzahl(en) · ${report.rules.watch} zu nennende(r) Wert(e) · ${c.watch} nicht genannt`) : t("Rules: none passed", "Regeln: keine übergeben"),
    ...(report.data.list ? [t(`List read: «${report.data.list}»`, `Gelesene Liste: «${report.data.list}»`)] : []),
    ...(c.totals ? [t(`Totals: ${c.totals} declared · ${c.totals - c.totalsDiffer - report.totals.filter(total => total.status === "unverifiable").length} add up · ${c.totalsDiffer} differ · ${report.totals.filter(total => total.status === "unverifiable").length} not checkable`, `Summen: ${c.totals} erklärt · ${c.totals - c.totalsDiffer - report.totals.filter(total => total.status === "unverifiable").length} gehen auf · ${c.totalsDiffer} weichen ab · ${report.totals.filter(total => total.status === "unverifiable").length} nicht prüfbar`)] : []),
    ...(c.matrix ? [t(`Matrix: ${c.matrix} row(s) and declared sum(s) · ${report.matrix.filter(entry => entry.status === "confirmed").length} add up · ${c.matrixDiffer} differ · ${report.matrix.filter(entry => entry.status === "unverifiable").length} not checkable`, `Matrix: ${c.matrix} Zeile(n) und erklärte Summe(n) · ${report.matrix.filter(entry => entry.status === "confirmed").length} gehen auf · ${c.matrixDiffer} weichen ab · ${report.matrix.filter(entry => entry.status === "unverifiable").length} nicht prüfbar`)] : []),
    ...(c.rates || c.ratesPlain ? [t(`Rates: ${c.rates} line(s) and declared sum(s) · ${report.rates.filter(entry => entry.status === "confirmed").length} add up · ${c.ratesDiffer} differ · ${report.rates.filter(entry => entry.status === "unverifiable").length} not checkable · ${c.ratesPlain} line(s) without rate and base not recomputed`, `Sätze: ${c.rates} Zeile(n) und erklärte Summe(n) · ${report.rates.filter(entry => entry.status === "confirmed").length} gehen auf · ${c.ratesDiffer} weichen ab · ${report.rates.filter(entry => entry.status === "unverifiable").length} nicht prüfbar · ${c.ratesPlain} Zeile(n) ohne Satz und Basis nicht nachgerechnet`)] : []),
    ...(c.footer ? [t(`Summary line: ${c.footer} column(s) declared · ${report.footer.filter(entry => entry.status === "confirmed").length} add up · ${c.footerDiffer} differ · ${report.footer.filter(entry => entry.status === "unverifiable").length} not checkable`, `Summenzeile: ${c.footer} Spalte(n) erklärt · ${report.footer.filter(entry => entry.status === "confirmed").length} gehen auf · ${c.footerDiffer} weichen ab · ${report.footer.filter(entry => entry.status === "unverifiable").length} nicht prüfbar`)] : []),
    ...(report.data.above ? [t(`Header: line ${report.data.above.header} (${report.data.above.declared ? "declared" : "recognised, not declared"}) · ${report.data.above.lines} line(s) above it not compared`, `Kopfzeile: Zeile ${report.data.above.header} (${report.data.above.declared ? "erklärt" : "erkannt, nicht erklärt"}) · ${report.data.above.lines} Zeile(n) darüber nicht verglichen`)] : []),
    `Code: ${report.code}`,
    t("Evidence: the same three files give the same code again. It binds this result to them; it is not a statement that the data or the reply is right.", "Nachweis: Dieselben drei Dateien ergeben erneut denselben Code. Er bindet dieses Ergebnis an sie; er sagt nicht, dass Daten oder Antwort stimmen."),
    "",
  ];
  for (const figure of report.figures) lines.push(`${MARK[figure.status]} ${figure.token} · ${t("reply line", "Antwortzeile")} ${figure.line} · ${label[figure.status]} · ${figure.where}${figure.hint ? ` ${figure.hint}` : ""}`);
  for (const entry of report.statements) lines.push(`${entry.status === "confirmed" ? "✓" : entry.status === "contradicted" ? "✗" : "?"} «${entry.text}» · ${t("reply line", "Antwortzeile")} ${entry.line} · ${entry.status === "confirmed" ? t("statement without a figure, matches the data", "Aussage ohne Zahl, stimmt mit den Daten überein") : entry.status === "contradicted" ? t("STATEMENT WITHOUT A FIGURE CONTRADICTS THE DATA", "AUSSAGE OHNE ZAHL WIDERSPRICHT DEN DATEN") : t("statement without a figure, not checkable", "Aussage ohne Zahl, nicht prüfbar")} · ${entry.where}`);
  for (const entry of report.totals) lines.push(`${entry.status === "confirmed" ? "∑" : entry.status === "contradicted" ? "✗" : "?"} ${entry.status === "confirmed" ? t("total adds up", "Summe geht auf") : entry.status === "contradicted" ? t("TOTAL DIFFERS", "SUMME WEICHT AB") : t("total not checkable", "Summe nicht prüfbar")} · ${entry.where}`);
  // Rows that add up are counted in the block above; only what differs or stays open gets a line, sums always.
  const listed = report.matrix.filter(entry => entry.kind === "sum" || entry.status !== "confirmed");
  for (const entry of listed.slice(0, MATRIX_LIMITS.shown)) lines.push(`${entry.status === "confirmed" ? "∑" : entry.status === "contradicted" ? "✗" : "?"} ${entry.status === "confirmed" ? t("matrix adds up", "Matrix geht auf") : entry.status === "contradicted" ? t("MATRIX DIFFERS", "MATRIX WEICHT AB") : t("matrix not checkable", "Matrix nicht prüfbar")} · ${entry.where}`);
  if (listed.length > MATRIX_LIMITS.shown) lines.push(`· ${t(`${listed.length - MATRIX_LIMITS.shown} further matrix line(s) are in the --json output.`, `${listed.length - MATRIX_LIMITS.shown} weitere Matrix-Zeile(n) stehen in der Ausgabe mit --json.`)}`);
  for (const entry of report.rates.slice(0, RATE_LIMITS.shown)) lines.push(`${entry.status === "confirmed" ? "∑" : entry.status === "contradicted" ? "✗" : "?"} ${entry.status === "confirmed" ? t("rate adds up", "Satzrechnung geht auf") : entry.status === "contradicted" ? t("RATE CALCULATION DIFFERS", "SATZRECHNUNG WEICHT AB") : t("rate not checkable", "Satzrechnung nicht prüfbar")} · ${entry.where}`);
  if (report.rates.length > RATE_LIMITS.shown) lines.push(`· ${t(`${report.rates.length - RATE_LIMITS.shown} further rate line(s) are in the --json output.`, `${report.rates.length - RATE_LIMITS.shown} weitere Satz-Zeile(n) stehen in der Ausgabe mit --json.`)}`);
  for (const entry of report.footer) lines.push(`${entry.status === "confirmed" ? "∑" : entry.status === "contradicted" ? "✗" : "?"} ${entry.status === "confirmed" ? t("summary line adds up", "Summenzeile geht auf") : entry.status === "contradicted" ? t("SUMMARY LINE DIFFERS", "SUMMENZEILE WEICHT AB") : t("summary line not checkable", "Summenzeile nicht prüfbar")} · ${entry.where}`);
  for (const entry of report.watch) lines.push(`✗ ${t("NOT NAMED", "NICHT GENANNT")} · ${entry}`);
  for (const entry of report.open) lines.push(`? ${t("NOT CHECKABLE", "NICHT PRÜFBAR")} · ${entry}`);
  for (const entry of report.notices) lines.push(`· ${t("Notice", "Hinweis")}: ${entry}`);
  return lines.join("\n");
}

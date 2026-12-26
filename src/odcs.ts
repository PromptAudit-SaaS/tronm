/**
 * Data contracts for `tronm data`: reads one contract in the layout of the Open Data Contract Standard (v3, YAML subset or JSON)
 * and compares what it declares per column with one data file: presence, logical type, required, unique, key and value limits.
 * The contract is the person's statement. A file that conforms to it is not thereby right, and parts this reader does not
 * evaluate (quality rules, patterns, nested types) are listed as not checked instead of being passed over.
 */
import { createHash } from "node:crypto";
import { parseTable, type DataLang, type Table } from "./data";
import { footerShape } from "./footer";

export const ODCS_FORMAT = "tronm-odcs-2";
export const ODCS_LIMITS = { bytes: 262_144, depth: 12, properties: 100, examples: 5, definition: 240 } as const;
export const ODCS_BOUNDARY = "The contract is your own declaration; it was read, not judged. Local code compared each declared column with the data file: present, logical type, required, unique, key and numeric or length limits. Not checked: whether the contract describes the business correctly, whether the data itself is right, and every part named under \"not checked\" (quality rules, patterns, formats, nested types, other schema objects). Conforming to a contract is not correctness.";
export const ODCS_BOUNDARY_DE = "Der Vertrag ist Ihre eigene Angabe; er wurde gelesen, nicht beurteilt. Lokaler Code hat jede deklarierte Spalte mit der Datendatei verglichen: vorhanden, logischer Typ, Pflichtfeld, eindeutig, Schlüssel sowie Zahlen- und Längengrenzen. Nicht geprüft: ob der Vertrag das Geschäft richtig beschreibt, ob die Daten selbst stimmen, und jeder unter «nicht geprüft» genannte Teil (Qualitätsregeln, Muster, Formate, verschachtelte Typen, weitere Schemaobjekte). Vertragstreue ist keine Richtigkeit.";

type Line = { indent: number; text: string; n: number };
const fail = (n: number, why: string): never => { throw new Error(`Contract line ${n}: ${why}`); };

/** Removes a trailing comment; a # inside quotes stays. */
function stripComment(raw: string): string {
  let quote = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] as string;
    if (quote) { if (ch === "\\" && quote === '"') i++; else if (ch === quote) quote = ""; }
    else if (ch === '"' || ch === "'") { if (i === 0 || /[\s:[,-]/.test(raw[i - 1] as string)) quote = ch; }
    else if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1] as string))) return raw.slice(0, i);
  }
  return raw;
}

function scalar(text: string, n: number): unknown {
  const t = text.trim();
  if (t === "" || t === "~" || t === "null") return null;
  if (t === "true") return true;
  if (t === "false") return false;
  if (t === "{}") return {};
  if (t.startsWith('"')) { if (!t.endsWith('"') || t.length < 2) fail(n, "unclosed double quote"); try { return JSON.parse(t) as unknown; } catch { fail(n, "unreadable double-quoted text"); } }
  if (t.startsWith("'")) { if (!t.endsWith("'") || t.length < 2) fail(n, "unclosed single quote"); return t.slice(1, -1).replace(/''/g, "'"); }
  if (t.startsWith("[")) {
    if (!t.endsWith("]")) fail(n, "a list in brackets must end on the same line");
    const inner = t.slice(1, -1);
    if (inner.trim() === "") return [];
    // Items are split at commas outside quotes; a nested list or object inside brackets is refused.
    const parts: string[] = [];
    let quote = "";
    let part = "";
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i] as string;
      if (quote) { part += ch; if (ch === "\\" && quote === '"') part += inner[++i] ?? ""; else if (ch === quote) quote = ""; }
      else if ((ch === '"' || ch === "'") && part.trim() === "") { quote = ch; part += ch; }
      else if (ch === ",") { parts.push(part); part = ""; }
      else if (/[[\]{}]/.test(ch)) fail(n, "a list or object inside brackets is not read");
      else part += ch;
    }
    if (quote) fail(n, "unclosed quote in a list");
    parts.push(part);
    return parts.map(item => scalar(item, n));
  }
  if (/^[{&*!|>%@`]/.test(t)) fail(n, `«${t.slice(0, 20)}» uses YAML this reader refuses (anchors, tags, inline objects)`);
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(t)) return Number(t);
  return t;
}

/** Where a mapping key ends: the first colon outside quotes that is followed by a space or the end of the line. */
function splitKey(text: string): { key: string; rest: string } | null {
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quote) { if (ch === quote) quote = ""; continue; }
    if ((ch === '"' || ch === "'") && i === 0) { quote = ch; continue; }
    if (ch === ":" && (i === text.length - 1 || text[i + 1] === " ")) {
      const key = text.slice(0, i).trim();
      if (!key) return null;
      return { key: /^(["']).*\1$/.test(key) ? key.slice(1, -1) : key, rest: text.slice(i + 1).trim() };
    }
  }
  return null;
}

/**
 * A fail-closed YAML subset: block mappings, block lists, quoted and plain one-line values, `|` and `>` text blocks, comments.
 * Anchors, aliases, tags, inline objects, several documents and tabs are refused rather than guessed.
 */
export function parseYamlSubset(input: string): unknown {
  const rawLines = input.replace(/^\ufeff/, "").split(/\r?\n/);
  const lines: Line[] = [];
  let documents = 0;
  rawLines.forEach((raw, index) => {
    if (/^\s*\t/.test(raw)) fail(index + 1, "tab in indentation");
    if (/^---\s*$/.test(raw)) { if (++documents > 1 || lines.length) fail(index + 1, "more than one document"); return; }
    if (/^\.\.\.\s*$/.test(raw)) fail(index + 1, "document end marker");
    lines.push({ indent: raw.length - raw.trimStart().length, text: raw, n: index + 1 });
  });
  // Text blocks keep their raw lines; every other line loses its comment and blank lines drop out.
  const at = { i: 0 };
  const clean = (line: Line) => stripComment(line.text).trim();
  const skipBlank = () => { while (at.i < lines.length && clean(lines[at.i] as Line) === "") at.i++; };

  const textBlock = (style: string, parent: number, n: number): string => {
    if (!/^[|>][+-]?$/.test(style)) fail(n, "unsupported text block header");
    const body: string[] = [];
    let indent = -1;
    while (at.i < lines.length) {
      const line = lines[at.i] as Line;
      if (line.text.trim() === "") { body.push(""); at.i++; continue; }
      if (line.indent <= parent) break;
      if (indent < 0) indent = line.indent;
      if (line.indent < indent) fail(line.n, "text block indentation shrinks");
      body.push(line.text.slice(indent).trimEnd());
      at.i++;
    }
    while (body.length && body[body.length - 1] === "") body.pop();
    const joined = style.startsWith("|") ? body.join("\n") : body.join(" ").replace(/\s{2,}/g, " ");
    return style.endsWith("-") || joined === "" ? joined : `${joined}\n`;
  };

  const value = (rest: string, parent: number, n: number, depth: number, listAtSameIndent: boolean): unknown => {
    if (/^[|>]/.test(rest)) return textBlock(rest, parent, n);
    if (rest !== "") return scalar(rest, n);
    skipBlank();
    const next = lines[at.i];
    if (!next) return null;
    if (next.indent > parent) return block(next.indent, depth + 1);
    if (listAtSameIndent && next.indent === parent && /^-(\s|$)/.test(clean(next))) return block(parent, depth + 1);
    return null;
  };

  function block(indent: number, depth: number): unknown {
    if (depth > ODCS_LIMITS.depth) fail((lines[at.i] as Line).n, "nested too deeply");
    skipBlank();
    const first = lines[at.i] as Line;
    if (/^-(\s|$)/.test(clean(first))) {
      const list: unknown[] = [];
      for (;;) {
        skipBlank();
        const line = lines[at.i];
        if (!line || line.indent < indent) break;
        if (line.indent > indent) fail(line.n, "unexpected indentation");
        const text = clean(line);
        if (!/^-(\s|$)/.test(text)) break;
        const rest = text.slice(1).trim();
        if (rest !== "" && splitKey(rest) && !/^["'[]/.test(rest)) {
          // "- key: value" opens a mapping whose keys stand two columns further in.
          const inner = line.indent + 1 + (text.slice(1).length - text.slice(1).trimStart().length);
          lines[at.i] = { indent: inner, text: `${" ".repeat(inner)}${line.text.trimStart().slice(1).trimStart()}`, n: line.n };
          list.push(block(inner, depth + 1));
        } else { at.i++; list.push(value(rest, indent, line.n, depth, false)); }
      }
      return list;
    }
    const map: Record<string, unknown> = {};
    for (;;) {
      skipBlank();
      const line = lines[at.i];
      if (!line || line.indent < indent) break;
      if (line.indent > indent) fail(line.n, "unexpected indentation");
      const text = clean(line);
      if (/^-(\s|$)/.test(text)) break;
      const split = splitKey(text);
      if (!split) fail(line.n, "expected «key: value»; text that continues on the next line is not read");
      const { key, rest } = split as { key: string; rest: string };
      if (key === "__proto__" || Object.hasOwn(map, key)) fail(line.n, `key «${key}» is repeated or not allowed`);
      at.i++;
      map[key] = value(rest, indent, line.n, depth, true);
    }
    return map;
  }

  skipBlank();
  if (at.i >= lines.length) throw new Error("Contract is empty.");
  const result = block((lines[at.i] as Line).indent, 0);
  skipBlank();
  if (at.i < lines.length) fail((lines[at.i] as Line).n, "content after the end of the document structure");
  return result;
}

export type LogicalType = "string" | "number" | "integer" | "date" | "boolean" | "object" | "array" | "";
export interface ContractProperty { name: string; logicalType: LogicalType; required: boolean; unique: boolean; primaryKey: boolean; businessName: string; description: string; min: number | null; max: number | null; minLength: number | null; maxLength: number | null; unchecked: string[] }
export interface Contract { name: string; version: string; object: string; properties: ContractProperty[]; unchecked: string[] }
export interface ContractFinding { column: string; rule: "missing-column" | "type" | "required" | "unique" | "key" | "minimum" | "maximum" | "min-length" | "max-length"; rows: number; examples: number[]; detail: string }
export interface ContractReport {
  format: typeof ODCS_FORMAT;
  status: "differs" | "conforms-partly-unchecked" | "conforms";
  contract: { sha256: string; name: string; version: string; object: string; properties: number };
  data: { sha256: string; rows: number; columns: string[] };
  checks: number;
  findings: ContractFinding[];
  undeclared: string[];
  unchecked: string[];
  notes: string[];
  code: string;
  truthCertified: false;
  boundary: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const TYPES: readonly string[] = ["string", "number", "integer", "date", "boolean", "object", "array"];

/** Reads the contract's shape. Unknown or unsupported parts are named in `unchecked`, never silently dropped; a malformed core is an error. */
export function readContract(input: string, objectName?: string): Contract {
  if (new TextEncoder().encode(input).byteLength > ODCS_LIMITS.bytes) throw new Error("Contract exceeds 256 KiB.");
  let parsed: unknown;
  if (/^\s*\{/.test(input)) { try { parsed = JSON.parse(input); } catch { throw new Error("Contract looks like JSON but cannot be read as JSON."); } }
  else parsed = parseYamlSubset(input);
  if (!isObject(parsed)) throw new Error("Contract must be a mapping.");
  if (text(parsed["kind"]) !== "DataContract") throw new Error("Contract needs kind: DataContract.");
  if (!/^v?3\./.test(text(parsed["apiVersion"]))) throw new Error("Only apiVersion v3.x of the Open Data Contract Standard is read.");
  if (!Array.isArray(parsed["schema"]) || !parsed["schema"].length) throw new Error("Contract has no schema list.");
  const objects = parsed["schema"].filter(isObject);
  const names = objects.map(o => text(o["name"]));
  const chosen = objectName === undefined ? (objects.length === 1 ? objects[0] : undefined) : objects.find(o => text(o["name"]) === objectName);
  if (!chosen) throw new Error(objectName === undefined ? `Contract declares ${objects.length} schema objects (${names.join(", ")}); name one with --object.` : `Schema object «${objectName}» is not in the contract (${names.join(", ")}).`);
  if (!Array.isArray(chosen["properties"]) || !chosen["properties"].length) throw new Error("The schema object has no properties.");
  if (chosen["properties"].length > ODCS_LIMITS.properties) throw new Error(`More than ${ODCS_LIMITS.properties} properties.`);
  const unchecked: string[] = [];
  if (Array.isArray(chosen["quality"]) && chosen["quality"].length) unchecked.push(`${chosen["quality"].length} quality rule(s) of the schema object`);
  if (objects.length > 1) unchecked.push(`${objects.length - 1} other schema object(s)`);
  const seen = new Set<string>();
  const properties = chosen["properties"].map((item, index): ContractProperty => {
    if (!isObject(item) || !text(item["name"])) throw new Error(`Property ${index + 1} has no name.`);
    const name = text(item["name"]);
    if (seen.has(name)) throw new Error(`Property «${name}» is declared twice.`);
    seen.add(name);
    const declared = text(item["logicalType"]).toLowerCase();
    const skipped: string[] = [];
    const metadata = ["name", "id", "logicalType", "physicalType", "physicalName", "businessName", "description", "required", "unique", "primaryKey", "primaryKeyPosition", "logicalTypeOptions", "quality", "tags", "examples", "classification", "criticalDataElement", "authoritativeDefinitions", "customProperties", "deprecated", "deprecatedAt", "status"];
    for (const key of Object.keys(item)) if (!metadata.includes(key)) skipped.push(`property «${key}»`);
    for (const key of ["required", "unique", "primaryKey"]) if (item[key] !== undefined && typeof item[key] !== "boolean") throw new Error(`Property «${name}»: ${key} must be true or false.`);
    if (!declared) skipped.push("no logicalType declared");
    if (declared && !TYPES.includes(declared)) skipped.push(`logicalType «${declared}»`);
    if (declared === "object" || declared === "array") skipped.push(`nested type «${declared}»`);
    if (!declared && text(item["physicalType"])) skipped.push(`physicalType «${text(item["physicalType"])}» without logicalType`);
    if (Array.isArray(item["quality"]) && item["quality"].length) skipped.push(`${item["quality"].length} quality rule(s)`);
    const options = isObject(item["logicalTypeOptions"]) ? item["logicalTypeOptions"] : {};
    const number = (key: string) => {
      if (options[key] === undefined) return null;
      if ((key === "minimum" || key === "maximum") && declared !== "number" && declared !== "integer") { skipped.push(`option «${key}» for ${declared || "undeclared type"}`); return null; }
      if (typeof options[key] !== "number" || !Number.isFinite(options[key])) throw new Error(`Property «${name}»: ${key} is not a finite number.`);
      if ((key === "minLength" || key === "maxLength") && (!Number.isInteger(options[key]) || (options[key] as number) < 0)) throw new Error(`Property «${name}»: ${key} is not a non-negative whole number.`);
      return options[key] as number;
    };
    for (const key of Object.keys(options)) if (!["minimum", "maximum", "minLength", "maxLength"].includes(key)) skipped.push(`option «${key}»`);
    const formatted = declared === "date" && text(options["format"]) !== "";
    return {
      name, logicalType: (TYPES.includes(declared) && !formatted ? declared : "") as LogicalType,
      required: item["required"] === true, unique: item["unique"] === true, primaryKey: item["primaryKey"] === true,
      businessName: text(item["businessName"]).slice(0, ODCS_LIMITS.definition), description: text(item["description"]).replace(/\s+/g, " ").slice(0, ODCS_LIMITS.definition),
      min: number("minimum"), max: number("maximum"), minLength: number("minLength"), maxLength: number("maxLength"), unchecked: skipped,
    };
  });
  for (const property of properties) for (const part of property.unchecked) unchecked.push(`${property.name}: ${part}`);
  return { name: text(parsed["name"]) || text(parsed["id"]), version: text(parsed["version"]), object: text(chosen["name"]), properties, unchecked };
}

/** What the contract says a column means, for the structured-claims request. Only names and descriptions, never a data value. */
export function contractDefinitions(contract: Contract, table: Table): { column: string; businessName?: string; description?: string }[] {
  return contract.properties.filter(p => table.columns.includes(p.name) && (p.businessName || p.description))
    .map(p => ({ column: p.name, ...(p.businessName ? { businessName: p.businessName } : {}), ...(p.description ? { description: p.description } : {}) }));
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export function checkContract(dataText: string, contractText: string, lang: DataLang, objectName?: string): ContractReport {
  const table = parseTable(dataText);
  const contract = readContract(contractText, objectName);
  const findings: ContractFinding[] = [];
  let checks = 0;
  const say = (en: string, de: string) => (lang === "de" ? de : en);
  const add = (column: string, rule: ContractFinding["rule"], bad: number[], detail: string) => {
    checks++;
    if (bad.length) findings.push({ column, rule, rows: bad.length, examples: bad.slice(0, ODCS_LIMITS.examples), detail });
  };
  for (const property of contract.properties) {
    const index = table.columns.indexOf(property.name);
    if (index < 0) { checks++; findings.push({ column: property.name, rule: "missing-column", rows: 0, examples: [], detail: say("declared in the contract, not in the data file", "im Vertrag deklariert, in der Datendatei nicht vorhanden") }); continue; }
    const cells = table.rows.map((row, n) => ({ cell: row[index], row: n + 1 })).map(({ cell, row }) => ({ row, text: cell?.text ?? "", value: cell?.value ?? null }));
    const filled = cells.filter(c => c.text !== "");
    const type = property.logicalType;
    if (type === "number") add(property.name, "type", filled.filter(c => c.value === null).map(c => c.row), say("not readable as a number", "nicht als Zahl lesbar"));
    if (type === "integer") add(property.name, "type", filled.filter(c => c.value === null || !Number.isInteger(c.value)).map(c => c.row), say("not a whole number", "keine ganze Zahl"));
    if (type === "date") add(property.name, "type", filled.filter(c => !isDate(c.text)).map(c => c.row), say("not a calendar date written as YYYY-MM-DD", "kein Kalenderdatum in der Form JJJJ-MM-TT"));
    if (type === "boolean") add(property.name, "type", filled.filter(c => !/^(?:true|false)$/i.test(c.text)).map(c => c.row), say("neither true nor false", "weder true noch false"));
    if (property.required || property.primaryKey) add(property.name, "required", cells.filter(c => c.text === "").map(c => c.row), say("empty", "leer"));
    if (property.unique) {
      const count = new Map<string, number>();
      for (const c of filled) count.set(c.text, (count.get(c.text) ?? 0) + 1);
      add(property.name, "unique", filled.filter(c => (count.get(c.text) ?? 0) > 1).map(c => c.row), say("value occurs more than once", "Wert kommt mehrfach vor"));
    }
    if (property.min !== null) add(property.name, "minimum", filled.filter(c => c.value !== null && c.value < (property.min as number)).map(c => c.row), say(`below ${property.min}`, `unter ${property.min}`));
    if (property.max !== null) add(property.name, "maximum", filled.filter(c => c.value !== null && c.value > (property.max as number)).map(c => c.row), say(`above ${property.max}`, `über ${property.max}`));
    if (property.minLength !== null) add(property.name, "min-length", filled.filter(c => [...c.text].length < (property.minLength as number)).map(c => c.row), say(`shorter than ${property.minLength}`, `kürzer als ${property.minLength}`));
    if (property.maxLength !== null) add(property.name, "max-length", filled.filter(c => [...c.text].length > (property.maxLength as number)).map(c => c.row), say(`longer than ${property.maxLength}`, `länger als ${property.maxLength}`));
  }
  const keys = contract.properties.filter(p => p.primaryKey && table.columns.includes(p.name));
  if (keys.length) {
    const indexes = keys.map(p => table.columns.indexOf(p.name));
    const combined = table.rows.map((row, n) => ({ row: n + 1, key: JSON.stringify(indexes.map(i => row[i]?.text ?? "")) }));
    const count = new Map<string, number>();
    for (const c of combined) count.set(c.key, (count.get(c.key) ?? 0) + 1);
    add(keys.map(p => p.name).join(" + "), "key", combined.filter(c => (count.get(c.key) ?? 0) > 1).map(c => c.row), say("key occurs more than once", "Schlüssel kommt mehrfach vor"));
  }
  const declared = new Set(contract.properties.map(p => p.name));
  const undeclared = table.columns.filter(name => !declared.has(name));
  const hashes = { data: sha(dataText), contract: sha(contractText) };
  // A last line that equals the sum above it was checked as a data row: named, so that a finding in it or a clean result is read with that in mind.
  const shaped = table.notes.some(note => note.startsWith("Only the first")) ? [] : footerShape(table.columns, table.rows);
  const notes = [...table.notes, ...(shaped.length ? [say(`The last line (data row ${table.rows.length}) equals the sum of all lines above it in ${shaped.map(name => `«${name}»`).join(", ")}. It was checked as a data row; if it is a summary line, findings in it do not concern the data and it should be removed from the file.`, `Die letzte Zeile (Datenzeile ${table.rows.length}) entspricht in ${shaped.map(name => `«${name}»`).join(", ")} der Summe aller Zeilen darüber. Sie wurde als Datenzeile geprüft; ist sie eine Summenzeile, betreffen Befunde in ihr nicht die Daten, und sie gehört aus der Datei entfernt.`)] : [])];
  const status = findings.length ? "differs" : contract.unchecked.length || undeclared.length || notes.length ? "conforms-partly-unchecked" : "conforms";
  return {
    format: ODCS_FORMAT, status,
    contract: { sha256: hashes.contract, name: contract.name, version: contract.version, object: contract.object, properties: contract.properties.length },
    data: { sha256: hashes.data, rows: table.rows.length, columns: table.columns },
    checks, findings, undeclared, unchecked: contract.unchecked, notes,
    code: sha(JSON.stringify([ODCS_FORMAT, hashes, findings, undeclared, contract.unchecked, shaped])).slice(0, 16),
    truthCertified: false, boundary: lang === "de" ? ODCS_BOUNDARY_DE : ODCS_BOUNDARY,
  };
}

export function renderContract(report: ContractReport, version: string, lang: DataLang): string {
  const de = lang === "de";
  const head = report.status === "differs"
    ? (de ? `${report.findings.length} Abweichung(en) vom Vertrag.` : `${report.findings.length} deviation(s) from the contract.`)
    : report.status === "conforms"
      ? (de ? "Jede deklarierte Regel, die dieser Leser auswertet, ist eingehalten." : "Every declared rule this reader evaluates holds.")
      : (de ? "Keine Abweichung gefunden, aber ein Teil wurde nicht geprüft." : "No deviation found, but part was not checked.");
  const rule = de
    ? { "missing-column": "Spalte fehlt", type: "Typ", required: "Pflichtfeld", unique: "eindeutig", key: "Schlüssel", minimum: "Minimum", maximum: "Maximum", "min-length": "Mindestlänge", "max-length": "Höchstlänge" }
    : { "missing-column": "column missing", type: "type", required: "required", unique: "unique", key: "key", minimum: "minimum", maximum: "maximum", "min-length": "min length", "max-length": "max length" };
  return [
    `TRONM ${version} · ${report.format}`,
    head,
    de ? `Vertrag: ${report.contract.name || "(ohne Namen)"} ${report.contract.version} · Objekt ${report.contract.object || "(ohne Namen)"} · ${report.contract.properties} Spalten deklariert · ${report.checks} Regeln ausgewertet · ${report.data.rows} Datenzeilen`
      : `Contract: ${report.contract.name || "(unnamed)"} ${report.contract.version} · object ${report.contract.object || "(unnamed)"} · ${report.contract.properties} columns declared · ${report.checks} rules evaluated · ${report.data.rows} data rows`,
    ...(report.findings.length ? ["", ...report.findings.map(f => `✗ ${f.column} · ${rule[f.rule]} · ${f.detail}${f.rows ? ` · ${f.rows} ${de ? "Zeile(n), z. B. Datenzeile" : "row(s), e.g. data row"} ${f.examples.join(", ")}` : ""}`)] : []),
    ...(report.undeclared.length ? ["", `${de ? "Spalten der Datei ohne Vertragseintrag (nicht geprüft)" : "Columns of the file without a contract entry (not checked)"}: ${report.undeclared.join(", ")}`] : []),
    ...(report.unchecked.length ? ["", de ? "Vom Vertrag genannt, hier nicht geprüft:" : "Named by the contract, not checked here:", ...report.unchecked.map(u => `  ? ${u}`)] : []),
    "",
    `Code: ${report.code}`,
  ].join("\n");
}

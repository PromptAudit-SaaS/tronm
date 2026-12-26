/**
 * Nested JSON for the figure check: one list of objects is read as the table, nested objects of a row become
 * columns named by their path («konto.saldo»), and every part that was not read is named.
 * Plain reading and addition: no model, no network, no write. A total that equals the sum of its column says that
 * the document adds up; it does not say that the entries are right or complete.
 */
export const TREE_LIMITS = { depth: 12, outside: 500, totals: 20, named: 5 } as const;

export interface Both { en: string; de: string }
/** A value of the document that stands outside the list that was read. */
export interface Outside { path: string; value: number | string }
export interface TreeReading { list: string; records: Map<string, unknown>[]; columns: string[]; outside: Outside[]; unread: Both[] }
export interface TotalRule { total: string; column: string; where: { column: string; value: string } | null }
export interface TotalResult { total: string; column: string; status: "confirmed" | "contradicted" | "unverifiable"; where: string }

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const join = (prefix: string, key: string) => (prefix ? `${prefix}.${key}` : key);
const isRecordList = (value: unknown): value is Record<string, unknown>[] => Array.isArray(value) && value.length > 0 && value.every(isObject);
const quoted = (paths: string[]) => `${paths.slice(0, TREE_LIMITS.named).map(path => `«${path}»`).join(", ")}${paths.length > TREE_LIMITS.named ? ", …" : ""}`;

/**
 * Chooses the list and flattens its rows. `path` names the list by the keys that lead to it, joined with points;
 * without it the document must hold exactly one list of objects. Lists are never searched inside other lists.
 */
export function readTree(parsed: unknown, path: string): TreeReading {
  const wanted = path.trim();
  const lists: { path: string; value: unknown[] }[] = [];
  const scalars: Outside[] = [];
  const unread: Both[] = [];
  const tooDeep: string[] = [];
  const walk = (node: Record<string, unknown>, prefix: string, depth: number) => {
    for (const [key, value] of Object.entries(node)) {
      const at = join(prefix, key);
      if (Array.isArray(value)) lists.push({ path: at, value });
      else if (isObject(value)) { if (depth >= TREE_LIMITS.depth) tooDeep.push(at); else walk(value, at, depth + 1); }
      else if (typeof value === "number" || typeof value === "string") scalars.push({ path: at, value });
    }
  };
  let chosen: unknown[];
  let list = "";
  if (Array.isArray(parsed)) {
    if (wanted) throw new Error("--path names a list inside a JSON object; this data is a list already.");
    if (!isRecordList(parsed)) throw new Error("JSON data must be a non-empty list of objects.");
    chosen = parsed;
  } else if (isObject(parsed)) {
    walk(parsed, "", 1);
    const candidates = lists.filter(entry => isRecordList(entry.value));
    if (wanted) {
      const hits = lists.filter(entry => entry.path === wanted);
      if (hits.length > 1) throw new Error(`Two lists of the data carry the path «${wanted}»; a key holds a point.`);
      const hit = hits[0];
      if (!hit) throw new Error(`The data has no list at «${wanted}».${candidates.length ? ` Lists of objects found: ${quoted(candidates.map(entry => entry.path))}.` : ""}`);
      if (!isRecordList(hit.value)) throw new Error(`«${wanted}» is not a non-empty list of objects.`);
      chosen = hit.value;
    } else {
      if (!candidates.length) throw new Error("JSON data holds no list of objects.");
      if (candidates.length > 1) throw new Error(`JSON data holds ${candidates.length} lists of objects (${quoted(candidates.map(entry => entry.path))}); name one with --path.`);
      chosen = (candidates[0] as { value: unknown[] }).value;
    }
    list = (lists.find(entry => entry.value === chosen) as { path: string }).path;
    const others = lists.filter(entry => entry.value !== chosen).map(entry => entry.path);
    if (others.length) unread.push({ en: `${others.length} other list(s) of the document were not read: ${quoted(others)}.`, de: `${others.length} weitere Liste(n) des Dokuments wurden nicht gelesen: ${quoted(others)}.` });
    if (tooDeep.length) unread.push({ en: `${tooDeep.length} part(s) lie deeper than ${TREE_LIMITS.depth} levels and were not read: ${quoted(tooDeep)}.`, de: `${tooDeep.length} Teil(e) liegen tiefer als ${TREE_LIMITS.depth} Ebenen und wurden nicht gelesen: ${quoted(tooDeep)}.` });
  } else throw new Error("JSON data must be a list of objects or an object that holds one.");

  const columns: string[] = [];
  const inner = new Map<string, number>();
  const records = (chosen as Record<string, unknown>[]).map(item => {
    const row = new Map<string, unknown>();
    const seen = new Set<string>();
    const flatten = (node: Record<string, unknown>, prefix: string, depth: number) => {
      for (const [key, value] of Object.entries(node)) {
        const at = join(prefix, key);
        if (Array.isArray(value)) {
          if (!seen.has(`[]${at}`)) { seen.add(`[]${at}`); inner.set(at, (inner.get(at) ?? 0) + 1); }
        } else if (isObject(value)) {
          if (depth >= TREE_LIMITS.depth) throw new Error(`A row is nested deeper than ${TREE_LIMITS.depth} levels at «${at}».`);
          flatten(value, at, depth + 1);
        } else {
          if (row.has(at)) throw new Error(`Two keys of one row give the same column «${at}».`);
          row.set(at, value);
          if (!columns.includes(at)) columns.push(at);
        }
      }
    };
    flatten(item, "", 1);
    return row;
  });
  for (const [at, count] of inner) unread.push({ en: `«${at}»: a list inside ${count} row(s) was not read.`, de: `«${at}»: eine Liste innerhalb von ${count} Zeile(n) wurde nicht gelesen.` });
  if (scalars.length > TREE_LIMITS.outside) {
    unread.push({ en: `More than ${TREE_LIMITS.outside} values stand outside the list; the later ones were not read.`, de: `Mehr als ${TREE_LIMITS.outside} Werte stehen ausserhalb der Liste; die späteren wurden nicht gelesen.` });
    scalars.length = TREE_LIMITS.outside;
  }
  return { list, records, columns, outside: scalars, unread };
}

/** The shape of "totals" in the rules file. Which columns and paths exist is checked by the caller, who knows the table. */
export function parseTotals(input: unknown): TotalRule[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > TREE_LIMITS.totals) throw new Error(`"totals" must be a list of up to ${TREE_LIMITS.totals} {total, column, where?} entries.`);
  return input.map(entry => {
    if (!isObject(entry) || Object.keys(entry).some(key => key !== "total" && key !== "column" && key !== "where") || typeof entry["total"] !== "string" || !entry["total"].trim() || typeof entry["column"] !== "string") throw new Error("A total needs {total, column} and may carry {where: {column, value}}.");
    const where = entry["where"];
    if (where !== undefined && (!isObject(where) || Object.keys(where).some(key => key !== "column" && key !== "value") || typeof where["column"] !== "string" || typeof where["value"] !== "string" || !where["value"].trim())) throw new Error("\"where\" of a total needs {column, value}.");
    return { total: entry["total"].trim(), column: entry["column"], where: where === undefined ? null : { column: (where as Record<string, string>)["column"] as string, value: ((where as Record<string, string>)["value"] as string).trim() } };
  });
}

export interface TotalInput {
  rule: TotalRule;
  /** The number the document states at the path. */
  stated: number;
  /** Values of the column for the rows the rule means; null is an empty cell or text. */
  cells: (number | null)[];
  /** False when rows beyond a limit were not read. */
  allRows: boolean;
}
/**
 * Recomputes each declared total. Three outcomes: the sum equals the stated number, it differs, or it cannot be
 * recomputed (no row, an empty or non-numeric cell, rows not read). An empty cell is never counted as 0.
 */
export function checkTotals(inputs: TotalInput[], format: (value: number) => string, lang: "en" | "de"): TotalResult[] {
  const t = (en: string, de: string) => (lang === "de" ? de : en);
  return inputs.map(({ rule, stated, cells, allRows }) => {
    const over = rule.where ? t(`rows with «${rule.where.value}» in «${rule.where.column}»`, `Zeilen mit «${rule.where.value}» in «${rule.where.column}»`) : t("all rows", "alle Zeilen");
    const head = t(`document states ${format(stated)} at «${rule.total}»; column «${rule.column}» over ${over}`, `Dokument nennt ${format(stated)} bei «${rule.total}»; Spalte «${rule.column}» über ${over}`);
    const base = { total: rule.total, column: rule.column };
    if (!allRows) return { ...base, status: "unverifiable" as const, where: t(`${head}: rows beyond the limit were not read, so the sum is not known.`, `${head}: Zeilen jenseits der Grenze wurden nicht gelesen, die Summe ist deshalb nicht bekannt.`) };
    if (!cells.length) return { ...base, status: "unverifiable" as const, where: t(`${head}: no row matches.`, `${head}: keine Zeile passt.`) };
    const empty = cells.filter(value => value === null).length;
    if (empty) return { ...base, status: "unverifiable" as const, where: t(`${head}: ${empty} of ${cells.length} cell(s) are empty or hold text; an empty cell is not a 0.`, `${head}: ${empty} von ${cells.length} Zelle(n) sind leer oder enthalten Text; eine leere Zelle ist keine 0.`) };
    const sum = (cells as number[]).reduce((total, value) => total + value, 0);
    if (Math.round(sum * 1e4) === Math.round(stated * 1e4)) return { ...base, status: "confirmed" as const, where: t(`${head}: the ${cells.length} value(s) add up to it.`, `${head}: die ${cells.length} Wert(e) ergeben diese Summe.`) };
    return { ...base, status: "contradicted" as const, where: t(`${head}: the ${cells.length} value(s) add up to ${format(sum)}, a difference of ${format(sum - stated)}.`, `${head}: die ${cells.length} Wert(e) ergeben ${format(sum)}, eine Differenz von ${format(sum - stated)}.`) };
  });
}

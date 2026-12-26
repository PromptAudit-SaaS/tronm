/**
 * A table whose rows are items and whose columns are periods, with a stated total per row (a yearly ledger: one
 * column per month, one "total" column). Checked in two directions, both only as the person declares them in the
 * rules file: each row against its own total, and a row that is said to be the sum of other rows in every column.
 * Plain reading and addition: no model, no network, no write. A matrix that adds up is consistent with itself;
 * that does not show that an entry is right, complete or computed by the right rule.
 */
export const MATRIX_LIMITS = { columns: 60, sums: 20, parts: 30, shown: 40 } as const;

export interface MatrixSum { row: string; plus: string[]; minus: string[] }
export interface MatrixRule { label: string; columns: string[]; total: string; emptyIsZero: boolean; sums: MatrixSum[] }
export interface MatrixCell { text: string; value: number | null }
export interface MatrixResult { kind: "row" | "sum"; name: string; status: "confirmed" | "contradicted" | "unverifiable"; where: string }

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const names = (value: unknown, min: number, max: number, what: string): string[] => {
  if (!Array.isArray(value) || value.length < min || value.length > max || value.some(entry => typeof entry !== "string" || !entry.trim())) throw new Error(`"matrix": ${what} must be a list of ${min} to ${max} names.`);
  const out = (value as string[]).map(entry => entry.trim());
  if (new Set(out).size !== out.length) throw new Error(`"matrix": ${what} names an entry twice.`);
  return out;
};

/** The shape of "matrix" in the rules file, checked against the columns and row labels of the table. */
export function parseMatrix(input: unknown, columns: string[], labels: (column: string) => string[], numeric: (column: string) => boolean): MatrixRule | null {
  if (input === undefined) return null;
  if (!isObject(input) || Object.keys(input).some(key => !["label", "columns", "total", "empty", "sums"].includes(key))) throw new Error("\"matrix\" needs {label, columns, total} and may carry {empty: \"zero\", sums: [{row, plus, minus?}]}.");
  const column = (value: unknown): string => {
    if (typeof value !== "string" || !columns.includes(value)) throw new Error(`"matrix" names a column the data does not have: ${typeof value === "string" ? value : "?"}`);
    return value;
  };
  const label = column(input["label"]);
  const total = column(input["total"]);
  const periods = names(input["columns"], 2, MATRIX_LIMITS.columns, "\"columns\"").map(column);
  if (periods.includes(total) || periods.includes(label) || total === label) throw new Error("\"matrix\": label, total and the period columns must be different columns.");
  for (const name of [...periods, total]) if (!numeric(name)) throw new Error(`"matrix" names a column without numbers: ${name}`);
  if (input["empty"] !== undefined && input["empty"] !== "zero") throw new Error("\"matrix\": \"empty\" may only be \"zero\". Without it an empty cell is not counted as 0.");
  const known = labels(label);
  const row = (value: string): string => {
    const hits = known.filter(entry => entry === value).length;
    if (!hits) throw new Error(`"matrix" names a row the data does not have in «${label}»: ${value}`);
    if (hits > 1) throw new Error(`"matrix" names a row that stands ${hits} times in «${label}»: ${value}`);
    return value;
  };
  const sums = input["sums"] === undefined ? [] : input["sums"];
  if (!Array.isArray(sums) || sums.length > MATRIX_LIMITS.sums) throw new Error(`"matrix": "sums" must be a list of up to ${MATRIX_LIMITS.sums} {row, plus, minus?} entries.`);
  return {
    label, columns: periods, total, emptyIsZero: input["empty"] === "zero",
    sums: sums.map(entry => {
      if (!isObject(entry) || Object.keys(entry).some(key => !["row", "plus", "minus"].includes(key)) || typeof entry["row"] !== "string" || !entry["row"].trim()) throw new Error("\"matrix\": a sum needs {row, plus} and may carry {minus}.");
      const plus = names(entry["plus"], 1, MATRIX_LIMITS.parts, "\"plus\"").map(row);
      const minus = entry["minus"] === undefined ? [] : names(entry["minus"], 1, MATRIX_LIMITS.parts, "\"minus\"").map(row);
      const target = row(entry["row"].trim());
      if ([...plus, ...minus].includes(target) || plus.some(name => minus.includes(name))) throw new Error("\"matrix\": a row cannot be part of its own sum or stand in plus and minus.");
      return { row: target, plus, minus };
    }),
  };
}

const same = (a: number, b: number) => Math.round(a * 1e4) === Math.round(b * 1e4);

/**
 * Three outcomes per row and per declared sum: it adds up, it differs (with both numbers and the difference), or it
 * cannot be recomputed (no stated total, an empty or text cell without the "empty": "zero" declaration, rows not read).
 */
export function checkMatrix(rule: MatrixRule, columns: string[], rows: MatrixCell[][], allRows: boolean, format: (value: number) => string, lang: "en" | "de"): MatrixResult[] {
  const t = (en: string, de: string) => (lang === "de" ? de : en);
  const at = (name: string) => columns.indexOf(name);
  const labelAt = at(rule.label), totalAt = at(rule.total), periodAt = rule.columns.map(at);
  // An empty cell is a 0 only when the person declared it; a cell that holds text never is.
  const read = (cell: MatrixCell): number | null => (cell.value !== null ? cell.value : rule.emptyIsZero && !cell.text ? 0 : null);
  const out: MatrixResult[] = [];
  rows.forEach((row, index) => {
    const name = `${t("row", "Zeile")} ${index + 1}${(row[labelAt] as MatrixCell).text ? ` «${(row[labelAt] as MatrixCell).text}»` : ""}`;
    const base = { kind: "row" as const, name };
    const stated = (row[totalAt] as MatrixCell).value;
    const cells = periodAt.map(position => row[position] as MatrixCell);
    if (stated === null) {
      out.push({ ...base, status: "unverifiable", where: t(`${name}: no number stands in «${rule.total}», so there is nothing to compare the ${cells.filter(cell => cell.value !== null).length} period value(s) with.`, `${name}: in «${rule.total}» steht keine Zahl; die ${cells.filter(cell => cell.value !== null).length} Periodenwert(e) lassen sich mit nichts vergleichen.`) });
      return;
    }
    const values = cells.map(read);
    const missing = values.filter(value => value === null).length;
    if (missing) {
      out.push({ ...base, status: "unverifiable", where: t(`${name}: ${missing} of ${cells.length} period cell(s) are empty or hold text; an empty cell is not a 0 unless the rules declare "empty": "zero".`, `${name}: ${missing} von ${cells.length} Periodenzelle(n) sind leer oder enthalten Text; eine leere Zelle ist keine 0, solange die Regeldatei nicht "empty": "zero" erklärt.`) });
      return;
    }
    const sum = (values as number[]).reduce((total, value) => total + value, 0);
    if (same(sum, stated)) out.push({ ...base, status: "confirmed", where: t(`${name}: the ${cells.length} period values add up to ${format(stated)} in «${rule.total}».`, `${name}: die ${cells.length} Periodenwerte ergeben ${format(stated)} in «${rule.total}».`) });
    else out.push({ ...base, status: "contradicted", where: t(`${name}: «${rule.total}» states ${format(stated)}; the ${cells.length} period values add up to ${format(sum)}, a difference of ${format(sum - stated)}.`, `${name}: «${rule.total}» nennt ${format(stated)}; die ${cells.length} Periodenwerte ergeben ${format(sum)}, eine Differenz von ${format(sum - stated)}.`) });
  });
  const byLabel = (label: string) => rows.find(row => (row[labelAt] as MatrixCell).text === label) as MatrixCell[];
  for (const entry of rule.sums) {
    const formula = `${entry.plus.map(name => `«${name}»`).join(" + ")}${entry.minus.map(name => ` − «${name}»`).join("")}`;
    const name = `«${entry.row}» = ${formula}`;
    const base = { kind: "sum" as const, name };
    const differs: string[] = [];
    const open: string[] = [];
    for (const column of [...rule.columns, rule.total]) {
      const position = at(column);
      const stated = read(byLabel(entry.row)[position] as MatrixCell);
      const plus = entry.plus.map(part => read(byLabel(part)[position] as MatrixCell));
      const minus = entry.minus.map(part => read(byLabel(part)[position] as MatrixCell));
      if (stated === null || [...plus, ...minus].some(value => value === null)) { open.push(column); continue; }
      const sum = (plus as number[]).reduce((total, value) => total + value, 0) - (minus as number[]).reduce((total, value) => total + value, 0);
      if (!same(sum, stated)) differs.push(t(`«${column}»: stated ${format(stated)}, computed ${format(sum)}, difference ${format(sum - stated)}`, `«${column}»: genannt ${format(stated)}, gerechnet ${format(sum)}, Differenz ${format(sum - stated)}`));
    }
    const checked = rule.columns.length + 1 - open.length;
    if (differs.length) out.push({ ...base, status: "contradicted", where: t(`${name}: differs in ${differs.length} of ${checked} compared column(s): ${differs.join("; ")}.${open.length ? ` ${open.length} column(s) could not be compared.` : ""}`, `${name}: weicht in ${differs.length} von ${checked} verglichenen Spalte(n) ab: ${differs.join("; ")}.${open.length ? ` ${open.length} Spalte(n) liessen sich nicht vergleichen.` : ""}`) });
    else if (open.length || !allRows) out.push({ ...base, status: "unverifiable", where: open.length ? t(`${name}: ${open.length} of ${rule.columns.length + 1} column(s) hold an empty or text cell in one of these rows (${open.slice(0, 5).map(column => `«${column}»`).join(", ")}${open.length > 5 ? ", …" : ""}); an empty cell is not a 0 unless the rules declare "empty": "zero".`, `${name}: in ${open.length} von ${rule.columns.length + 1} Spalte(n) ist eine Zelle dieser Zeilen leer oder enthält Text (${open.slice(0, 5).map(column => `«${column}»`).join(", ")}${open.length > 5 ? ", …" : ""}); eine leere Zelle ist keine 0, solange die Regeldatei nicht "empty": "zero" erklärt.`) : t(`${name}: rows beyond the limit were not read.`, `${name}: Zeilen jenseits der Grenze wurden nicht gelesen.`) });
    else out.push({ ...base, status: "confirmed", where: t(`${name}: holds in all ${checked} columns.`, `${name}: gilt in allen ${checked} Spalten.`) });
  }
  return out;
}

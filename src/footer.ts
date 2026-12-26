/**
 * A summary line under a table (the last line of an export: «Total», with the sum of each amount column). Read as a
 * data line it is counted twice in every column sum. Checked only as the person declares it in the rules file: which
 * column holds the label, which text marks the line and which columns it sums. Plain arithmetic: no model, no network,
 * no write. A summary line that adds up is consistent with the lines above it; that does not show that those lines
 * are right. Without a declaration a last line that equals the sum above it is only named, never left out.
 */
export const FOOTER_LIMITS = { columns: 30 } as const;

export interface FooterRule { label: string; row: string; columns: string[] }
export interface FooterCell { text: string; value: number | null }
export interface FooterResult { column: string; status: "confirmed" | "contradicted" | "unverifiable"; where: string }

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const same = (a: number, b: number) => Math.round(a * 1e4) === Math.round(b * 1e4);

/** The shape of "footer" in the rules file: {label, row, columns}, or "none" when the person states that the last line is a data line. */
export function parseFooter(input: unknown, columns: string[], rows: FooterCell[][]): FooterRule | "none" | null {
  if (input === undefined) return null;
  if (input === "none") return "none";
  if (!isObject(input) || Object.keys(input).some(key => !["label", "row", "columns"].includes(key))) throw new Error("\"footer\" needs {label, row, columns}, or \"none\" when the last line is a data line.");
  const column = (value: unknown): string => {
    if (typeof value !== "string" || !columns.includes(value)) throw new Error(`"footer" names a column the data does not have: ${typeof value === "string" ? value : "?"}`);
    return value;
  };
  const label = column(input["label"]);
  if (typeof input["row"] !== "string" || !input["row"].trim()) throw new Error("\"footer\": \"row\" is the text that marks the summary line, for example \"Total\".");
  const row = input["row"].trim();
  const last = rows[rows.length - 1];
  if (rows.length < 2 || !last || (last[columns.indexOf(label)] as FooterCell).text !== row) throw new Error(`"footer": the last line of the data does not carry «${row}» in «${label}». Only the last line can be declared as the summary line.`);
  const list = input["columns"];
  if (!Array.isArray(list) || list.length < 1 || list.length > FOOTER_LIMITS.columns) throw new Error(`"footer": "columns" must be a list of 1 to ${FOOTER_LIMITS.columns} column names.`);
  const named = list.map(column);
  if (new Set(named).size !== named.length || named.includes(label)) throw new Error("\"footer\": a column is named twice or is the label column.");
  return { label, row, columns: named };
}

/** Three outcomes per declared column: the summary line equals the sum of the lines above, differs from it, or cannot be recomputed. */
export function checkFooter(rule: FooterRule, columns: string[], body: FooterCell[][], footer: FooterCell[], allRows: boolean, format: (value: number) => string, lang: "en" | "de"): { results: FooterResult[]; undeclared: string[] } {
  const t = (en: string, de: string) => (lang === "de" ? de : en);
  const results = rule.columns.map((name): FooterResult => {
    const at = columns.indexOf(name);
    const stated = (footer[at] as FooterCell).value;
    const cells = body.map(row => row[at] as FooterCell);
    const head = `«${rule.row}» · «${name}»`;
    if (stated === null) return { column: name, status: "unverifiable", where: t(`${head}: the summary line holds no number there.`, `${head}: in der Summenzeile steht dort keine Zahl.`) };
    const gaps = cells.filter(cell => cell.value === null).length;
    const computed = cells.reduce((total, cell) => total + (cell.value ?? 0), 0);
    if (gaps) return { column: name, status: "unverifiable", where: t(`${head}: ${gaps} line(s) above hold no number there; an empty cell is not a 0. The filled lines give ${format(computed)}, stated is ${format(stated)}.`, `${head}: ${gaps} Zeile(n) darüber haben dort keine Zahl; eine leere Zelle ist keine 0. Die belegten Zeilen ergeben ${format(computed)}, genannt ist ${format(stated)}.`) };
    if (!same(computed, stated)) return { column: name, status: "contradicted", where: t(`${head}: stated ${format(stated)}, the ${body.length} lines above give ${format(computed)}, a difference of ${format(computed - stated)}.`, `${head}: genannt ${format(stated)}, die ${body.length} Zeilen darüber ergeben ${format(computed)}, eine Differenz von ${format(computed - stated)}.`) };
    if (!allRows) return { column: name, status: "unverifiable", where: t(`${head}: lines beyond the limit were not read.`, `${head}: Zeilen jenseits der Grenze wurden nicht gelesen.`) };
    return { column: name, status: "confirmed", where: t(`${head}: the ${body.length} lines above add up to ${format(stated)}.`, `${head}: die ${body.length} Zeilen darüber ergeben ${format(stated)}.`) };
  });
  // Numbers of the summary line in columns the person did not name were not compared; the report says so.
  const undeclared = columns.filter((name, at) => name !== rule.label && !rule.columns.includes(name) && (footer[at] as FooterCell).value !== null);
  return { results, undeclared };
}

/** Without a declaration: columns in which the last line equals the sum of all lines above it. An observation only; the line stays a data line. */
export function footerShape(columns: string[], rows: FooterCell[][]): string[] {
  if (rows.length < 3) return [];
  const last = rows[rows.length - 1] as FooterCell[];
  return columns.filter((_, at) => {
    const stated = (last[at] as FooterCell).value;
    const above = rows.slice(0, -1).map(row => (row[at] as FooterCell).value).filter((value): value is number => value !== null);
    return stated !== null && stated !== 0 && above.length >= 2 && above.some(value => value !== 0) && same(above.reduce((total, value) => total + value, 0), stated);
  });
}

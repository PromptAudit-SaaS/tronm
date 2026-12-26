/**
 * A statement whose lines carry a rate and a base (a monthly pay slip: 5.3 % of 4'800.00 gives the deduction), with
 * rows that are said to be the sum of other rows (total deductions, net pay). Checked only as the person declares it
 * in the rules file: which column holds the rate in percent, which the base, which the amount, to which step amounts
 * are rounded and which rows form a sum. Plain arithmetic: no model, no network, no write. A slip that adds up is
 * consistent with itself; that does not show that a rate is the legally right one or that an amount is owed.
 */
export const RATE_LIMITS = { sums: 20, parts: 30, shown: 40 } as const;
export const RATE_STEPS = [0.01, 0.05, 0.1, 0.5, 1] as const;

export interface RateSum { row: string; plus: string[]; minus: string[] }
export interface RateRule { label: string; rate: string; base: string; amount: string; step: number; sums: RateSum[] }
export interface RateCell { text: string; value: number | null }
export interface RateResult { kind: "row" | "sum"; name: string; status: "confirmed" | "contradicted" | "unverifiable"; where: string }

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const names = (value: unknown, what: string): string[] => {
  if (!Array.isArray(value) || value.length < 1 || value.length > RATE_LIMITS.parts || value.some(entry => typeof entry !== "string" || !entry.trim())) throw new Error(`"rates": ${what} must be a list of 1 to ${RATE_LIMITS.parts} names.`);
  const out = (value as string[]).map(entry => entry.trim());
  if (new Set(out).size !== out.length) throw new Error(`"rates": ${what} names an entry twice.`);
  return out;
};

/** The shape of "rates" in the rules file, checked against the columns and row labels of the table. */
export function parseRates(input: unknown, columns: string[], labels: (column: string) => string[], numeric: (column: string) => boolean): RateRule | null {
  if (input === undefined) return null;
  if (!isObject(input) || Object.keys(input).some(key => !["label", "rate", "base", "amount", "round", "sums"].includes(key))) throw new Error("\"rates\" needs {label, rate, base, amount} and may carry {round: 0.05, sums: [{row, plus, minus?}]}.");
  const column = (value: unknown): string => {
    if (typeof value !== "string" || !columns.includes(value)) throw new Error(`"rates" names a column the data does not have: ${typeof value === "string" ? value : "?"}`);
    return value;
  };
  const label = column(input["label"]);
  const rate = column(input["rate"]);
  const base = column(input["base"]);
  const amount = column(input["amount"]);
  if (new Set([label, rate, base, amount]).size !== 4) throw new Error("\"rates\": label, rate, base and amount must be different columns.");
  for (const name of [rate, base, amount]) if (!numeric(name)) throw new Error(`"rates" names a column without numbers: ${name}`);
  const step = input["round"] === undefined ? 0.01 : input["round"];
  if (typeof step !== "number" || !(RATE_STEPS as readonly number[]).includes(step)) throw new Error(`"rates": "round" may only be one of ${RATE_STEPS.join(", ")}. Without it amounts are rounded to 0.01.`);
  const known = labels(label);
  const row = (value: string): string => {
    const hits = known.filter(entry => entry === value).length;
    if (!hits) throw new Error(`"rates" names a row the data does not have in «${label}»: ${value}`);
    if (hits > 1) throw new Error(`"rates" names a row that stands ${hits} times in «${label}»: ${value}`);
    return value;
  };
  const sums = input["sums"] === undefined ? [] : input["sums"];
  if (!Array.isArray(sums) || sums.length > RATE_LIMITS.sums) throw new Error(`"rates": "sums" must be a list of up to ${RATE_LIMITS.sums} {row, plus, minus?} entries.`);
  return {
    label, rate, base, amount, step,
    sums: sums.map(entry => {
      if (!isObject(entry) || Object.keys(entry).some(key => !["row", "plus", "minus"].includes(key)) || typeof entry["row"] !== "string" || !entry["row"].trim()) throw new Error("\"rates\": a sum needs {row, plus} and may carry {minus}.");
      const plus = names(entry["plus"], "\"plus\"").map(row);
      const minus = entry["minus"] === undefined ? [] : names(entry["minus"], "\"minus\"").map(row);
      const target = row(entry["row"].trim());
      if ([...plus, ...minus].includes(target) || plus.some(name => minus.includes(name))) throw new Error("\"rates\": a row cannot be part of its own sum or stand in plus and minus.");
      return { row: target, plus, minus };
    }),
  };
}

const same = (a: number, b: number) => Math.round(a * 1e4) === Math.round(b * 1e4);
/** Commercial rounding to the declared step; a half goes away from zero. The small addend absorbs binary noise such as 254.39999. */
export const roundToStep = (value: number, step: number): number => {
  const units = Math.abs(value) / step;
  return Math.sign(value) * Math.floor(units + 0.5 + 1e-7) * step;
};

/**
 * Three outcomes per line that carries a rate and a base, and per declared sum: it adds up, it differs (with both
 * numbers and the difference), or it cannot be recomputed (only one of rate and base, no amount, a text cell, rows not
 * read). A line with neither rate nor base is not a calculation; `plain` counts those so that the report can say so.
 */
export function checkRates(rule: RateRule, columns: string[], rows: RateCell[][], allRows: boolean, format: (value: number) => string, lang: "en" | "de"): { results: RateResult[]; plain: number } {
  const t = (en: string, de: string) => (lang === "de" ? de : en);
  const at = (name: string) => columns.indexOf(name);
  const labelAt = at(rule.label), rateAt = at(rule.rate), baseAt = at(rule.base), amountAt = at(rule.amount);
  const results: RateResult[] = [];
  let plain = 0;
  rows.forEach((row, index) => {
    const rate = row[rateAt] as RateCell, base = row[baseAt] as RateCell, amount = row[amountAt] as RateCell;
    // Neither a rate nor a base, and no text in their place: a plain amount line, nothing to recompute.
    if (rate.value === null && base.value === null && !rate.text && !base.text) { plain++; return; }
    const name = `${t("row", "Zeile")} ${index + 1}${(row[labelAt] as RateCell).text ? ` «${(row[labelAt] as RateCell).text}»` : ""}`;
    const entry = { kind: "row" as const, name };
    if (rate.value === null || base.value === null) {
      results.push({ ...entry, status: "unverifiable", where: t(`${name}: «${rate.value === null ? rule.rate : rule.base}» holds no number, so the amount cannot be recomputed from rate and base.`, `${name}: in «${rate.value === null ? rule.rate : rule.base}» steht keine Zahl; der Betrag lässt sich nicht aus Satz und Basis nachrechnen.`) });
      return;
    }
    if (amount.value === null) {
      results.push({ ...entry, status: "unverifiable", where: t(`${name}: no number stands in «${rule.amount}», so there is nothing to compare ${format(rate.value)} % of ${format(base.value)} with.`, `${name}: in «${rule.amount}» steht keine Zahl; ${format(rate.value)} % von ${format(base.value)} lassen sich mit nichts vergleichen.`) });
      return;
    }
    const exact = rate.value / 100 * base.value;
    const computed = roundToStep(exact, rule.step);
    if (same(computed, amount.value)) results.push({ ...entry, status: "confirmed", where: t(`${name}: ${format(rate.value)} % of ${format(base.value)} gives ${format(amount.value)}${same(exact, computed) ? "" : ` (rounded to ${rule.step} from ${format(Math.round(exact * 1e4) / 1e4)})`}.`, `${name}: ${format(rate.value)} % von ${format(base.value)} ergeben ${format(amount.value)}${same(exact, computed) ? "" : ` (auf ${rule.step} gerundet aus ${format(Math.round(exact * 1e4) / 1e4)})`}.`) });
    else results.push({ ...entry, status: "contradicted", where: t(`${name}: «${rule.amount}» states ${format(amount.value)}; ${format(rate.value)} % of ${format(base.value)} gives ${format(computed)} (rounded to ${rule.step}), a difference of ${format(computed - amount.value)}.`, `${name}: «${rule.amount}» nennt ${format(amount.value)}; ${format(rate.value)} % von ${format(base.value)} ergeben ${format(computed)} (auf ${rule.step} gerundet), eine Differenz von ${format(computed - amount.value)}.`) });
  });
  const byLabel = (label: string) => rows.find(row => (row[labelAt] as RateCell).text === label) as RateCell[];
  for (const sum of rule.sums) {
    const formula = `${sum.plus.map(name => `«${name}»`).join(" + ")}${sum.minus.map(name => ` − «${name}»`).join("")}`;
    const name = `«${sum.row}» = ${formula}`;
    const entry = { kind: "sum" as const, name };
    const stated = (byLabel(sum.row)[amountAt] as RateCell).value;
    const parts = [...sum.plus, ...sum.minus].map(part => ({ part, value: (byLabel(part)[amountAt] as RateCell).value }));
    const missing = parts.filter(part => part.value === null).map(part => part.part);
    if (stated === null || missing.length) {
      results.push({ ...entry, status: "unverifiable", where: t(`${name}: no number stands in «${rule.amount}» for ${[...(stated === null ? [sum.row] : []), ...missing].map(part => `«${part}»`).join(", ")}; an empty cell is not a 0.`, `${name}: in «${rule.amount}» steht keine Zahl bei ${[...(stated === null ? [sum.row] : []), ...missing].map(part => `«${part}»`).join(", ")}; eine leere Zelle ist keine 0.`) });
      continue;
    }
    const value = (label: string) => (byLabel(label)[amountAt] as RateCell).value as number;
    const computed = sum.plus.reduce((total, part) => total + value(part), 0) - sum.minus.reduce((total, part) => total + value(part), 0);
    if (!same(computed, stated)) results.push({ ...entry, status: "contradicted", where: t(`${name}: stated ${format(stated)}, computed ${format(computed)}, a difference of ${format(computed - stated)}.`, `${name}: genannt ${format(stated)}, gerechnet ${format(computed)}, eine Differenz von ${format(computed - stated)}.`) });
    else if (!allRows) results.push({ ...entry, status: "unverifiable", where: t(`${name}: rows beyond the limit were not read.`, `${name}: Zeilen jenseits der Grenze wurden nicht gelesen.`) });
    else results.push({ ...entry, status: "confirmed", where: t(`${name}: adds up to ${format(stated)}.`, `${name}: ergibt ${format(stated)}.`) });
  }
  return { results, plain };
}

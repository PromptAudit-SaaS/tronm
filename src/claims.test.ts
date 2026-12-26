import { describe, expect, test } from "bun:test";
import { CLAIMS_FORMAT, CLAIMS_INSTRUCTIONS, checkClaims, claimsRequest, parseClaims, renderClaims } from "./claims";

// Fictional data. One cancellation with a negative amount, one empty cell, dates.
const SALES = `kunde;status;datum;netto_chf;menge
Müller;bezahlt;2026-07-03;124'800.00;4
Meier;bezahlt;2026-07-20;10'000.00;2
Huber;offen;2026-08-02;20'000.00;
Roth;Storno;2026-08-15;-2'300.00;-1
`;
const all: unknown[] = [];
const paid = [{ column: "status", is: "ne", value: "Storno" }];
const who = (name: string) => [{ column: "kunde", is: "eq", value: name }];
const one = (reply: string, claim: Record<string, unknown>) => checkClaims(SALES, reply, JSON.stringify({ claims: [claim] }), "en").claims[0];
const sum = (rows: unknown[] = all, column = "netto_chf") => ({ agg: "sum", column, rows });
const cell = (name: string, column = "netto_chf") => ({ agg: "value", column, rows: who(name) });

describe("structured claims: what local code decides", () => {
  test("a stated sum is recomputed: right matches, wrong differs and shows the value", () => {
    expect(one("Ohne Storno sind es 154'800 CHF.", { quote: "Ohne Storno sind es 154'800 CHF", figure: "154'800", calc: "a", a: sum(paid) })).toMatchObject({ verdict: "confirmed", computed: "154'800" });
    expect(one("Ohne Storno sind es 156'300 CHF.", { quote: "Ohne Storno sind es 156'300 CHF", figure: "156'300", calc: "a", a: sum(paid) })).toMatchObject({ verdict: "contradicted", computed: "154'800" });
  });
  test("the right value under the wrong restriction differs: the total with the cancellation is another number", () => {
    expect(one("Gesamt 154'800 CHF.", { quote: "Gesamt 154'800 CHF", figure: "154'800", calc: "a", a: sum(all) })).toMatchObject({ verdict: "contradicted", computed: "152'500" });
  });
  test("a quote that is not in the reply, a figure not in the quote, and an invented column are rejected, never computed", () => {
    expect(one("Meier zahlte 10'000.", { quote: "Meier bezahlte 10'000", figure: "10'000", calc: "a", a: cell("Meier") })?.verdict).toBe("rejected");
    expect(one("Meier zahlte 10'000.", { quote: "Meier zahlte", figure: "10'000", calc: "a", a: cell("Meier") })?.verdict).toBe("rejected");
    expect(one("Meier zahlte 10'000.", { quote: "Meier zahlte 10'000", figure: "10'000", calc: "a", a: cell("Meier", "brutto_chf") })).toMatchObject({ verdict: "rejected", reason: "column «brutto_chf» is not in the data" });
  });
  test("no matching row, several rows for a single value, and text cells are not checkable, not wrong", () => {
    expect(one("Graf zahlte 5.", { quote: "Graf zahlte 5", figure: "5", calc: "a", a: cell("Graf") })?.verdict).toBe("not-checkable");
    expect(one("Bezahlt: 10'000.", { quote: "Bezahlt: 10'000", figure: "10'000", calc: "a", a: { agg: "value", column: "netto_chf", rows: [{ column: "status", is: "eq", value: "bezahlt" }] } })?.verdict).toBe("not-checkable");
    expect(one("Status 3.", { quote: "Status 3", figure: "3", calc: "a", a: sum(all, "status") })?.verdict).toBe("not-checkable");
  });
  test("share, quotient, difference and change are computed from two operands", () => {
    expect(one("Müller: 80.6 %.", { quote: "Müller: 80.6 %", figure: "80.6", calc: "percent-of", a: cell("Müller"), b: sum(paid) })?.verdict).toBe("confirmed");
    expect(one("Müller: 90 %.", { quote: "Müller: 90 %", figure: "90", calc: "percent-of", a: cell("Müller"), b: sum(paid) })?.verdict).toBe("contradicted");
    expect(one("Im Schnitt 38'700 pro Kunde.", { quote: "Im Schnitt 38'700 pro Kunde", figure: "38'700", calc: "a/b", a: sum(paid), b: { agg: "count", column: "", rows: paid } })?.verdict).toBe("contradicted");
    expect(one("Im Schnitt 51'600 pro Kunde.", { quote: "Im Schnitt 51'600 pro Kunde", figure: "51'600", calc: "a/b", a: sum(paid), b: { agg: "count", column: "", rows: paid } })?.verdict).toBe("confirmed");
    expect(one("Meier liegt 10'000 unter Huber.", { quote: "Meier liegt 10'000 unter Huber", figure: "10'000", calc: "a-b", a: cell("Meier"), b: cell("Huber") })).toMatchObject({ verdict: "confirmed", reason: "computed -10'000 · size only; direction not checked" });
    expect(one("Huber liegt 100 % über Meier.", { quote: "Huber liegt 100 % über Meier", figure: "100", calc: "percent-change", a: cell("Huber"), b: cell("Meier") })?.verdict).toBe("confirmed");
  });
  test("a percentage that fits only the other reference value is left open, not confirmed and not called wrong", () => {
    const result = one("Meier liegt 50 % unter Huber.", { quote: "Meier liegt 50 % unter Huber", figure: "50", calc: "percent-change", a: cell("Huber"), b: cell("Meier") });
    expect(result?.verdict).toBe("not-checkable");
    expect(result?.reason).toContain("reference value");
  });
  test("an amount whose sign differs from the data is left open", () => {
    expect(one("Roth: 2'300 CHF.", { quote: "Roth: 2'300 CHF", figure: "2'300", calc: "a", a: cell("Roth") })).toMatchObject({ verdict: "not-checkable", computed: "-2'300" });
    expect(one("Roth: -2'300 CHF.", { quote: "Roth: -2'300 CHF", figure: "-2'300", calc: "a", a: cell("Roth") })?.verdict).toBe("confirmed");
  });
  test("a comparison and a ranking without a figure are decided by the values", () => {
    expect(one("Müller liegt vor Meier.", { quote: "Müller liegt vor Meier", figure: "", calc: "compare", relation: "gt", a: cell("Müller"), b: cell("Meier") })?.verdict).toBe("confirmed");
    expect(one("Meier liegt vor Müller.", { quote: "Meier liegt vor Müller", figure: "", calc: "compare", relation: "gt", a: cell("Meier"), b: cell("Müller") })?.verdict).toBe("contradicted");
    expect(one("Huber ist der grösste Kunde.", { quote: "Huber ist der grösste Kunde", figure: "", calc: "is-max", a: cell("Huber"), b: { agg: "max", column: "netto_chf", rows: all } })?.verdict).toBe("contradicted");
    expect(one("Huber ist der grösste Kunde.", { quote: "Huber ist der grösste Kunde", figure: "", calc: "is-max", a: cell("Huber"), b: sum(all) })?.verdict).toBe("rejected");
  });
  test("a denied statement reverses the result", () => {
    expect(one("Meier zahlte nicht 10'000.", { quote: "Meier zahlte nicht 10'000", figure: "10'000", calc: "a", a: cell("Meier"), negated: true })?.verdict).toBe("contradicted");
    expect(one("Meier zahlte nicht 12'000.", { quote: "Meier zahlte nicht 12'000", figure: "12'000", calc: "a", a: cell("Meier"), negated: true })?.verdict).toBe("confirmed");
  });
  test("rounding: exact at the written decimals; coarser only with a word of approximation; an exact half accepts both neighbours", () => {
    const mean = { agg: "mean", column: "netto_chf", rows: all };
    expect(one("Mittel 38'125.", { quote: "Mittel 38'125", figure: "38'125", calc: "a", a: mean })?.verdict).toBe("confirmed");
    expect(one("Mittel 38'000.", { quote: "Mittel 38'000", figure: "38'000", calc: "a", a: mean })?.verdict).toBe("contradicted");
    expect(one("Mittel rund 38'000.", { quote: "Mittel rund 38'000", figure: "38'000", calc: "a", a: mean })?.verdict).toBe("confirmed");
    const half = `x;v\na;1\nb;2\n`;
    for (const figure of ["1", "2"]) expect(checkClaims(half, `Mittel ${figure}.`, JSON.stringify({ claims: [{ quote: `Mittel ${figure}`, figure, calc: "a", a: { agg: "mean", column: "v", rows: [] } }] }), "en").claims[0]?.verdict).toBe("confirmed");
  });
  test("counts, filled cells, dates and values across several columns", () => {
    expect(one("3 Kunden ohne Storno.", { quote: "3 Kunden ohne Storno", figure: "3", calc: "a", a: { agg: "count", column: "", rows: paid } })?.verdict).toBe("confirmed");
    expect(one("3 Zeilen mit Menge.", { quote: "3 Zeilen mit Menge", figure: "3", calc: "a", a: { agg: "count", column: "menge", rows: all } })?.verdict).toBe("confirmed");
    expect(one("Im August 17'700.", { quote: "Im August 17'700", figure: "17'700", calc: "a", a: sum([{ column: "datum", is: "ge", value: "2026-08-01" }, { column: "datum", is: "le", value: "2026-08-31" }]) })?.verdict).toBe("confirmed");
    expect(one("Im August 17'700.", { quote: "Im August 17'700", figure: "17'700", calc: "a", a: sum([{ column: "datum", is: "ge", value: "August" }]) })?.verdict).toBe("rejected");
    expect(one("Höchster Wert bei Müller: 124'800.", { quote: "Höchster Wert bei Müller: 124'800", figure: "124'800", calc: "a", a: { agg: "max", columns: ["netto_chf", "menge"], rows: who("Müller") } })?.verdict).toBe("confirmed");
  });
  test("a figure no claim carries stays listed, and the status is never «all confirmed» then", () => {
    const reply = "Meier zahlte 10'000.\nHuber zahlte 25'000.";
    const report = checkClaims(SALES, reply, JSON.stringify({ claims: [{ quote: "Meier zahlte 10'000", figure: "10'000", calc: "a", a: cell("Meier") }] }), "en");
    expect(report.uncovered).toEqual([{ token: "25'000", line: 2 }]);
    expect(report.status).toBe("open");
    expect(report.truthCertified).toBe(false);
    expect(checkClaims(SALES, "Meier zahlte 10'000.", JSON.stringify({ claims: [{ quote: "Meier zahlte 10'000", figure: "10'000", calc: "a", a: cell("Meier") }] }), "en").status).toBe("all-confirmed");
    expect(checkClaims(SALES, "Nichts.", JSON.stringify({ claims: [] }), "en").status).toBe("open");
  });
  test("the proposal's own «uncheckable» is kept as such, and a name that is not in the reply is pointed out", () => {
    expect(one("Der Umsatz ist gut.", { quote: "Der Umsatz ist gut", figure: "", uncheckable: "opinion" })).toMatchObject({ verdict: "not-checkable", reason: "proposal says: opinion" });
    expect(one("Er zahlte 10'000.", { quote: "Er zahlte 10'000", figure: "10'000", calc: "a", a: cell("Meier") })?.reason).toContain("«Meier» is not written in the reply");
  });
  test("a malformed proposal is reported, not repaired; text that is not JSON is refused", () => {
    expect(one("Meier zahlte 10'000.", { quote: "Meier zahlte 10'000", figure: "10'000", calc: "guess", a: cell("Meier") })).toMatchObject({ verdict: "rejected", reason: "proposal malformed: unknown calc" });
    expect(() => parseClaims("no json")).toThrow("Claims cannot be read as JSON.");
    expect(() => parseClaims("{\"claims\": 3}")).toThrow();
  });
  test("the code changes with the reply, the data and the proposal; same input gives the same code", () => {
    const proposal = JSON.stringify({ claims: [{ quote: "Meier zahlte 10'000", figure: "10'000", calc: "a", a: cell("Meier") }] });
    const first = checkClaims(SALES, "Meier zahlte 10'000.", proposal, "en");
    expect(checkClaims(SALES, "Meier zahlte 10'000.", proposal, "en").code).toBe(first.code);
    expect(checkClaims(SALES.replace("10'000.00", "10'001.00"), "Meier zahlte 10'000.", proposal, "en").code).not.toBe(first.code);
    expect(first.format).toBe(CLAIMS_FORMAT);
  });
});

describe("structured claims: the request and the printed result", () => {
  test("the request carries column names and text values, never a numeric cell", () => {
    const request = claimsRequest(SALES, "Meier zahlte 10'000.");
    expect(request.system).toBe(CLAIMS_INSTRUCTIONS);
    expect(request.user).toContain("\"Müller\"");
    expect(request.user).toContain("\"netto_chf\",\"type\":\"number\"");
    expect(request.user).not.toContain("124'800");
    expect(request.user).not.toContain("2'300");
  });
  test("the instructions forbid fitting the figure and name the open result", () => {
    expect(CLAIMS_INSTRUCTIONS).toContain("Never choose rows or a column so that the figure fits.");
    expect(CLAIMS_INSTRUCTIONS).toContain("uncheckable");
  });
  test("the German output names the three results and never calls a match correct data", () => {
    const text = renderClaims(checkClaims(SALES, "Meier zahlte 11'000.", JSON.stringify({ claims: [{ quote: "Meier zahlte 11'000", figure: "11'000", calc: "a", a: cell("Meier") }] }), "de"), "0", "de");
    expect(text).toContain("1 Aussage(n) weichen von den Daten ab.");
    expect(text).toContain("gerechnet 10'000");
    expect(text).not.toMatch(/korrekt|richtig/);
  });
});

// Each case below is a proposal a real model wrote in the three-model run of 24 December 2026 that led to a wrong or missing result.
describe("structured claims: faults found in the three-model run", () => {
  const empty = [{ column: "menge", is: "empty", value: "" }];
  test("«count of a column where that column is empty» counts the rows, not the filled cells of an empty column", () => {
    expect(one("Bei 1 Eintrag fehlt die Menge.", { quote: "Bei 1 Eintrag fehlt die Menge", figure: "1", calc: "a", a: { agg: "count", column: "menge", rows: empty } })).toMatchObject({ verdict: "confirmed", computed: "1" });
    expect(one("Bei 2 Einträgen fehlt die Menge.", { quote: "Bei 2 Einträgen fehlt die Menge", figure: "2", calc: "a", a: { agg: "count", column: "menge", rows: empty } })).toMatchObject({ verdict: "contradicted", computed: "1" });
    // Another column than the empty one keeps its meaning: filled cells among those rows.
    expect(one("Davon 1 mit Betrag.", { quote: "Davon 1 mit Betrag", figure: "1", calc: "a", a: { agg: "count", column: "netto_chf", rows: empty } })).toMatchObject({ verdict: "confirmed" });
  });
  test("a group total against the largest single cell is not checkable, never a contradiction", () => {
    const result = one("Müller ist der umsatzstärkste Kunde.", { quote: "Müller ist der umsatzstärkste Kunde", figure: "", calc: "is-max", a: { agg: "sum", column: "netto_chf", rows: who("Müller") }, b: { agg: "max", column: "netto_chf", rows: [] } });
    expect(result?.verdict).toBe("not-checkable");
    expect(result?.reason).toContain("ranking of groups");
    // The largest single value stays decidable.
    expect(one("Müller hat den höchsten Betrag.", { quote: "Müller hat den höchsten Betrag", figure: "", calc: "is-max", a: cell("Müller"), b: { agg: "max", column: "netto_chf", rows: [] } })?.verdict).toBe("confirmed");
  });
  test("a value compared with itself is rejected", () => {
    expect(one("Die Differenz beträgt 10 %.", { quote: "Die Differenz beträgt 10 %", figure: "10", calc: "percent-change", a: cell("Meier"), b: cell("Meier") })).toMatchObject({ verdict: "rejected" });
  });
  test("a comparison without a figure does not cover the figure of its quote: a false figure there stays listed, not confirmed", () => {
    const report = checkClaims(SALES, "Roth hat mit -2'300.03 CHF den kleinsten Betrag.", JSON.stringify({ claims: [{ quote: "Roth hat mit -2'300.03 CHF den kleinsten Betrag", figure: "2'300.03", calc: "is-min", a: cell("Roth"), b: { agg: "min", column: "netto_chf", rows: [] } }] }), "en");
    expect(report.claims[0]).toMatchObject({ verdict: "confirmed", figure: "" });
    expect(report.claims[0]?.reason).toContain("was not compared");
    expect(report.uncovered.map(u => u.token)).toEqual(["-2'300.03"]);
    expect(report.status).toBe("open");
  });
  test("a percentage token includes its sign but a proposal's figure does not: it still covers that very percentage", () => {
    const report = checkClaims(SALES, "Meier: 25.00 %.", JSON.stringify({ claims: [{ quote: "Meier: 25.00 %", figure: "25.00", calc: "percent-of", a: { agg: "count", column: "", rows: who("Meier") }, b: { agg: "count", column: "", rows: [] } }] }), "en");
    expect(report.claims[0]?.verdict).toBe("confirmed");
    expect(report.uncovered).toEqual([]);
  });
  test("a short figure of the same line does not cover a longer one that contains its digits", () => {
    const reply = "Meier: 2 Stück, 10'000.02 CHF.";
    const report = checkClaims(SALES, reply, JSON.stringify({ claims: [{ quote: "Meier: 2 Stück", figure: "2", calc: "a", a: cell("Meier", "menge") }] }), "en");
    expect(report.claims[0]?.verdict).toBe("confirmed");
    expect(report.uncovered.map(u => u.token)).toEqual(["10'000.02"]);
  });
});

describe("tronm-claims-3: a summary line under the table is named, never an all-confirmed result", () => {
  // Invented list of invoices with a summary line as its last line.
  const LIST = "Beleg;Netto;Brutto\nRE-3001;1'000.00;1'081.00\nRE-3002;2'500.00;2'702.50\nRE-3003;400.00;432.40\nTotal;3'900.00;4'215.90\n";
  const sum = (figure: string) => JSON.stringify({ claims: [{ quote: `zusammen ${figure}`, figure, calc: "a", a: { agg: "sum", column: "Brutto", rows: [] } }] });
  test("the doubled sum still recomputes as a match, but the result is open and the note names the line", () => {
    const report = checkClaims(LIST, "Die Belege ergeben zusammen 8'431.80 CHF.", sum("8'431.80"), "de");
    expect([report.claims[0]?.verdict, report.status, report.format]).toEqual(["confirmed", "open", "tronm-claims-3"]);
    expect(report.notes.join(" ")).toContain("Die letzte Zeile (Datenzeile 4) entspricht in «Netto», «Brutto» der Summe aller Zeilen darüber");
    expect(renderClaims(report, "0", "de")).toContain("? Die letzte Zeile (Datenzeile 4)");
  });
  test("the same file without the summary line is all-confirmed for the real sum and carries no note", () => {
    const report = checkClaims(LIST.replace("Total;3'900.00;4'215.90\n", ""), "Die Belege ergeben zusammen 4'215.90 CHF.", sum("4'215.90"), "de");
    expect([report.status, report.notes]).toEqual(["all-confirmed", []]);
  });
});

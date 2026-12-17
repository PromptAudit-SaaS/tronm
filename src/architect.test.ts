import { describe, expect, test } from "bun:test";
import { ARCHITECT_LIMITS, architectRequest, assembleBuildOrder, checkArchitectInput, draftNumbers, parseDraft, validateDraft, type ArchitectDraft, type ArchitectInput } from "./architect";

const input: ArchitectInput = {
  facts: "A page that lists my 8 handmade tables with a contact link. First step: list and detail view with sample data. No payment, no cart, no sign-in.",
  existing: "React and TypeScript. The start page must stay.",
  limits: "No paid service.",
  online: true,
};
const draft: ArchitectDraft = {
  summary: "A public list of 8 tables with a detail view and a contact link; sample data first.",
  questions: [],
  proposals: [{ choice: "Keep the sample data in one typed file.", reason: "Easy to replace later." }],
  modules: [{ name: "Table list", responsibility: "Shows all tables.", contract: "Input: table data. Output: cards. Error: empty list message." }],
  steps: [{ title: "List with sample data", change: "Add the list page.", verification: "Open the page and count 8 cards." }],
  tests: [{ scenario: "Empty data", expected: "A plain message instead of an empty page." }],
  risks: ["Final pictures are not provided yet."],
};

describe("build order for software work", () => {
  test("the request carries the statements as data and states 'online' only on the person's declaration", () => {
    const request = architectRequest(input);
    expect(request.user).toContain(JSON.stringify(input.facts));
    expect(request.user).toContain("stated by the person");
    expect(request.text.startsWith(request.system)).toBe(true);
    expect(architectRequest({ ...input, online: false }).user).toContain('"goesOnline":"not stated"');
    expect(architectRequest({ ...input, existing: "", limits: "" }).user).toContain('"existing":"not stated"');
  });
  test("limits: too short, too long, and every field bounded", () => {
    expect(() => checkArchitectInput({ ...input, facts: "a shop" })).toThrow();
    expect(() => checkArchitectInput({ ...input, facts: "x".repeat(ARCHITECT_LIMITS.facts + 1) })).toThrow();
    expect(() => checkArchitectInput({ ...input, existing: "x".repeat(ARCHITECT_LIMITS.existing + 1) })).toThrow();
    expect(() => checkArchitectInput({ ...input, limits: "x".repeat(ARCHITECT_LIMITS.limits + 1) })).toThrow();
  });
  test("the reply shape is validated without completing it; surplus entries are dropped", () => {
    expect(parseDraft(`Here it is:\n\`\`\`json\n${JSON.stringify(draft)}\n\`\`\``)).toEqual(draft);
    expect(() => validateDraft({ ...draft, summary: "" })).toThrow();
    expect(() => validateDraft({ ...draft, steps: [{ title: "Only a title" }] })).toThrow();
    expect(() => validateDraft({ ...draft, risks: "none" })).toThrow();
    expect(() => validateDraft([])).toThrow();
    const many = validateDraft({ ...draft, questions: Array.from({ length: 5 }, (_, i) => ({ question: `Q${i}?`, reason: "r" })), extra: "ignored" });
    expect(many.questions).toHaveLength(3);
    expect(validateDraft({ summary: "s" }).modules).toEqual([]);
  });
  test("questions stop the order: nothing is planned on an unanswered decision", () => {
    const result = assembleBuildOrder(input, { ...draft, questions: [{ question: "Which products?", reason: "It decides the first scope." }], modules: [], steps: [], tests: [] });
    expect(result).toEqual({ mode: "clarify", questions: [{ question: "Which products?", reason: "It decides the first scope." }] });
  });
  test("a draft without questions needs parts, steps and tests", () => {
    expect(() => assembleBuildOrder(input, { ...draft, tests: [] })).toThrow("incomplete");
    expect(() => assembleBuildOrder(input, { ...draft, modules: [] })).toThrow("incomplete");
  });
  test("the order keeps the person's statements unchanged, marks the draft as unverified and names all areas of a sound build", () => {
    const result = assembleBuildOrder(input, draft);
    if (result.mode !== "order") throw new Error("expected an order");
    for (const value of [input.facts, input.existing, input.limits]) expect(result.text).toContain(value);
    expect(result.text).toContain("nothing in them was run or verified");
    expect(result.text).toContain("Goes online: stated by me.");
    for (const area of ["Maintainability:", "People first:", "Speed:", "Trust boundary:", "Secrets and personal data:", "Law:", "Tests:"]) expect(result.text).toContain(area);
    expect(result.text).toContain("not legal advice");
    expect(result.text).toContain("Check to run (not yet run): Open the page and count 8 cards.");
    const offline = assembleBuildOrder({ ...input, existing: "", limits: "", online: false }, draft);
    if (offline.mode !== "order") throw new Error("expected an order");
    expect(offline.text).toContain("Goes online: not stated; do not assume it.");
    expect(offline.text).toContain("Read the project before you change anything.");
  });
  test("the German frame carries the same statements", () => {
    const result = assembleBuildOrder(input, draft, "de");
    if (result.mode !== "order") throw new Error("expected an order");
    expect(result.text.startsWith("TRONM · BAUAUFTRAG")).toBe(true);
    expect(result.text).toContain(input.facts);
    expect(result.text).toContain("keine Rechtsberatung");
    expect(result.text).toContain("Geht online: von mir angegeben.");
  });
  test("numbers the person never wrote are reported; their own numbers and single digits are not", () => {
    expect(draftNumbers(input, draft)).toEqual([]);
    const invented = { ...draft, summary: "A list of 8 tables for 1'200 visitors, ready in 14 days." };
    expect(draftNumbers(input, invented)).toEqual(["1200", "14"]);
    const result = assembleBuildOrder(input, invented);
    expect(result.mode === "order" && result.numbers).toEqual(["1200", "14"]);
  });
});

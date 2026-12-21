import { describe, expect, test } from "bun:test";
import { conduct, WORK_INSTRUCTIONS } from "./run";
import { REVIEW_INSTRUCTIONS } from "./review";
import { intentRequest } from "./intent";
import { addEntry, emptyMemory } from "./memory";

const order = "Compare three note apps. Do not recommend one.";
const review = (claims: unknown[]) => JSON.stringify({ claims, missing: [] });
const deviation = { claim: "Recommends Alpha.", quote: "I recommend Alpha.", status: "deviation", absolute: false, reason: "The order forbids a recommendation.", followUp: "" };

/** A scripted model: records every request and answers from a list. */
function script(replies: Array<string | Error>) {
  const calls: Array<{ system: string; user: string; json: boolean }> = [];
  const ask = async (system: string, user: string, json: boolean) => {
    calls.push({ system, user, json });
    const next = replies.shift();
    if (next === undefined) throw new Error("unexpected request");
    if (next instanceof Error) throw next;
    return next;
  };
  return { calls, ask };
}

describe("direct mode", () => {
  test("two requests: the order as free text, then a JSON review of the answer", async () => {
    const model = script(["Alpha, Beta and Gamma differ in sync. I recommend Alpha.", review([deviation])]);
    const result = await conduct(order, model.ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(model.calls).toHaveLength(2);
    expect(model.calls[0]).toEqual({ system: WORK_INSTRUCTIONS, user: order, json: false });
    expect(model.calls[1]?.json).toBe(true);
    expect(model.calls[1]?.user).toContain("I recommend Alpha.");
    expect(result.review?.verdict).toBe("deviation");
    expect(result.firstAnswer).toBeNull();
    expect(result.drift?.memoryUsed).toBe(false);
  });
  test("with a project memory the working AI gets the agreement, and the answer is word-checked against it", async () => {
    const memory = addEntry(emptyMemory(), "decision", "Pickup only, no delivery", "2026-01-01");
    const model = script(["Should the cakes be pickup only, or with delivery?", review([])]);
    const result = await conduct(order, model.ask, { memory, date: "2026-01-02", lang: "en" });
    expect(model.calls[0]?.system).toContain("WORKING AGREEMENT · STATE OF 2026-01-02");
    expect(model.calls[0]?.system).toContain("- Pickup only, no delivery");
    expect(result.drift?.findings[0]).toMatchObject({ kind: "repeat", entry: "Pickup only, no delivery" });
  });
  test("a review that fails or cannot be read never discards the answer", async () => {
    const unreadable = await conduct(order, script(["The answer.", "not json"]).ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(unreadable.answer).toBe("The answer.");
    expect(unreadable.review).toBeNull();
    expect(unreadable.reviewNote).not.toBe("");
    const offline = await conduct(order, script(["The answer.", new Error("The model endpoint could not be reached.")]).ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(offline.answer).toBe("The answer.");
    expect(offline.reviewNote).toBe("The model endpoint could not be reached.");
  });
  test("revise sends the first answer back once with the review's points, and only when there are points", async () => {
    const model = script(["I recommend Alpha.", review([deviation]), "Alpha, Beta and Gamma differ in sync.", review([])]);
    const result = await conduct(order, model.ask, { memory: null, date: "2026-01-01", lang: "en", revise: true });
    expect(model.calls).toHaveLength(4);
    expect(model.calls[2]?.user).toContain("YOUR PREVIOUS ANSWER\nI recommend Alpha.");
    expect(model.calls[2]?.user).toContain("Please correct this according to my order.");
    expect(result.firstAnswer).toBe("I recommend Alpha.");
    expect(result.answer).toBe("Alpha, Beta and Gamma differ in sync.");
    expect(result.review?.verdict).toBe("no_findings");
    const clean = script(["Alpha, Beta and Gamma differ in sync.", review([])]);
    await conduct(order, clean.ask, { memory: null, date: "2026-01-01", lang: "en", revise: true });
    expect(clean.calls).toHaveLength(2);
  });
  test("a failed work request is an error, not an empty answer", async () => {
    await expect(conduct(order, script([new Error("The model endpoint rejected the key.")]).ask, { memory: null, date: "2026-01-01", lang: "en" })).rejects.toThrow("rejected the key");
  });
});


describe("direct delivery gate", () => {
  test("a deviation is held; the original draft is preserved separately", async () => {
    const r = await conduct(order, script(["I recommend Alpha.", review([deviation])]).ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(r.delivery.status).toBe("hold"); expect(r.delivery.verified).toBe(false); expect(r.answer).toBe("I recommend Alpha.");
  });
  test("a failed review cannot turn into delivery approval", async () => {
    const r = await conduct(order, script(["The answer.", "not JSON"]).ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(r.delivery.status).toBe("hold"); expect(r.delivery.blockers).toContain("Text review unavailable.");
  });
  test("even no findings gives only an unverified draft", async () => {
    const r = await conduct(order, script(["Alpha and Beta differ in sync.", review([])]).ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(r.delivery).toEqual({ status: "draft", verified: false, blockers: [] });
  });
});

describe("direct mode and the person's own words", () => {
  test("an answer that names something outside the person's limiting statement is held; without the words the match does not run", async () => {
    const answer = "Alpha, Beta and Gamma differ in sync. PromptAudit would be a fourth option.";
    const words = "compare three note apps only, do not recommend one";
    const held = await conduct(order, script([answer, review([])]).ask, { memory: null, date: "2026-01-01", lang: "en", words });
    expect(held.drift?.scope).toBe("checked");
    expect(held.delivery.status).toBe("hold");
    expect(held.delivery.blockers).toContain("Wording needs review: scope.");
    const blind = await conduct(order, script([answer, review([])]).ask, { memory: null, date: "2026-01-01", lang: "en" });
    expect(blind.drift?.scope).toBe("not-given");
    expect(blind.delivery.status).toBe("draft");
  });
});

describe("model tiers and request layout", () => {
  /** Records the fast mark and the texts of every request. */
  function recorder(replies: string[]) {
    const calls: Array<{ system: string; user: string; fast: boolean | undefined }> = [];
    const ask = async (system: string, user: string, _json: boolean, fast?: boolean) => { calls.push({ system, user, fast }); return replies.shift() ?? "{}"; };
    return { calls, ask };
  }
  test("reviews are marked for the fast model, work answers never, also in the revise round", async () => {
    const model = recorder(["I recommend Alpha.", review([deviation]), "Alpha, Beta and Gamma differ in sync.", review([])]);
    await conduct(order, model.ask, { memory: null, date: "2026-01-01", lang: "en", revise: true });
    expect(model.calls.map(call => call.fast)).toEqual([false, true, false, true]);
  });
  test("the unchanging text leads every request and the changing text follows it", async () => {
    const memory = addEntry(emptyMemory(), "decision", "Pickup only, no delivery", "2026-01-01");
    const model = recorder(["I recommend Alpha.", review([deviation]), "Alpha, Beta and Gamma differ in sync.", review([])]);
    await conduct(order, model.ask, { memory, date: "2026-01-02", lang: "en", revise: true });
    const [work, firstReview, rework, secondReview] = model.calls;
    // Work: identical system text in both rounds; the second user text starts with the whole first one.
    expect(rework?.system).toBe(work?.system ?? "");
    expect(rework?.user.startsWith(`${work?.user}\n`)).toBe(true);
    // Review: fixed instructions, then the order, then the answer as the last and only changing part.
    expect(firstReview?.system).toBe(REVIEW_INSTRUCTIONS);
    expect(secondReview?.system).toBe(REVIEW_INSTRUCTIONS);
    const lead = `Review these two texts and return only the JSON object.\n<order>\n${order}\n</order>\n<answer>\n`;
    expect(firstReview?.user.startsWith(lead)).toBe(true);
    expect(secondReview?.user.startsWith(lead)).toBe(true);
    // Reading: the instructions do not depend on the person's words.
    expect(intentRequest("Make a cake page.").system).toBe(intentRequest("Write a letter to my landlord.").system);
    expect(intentRequest("Make a cake page.").user).toContain("Make a cake page.");
  });
});


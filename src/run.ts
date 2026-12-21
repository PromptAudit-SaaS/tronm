/** Direct mode: the confirmed order goes to the person's own model, and the answer comes back with a text review and the local word check. Nothing here verifies the answer against the real world. */
import type { Memory } from "./memory";
import { buildReview, parseReview, reviewRequest, type Review } from "./review";
import { anchorText, checkDrift, type Drift, type Lang } from "./steer";

export const WORK_INSTRUCTIONS = "You are the working AI. Carry out the order in the user message and follow the rules it states. The person's original words in it take precedence over the reading. Answer in the person's language. Do not present an assumption as a fact, and say what you did not check.";

/** One request to the model. `json` asks for a JSON object (reading, review); the work answer is free text. `fast` marks a reading or review, which may go to the configured fast model; the work answer never does. */
export type Ask = (system: string, user: string, json: boolean, fast?: boolean) => Promise<string>;
export interface ConductOptions { memory: Memory | null; date: string; lang: Lang; revise?: boolean; /** The person's own unchanged words; with them the name match against their limiting statement runs on the answer. */ words?: string }
export interface Conducted {
  answer: string;
  /** Even a clean text comparison is an unverified draft, never factual or completion approval. */
  delivery: { status: "hold" | "draft"; verified: false; blockers: string[] };
  /** Set when the first answer was sent back once with the review's points. */
  firstAnswer: string | null;
  review: Review | null;
  /** Why there is no review (own message), or empty. */
  reviewNote: string;
  drift: Drift | null;
}

const message = (error: unknown) => (error instanceof Error ? error.message : "Unexpected error.");

/** Work request, review request and, with `revise`, one more round of both. A failed review never discards the answer. */
export async function conduct(order: string, ask: Ask, options: ConductOptions): Promise<Conducted> {
  const system = options.memory ? `${WORK_INSTRUCTIONS}\n\n${anchorText(options.memory, options.date, options.lang)}` : WORK_INSTRUCTIONS;
  const review = async (answer: string): Promise<{ review: Review | null; note: string }> => {
    try {
      const request = reviewRequest(order, answer);
      return { review: buildReview(parseReview(await ask(request.system, request.user, true, true)), request.answer), note: "" };
    } catch (error) { return { review: null, note: message(error) }; }
  };
  let answer = (await ask(system, order, false, false)).trim();
  let firstAnswer: string | null = null;
  let reviewed = await review(answer);
  if (options.revise === true && reviewed.review?.followUp) {
    firstAnswer = answer;
    answer = (await ask(system, `${order}\n\n---\nYOUR PREVIOUS ANSWER\n${answer}\n\n---\n${reviewed.review.followUp}`, false, false)).trim();
    reviewed = await review(answer);
  }
  let drift: Drift | null = null;
  try { drift = checkDrift(options.memory, answer, options.lang, options.words); } catch { drift = null; }
  const blockers: string[] = [];
  if (!reviewed.review) blockers.push("Text review unavailable.");
  else if (reviewed.review.verdict !== "no_findings") blockers.push(`Text review: ${reviewed.review.verdict}.`);
  if (!drift) blockers.push("Local wording check unavailable.");
  else for (const finding of drift.findings) blockers.push(`Wording needs review: ${finding.kind}.`);
  return { answer, firstAnswer, review: reviewed.review, reviewNote: reviewed.note, drift,
    delivery: { status: blockers.length ? "hold" : "draft", verified: false, blockers } };
}

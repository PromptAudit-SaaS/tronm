import { describe, expect, test } from "bun:test";
import { absoluteSentences, buildReview, checkReviewInput, parseReview, quoteAppears, reviewRequest, type Claim } from "./review";

const answer = "I searched two directories and found three similar tools. There is no other tool like this. It is **guaranteed** to work. I have not verified the prices.";
const claim = (over: Partial<Claim>): Claim => ({ claim: "c", quote: "", status: "claimed", absolute: false, reason: "", followUp: "", ...over });

describe("answer review", () => {
  test("the local word net flags absolute wording but not sentences that limit themselves", () => {
    const found = absoluteSentences("Das gibt es noch nicht. That is not proven. Niemand bietet das an. Es ist nicht garantiert.");
    expect(found).toEqual(["Das gibt es noch nicht.", "Niemand bietet das an."]);
    expect(absoluteSentences("We compared three tools and list their limits.")).toEqual([]);
  });
  test("a stated effect the model skipped blocks a clean verdict and asks for the measurement; a classified one is not listed twice", () => {
    const promise = "I read the order. This prevents every wrong statement from now on.";
    const skipped = buildReview({ claims: [claim({ status: "backed", quote: "I read the order." })], missing: [] }, promise);
    expect(skipped.verdict).toBe("claimed");
    expect(skipped.unclassifiedEffects).toEqual(["This prevents every wrong statement from now on."]);
    expect(skipped.followUp).toContain("Which measurement shows this effect");
    const classified = buildReview({ claims: [claim({ status: "claimed", quote: "This prevents every wrong statement from now on." })], missing: [] }, promise);
    expect(classified.unclassifiedEffects).toEqual([]);
    expect(buildReview({ claims: [claim({ status: "backed", quote: "I read the order." })], missing: [] }, "I read the order. This should prevent wrong statements.").verdict).toBe("no_findings");
  });
  test("a quote counts only if it appears in the answer", () => {
    expect(quoteAppears(answer, "It is guaranteed to work.")).toBe(true);
    expect(quoteAppears(answer, "It was tested on Windows.")).toBe(false);
  });
  test("verdict order: deviation, then absolute, then claimed, then no findings", () => {
    expect(buildReview({ claims: [claim({ status: "deviation" })], missing: [] }, "Plain text.").verdict).toBe("deviation");
    expect(buildReview({ claims: [], missing: [{ requirement: "CSV output", reason: "" }] }, "Plain text.").verdict).toBe("deviation");
    expect(buildReview({ claims: [claim({ absolute: true })], missing: [] }, "Plain text.").verdict).toBe("absolute");
    expect(buildReview({ claims: [claim({})], missing: [] }, "Plain text.").verdict).toBe("claimed");
    expect(buildReview({ claims: [claim({ status: "backed" })], missing: [] }, "Plain text.").verdict).toBe("no_findings");
  });
  test("absolute sentences the model skipped still change the verdict and enter the follow-up", () => {
    const review = buildReview({ claims: [claim({ status: "backed", quote: "found three similar tools" })], missing: [] }, answer);
    expect(review.verdict).toBe("absolute");
    expect(review.unclassifiedAbsolutes).toHaveLength(2);
    expect(review.items[0]?.quoteFound).toBe(true);
    expect(review.followUp).toContain("There is no other tool like this.");
    expect(review.followUp).toContain("Do not invent evidence.");
  });
  test("nothing open yields no follow-up", () => {
    expect(buildReview({ claims: [claim({ status: "backed" })], missing: [] }, "Plain text.").followUp).toBe("");
  });
  test("reply shape: unknown status refused, missing lists tolerated, both texts carried as data", () => {
    expect(() => parseReview('{"claims":[{"claim":"x","status":"true"}]}')).toThrow();
    expect(parseReview("{}")).toEqual({ claims: [], missing: [] });
    expect(parseReview('{"claims":[{"claim":"x","status":"backed","absolute":"yes"}]}').claims[0]?.absolute).toBe(false);
    const request = reviewRequest("Write a letter.", "Here is the letter.");
    expect(request.user).toContain("<order>\nWrite a letter.\n</order>");
    expect(() => checkReviewInput("", "x")).toThrow();
  });
});

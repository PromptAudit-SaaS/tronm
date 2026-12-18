# Contributing to TRONM

TRONM aims to help people and AI understand each other, preserve the person's purpose and produce better work. Real use and voluntary feedback should guide its development. Positive and negative experiences are equally welcome. You do not need technical vocabulary: describe what you wanted in your own words.

## Current status

TRONM 0.12.0 is an MIT-licensed open-source package published on npm as [@promptaudit/tronm](https://www.npmjs.com/package/@promptaudit/tronm) and maintained in [PromptAudit-SaaS/tronm](https://github.com/PromptAudit-SaaS/tronm). Use the [issue template chooser](https://github.com/PromptAudit-SaaS/tronm/issues/new/choose) for voluntary, sanitised reports. No report is sent automatically and no conversation is collected.

## Protect your information first

Treat every public report and attachment as visible to anyone. Never post passwords, API keys, tokens, personal data, customer names or confidential project content. Do not paste a whole conversation or upload a project archive. Remove identifying details from screenshots, file paths and logs too.

Use a small fictional example that preserves the problem. If replacing details changes the behaviour, say that the original could not safely be shared and that the example is not a confirmed reproduction. Do not publish a security exploit that could expose other people's information; wait for a verified private reporting channel. No such channel is specified in this candidate.

## Share an experience

Choose the template that fits your experience:

- [Unexpected or negative result](templates/issue-bug.md): a misunderstanding, lost requirement, missed error, unnecessary hold or other unwanted outcome.
- [Helpful or positive result](templates/issue-evidence.md): what helped, what you checked and what remains uncertain. Mixed outcomes belong here too; do not omit drawbacks.
- [Improvement proposal](templates/issue-proposal.md): the problem, the proposed change and a way to check both benefit and possible harm.

You can start with a short description. Useful details, when available, are the TRONM version, tool or command used, the person's intended result, a sanitised input, TRONM's reading or output, the actual outcome and how it was checked. Distinguish your observations from the AI's claims. State whether the AI actually called TRONM, whether you copied its text manually, or whether that is unknown.

A report of benefit is not proof of general superiority. For a comparison with and without TRONM, use the same task and record differences in model, instructions, context and checks. If no comparison was run, say so. Missing evidence does not make an experience unwelcome; it limits the conclusion that can be drawn from it.

## Proposed review process

Reproduce → analyse → decide → improve when justified → retest → report back.

1. Read the person's intended result before judging the output. Ask only for missing details that materially affect the analysis; never ask for confidential originals.
2. Separate observed behaviour, interpretations and unanswered questions. Try the safe example and record the exact version and checks. If it cannot be reproduced, keep that gap visible rather than dismissing the experience.
3. Analyse the cause and affected paths. Consider both the reported benefit and costs: false alarms, missed errors, extra questions, lost requirements and increased effort. Do not equate fluent wording or a file hash with correctness.
4. Record the decision: needs clarification, reproduced, not reproduced, accepted for improvement, or not planned with a reason. These are proposed review states, not an automated queue or a promised response time.
5. Make a justified change with a regression test for the reported case and a counterexample where unchanged behaviour matters. For documentation changes, review consistency, links and claims instead of writing a wording-only test.
6. Retest the original safe case and relevant neighbouring cases. Report what changed, what was actually checked and what remains open. Request a voluntary retest from the reporter, without implying they have already confirmed the fix.

Feedback informs reviewed changes; TRONM does not automatically learn from reports or retrain a model. A positive report does not establish improved internet information or future AI training quality. Those wider effects remain part of the vision and need separate evidence.

## Propose a code or documentation change

Keep the change focused on a reported need. Explain the intended result, the evidence, the affected behaviour and any remaining uncertainty. Preserve the original person's wording in fictional fixtures; do not turn an interpretation into a requirement they supposedly stated.

From this source directory, the existing package tests run with:

```sh
bun run test
```

Report the commands you actually ran and their results. Do not imply that a local test proves acceptance in an AI client, Windows/macOS support, publication or a real user's outcome. Keep runtime dependencies at zero and preserve the explicit permission boundaries for network access and writing files. Changes to model instructions or drift rules also need the evaluations described in `AGENTS.md`.

## Repository layout

The three Markdown issue templates are kept under `templates/` and copied into `.github/ISSUE_TEMPLATE/` by the standalone preparation script. The standalone repository runs `.github/workflows/ci.yml`; `templates/ci.yml` is its source template. A workflow file is not evidence that a run passed: consult the repository Actions results.

GitHub source updates do not change the published npm package; future npm versions require a separate release. These documents transmit no feedback; submitting a public GitHub issue is your explicit action.
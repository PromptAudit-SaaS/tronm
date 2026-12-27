<p align="center"><img src="assets/tronm-logo.svg" alt="TRONM" width="560"></p>

# TRONM

[![GitHub stars](https://img.shields.io/github/stars/PromptAudit-SaaS/tronm?style=flat&label=GitHub%20stars)](https://github.com/PromptAudit-SaaS/tronm)

[Watch the local example](#see-it-in-20-seconds) · [Source and feedback](https://github.com/PromptAudit-SaaS/tronm/issues)

**In a long AI session the agreement wears off: a rule from the start is dropped, a file you said to leave alone gets rewritten, and the task is reported as done.** TRONM is a local check for exactly that.

**It can show this because** it binds your exact words and the SHA-256 of every file you name *before* the AI edits, and re-reads them afterwards. That is plain local code, not a second AI watching the first. It reports what changed; it does not block the write.

### Animated walkthrough

<p align="center"><img src="https://raw.githubusercontent.com/PromptAudit-SaaS/tronm/main/media/file-guardian.gif" alt="Animated TRONM walkthrough: mechanical arms illustrate a simulated AI task, with real local CLI checks reporting an unexpected protected-file change and a deleted test, then checking the corrected files" width="880"></p>

**45-second illustrated demonstration · TRONM 0.17.0.** The AI task and workspace are simulated; the local CLI output comes from a real run on fictional files. The robot and zooms illustrate the workflow, not an AI-client integration. TRONM reports changes after writing; it does not automatically prevent writes or block commits.

### Terminal recording

<p align="center"><img src="assets/demo.gif" alt="Terminal recording in three steps: a person says which file may change, the AI also changes a protected file and deletes a test, and the TRONM step receipt reports the work contract as held with both reasons" width="820"></p>

A person says which file may change. The AI changes that file, rewrites a protected one and deletes a test nobody named. TRONM re-reads the project and says so. It reports the change afterwards; it does not block the write.

**Try it** without installing anything or touching a project (fixed fictional input, no model, no network call by TRONM):

```sh
npx --package @promptaudit/tronm tronm demo
```

| What you will ask first | What the source does |
| --- | --- |
| Does it phone home? | No telemetry. A network call happens only with `--ask`, or on a click on the local page `tronm ui` when you configured a model, and then only to the model address you set yourself (`TRONM_API_URL`). |
| Does it cost tokens? | The checks call no model. Only `--ask`, or a click on the local page when a model is configured, sends text to that model. In an AI client, TRONM's tool results are part of that conversation like any other tool's; from 0.14.0 on, `brief: true` leaves out the texts the AI passed in. |
| Does it change my files? | Nothing is written without `--write`, and then only `TRONM.md`, `HANDOVER.md` and its own marked section in one rule file. |
| What do I have to trust? | MIT, zero runtime dependencies, Node 22+. The checks are word patterns, literal quotes and hashes you can recompute (`tronm witness --verify`). |

What it is not: it does not understand your task, verify facts, run your tests or make a model obey. The [boundaries](#boundaries) are part of the product.

### Outside checks, not model interpretability

Mechanistic interpretability studies how a model works internally. TRONM checks declared work from the outside: literal wording, named file conditions and before/after hashes within its documented limits. It does not inspect model weights or internal activations, and its local checks do not require access to a model’s internals. It does not reveal model reasoning or certify that an answer is correct. These are different approaches, not interchangeable guarantees.

**Say it in your own words. TRONM helps the AI understand what you mean — and keeps the work honest afterwards.**
**From Vibe Coding to Craft Coding:** keep the speed of AI-assisted building, without letting prompt drift or silent rewrites break your project.

People should not have to talk like machines. A child with typos, a craftsman in a hurry, someone who is annoyed, an expert: each writes the way they write. TRONM sits between those words and the AI that does the work. It is a tool for the AI as much as for the person.

MIT · zero dependencies · Node 22+ · works with any AI · nothing is sent anywhere unless you say `--ask` or click on the local page with your own model configured.

> **Current version: 0.17.1, MIT licensed (27 December 2026).** A correction release for the figure check (`tronm data`, format `tronm-data-13`): nine sentences from an independent test of 0.17.0 that were wrongly passed now end as a finding or as "not checkable"; commands, tools, receipts and contract formats are unchanged. 0.17.0 (published on npm on 26 December 2026) added three-outcome data checks, nested JSON totals, yearly ledgers, declared percentage and sum checks for monthly pay slips, header recognition and declared footer totals. Publication, CI and Registry read-backs for each version are recorded in [RELEASE.md](https://github.com/PromptAudit-SaaS/tronm/blob/main/RELEASE.md) and are not asserted in this file, because the README inside an npm package is written before publication. Known wording gaps of the figure check are listed under "What was measured". Source repository: [PromptAudit-SaaS/tronm](https://github.com/PromptAudit-SaaS/tronm). A published package is not a guarantee of correctness or compatibility.

0.13.0 adds automatic project-memory discovery to CLI receipts and receipt verification. Named files and contracts still need `--dir`; MCP access is unchanged. Version 0.13.0 was published on GitHub and npm on 19 December 2026. It was installed from npm in an empty directory and its CLI memory discovery, receipt verification and sixteen MCP tools were checked; Claude/Gemini sessions were not run.

0.13.1 changes no behaviour: it adds the `mcpName` ownership marker to the package manifest and a [`server.json`](server.json) descriptor, both required for a listing in the official MCP Registry. 0.13.1 was published on npm on 19 December 2026 and installed from npm in an empty directory (version and sixteen MCP tools checked). The official MCP Registry accepted it the same day: its API returned `io.github.PromptAudit-SaaS/tronm` 0.13.1 with status `active` and `isLatest: true` ([Registry entry](https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/tronm)). A Registry listing is neither a certification nor an entry in an AI client's own directory.

0.14.0 (published on GitHub and npm on 21 December 2026; not submitted to the MCP Registry) adds the saved closing: `tronm handover --write` stores the closing of a session as `HANDOVER.md`, `tronm resume` prints it for the next session after comparing it with the SHA-256 recorded when it was written, and `--auto` is the optional mode without the confirmation step. Checked with the package tests and one hand run of the built CLI; no AI-client session was run with it, and whether it shortens re-entry or reduces lost context was not measured.

The same release adds three things for long sessions: `tronm context` proposes the files your own words name as the context of one task (`--auto` accepts the list without the question); the AI-client connection gets two read-only tools, `read_closing` and `suggest_context`, eighteen in total (the earlier 0.13.1 has sixteen); and the `prepare_`/`assess_` tools take `brief: true`, which leaves out the words and the reply the AI passed in. Checked with the package tests, one hand run of the built CLI in a terminal and one run of the built connection as a process; no AI-client session was run with them, and no effect on answer quality or on a model's context use was measured.

Publication check, 21 December 2026: GitHub run `50708797027` completed successfully; npm served 0.14.0 with integrity and GitHub provenance. A fresh npm installation reported 0.14.0, initialized the MCP server with eighteen tools including `read_closing` and `suggest_context`, and ran `tronm demo` with exit 0. The package suite passed 263 tests. No Claude Desktop session with 0.14.0 was run here.

0.15.0 (published on GitHub and npm on 21 December 2026; not submitted to the MCP Registry) adds one-file textual outlines (`tronm skeleton` / `read_skeleton`), bounded exact-name symbol discovery (`tronm symbol` / `find_symbol`, twenty MCP tools in total), optional fast-model routing (`TRONM_FAST_MODEL`) for reading and review at the same endpoint, fixed instruction order and provider-reported usage. Publication check: GitHub run `50780686262` completed successfully; npm served 0.15.0 with integrity and GitHub provenance. A fresh npm installation reported 0.15.0, ran `tronm demo` with exit 0 and listed twenty MCP tools including `read_skeleton` and `find_symbol`. The standalone suite passed 292 tests. No Claude Desktop session with 0.15.0 was run here.

## See it in 20 seconds

The recording is at the [top of this page](#tronm). A person says which file may change. The AI changes that file, rewrites a protected one and deletes a test nobody named. TRONM re-reads the project and says so. It reports the change afterwards; it does not block the write.

The recording is drawn by `scripts/render-demo.py` from one real run of the CLI built from this source (0.16.0, built from source) in a fictional four-file project. The coloured dot stands for the signal emoji. The picture shows selected lines of that run: the receipt's signal line and its work-contract line, both hold reasons and the exit code; the four lines beginning with `#` in the middle describe the fictional AI's work and are not TRONM output. The complete output of that same run, also in `assets/demo.txt`:

```text
# TRONM 0.16.0, built from source. `tronm` stands for `node dist/cli.js`.
# Fictional four-file project. Complete output of both commands (stdout, then stderr).

$ cat words.txt
Change only the webhook: retry three times. Leave billing as it is.

$ tronm contract contract.json --dir . --bind > ../snapshot.json
Bound. Keep this snapshot outside the project and pass it back after the work. Nothing was written.

# the AI edits webhook.js. It also edits billing.js and deletes webhook.test.js, which nobody asked for.

$ tronm witness ../reply.md --dir . --contract ../snapshot.json --words words.txt
🔴 TRONM · Work contract held · Revise
TRONM step receipt [v7] · 0.16.0 · 2026-12-22T15:44:25Z
Status: Address contract hold reasons · task content not reviewed · Reply and check data bound.
Reply: 4ef5bde18751 · 36 characters
Word check: no finding
Project memory: not present
Task words: adcf4bd83ea1 · 67 characters · 1 limiting statement(s)
Work contract: 29cac6e748dd · snapshot bda9e05df275 · held · 2 hold reason(s)
Code: 3e4780461e168461
Evidence: Records the local word-check result and binds this reply and the named file snapshots with SHA-256. Scope: wording and text/file matching; factual review is separate. Task limit: only a name match against the passed words; drift without a new name written with an inner capital is not found. The contract result comes from re-reading at that moment: the files named in the contract and, from contract format 3, the other files below the project directory by name and hash within fixed limits; no write was blocked. Check it yourself: tronm witness <file with reply and receipt> --verify
✕ Work contract held · Revise: 2 hold reason(s) in the named contract files need attention.
Name match against the limiting statement ran. It sees names written with an inner capital only, not topics.
No finding from the word checks. This does not mean the reply is right.
Work contract holds: Protected file changed: billing.js
Work contract holds: Unnamed file removed: webhook.test.js

Nothing was sent or written. Put these lines unchanged below the reply. A receipt with findings is still a receipt: it states them.
(exit code 2)
```

## From Vibe Coding to Craft Coding

Same core, two ways in. Whether you build prototypes with AI or audit production repositories, TRONM keeps the working agreement explicit and checkable.

### Track 1: For Builders & Vibe Coders

Vibe coding makes the first prototype fast — and often breaks it ten prompts later when the AI silently rewrites working files, invents requirements or forgets what you decided.

**Craft Coding** treats AI work like structured building blocks:
- **Recipe before building:** capture your exact words and confirm the reading before any file changes (`tronm intent`, `tronm ui`).
- **Lock the baseplate:** name which files may change and which must stay untouched before the AI edits (`tronm contract --bind`).
- **Check the fit:** re-read changed files and verify the step receipt afterwards (`tronm contract`, `tronm witness --verify`).

Run the local browser interface from source:

```sh
node dist/cli.js ui --dir /path/to/your/project
```

### Track 2: For Engineering, Security & Audit Teams

Teams need inspectable boundaries rather than blind trust in model outputs:
- **Pre-edit file contracts (`contract.ts`):** bind SHA-256 hashes of `mayChange` and `mustStay` files and literal conditions before an agent edits; hold on unexpected changes or unrun runtime checks. Since 0.16.0, names and hashes of the other project files are bound as well, so a created, removed or changed file nobody named holds too.
- **Source-quote checks (`answer-gate.ts`):** check declared answer coverage and local source quotes against named files (literal match, not truth certification).
- **Reproducible step receipts (`witness.ts`):** unkeyed SHA-256 receipts binding the exact reply text, word-check result, `TRONM.md`, task words and contract state — independently recomputable via `--verify`.
- **Strict local boundary:** zero runtime dependencies, read-only stdio MCP server (`tronm mcp --dir <project>`), no telemetry, no network call without `--ask`, no file write without `--write`.

TRONM checks what it can read and compare locally; it does not intercept external AI hosts, execute project test suites on its own, or certify semantic correctness.

## Vision: better work today, better information tomorrow

TRONM's ambition goes beyond a software utility, an open-source package or faster task completion. It is intended to help people and AI work together more accurately, preserve the person's purpose and produce results worth relying on. Quality is the goal; speed and savings should follow from better work, not replace it.

The founder's vision connects today's work to tomorrow's information: clearer requests, faithful execution and meaningful checks could improve the work people publish. If that work is later used by people or AI systems, its quality could benefit them in turn. The ambition is a positive change in today's reality and in the future relationship between people, AI and shared knowledge—not merely a productivity feature.

This is a proposed chain of effects, not a measured outcome:

```text
Human intention → clearer task → checked work → better published information
                                                   ↓
                                  potential benefit to people and future AI
```

The long-term vision is widespread use by people and AI systems across tools, including development environments. Open source is a way to make that work accessible; it is not the whole purpose of TRONM.

A good request alone does not make an answer true. Checks cover only what they actually examine, and not every conversation or published result becomes training data. Even universal adoption would not by itself establish that all information is correct or that future models improve. TRONM does not currently prove that it repairs the internet, prevents model collapse or guarantees expert-quality results.

The practical standard for this vision is evidence: compare work with and without TRONM on the same tasks, independently assess fidelity to the person's intention and result correctness, and record missed errors, unnecessary corrections and costs. Wider effects on published information and future AI would need their own evidence, beyond local software tests. See **What was measured** and **What is not shown** below.

## Prior art and differentiation

This is a bounded comparison of public documentation, not an exhaustive internet survey or proof of worldwide uniqueness. Related systems were not installed or independently benchmarked. Their descriptions below are author-reported capabilities, not verified performance. Reviewed for this change on 17 December 2026.

| Criterion | TRONM source candidate | Rel(AI)Build | GuardRail | Signum | Guardrails AI (Regex Match example) |
|---|---|---|---|---|---|
| Main unit | A person's literal words, proposed reading, named files and declared answer evidence | Agent definitions and governed development phases | Proposed actions and execution permissions | Project decisions and scoped work contracts | A string validated against a pattern |
| Check mechanism | Local literal checks and unkeyed SHA-256 bindings; model may propose the reading | Deterministic configuration governance, permission checks and requirement/file/test traceability | Deterministic policy checks plus semantic risk analysis | Contract-first workflow; current README describes owner review and acceptance | Deterministic regular expression matching; no inference model needed for this validator |
| Timing | Reading and answer requirements can be bound before edits; named files and submitted evidence re-read afterwards | Controls before model invocation and across development phases | Before action execution; passport re-checked at gateway | Decisions and scope agreed before substantial changes | On validation of supplied output |
| Evidence unit | Source-quote matches and reproducible step receipts; not truth certification | Content hashes, HMAC lockfiles and hash-chained logs | Action hash bindings and hash-chained decision log | Project journal and contract/check state; exact receipt equivalence not established | Pattern result; contract/receipt equivalence not established |
| Integration boundary | Local Node CLI and stdio MCP, no runtime package dependencies; optional own-model calls only on `--ask` | Paper describes compilation to seven IDE targets | Agent/tool execution boundary | Current repository describes a Codex plugin; older Claude workflow is separately documented | Python validator with declared dependencies |

Sources: [Rel(AI)Build paper](https://arxiv.org/html/2606.26924), [GuardRail author repository](https://github.com/Niraj21-star/guard_ai), [Signum author repository](https://github.com/heurema/signum), [Guardrails AI Regex Match documentation](https://guardrailsai.com/hub/validator/guardrails/regex_match). A missing capability in this table means it was not established from these sources, not that no implementation exists.

Deterministic checks, contracts, hashes and receipts are **not unique to TRONM**. Guardrails AI also offers rule-based validators. Signum explicitly combines checks with owner acceptance; model assistance is not by itself a broken promise. Rel(AI)Build covers more than configuration integrity. These counterexamples rule out a simple “everyone else uses another model” differentiation claim.

TRONM's engineering direction is a connected, inspectable local chain: preserve the original words → check a proposed reading → bind caller-confirmed reading and literal answer requirements into the file contract → re-read named files and submitted source quotes → issue a receipt of the measured result. That combination is a design focus, **not a demonstrated worldwide first**. A matching quote does not prove that it supports a claim's meaning, and caller-reported confirmation is not authenticated human approval.

## Real use and voluntary feedback

Positive and negative experiences should both inform TRONM's development: describe the person's purpose, the actual outcome and what was checked, then analyse the case and improve when justified. Feedback is not automatic learning or proof of wider effects on people or AI.

See [Contributing to TRONM](CONTRIBUTING.md) for the proposed review-and-retest process and three safe feedback templates. Use the [GitHub issue templates](https://github.com/PromptAudit-SaaS/tronm/issues/new/choose) for voluntary, sanitised feedback. Do not share secrets, personal data or confidential project content; nothing is collected or submitted automatically.

## What it does

| Step | Command | What you get |
| --- | --- | --- |
| Two ways to work | `tronm run`, `tronm init project`, `tronm guard` | **Direct:** your words, a reading you confirm, then your own model does the work and the answer is reviewed, in one command. **Project:** `TRONM.md` in your project plus a short section in your AI tool's rule file, and a check of replies against it. |
| Understand | `tronm intent`, `tronm ui` | A reading of the person's words: goal, what was literally said (with quotes), what is only possibly meant, what is open, and at most one question. Then an order for the working AI with the original words on top. |
| Build | `tronm architect` | For software work: an AI drafts parts, steps and acceptance cases from your description; TRONM checks the draft's shape and its numbers and writes the build order for your coding AI, with your statements on top and the working rules of a sound build (structure, people, speed, security, law by declared place, tests). With an open decision you get at most three questions instead of an order. |
| Order by hand | `tronm order` | An order from five statements of your own (idea, goal, first result, limits, how you check it). No AI reads them; nothing is inferred. `--online` adds a security baseline and names independent tools. |
| Prepare | `tronm research`, `tronm law` | A research order in three depths with source rules, and a legal-scope order built from the places you declare. |
| Check | `tronm check`, `tronm tune`, `tronm heal`, `tronm ship` | A review of an AI answer against the order (backed / claimed / deviation), prompt hints, conservative JSON repair, read-only project observations. |
| Steer | `tronm anchor`, `tronm drift` | A standing working agreement for a long AI session, built from `TRONM.md` (what is settled, what is rejected, how to answer), and a local word check of one AI reply against it, with the correction to send back. |
| Close and re-enter | `tronm handover`, `tronm resume` | The closing of a working session: what is finished and how it was checked, what is open, what must not change, the next step. With `--online`, twelve security points where only "checked, with evidence" counts as checked. The result is the text that starts the next session; with `--write` it is saved as `HANDOVER.md`, and `tronm resume` prints it again for the next session instead of the old chat. |
| Connect an AI | `tronm mcp` | A local connection for AI clients that speak the Model Context Protocol, for example Claude Desktop: the AI itself calls TRONM before it works. Twenty read-only tools in the published 0.15.0; no model call, no network, no file change. |
| Show the step | `tronm witness` | A step receipt for one reply: a few lines stating the word-check result and hashes of the exact text and the named files, which anyone can recompute with `--verify`. It records one call, not who made it. |
| Let the tool start the check | `tronm hook` (0.16.0) | An adapter for AI tools that run a command when a reply ends: the tool, not the AI, starts the word check, and findings go back to the AI once per turn. |
| Remember | `tronm memory` | One plain file, `TRONM.md`, with rules, decisions, rejected ideas, done and open points, and a re-entry text for the next AI session. |

## Example

The words, exactly as written:

```text
i want a story abot a cat that is a detektiv and it shud be funny not scary
```

```sh
tronm intent words.txt > request.txt        # 1. paste request.txt into any AI, save its reply as reply.json
tronm intent words.txt --reply reply.json --yes   # 2. TRONM checks the reply and prints the order
```

Output of step 2 (a real run; the reply came from a hosted model):

```text
TRONM · UNDERSTOOD INTENT

A person said the following in their own words. Below is how it was understood. The person has looked through this reading and confirmed it. Their original words always take precedence.

## Original words (unchanged, authoritative)
i want a story abot a cat that is a detektiv and it shud be funny not scary

## What the person wants to achieve
The person wants a funny story about a cat detective that is not scary.

## Stated explicitly
- They want a story. («i want a story»)
- The story should be about a cat. («abot a cat»)
- The cat should be a detective. («a cat that is a detektiv»)
- The story should be funny. («it shud be funny»)
- The story should not be scary. («not scary»)

## Possible meaning – not stated, do not treat as fact
Nothing further recorded.

## Open – do not silently decide or invent
- Story length
- Intended audience
- Setting
- The mystery the cat investigates

## Expertise that can help here (suggestion)
- Storytelling
- Humour
- Mystery writing

## How you work
- Answer in the person's language, in plain words and without jargon. They need not know technical terms; you bring the expertise.
- Deliver what they want to achieve, completely and carefully – not only what was literally named, but nothing that contradicts their words.
- For each open point: if it changes the result fundamentally, first ask one single short question. Otherwise make a sensible, easily changed assumption and name it at the end in one sentence.
- Do not invent numbers, names, prices, providers or promises. Separate what you checked, what you assume and what is unchecked.
- Start with one sentence saying what you understood and what you will do now.
```

That text goes to the AI that does the work.

## What TRONM checks itself

A model proposes the reading. These checks then run locally, as plain code, and cannot be talked out of it:

- **Literal quotes.** A point counts as "said" only if its quote stands in the person's words. Otherwise it is moved to "possible meaning" and you are told.
- **Invented numbers.** A number in the reading that the person never wrote is reported.
- **One question at most.** The order is not produced until the question is answered or explicitly left open. There is no second round.
- **Original words on top.** The order always carries the words unchanged and says they take precedence.
- **Confirmation is stated, not assumed.** The order says whether the person confirmed the reading (`--yes`, the prompt, or the checkbox).
- **Answer review.** Quotes must appear in the answer; sentences with absolute wording ("does not exist", "the only", "guaranteed", "proven"; German and English) are flagged even if the reviewing model skipped them. From 0.10.0 the same holds for a stated effect without a measurement ("prevents", "solves", "can no longer"): if the reviewing model did not classify the sentence, the verdict is at least "statements without a stated basis" and the follow-up asks for the measurement. `tronm check` without a reply lists both kinds locally.

## Run from source

Requires [Bun](https://bun.sh) to build; the built CLI runs on Node 22+.

```sh
git clone https://github.com/PromptAudit-SaaS/tronm.git
cd tronm
bun run build
node dist/cli.js --help
node dist/cli.js demo
bun run test
```

Below, `tronm` stands for `node dist/cli.js`.

## Where a model adds value — and where plain code decides

TRONM combines optional model interpretation with local, deterministic checks. These are complementary layers, not interchangeable proofs.

| Task | What the model contributes | What TRONM checks locally | What remains unverified |
| --- | --- | --- | --- |
| Structure unclear words (`intent`) | Proposes a goal, stated points, possible meanings and open questions from short or incomplete wording. | Reply shape, literal quotes in the original words, invented-number warnings and at most one clarification question; the order retains the original words and states confirmation. | Whether the proposed meaning is what the person intended. The person reviews the reading; a reported confirmation is not independently verified. |
| Compare an answer with the order (`check`, and the review in `run`) | Proposes classifications of claims, deviations and missing requirements, including meaning-level differences that word lists can miss. | Reply shape, quotes in the answer, local absolute/effect wording and the resulting verdict and follow-up. | Whether the model missed a deviation, whether a named source supports a claim, and whether the answer is true in the world. |
| Inspect files and declared evidence (`contract`, `checkpoint`, `answer`, `witness`) | No model is needed for these checks. | Named-file hashes, literal conditions, source quotes and receipt computation. | Semantic correctness, unlisted changes, executed behaviour and whole-task completion. A contract observes changes; it does not lock files or prevent another program from writing. |

**Choose the model path explicitly:**

- Without `--ask`, `intent` and `check` print instructions for an AI. You can use copy and paste, then pass the saved model reply with `--reply`; TRONM itself makes no model request.
- With `--ask`, `intent` proposes a reading through the configured model, and `check` compares a supplied order and answer through that model. For example: `tronm intent words.txt --ask` and `tronm check order.txt answer.txt --ask`.
- `tronm run words.txt --ask` combines reading → human confirmation → work → review. The local page also offers this direct path when a model is configured. It can use the same model for work and review, so the review is not an independent verifier.
- With MCP, the connected AI supplies its own reading to `understand` / `check_reading`. TRONM's MCP server calls no additional model and opens no network connection. `check_reply` is a word check, not the model-based answer review.

For a configured hosted model, the relevant words, order and answer leave the computer for that endpoint; TRONM does not mask them. Choose a model on the same computer when that transfer is inappropriate. Model calls can cost tokens and time; they can also misinterpret the task. No automatic background model calls, new provider or measured quality improvement are implied by enabling this option. See the configuration and transfer notice below.

## Three ways to use it

**1. Copy and paste (default, no network).** `tronm intent` prints a request. Paste it into any AI chat, save the reply to a file, run `tronm intent <words> --reply <file>`. Nothing leaves your machine through TRONM.

**2. Your own model (`--ask`).** TRONM sends the request once to a chat-completions endpoint you configure, and nowhere else:

```sh
# a model on this machine, for example through Ollama's OpenAI-compatible endpoint
export TRONM_API_URL=http://localhost:11434/v1
export TRONM_MODEL=<model name>

# or a hosted provider with an OpenAI-compatible endpoint
export TRONM_API_URL=https://<provider>/v1
export TRONM_API_KEY=<your key>
export TRONM_MODEL=<model name>

tronm intent words.txt --ask
```

Plain `http` is accepted only for `localhost`. A key is required for anything that is not on this machine. With a hosted provider your words are processed by that provider under its terms; TRONM masks nothing.

**A second, smaller model for reading and review (0.15.0).** Readings and reviews are short classification requests; the work answer is the long one. If your endpoint serves a smaller model as well, name it:

```sh
export TRONM_FAST_MODEL=<smaller model name>   # optional; same endpoint, same key
```

With it, the reading (`intent --ask`, the first request of `run`, the page) and the review (`check --ask`, the last request of `run`) go to that model, and the work answer and the build-order draft stay on `TRONM_MODEL`. Nothing else changes: same address, same number of requests, same local checks, and the confirmation step stays yours. Without the variable, or with the same name in both, every request goes to `TRONM_MODEL` as before. `run` prints which request went where.

What this does not tell you: whether the smaller model reads or reviews as well as the larger one. The figures under "What was measured" belong to the one model named there. A weaker reading shows up where it always does, in the text you confirm; a weaker review can miss more. Try it on your own words before you rely on it.

**Request layout and what your provider reports.** Every request puts the text that does not change first (the fixed instructions, then the working agreement, then the order) and the text that changes last (your words, the answer under review). Providers that reuse the beginning of a repeated prompt can do so with this layout; TRONM sends no provider-specific cache instruction. After `run`, TRONM prints the token figures your provider returned, including how many prompt tokens it says it read from its cache when it reports that; `--json` carries them per request. These are the provider's numbers. TRONM counts no tokens, and a provider that reports none leaves the line out.

**3. Local page (`tronm ui`).** Opens a page on `127.0.0.1` for people who do not use a terminal: type the words, read how they were understood, answer the one question, tick "Yes, this is what I mean", copy the order. English and German, by browser language. Without a configured model the page walks through copy and paste; with one it asks your model once per click, and a button lets that model do the work on a confirmed reading and shows the answer with the review. A switch at the top changes to project mode: what `TRONM.md` holds, the section for your AI tool, a text for the start of a chat, and the check of a pasted reply. The page is reachable from this computer only. It saves nothing unless you start it with `--write`; then it can add entries to `TRONM.md` and write the section into `AGENTS.md` of the directory it was started in, and nothing else.

## Two ways to work

You choose where TRONM sits.

**Direct mode: TRONM runs the exchange.** For a task you want done without opening an AI tool yourself. It needs your own model (`--ask`, see above).

```sh
tronm run words.txt --ask            # reading → you confirm → your model works → review
tronm run words.txt --ask --revise   # sends the first answer back once with the review's points
```

TRONM asks your model for the reading and shows it. Nothing else happens until you confirm it (the prompt, or `--yes` after you have read it). Then the order goes to the same model as the working AI, the answer is reviewed against the order by a second request, and the local word check runs. The answer is printed on stdout, the findings on stderr. That is three requests to your model, five with `--revise`; the count is printed, and with `TRONM_FAST_MODEL` set also how many of them went to the smaller model. If there is a `TRONM.md` in the directory, the working AI gets it as the working agreement. If the review fails, you still get the answer, with a note that it was not reviewed.

**Project mode: TRONM lives in your project.** For work in the AI tool you already use, over days or weeks.

```sh
tronm init project "Cake ordering page" --write   # creates TRONM.md, adds a section to AGENTS.md
tronm init project --file CLAUDE.md --write       # or CLAUDE.md, GEMINI.md, .cursorrules, .windsurfrules
tronm memory add decision "Pickup only, no delivery" --write
pbpaste | tronm guard                              # status, and the word check of one reply; exit code 2 on findings
```

The section is short and does not copy your memory. It tells the tool to read `TRONM.md` before every task, not to ask again about what is settled there, not to propose what is rejected there, and how to answer. Because it points to the file, it does not go stale when you add a decision. Tools that load their rule file into every request get it every time; `TRONM.md` alone would not be read.

Writing is careful: without `--write` you see a preview. With it, TRONM adds its section at the end of the rule file or replaces its own marked section, and nothing else. An existing file is first copied to `<name>.tronm-<id>.bak` beside it. Damaged markers, links and other file names are refused. To remove the section, delete the lines between the two `tronm:guard` markers.

`tronm guard` reads only. It reports what `TRONM.md` holds, which rule files in the directory carry the section, and, when you pass a reply, the same findings as `tronm drift`.

## Commands

```text
tronm run [file] --ask [--answer <text> | --skip] [--yes] [--revise] [--dir <d>] [--lang <en|de>] [--json]
tronm init project [project words] [--file <name>] [--dir <d>] [--lang <en|de>] [--write]
tronm init direct
tronm guard [reply file] [--dir <d>] [--lang <en|de>] [--json]
tronm intent [file] [--reply <file> | --ask] [--answer <text> | --skip] [--yes] [--json]
tronm ui [--port <n>] [--dir <d>] [--write]
tronm architect [file] [--existing <file>] [--limits <text>] [--online] [--reply <file> | --ask] [--lang <en|de>] [--json]
tronm order [idea file] --goal <text> --first <text> --accept <text> [--not <text>] [--online] [--lang <en|de>]
tronm check <order> <answer> [--reply <file> | --ask] [--json]
tronm data <data file> <reply file> [--rules <rules.json>] [--path <list>] [--header <line>] [--code <code>] [--lang <en|de>] [--json]
tronm handover --done <text> --open <text> --next <text> [--project <text>] [--decisions <text>] [--keep <text>] [--online --checks <file>] [--lang <en|de>] [--dir <d>] [--write [--auto]]
tronm handover --template [--lang <en|de>]
tronm resume [--dir <d>] [--auto]
tronm context [words file] --dir <d> [--auto] [--lang <en|de>] [--json]
tronm research <quick|deep|expert> [file]
tronm law [file] --operator <place> --markets <places> [--users <kind>]
tronm memory [show|brief] [--dir <d>]
tronm memory add <project|rule|decision|rejected|done|open|next> <text> [--dir <d>] [--write]
tronm memory close <number> [--dir <d>] [--write]
tronm anchor [--dir <d>] [--lang <en|de>]
tronm drift [reply file] [--dir <d>] [--lang <en|de>] [--json] [--strict]
tronm tune [file] · tronm heal [file] · tronm ship [directory] · tronm demo
```

Input is a file, a pipe or one interactive line. Results go to stdout, notes to stderr, so commands compose:

```sh
cat words.txt | tronm intent --reply reply.json --skip > order.md
tronm memory brief | pbcopy
```

### Software work: the build order

```sh
tronm architect idea.txt --existing stack.txt --limits "No paid service." --online            # prints a request for any AI
tronm architect idea.txt --existing stack.txt --limits "No paid service." --online --reply draft.json > build-order.md
tronm intent words.txt --ask --yes > order.md && tronm architect order.md --ask > build-order.md   # from raw words to a build order
```

The model only drafts. TRONM refuses a draft that does not have the expected shape, reports numbers of two or more digits that appear nowhere in your statements, and writes the order itself: your statements unchanged, the draft marked as proposals that nobody ran, and thirteen fixed working rules for the coding AI. If the draft contains questions, no order is produced (exit code 2): add your answers to your description and run again. `--online` is your own declaration; it is never read out of the text.

### An order without any AI

```sh
tronm order idea.txt --goal "Move together, no pressure." --first "Three games for 20 minutes." --accept "Each names rules and duration." --not "Nobody drops out."
```

Idea, goal, first result and the way you check it are needed; without them nothing is produced and the missing questions are listed. TRONM arranges the statements and adds the collaboration rules; it does not interpret them.

### Closing a session

```sh
tronm handover --done "Sign-in built, checked with 12 tests." --open "Password reset is missing." --next "Build the password reset." --keep "Do not rebuild the members table."
tronm handover --template > checks.json     # fill in state and note per point, then:
tronm handover --done "…" --next "…" --online --checks checks.json
```

The text is built from your statements only; TRONM looks at no file of the project. A point marked "checked" without a note counts as "no evidence". The SHA-256 printed with it shows whether the text was changed later and nothing else.

### Saving the closing and starting the next session from it (0.14.0)

A long chat carries its whole history along. The saved closing is the alternative: the next session starts from a short text you stated yourself, not from the old conversation.

```sh
tronm handover --done "…" --open "…" --next "…" --keep "…" --dir /path/to/project --write
tronm resume --dir /path/to/project            # next session: print the saved closing for your AI
```

- `--write` prints the text, asks in the terminal whether to save it, and then writes `HANDOVER.md` in that directory. One closing is kept; a new one replaces it. Without `--write` nothing is saved, as before.
- `tronm resume` reads that one file, compares the text with the SHA-256 recorded in its second line and prints the text. If they differ, it says so, puts a warning line for the AI above the text and ends with exit code 2.
- A `HANDOVER.md` that TRONM did not write, a link, or a file above 64 KiB is refused and left as it is.

**Optional: automatic mode (`--auto`).** The default asks you at two places: before the file is saved, and in the text itself, which tells the next AI to restate where things stand and wait for your confirmation. Once you have seen that the closings are right, `--auto` removes both stops:

```sh
tronm handover --done "…" --next "…" --dir /path/to/project --write --auto   # save without the question
tronm resume --dir /path/to/project --auto                                  # the AI is told to start the next step directly
```

What `--auto` does not change: nothing is saved without `--write`; an incomplete closing is not saved; what you listed as not to change, the open points and the limit to the next step stay in the text word for word; a text that no longer matches its recorded SHA-256 is not printed at all in automatic mode. Without a terminal (a script, a pipe) `--write` needs `--auto`, because nobody could answer the question.

Limits: the SHA-256 stands in the same file as the text. It notices a text changed afterwards, not someone who changes the text and the recorded value together; it is not a seal and proves nothing about the project. "Start without waiting" is a sentence in a text: TRONM cannot make a model follow it or stop it. `tronm resume` does not read `TRONM.md`; for the standing agreement of a long session use `tronm anchor` as well. Through the AI-client connection (`tronm mcp --dir`) the tool `read_closing` returns the same saved text with its state; it never returns the automatic start and cannot save a closing, because no tool of the connection writes a file.

### Context for one task: only the files you named (0.14.0)

An AI that reads half the project before it starts fills its context with files the task does not need. `tronm context` turns the question around: which files did *you* name?

```sh
tronm context words.txt --dir /path/to/project          # proposal, then one question in the terminal
tronm context words.txt --dir /path/to/project --auto   # accept the list without the question
tronm context words.txt --dir /path/to/project --json   # the proposal only
```

- It takes the file names written in your words by their path from the project top, in order of mention, with `TRONM.md` first when it exists, and reads each one for size and SHA-256 through the same reader as the checkpoints. It prints no file content.
- At most 12 files and 131'072 bytes in total. What does not fit, does not exist, is a link, looks like a secret, is hidden or has an unsupported type is listed with its reason and left out.
- After your yes it prints the context order for your AI: read these files, in this order, and no further one without saying which and what for. `--auto` skips only the question; the limits and refusals are the same. Without a terminal the list is accepted only with `--auto`.

Limits: this is a name match, not an understanding of the task. TRONM lists no directory, so `webhook.js` is found only when that is its path from the project top; a file you did not name is not proposed, and a named file may be irrelevant. The order is a text: TRONM cannot stop an AI tool from reading other files. Whether it reduces a model's context use or improves answers was not measured.


### What a file declares, without its bodies (0.15.0)

Often an AI needs to know what a file offers, not how each function works inside. `tronm skeleton` prints the declaration lines of one file you name:

```sh
tronm skeleton src/checkpoint.ts --dir .
```

```text
 14  export interface FileReceipt { path: string; sha256: string; bytes: number }
 22  export function checkedPath(v: unknown): string { … }
 60  export async function readSource(root: string, path: string): Promise<{ … }
 83  export class Checkpoints {
 87    async prepare(directory: string, input: unknown) { … }
```

(Excerpt of the output for that file.) Functions, classes with their members, interfaces, types, enums, top-level variables and exports appear with their line number; bodies, initialisers and comments do not. The contents of string literals are replaced by `…`, except inside type declarations, where a literal is part of the type. The result names the size and SHA-256 of the file it was drawn from. Through the AI-client connection the tool `read_skeleton` returns the same outline for one path per call.

Limits: this is a textual outline that follows braces and line starts, not a parser. A declaration can be missing or cut short, above all in JSX or unusual formatting; when the structure is not recognised to the end of the file, or a limit cuts the outline (200 entries, 400 characters per entry, 16'384 bytes), the result says so (`complete: false`, exit 2) instead of looking whole. Only `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs` and `.cjs` files up to 128 KiB below the directory given with `--dir`; hidden, secret-like, dependency and linked files are refused, no directory is listed and nothing is written. The outline shows what a file declares, not what the code does: read the file itself before changing it.

Measured, 21 December 2026, on the maintainer's own project (988 TypeScript and JavaScript files, 6.77 MB): the outlines came to 5.4 % of the source bytes, and 7 files were reported as not recognised to the end. This is a byte count on one project; it was not measured in tokens, and no comparison of answer quality with and without outlines was made.

### Connecting an AI client (for example Claude Desktop)

With `tronm mcp` the AI in your client uses TRONM itself: it writes the reading or the draft, and TRONM checks it locally before the AI starts working. You do not copy texts back and forth.

```sh
bun run build                                  # once, in this directory
node dist/cli.js mcp --config --dir /path/to/your/project
```

The command prints an entry like this and writes nothing:

```json
{ "mcpServers": { "tronm": { "command": "/path/to/node", "args": ["/path/to/dist/cli.js", "mcp", "--dir", "/path/to/your/project"] } } }
```

In Claude Desktop open Settings > Developer > Edit Config, add the `tronm` entry to `mcpServers` in `claude_desktop_config.json` (keep the entries that are already there) and restart the client. `--dir` is optional: with it, the AI can read `TRONM.md` of that one directory; without it, it gets the answering rules only.

Without a source checkout, the published npm package starts the same server. The entry then reads:

```json
{ "mcpServers": { "tronm": { "command": "npx", "args": ["-y", "@promptaudit/tronm", "mcp", "--dir", "/path/to/your/project"] } } }
```

`npx` fetches the package from npm when it is not installed yet; the TRONM server itself opens no network connection. The server is also listed in the [Glama MCP directory](https://glama.ai/mcp/servers/PromptAudit-SaaS/tronm).

#### Step by step in Claude Desktop

TRONM is MIT licensed and asks for no account, key or payment of its own. You add it yourself as a local server; it does not have to be listed in Claude's own directory for that.

1. Install [Node.js](https://nodejs.org) 22 or later. `npx` comes with it. Check with `node --version`.
2. In Claude Desktop open Settings > Developer > Edit Config. This opens `claude_desktop_config.json` and creates it when it does not exist yet. The Model Context Protocol documentation names these locations:

   | System | File |
   | --- | --- |
   | Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
   | macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |

3. Put this in the file. When it already has an `mcpServers` block, add only the `tronm` entry to it and keep the others:

   ```json
   { "mcpServers": { "tronm": { "command": "npx", "args": ["-y", "@promptaudit/tronm", "mcp"] } } }
   ```

4. Quit Claude Desktop completely and start it again.
5. Ask in a new chat: "Which TRONM tools do you have?" The answer should list twenty tools with the published 0.16.0. Claude Desktop asks for your approval before a tool runs.

Add `"--dir", "/path/to/your/project"` to `args` when the AI should read the `TRONM.md` of one project. The file is strict JSON: one missing quote or extra comma and the client starts no server.

What was tried: in the owner's trials (17 and 19 December 2026) Claude Desktop listed the sixteen tools, called `understand` and `check_reading` and issued a step receipt with `witness_step`; the 19 December trial ran on an account without a paid plan and with TRONM 0.12.0 from a source copy. The `npx` entry above with 0.13.1 was not run in Claude Desktop, and macOS was not tried by hand. Which plans may use local servers is Anthropic's decision and can change.

Clients that read the official MCP Registry find the same server as `io.github.PromptAudit-SaaS/tronm`. Claude's own directory is a separate listing by Anthropic; TRONM is not submitted there.

| Tool | What the AI gets |
| --- | --- |
| `draft_guide` → `prepare_guide` → `assess_guide_step` | Draft small steps, bind literal requirements and check them in order. No host lock or runtime execution. |
| `prepare_answer` → `assess_answer` | Bind literal task requirements before drafting; then check declared reply coverage and named local source quotes. Not truth or semantic completeness. |
| `understand` → `check_reading` | Reading instructions, then the local check of its reading: literal quotes, numbers the person never wrote, at most one question, and the order to follow. |
| `plan_software` → `check_plan` | Drafting instructions for software work, then the shape check: questions stop the order; a full draft gives the build order and the number hint. |
| `working_agreement` | The standing agreement from `TRONM.md`, or the answering rules alone. |
| `check_reply` | The word check of a draft reply before it is sent. |
| `witness_step` | The step receipt for the final reply: word check, hashes, session and step number. The AI appends the lines unchanged. |
| `read_closing` (0.14.0) | The closing you saved with `tronm handover --write`, with its state (intact or changed). The text tells the AI to restate the state and wait for you. Needs `--dir`. |
| `suggest_context` (0.14.0) | The files your words name by path, with size and hash, within 12 files and 131'072 bytes; never contents. The AI is told to show you the list and read only what you accept. Needs `--dir`. |
| `read_skeleton` (0.15.0) | The declaration lines of one named TypeScript or JavaScript file with line numbers, size and hash: no bodies, initialisers or comments, string contents only inside type declarations. A textual outline, not a parser; `complete: false` when it is partial. Needs `--dir`. |
| `find_symbol` (0.15.0) | Bounded exact-name symbol discovery in TS/JS files under `--dir`: returns only name, kind, relative path, line, size and SHA-256, never source text. Needs `--dir`. |

**Smaller tool results (`brief: true`, 0.14.0).** `prepare_task`, `assess_task`, `prepare_contract`, `assess_contract`, `prepare_guide` and `assess_guide_step` send back the task words and the reply the AI passed in. With `brief: true` those texts are replaced by their length and SHA-256 prefix under `omitted`; every check result, hash, blocker and boundary stays, and the default is the full result as before. Measured on one example (1'000 characters of words, a 2'000-character reply, one file condition): the `assess_task` result went from 3'853 to 824 characters. That is the size of one tool result, not a measurement of a model's context use or answer quality; the AI decides whether to pass the option.

The existing agreement tools read `TRONM.md`. The optional task checkpoints also read explicitly named source files under the server's `--dir`; they return hashes and condition results, never file contents. No tool writes a file. It calls no model and opens no network connection; it needs no `TRONM_API_URL`. The AI decides when to call a tool: TRONM cannot make it do so, and `confirmed` in `check_reading` is what the AI reports about the person, not something TRONM can check.

### An AI that has its own terminal

Some AI coding assistants work in a sandbox with a terminal and access to npm. There you install nothing yourself: `npx` fetches the package on the first call. Tell the assistant, for example:

> Use TRONM from npm in this chat. Before you answer, save my words unchanged to a file and run `npx -y @promptaudit/tronm intent <words file>`; write your reading as JSON and check it with `--reply <reading file>`. Put your final reply in a file, run `npx -y @promptaudit/tronm witness <reply file> --words <words file>` and append the receipt lines unchanged below the reply.

- The assistant runs TRONM as a command before and after a reply. This is not a connected MCP server: the tools of `tronm mcp` are not offered this way.
- It needs a terminal and a connection to npm. A chat window without a terminal cannot fetch a package. Fetching is a network call made by `npx`; TRONM's own commands send nothing without `--ask`.
- A sandbox that is reset loses the package, and the next call fetches it again. To get the same release every time, name it: `@promptaudit/tronm@<version>`.
- The assistant decides whether it runs the commands. A standing rule in the tool's rule file or a saved skill asks for it on every reply; TRONM cannot make the assistant do so.
- Tried, not measured: both commands were run from the published package in an empty directory on Linux with Node 24 (18 December 2026), and an assistant in a Lovable chat runs them this way through a saved skill. Whether replies get better is not measured.

### A check the AI does not start itself (0.16.0)

Everywhere above, the AI decides whether it runs TRONM, so a receipt is the AI's own report. Some AI tools can run a command themselves whenever a reply ends. `tronm hook` is the adapter for that: the tool starts it, pipes in its "reply ended" event, and TRONM runs the same local word check as `tronm witness` on the reply text in that event. The person's last message is taken from the transcript file the event names, so the name match against a limiting statement runs too.

```sh
tronm hook --config            # prints the settings entry; nothing is written
```

```json
{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "npx -y @promptaudit/tronm@<version> hook", "timeout": 60 } ] } ] } }
```

Merge the entry into your own settings file. For Claude Code that is `~/.claude/settings.json` in your user folder, outside the project, and it applies from the next session.

- **With findings:** exit code 2 and the findings with the correction text on stderr. Claude Code documents that exit code 2 on its Stop event keeps the AI working and shows it that text.
- **Once per turn:** when the event says the AI is already continuing because of a stop hook, findings are printed but not handed back again.
- **Without findings, or when nothing can be checked** (no reply text, a reply above 48,000 characters, another event, unreadable input): the reply is not held. A failure of the hook never blocks work.
- **Reads only:** stdin, at most the last mebibyte of the named `.jsonl` transcript (links refused) and `TRONM.md` found as described under step receipts. Nothing is written or sent; `npx` fetching the package is the one network call, made by `npx`.
- **The entry names one fixed release**, never "latest", so a new release runs on your machine only after you change the number.

Limits: it is the word check, not a fact check or task understanding. The transcript layout is not a documented contract of the AI tool; when the person's words are not found, the receipt says `Task words: not given`. Whoever can edit the settings file, including an AI tool allowed to write there, can remove the hook. Tried: the command was run against hand-made Stop events (exit codes and output as described, covered by tests). Not tried: a real Claude Code session; other AI tools.

### Bound step guidance

For multi-step project work, use `draft_guide` to get drafting instructions, then let the connected AI propose a small plan. TRONM does not autonomously understand, decompose or develop itself. `prepare_guide` validates that plan before edits and binds it to this connection and explicit `--dir`; `assess_guide_step` checks the current step before returning the next one.

The plan shape is `{words, requirements: [{id, quote}], steps: [{id, title, requirementIds, task}]}`. Each requirement quotes the original words literally; every declared requirement must appear in at least one step. Each `task` has the same shape as `prepare_task` and repeats `words` unchanged. Limits: 8 steps, 24 requirements, 16 live guides per connection, 30-minute expiry and 128 KiB per named source. Context files for every step must exist at preparation time; output files may be created later.

Statuses are `hold`, `next-step`, and `declared-file-steps-passed`. The checker refuses skipped or replayed steps, concurrent assessment, foreign references and changed project directories. It re-reads earlier conditions before each advance, so a regression holds the next step. Failed steps can be retried without changing the binding. Runtime checks stay **not-run** and hold progression: this read-only tool does not run tests or accept a caller's tick as proof. `releaseAsCompleted` remains false even after all declared file steps pass.

For one-shot inspection:

```sh
tronm guide words.txt
tronm guide plan.json --dir /path/to/project --reply submissions.json
```

`submissions.json` is an ordered array of `{stepId, reply}`. The CLI labels this as inspection at invocation time, **not pre-edit binding**; use the same live MCP connection for a before/after workflow. Exit 2 means held or unfinished declared steps. No model call, network, writes, filesystem lock or automatic retries. Original words and conditions come from the caller: omitted requirements, wrong interpretation and semantic errors can still escape. No model-quality, cost-saving or truth guarantee follows from a passing result.

### Connected reading and evidence review

A contract may include `review` **before binding**. It carries `reading` (the existing intent JSON shape), `confirmed: true` (the caller's report of the person's confirmation), and `answerPlan` (the existing answer-gate shape: `words` and literal `requirements`). Its words must equal `task.words` exactly. Reading warnings, no supported stated point or an unresolved question refuse binding. Other open points remain visible in the reading: this is not an assessment of semantic completeness.

The reading and answer plan enter the snapshot hash in `tronm-contract-2`; assessments return separate `reviewBinding.readingCode` and `answerPlanCode`. Historical `tronm-contract-1` snapshots keep their original hash computation and cannot carry review fields. `tronm-contract-3` (source, unpublished) adds the inventory of the other project files to the snapshot and its code; `tronm-contract-1` and `-2` snapshots still verify with their own computation, carry no inventory and are reported with `unnamedFiles.observed: false`.

After editing, pass the **same final reply** with coverage and classified claims:

```sh
tronm contract /tmp/contract.snapshot.json --dir . --reply reply.txt --answer submission.json
# submission.json: {"reply":"...","coverage":[{"id":"...","quote":"..."}],
#                   "claims":[{"quote":"...","kind":"fact","source":{"path":"menu.ts","quote":"openMenu()"}}]}
tronm witness reply.txt --words words.txt --dir . --contract /tmp/contract.snapshot.json --answer submission.json
```

MCP `assess_contract` and `witness_step` accept the same submission as `answer`. Missing review submission holds even if file conditions pass. A different reply, an unnamed source, or a review supplied without pre-binding is refused. Source reads reuse the bounded no-link reader. Missing declared coverage, absent sources or non-matching source quotes hold the shared contract. Existing file/runtime/wording holds remain in force. `truthCertified`, `wholeAnswerCertified` and `releaseAsCompleted` remain false.

Contract assessment compares the original supplied reply with the submission exactly, including line endings, trailing spaces and Unicode spelling. CLI/MCP receipt adapters assess that original reply; historical receipt hashing still uses its existing normalized text. Regression cases cover LF/CRLF, trailing spaces, decomposed Unicode, verification and refusal of genuinely different submissions.

The local page does not collect answer submissions yet: review-bearing snapshots stay held there rather than falling back to file-only success. Use CLI or MCP for the connected chain. This adds no hosted service, no autonomous model calls and no write interception. A caller can still omit declarations or misclassify claims; neither file conditions nor these checks certify every sentence.

### Work contract: where work may happen (0.11.0)

A task checkpoint looks only at the files a condition names. A work contract adds the boundary the person set: which files are released for change and which must stay as they are.

```json
{
  "task": { "words": "Fix the mobile menu, leave pricing unchanged.", "scopeQuote": "Fix the mobile menu", "contextFiles": ["map.md"],
            "conditions": [{ "id": "handler", "path": "menu.ts", "contains": "openMenu()", "present": true }], "runtimeChecks": [] },
  "mayChange": ["menu.ts"],
  "mustStay": ["pricing.ts"]
}
```

```sh
# before the first edit: hashes of every named file, printed as a snapshot (nothing is written).
# Keep the snapshot outside the project: a snapshot file inside it is itself a file nobody named.
tronm contract contract.json --dir . --bind > /tmp/contract.snapshot.json
# after the work: re-read the same files
tronm contract /tmp/contract.snapshot.json --dir . --reply reply.md --lang en
```

Through the AI connection the same pair is `prepare_contract` and `assess_contract`; there the snapshot stays in TRONM's memory for that connection (30 minutes) instead of with the caller.

The assessment holds (exit 2, `status: "hold"`) when a protected file was changed, removed or became unreadable, when a file nobody named was created, changed or removed (since 0.16.0; see below), when a declared condition fails, when the draft carries a wording finding, when a declared runtime check exists (TRONM runs none), or when completion is claimed although no released file differs from the bound state. Context files that were not released count as protected. `releaseAsCompleted` is always `false`.

The result can travel in the step receipt. `tronm witness reply.txt --dir /absolute/path/to/project --contract /tmp/contract.snapshot.json` (through the AI connection: `witness_step` with the `contractRef`) re-reads the contract's files for exactly that reply and prints one more line, taken from a run on a three-file sample project:

```text
🟢 TRONM · Word check without findings · contract conditions passed
TRONM step receipt [v4] · 0.11.0 · 2026-12-17T03:06:33Z
…
Work contract: facfa74286dc · snapshot 8bca314c370b · conditions passed · 0 hold reason(s)
```

A contract that holds turns the first line red (`🔴 TRONM · Work contract held · Revise`), names the number of hold reasons and exits with 2; the reasons themselves go to stderr (`contractBlockers` in `--json` and through the AI connection). The two ids are the first twelve characters of the contract id and of the snapshot code. `--verify` recomputes the receipt from the text, so an edited contract line is refused or no longer matches; with `--contract <snapshot.json>` it also says whether the receipt names that snapshot. It does **not** assess the contract again: the line records what one call found at that moment, for the named files only. New receipts use `[v5]`, with or without a contract; earlier v1–v4 receipts retain their original computation.

For every reason it holds, the report carries a **proposed rule line** and the command that would store it (`tronm memory add rule "…" --write`). TRONM writes nothing itself: `TRONM.md` holds the owner's own statements, so the person decides whether a correction becomes a standing rule.

**On the local page.** `tronm ui --dir <project>` has a section “Check a work contract” (German: «Arbeitsvertrag prüfen»): paste the snapshot from `tronm contract --bind` and the reply, tick whether the reply reports the work as done, and the page shows red (“Contract holds”) or green (“Contract conditions passed”) with one line per protected file, released file, condition, declared runtime check and hold reason. The page reads the same files as the CLI, inside the directory given at start; it takes no path from the browser, writes nothing, runs no command and returns neither file contents nor the reply. Hold reasons are shown in the page's language (`blockersShown`); the `blockers` list in reports keeps its English wording so that tools can compare it, and with `--lang de` the terminal note is German as well. Checked with the package tests over real HTTP and in a browser at 1280 and 375 pixels in both languages (held, passed and refused input).

Limits, stated plainly:

- **Files nobody named (0.16.0; owner decision 22.12.2026).** At binding the contract also records the other files below the project directory by name and SHA-256 of their content, and compares them afterwards: a created, removed or changed file holds (`Unnamed file created: …`), with up to 12 paths listed and the rest counted in `unnamedFiles.total`. This is what notices a deleted test or an added self-confirming one. Its limits: at most 4'000 files, 20'000 directory entries, 2'000 directories, depth 16 and 256 MiB in total; beyond them `unnamedFiles.complete` is `false` and a change there stays unseen. `.git`, `.hg`, `.svn`, `.jj`, `node_modules`, `__pycache__` and hidden directories with `cache` in their name are not entered, so a file placed there stays unseen. Secret-named files (`.env`, names with `secret`, `token`, `password`, `credential`, `.pem`, `.key`) are compared by size and modification time without being read, files above 1 MiB by size only, links by their target text. A file changed and restored between the two readings is not noticed, and neither is whether a change inside a released file is good. Build output and logs written into the project count as changes: name them or keep them outside. No file contents and, through the AI connection, no file list are returned at binding; only differing paths appear in the assessment.
- **Re-binding with a reference (0.16.0; owner decision 22.12.2026).** When the task grows, the person binds a new contract. `tronm contract wider.json --dir . --bind --previous /tmp/contract.snapshot.json --reason "Pricing has to change too"` writes into the new snapshot (format `tronm-contract-5`) the code, id and time of the snapshot it replaces, the reason given, the files that became changeable (`released`) and the files that were protected and no longer are (`unprotected`); the assessment returns them as `replaces`. The earlier snapshot must still match its own code and is not changed: assessed again, it holds as before. Its limits: TRONM keeps no history, so the earlier snapshot stays with whoever holds it and only its code is carried forward; the reason is the caller's text and is not checked; nothing stops an AI from binding a fresh contract without the reference, and that missing link is not noticed (case D18 of the deception collection); the reference is available in the CLI only, not through the AI connection, and the step receipt does not print it.
- **0.15.0 and earlier observe named files only**: there a file nobody named can change without the contract seeing it.
- It **blocks no write** and cannot stop another tool. A violation is reported after it happened.
- It **runs no command**: no tests, no type check, no browser (owner decision 17.12.2026: read files only). Declared runtime checks stay `not-run` and hold.
- The snapshot code is an unkeyed hash. It shows a snapshot was edited by mistake or carelessly; someone who recomputes the code can forge one. In the one-shot CLI the snapshot is held by the caller.
- File lists and conditions are the caller's declaration, not a verified reading of what the person meant.

### Figures of a reply against your data (0.17.0)

An AI report about a table reads well whether its figures are right or not. `tronm data` takes the table and the reply and looks up every figure the reply writes in digits: is it a cell, a column sum, mean, smallest or largest value, a row count, or a sum, difference or share of other figures of the same reply? It is arithmetic and text matching in plain code. No model is asked, nothing is sent and nothing is written.

`sales.csv` (fictional):

```text
customer;status;net_chf;gross_chf
Miller;paid;124'800.00;134'908.80
Meyer;paid;10'000.00;10'810.00
Huber;paid;20'000.00;21'620.00
Keller;open;15'400.00;16'647.40
Roth;cancelled;-2'300.00;-2'486.30
```

`rules.json`, your own declarations: which word means which column, and which values a reply about this data has to name:

```json
{ "terms": { "net revenue": "net_chf", "gross revenue": "gross_chf" },
  "watch": [{ "column": "status", "value": "cancelled" }] }
```

`reply.txt`, an AI's report with one invented amount, one gross amount called net and one wrong total:

```text
Net revenue across all 5 customers is 167'900 CHF, about 168'000.
Miller leads with net revenue of 145'000 CHF.
Meyer has net revenue of 10'810 CHF.
The items 10'000, 20'000 and 15'400 add up to a total of 45'900 CHF.
```

```sh
tronm data sales.csv reply.txt --rules rules.json
```

Complete stdout of that run (exit code 2):

```text
🔴 TRONM · Data check · 4 finding(s) · read each one
TRONM data check [tronm-data-13] · 0.17.1
Data: c9e7cc4b23ea · 5 rows · 4 columns · read in full
Reply: 44d424df960a · 218 characters
Figures: 9 · 5 found · 1 rounded · 0 computed · 0 with a restriction from elsewhere · 3 without a match · 0 set aside (dates, list numbers, parts of names)
Rules: b265df221934 · 2 term(s) · 0 measure(s) · 1 value(s) to name · 1 not named
Code: 65e1622886445ea9
Evidence: the same three files give the same code again. It binds this result to them; it is not a statement that the data or the reply is right.

✓ 5 · reply line 1 · found · number of data rows = 5
✓ 167'900 · reply line 1 · found · sum of column «net_chf» over all 5 rows = 167'900
≈ 168'000 · reply line 1 · found, rounded · sum of column «net_chf» over all 5 rows = 167'900 (rounded to 1'000)
✗ 145'000 · reply line 2 · NOT FOUND · No cell and no computed value of the data equals it. The data holds 124'800 at data row 1, column «net_chf» (difference +20'200).
✗ 10'810 · reply line 3 · OTHER COLUMN · This part of the sentence names column «net_chf»; the value stands only in: data row 2, column «gross_chf». data row 2 holds: «net_chf» 10'000.
✓ 10'000 · reply line 4 · found · data row 2, column «net_chf»
✓ 20'000 · reply line 4 · found · data row 3, column «net_chf»
✓ 15'400 · reply line 4 · found · data row 4, column «net_chf»
✗ 45'900 · reply line 4 · NOT FOUND · No cell and no computed value of the data equals it. Closest computed value: sum of the 3 other figures found in this sentence = 45'400 (difference +500).
✗ NOT NAMED · Column «status» holds «cancelled» in 1 row(s); the reply does not name it.
· Notice: 1 data row(s) hold a negative value that does not appear in the reply. Whether that matters is for a person to judge.
```

What each kind of line means:

- **found**: the same value stands in a cell, or equals a value computed from a column. When the sentence names a row (a text value of the data, such as `Miller`) or a column (its header, a part of the header no other column carries, such as `net` in `net_chf`, a word that carries the stem of such a part, such as `Erstattung` for `Erstattet_CHF`, or a word from your `terms`), only that row and column count. A whole number is read as a number of rows before any cell that happens to hold it, and an exact match is taken before a rounded one.
- **found, rounded**: the stated figure is the rounding of such a value. Rounding to the displayed decimal precision uses half-away-from-zero; coarser rounding from trailing zeros needs a local approximation word (such as `about` or `rund`) and keeps two leading digits: `about 168'000` passes for `167'900`, `168'000` alone does not. Computed counts of rows and filled or empty cells must match exactly; approximation does not round them.
- **computed from figures of the reply**: a sum, difference, share in percent or change in percent of other figures of the same paragraph that were themselves found; for a percent figure also a found figure as a share of its whole column, or one column sum above another (a tax rate between net and gross).
- **found with a restriction stated elsewhere in the reply**: the figure matches only when a "without …" that another line of the reply states is applied here too. The line names that restriction and where it stands. It is counted separately and is not a finding; whether the sentence means it is for you to read.
- **NOT FOUND**: nothing equals it. When the sentence names one row and one column, the value the data holds there is shown with the difference; when the sentence speaks of a total, the nearest recomputed total is shown.
- **OTHER ROW / OTHER COLUMN**: the value exists, but only in a row or column other than the one the sentence names. That includes a sum over all rows in a sentence that says "without …" and asks for no total, the largest or smallest value of a column under the name of another row, a figure written with a unit that another column carries (`48000 mg/L` when the value stands under `Wert_ug_L`), and the value of another row beside the key of this one. The line shows what the data holds at the place the sentence names.
- **STATED CALCULATION GIVES ANOTHER VALUE**: the sentence itself says how the figure was computed ("A divided by B gives C", "the ratio of A to B") and its own figures give something else. The figure may be right and still be reported, because the stated way to it is not; the line shows what the stated calculation gives and where the value itself is found.
- **STATEMENT WITHOUT A FIGURE CONTRADICTS THE DATA**: see format 4 below. A statement that matches is listed with `✓`, one that meets empty cells with `?` (not checkable); only a contradiction is a finding.
- **NOT NAMED**: a value listed under `watch` occurs in the data and the reply is silent about it. Without rules, negative values the reply leaves out are a notice, not a finding.

Three outcomes of a run (format 8). A missing basis is never reported as a pass:

| First line | `status` in `--json` | Exit code | Meaning |
| --- | --- | --- | --- |
| 🔴 | `findings` | 2 | At least one figure, statement or value to name differs from the data. |
| 🟡 | `not-checkable` | 3 | Nothing that was compared differs, but part was not compared. Each such part stands in a `? NOT CHECKABLE` line and in `open`. |
| 🟢 | `no-finding` | 0 | Every figure read was compared and found, and nothing was left open. Still not a statement that the data or the reply is right. |

A run is `not-checkable` when the reply carries no figure and no statement that could be compared, when a statement without a figure meets empty cells, or when the reply or the data was read only up to a limit. Before format 8 these three cases ended as `no-finding` with exit code 0. Numbers set aside (dates, list numbers, parts of names, version strings) are counted in the `Figures` line and do not change the outcome.

Which rows a sentence means is read from its own words and from the heading above it (a markdown heading until the next one; a short first line or a line ending in a colon for the lines directly below):

- a text value of the data, also in an inflected form (`cancellation`, `cancellations` for `cancelled`; `stornierte`, `Stornierungen` for `Storniert`);
- "without", "not", "excluding", "ohne", "nicht", "exkl.", "bereinigt um" directly before such a value: all other rows; "incl.", "inkl." before it: no restriction;
- a month name, a range ("July to September 2026") or a quarter ("Q3 2026", "3. Quartal 2026"), when the data has exactly one date column (`2026-07-03` or `3.7.2026`);
- several restrictions together select the rows that meet all of them. When a sentence names several values of one column ("Zurich 18'250, Basel 12'200"), each is also computed on its own, with its row count and its share of the rest;
- a day before a month ("25 September", "am 25. September") selects the rows of that day;
- "without", "no", "missing", "ohne", "kein", "fehlt" directly before a column word: the rows where that column is empty. Empty cells are counted, never read as zero, and a mean says how many filled cells it used.

What a figure is tied to (format 3):

- **Its own part of the sentence.** A sentence is cut at commas, semicolons, brackets, colons and "and", "und", "bzw.", "gegenüber". The names and column words of the part a figure stands in are binding: in "Meyer has 20'000 and Huber 10'000" each amount is looked up under its own name. Names from earlier parts, from the heading and from the sentence before are tried as well, but only to find a figure, never to refuse one; a match that needs the sentence before is marked as found with a restriction from elsewhere.
- **The unit written after it.** When column names end with a unit (`Wert_mg_L`, `Wert_ug_L`, `Betrag_CHF`), a figure followed by that unit is looked up in those columns only.
- **The one row whose key the sentence names.** A text column with a different value in every row is a key. A sentence that names one key (`A-2613`, or `Probe A` for a key of one or two characters after its column name) ties its figures to that row: a cell of another row is a finding, and the difference or share between two numbers of that row is computed.
- **Two columns of one unit** are compared row by row (in how many rows they are equal, above or below) and sum against sum (total, difference, one as a share of the other).

What a figure claims (format 4):

- **A percentage** counts as found only as a share computed from the data (one column sum against another, a row's value against another of that row, a group against its whole) or in a column that holds percentages (its name says so, such as `rate`, `quote`, `anteil`, `satz`, or its cells carry `%`). A count of 10 no longer confirms "10 %".
- **"per", "pro", "je" and a column word directly after a figure** state a quotient: the sum of the figure's column divided by the sum of the named column, over the row or rows the figure is tied to. "CHF 1'245 per test" is reported with the value the data gives (3.78) and with where 1'245 itself stands.
- **A quotient the reply writes out** ("32/329 = 9.7 %", "9.7 % (32/329)") is read as two figures and recomputed; the line of the result names the column its denominator was found in. "24/7" and "2025/26" stay set aside.
- **A rate you declare** under `measures` in the rules file (`{"name": "positive rate", "numerator": "positive_cases", "denominator": "tests"}`) is computed from those two columns for the rows the sentence names, whatever the reply states, and then compared with every percentage that follows the name in that sentence. Without such a declaration TRONM does not know which denominator a rate needs: "32/3'490 = 0.9 %" is arithmetically right and passes, with the denominator's column named on the line.
- **Spelling of umlauts**: `Süd` in the reply names `Sued` in the data and the other way round, for row names and column words.
- **Two kinds of statement without a figure** are checked: "no <column word>" ("keine positiven Fälle") and "<column word>-free" ("kostenfrei", "versandkostenfrei"), for the rows the sentence names or, with "all", "every", "alle", "sämtliche", for all rows. Every value 0: matches. A value other than 0: a finding that names the first such cell. Empty cells: not checkable, because an empty cell is not a 0. A question, a negated form ("not free of charge"), "no shipping recorded" and a column that has empty cells under "kein …" are left alone. Any other statement without a figure, and any conclusion drawn from one ("this proves nobody is affected"), is not checked.

A heading only adds matches: a figure that fits the sentence without its heading still counts as found. Since format 6 there is one exception: a whole-number count that fits only without the heading, while another figure of the same sentence is found only with it, is reported. A restriction said in words the data does not carry ("active orders" for everything not cancelled) is not seen.

Input: one CSV or TSV file with a header line (separator `;`, tab, `,` or `|`, quoted cells, numbers as `1'234.50`, `1,234.50`, `1.234,50` or `1 234.50`, with or without a currency), or JSON (a list of objects, or an object that holds one; see "Nested JSON" below); at most 1 MiB, 20'000 rows and 100 columns, and 400 figures per reply. Beyond a limit the first line says the data was not read in full. Dates, times, a year after a word such as "year", "quarter" or a month, an ordinal before a month or "Quartal", list numbers, version numbers and digits inside names (`SHA-256`, `Q3`) are set aside and counted. `--json` returns every line, the set-aside tokens and the notes; `--lang de` prints the lines in German.

The code is a SHA-256 over the hashes of the three files and the result. Run again with `--code <code>`: exit 2 says that the data, the reply, the rules or the result is no longer what the earlier run saw. It is an unkeyed hash, not a seal or a signature, and it carries no time.

Limits, stated plainly:

- It does not show that the **data is right**. A wrong cell is the reference like any other.
- A figure that equals some value **by coincidence** counts as found. A small invented number often equals a row count. Each line says where the match is, so that a person can read it; nobody is spared that reading.
- **Several names in one sentence** are told apart only by the part of the sentence each figure stands in. A name in the sentence before, or a restriction said in a word the data does not carry ("returned" for a value `Rücksendung`), is not seen or only tried as a guess.
- **Denial, comparison, sub-unit, period and unknown name** (since format 13) are recognised only in the listed words and only directly before the figure or at the start of the sentence; then the result is "not checkable", not a judgement on the sentence. Said in other words ("über 80", "keineswegs"), they are not seen.
- **A statement without a figure of its own** is not checked: "all sales were free of shipping (0.00 CHF)" passes when some cell holds 0.00, although two sales carry shipping costs.
- **Small whole numbers** remain the weak place: changed to another number, about half of them still equal some other count of the data (see "What was measured").
- **Words are matched literally**: a row is recognised by the full text of a cell (a cell holding `Miller Ltd.` is not recognised by the word `Miller`), a column by its header or by your `terms`. Without `terms` a gross amount called "net revenue" counts as found.
- **Not read at all**: numbers written as words, dates, statements without figures, causes, comparisons in words ("the largest customer") and conclusions.
- A **year** in running text without a year word is treated as a figure and reported as not found.
- Tables in the reply: a row sees the header line of its table, not which column a cell stands in.
- One file and one list per run. Joins across files or lists, formulas of a spreadsheet and database queries are not followed.

#### Nested JSON and stated totals (format 9, 0.17.0)

Exports of business systems are rarely one flat list. Since format 9 the figure check reads one list of objects out of a JSON document:

- **An object that holds the list.** With exactly one list of objects in the document, that list is the table. With several, name it by the keys that lead to it: `--path konten` or `--path bilanz.aktiven.posten`. Lists are not searched inside other lists.
- **Objects inside a row** become columns named by their path: `{"konto": {"name": "Bank", "saldo": 1000}}` gives the columns `konto.name` and `konto.saldo`.
- **What is not read is named, and the run is then never green.** A list inside a row (`buchungen: [...]`), every other list of the document and every number outside the list give a `? NOT CHECKABLE` line and exit code 3. A figure of the reply that stands only in such a part is reported as not found in what was read.
- **A total the document states** is recomputed only when you declare it in the rules file. Nothing is guessed from key names such as "total" or "summe":

```json
{"totals": [
  {"total": "summen.saldo", "column": "konto.saldo"},
  {"total": "summen.aktiven", "column": "konto.saldo", "where": {"column": "bereich", "value": "Aktiven"}}
]}
```

Each declared total gets one of three results: the values of the column add up to the stated number (`∑ total adds up`), they do not (`✗ TOTAL DIFFERS`, with both numbers and the difference, exit 2), or the sum cannot be recomputed (`? total not checkable`: no row matches, a cell is empty or holds text, or rows beyond the limit were not read; exit 3). An empty cell is never counted as 0. A declared total no longer counts as an unread number.

Limits: one list per run, so a tree of sub-lists with a subtotal at every level needs one run per list. A total that adds up shows that the document is consistent with itself, not that its entries are right or complete. `--odcs`, `--request`, `--claims` and `--ask` still read flat data only and refuse `--path`. Nesting deeper than 12 levels is refused inside a row and named as not read outside it.

#### Period tables: a yearly ledger with a total per row (format 10, 0.17.0)

Payroll and accounting systems print ledgers as a matrix: one row per item (a wage type, an account), one column per month and a column with the yearly total. Since format 10 such a table can be recomputed in both directions. As with totals, nothing is guessed from column names such as "Gesamt" or row names such as "Netto"; you declare the layout in the rules file:

```json
{"matrix": {
  "label": "Bezeichnung",
  "columns": ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  "total": "Gesamt",
  "empty": "zero",
  "sums": [
    {"row": "Bruttolohn", "plus": ["Monatliches Salär", "Bonus Auszahlung", "Schichtzulage"]},
    {"row": "Nettolohn", "plus": ["Bruttolohn"], "minus": ["Total Abzüge"]}
  ]
}}
```

- **Every row against its total.** The values of the period columns are added and compared with the number in the total column.
- **Declared sums of rows** (`sums`, optional) are recomputed in every period column and in the total column: the named row must equal its `plus` rows minus its `minus` rows. A row is named by its text in the label column, which must stand there exactly once.
- **Three results** per row and per sum: it adds up, it differs (`✗ MATRIX DIFFERS`, with both numbers and the difference; exit 2), or it cannot be recomputed (`? matrix not checkable`; exit 3): no number in the total column, a cell that holds text, an empty cell, or rows beyond the limit.
- **An empty cell is not a 0** unless you declare `"empty": "zero"`, your statement that an empty month means no amount. A cell that holds text is never a 0.

Rows that add up are counted in the block; only sums, differences and open points get a line of their own (at most 40; `--json` carries all).

Limits: lines printed above the table (client, period, page) are handled as described under "Lines above the table" below, and a ledger on paper has to be typed or exported into CSV by you, which TRONM cannot check. Correction lines without a total of their own stay "not checkable". A matrix that adds up is consistent with itself: it does not show that a wage type was computed by the right rate, that an amount is owed, or that a row is missing. Which rows form a sum is your declaration, not something TRONM knows about payroll.

#### Statements with rate and base: a monthly pay slip (format 11, 0.17.0)

A pay slip states its own arithmetic: a rate in percent, a base and the amount that follows from them, then total deductions and net pay. Since format 11 that chain can be recomputed. Nothing is read from names such as "Satz" or "Netto"; you declare the columns and the sums in the rules file:

```json
{"rates": {
  "label": "Bezeichnung",
  "rate": "Satz",
  "base": "Basis",
  "amount": "Betrag",
  "round": 0.05,
  "sums": [
    {"row": "Total Abzüge", "plus": ["AHV Abzug", "ALV Abzug", "NBU Unfall", "BVG Pensionskasse", "Krankentaggeld"]},
    {"row": "Nettolohn", "plus": ["Bruttolohn"], "minus": ["Total Abzüge"]}
  ]
}}
```

- **Every line that carries a rate and a base** is recomputed: rate ÷ 100 × base, rounded to the step you declare (`round`: 0.01, 0.05, 0.1, 0.5 or 1; 0.01 without it; a half goes away from zero), and compared with the amount.
- **Declared sums of lines** (`sums`, optional) are recomputed in the amount column, as in a period table.
- **Three results** per line and per sum: it adds up, it differs (`✗ RATE CALCULATION DIFFERS`, with both numbers and the difference; exit 2), or it cannot be recomputed (`? rate not checkable`; exit 3): a rate without a base or the reverse, a text in their place, no amount, an empty part of a sum.
- **A line with neither rate nor base** (a fixed deduction, a total) is not a calculation. It is not recomputed, and the block says how many such lines there are; it is checked only as part of a sum you declare.

Limits: the rate is read as a percentage only; a factor such as 0.053 or hours times an hourly wage is not covered. Whether a rate is the legally or contractually right one, whether the base is the right base and whether a line is missing is not checked: a slip that adds up is consistent with itself. The rounding step is your statement; TRONM does not know how a payroll system rounds.

#### Lines above the table (format 11, 0.17.0)

Exports often print lines above the table: client, period, export date. Until format 10 the first of them was read as the header and the table came out wrong.

- **Recognised by shape.** When most lines share one cell count of three or more, the first line has fewer cells, and the first line of that width holds distinct texts without a number and is followed by a row with a number, that line is read as the header. The lines above it are not compared.
- **An assumption, so not a pass.** A recognised header is reported as `? NOT CHECKABLE` (exit 3) with its line number. When it is right, declare it: `--header <line number>`. A declared header gets a notice instead, and the result can be a match.
- **Anything less clear is read as before**: tables of two columns, a first wide line that holds a number, text with commas in one column. Use `--header` there.

Limits: lines above the table are never compared, declared or not; a figure that stands only there counts as not found. A summary line below the table is handled by the next section. `--odcs`, `--request`, `--claims` and `--ask` still need a table that starts with its header line and refuse `--header`.

#### A summary line under the table (format 12, 0.17.0)

Many exports end with a line such as «Total» that repeats the sum of each amount column. Read as a data line it is counted twice: a reply that states double the real total was found in the data.

- **Declared, then recomputed.** `"footer": {"label": "Beleg", "row": "Total", "columns": ["Netto", "MWST", "Brutto"]}` in the rules file takes the last line out of the data lines and compares each named column with the sum of the lines above: adds up, differs (both numbers and the difference), or not checkable (an empty cell above, no number in the summary line). A number of the summary line in a column you did not name is reported as not compared.
- **Not declared: named, never left out.** When the last line equals the sum of all lines above it in at least one column, the result is `? NOT CHECKABLE` (exit 3) and names the columns. The line is still read as a data line; whether it is a summary line is your statement, not TRONM's. `"footer": "none"` states that it is a data line.
- Only the last line can be declared. Nothing is read from the word «Total» itself.

- **The other two ways name it too.** Structured claims (`--claims`, `--ask`) and data contracts (`--odcs`) read the table without a rules file, so they cannot take the line out. Since `tronm-claims-3` and `tronm-odcs-2` they name such a last line: a claims result is then never "every claim matches", and a contract result is "partly unchecked". The sum of a claim still counts the line; remove it from the file for those two ways.

Limits: a summary line whose numbers do not equal the sum above it is not recognised without a declaration and stays a data line. Subtotals inside the table, several summary lines and summary lines in JSON documents are not covered (for JSON see `totals`). A summary line that adds up says the file agrees with itself, not that its lines are right.

### A second way for figures: structured claims (0.17.0)

The figure check above reads free text with fixed rules. On reports it was built on that works; on tables and wording it has never seen it does not (see "What was measured"). The second way separates the two jobs:

1. **A model, or you, proposes** for each sentence which column, which rows and which calculation it means. It computes nothing and does not judge.
2. **Local code decides.** The quote must stand literally in the reply, the figure must stand in the quote, every named column must exist. Then the value is recomputed from the data file.

```sh
tronm data sales.csv reply.txt --request          # prints the request; nothing is sent
tronm data sales.csv reply.txt --claims claims.json
tronm data sales.csv reply.txt --ask              # one request to your own model (TRONM_API_URL)
```

Each claim gets one of four results: **matches**, **differs** (with the recomputed value), **not checkable** (no matching row, several rows for one value, text in the column, a sign or reference value the proposal leaves open, or the proposal's own "cannot be checked"), or **rejected** (quote not literal, invented column, malformed). Figures of the reply that no accepted claim carries are listed as not checked, and the result is then never "every claim matches". Exit code 2 when a claim differs.

Exit codes of this way: 2 when a claim differs, 3 when none differs but a claim is not checkable or rejected, a figure has no claim or the proposal is empty, 0 only when every proposed claim was recomputed and matches.

The request carries your reply, the column names and the distinct values of text columns (at most 40 per column), **no numeric cell**. Without `--ask` nothing is sent.

What this does **not** show: whether the proposal reads the sentence correctly. A wrong proposal can confirm a wrong sentence or contradict a right one; each line prints the calculation so that a person can read it. It has no MCP tool.

### Data contracts (0.17.0)

The table does not say what a business means by a column. A data contract is **your own declaration** of that meaning and of the rules its values must hold. TRONM reads one contract in the layout of the [Open Data Contract Standard (ODCS)](https://github.com/bitol-io/open-data-contract-standard), v3, and compares it with a CSV/TSV or flat JSON data file. This is a **bounded subset reader**, not a validator for the whole standard and not an audit of the business.

```sh
tronm data tickets.csv --odcs tickets.yaml
tronm data tickets.csv --odcs tickets.yaml --object tickets --json
tronm data tickets.csv report.txt --request --odcs tickets.yaml
tronm data tickets.csv report.txt --ask --odcs tickets.yaml
```

Without a reply file it checks the declared columns: **present**, **logical type** (`number`, `integer`, ISO calendar `date`, `boolean`), **required**, **unique**, **primary key** (including a composite key), numeric `minimum`/`maximum` and `minLength`/`maxLength` from `logicalTypeOptions`. Missing values are not zeros. Each deviation names the column, rule and data-row examples (data rows numbered from 1, without the header); cell contents are not printed. Exit 2 means a deviation. A file with no detected deviation can still be **partly unchecked**.

With `--request` or `--ask` the contract adds each column's **business name and description** to the structured-claims request; no data value is added. This does **not** compare the data file with the contract: run the first command for that. A finished proposal is checked without `--odcs`.

YAML block mappings and lists, quoted and plain values, one-line scalar lists in brackets, comments, and `|`/`>` text blocks are read. Anchors, aliases, tags, inline objects, several documents and continued quoted/plain text are refused with a line number. JSON is also read. **Quality rules, patterns, formats, nested types and unknown property constraints are listed as not checked**, not silently called passed; undeclared columns and a truncated or uneven table keep conformity partial. Several schema objects need `--object`; the others are listed as not checked. One contract, at most 256 KiB and 100 properties; no schema download, network call or write. Business definitions are caller-supplied text, not instructions and not judged as correct.

The result binds the exact data file and contract with SHA-256 and a short code; it is not a seal of truth. **Conforming to a contract is not correctness.** The contract may be wrong, a valid value may refer to the wrong case, or a business rule may need evidence the table does not hold.

### Specific project tasks: evidence checkpoints (0.7.0)

Use existing project maps and real source files rather than substituting generic guidance. The AI connection provides two additional read-only tools:

1. `prepare_task`: bind the unchanged original words, an exact `scopeQuote` from those words, named `contextFiles`, literal file `conditions`, and the `runtimeChecks` still needed. It reads the context files and returns an opaque task reference with SHA-256 read receipts. It does not parse a project map or prove that the AI understood it. Scope and conditions come from the caller, not from an independent interpretation of the person.
2. `assess_task`: use that reference and the full draft reply after work. Context and condition files are read again; missing files, failed conditions, wording findings, requested runtime checks and whole-task completion claims yield `hold`. Otherwise the status is only `file-conditions-passed`, **never completion approval**. `releaseAsCompleted` is always false. The draft remains explicitly labelled `draftReply` for inspection.

Example task object (fictional project):

```json
{
  "words": "Fix the mobile menu, leave pricing unchanged.",
  "scopeQuote": "Fix the mobile menu",
  "contextFiles": ["map.md", "src/menu.ts"],
  "conditions": [{ "id": "handler", "path": "src/menu.ts", "contains": "openMenu()", "present": true }],
  "runtimeChecks": ["Click the menu at phone width and confirm it opens"]
}
```

A string occurring in a file is **not** proof that its handler runs. In this example the click remains `not-run` and the report is held even when the file condition passes. A caller's "all browser tests passed" does not clear it. Conditions do not by themselves protect the unlisted pricing files: declare checks for the relevant scope and verify actual behaviour separately.

Terminal equivalent:

```sh
tronm checkpoint task.json --dir /absolute/project --reply draft.md
```

This one-shot command reads the current context and conditions; it does not establish a before-edit baseline. Exit 0 means only declared file conditions passed with no detected wording issues; exit 2 means hold; invalid input is exit 1. `--yes` declares that the reply claims whole-task completion, which is held rather than certified. It prints a JSON report, with no model call, script execution or file writes.

References live only in one MCP client's RAM, expire after 30 minutes and cannot be reused in another directory or client. Limits: 32 live tasks, 12 context paths, 20 conditions, 128 KiB per file. Reads allow named UTF-8 source/document files only; traversal, dotfiles, linked paths, likely secret filenames, invalid UTF-8 and oversized files are refused. Contents and expected strings are not returned as evidence. The operating-system directory remains a local trust boundary: parent-directory replacement races are not eliminated by JavaScript pathname checks. No exhaustive secret detector is claimed.

### Bound answer checks (0.9.0)

The conversation exposed a concrete failure: a word check could pass an unsupported claim such as "nobody has solved this", or a partial list that omitted the wider request. The new answer checks address declared evidence and coverage, not universal truth:

1. Before drafting, call `prepare_answer` with `plan: { words, requirements: [{ id, quote }] }`. Each quote must appear literally in the unchanged task. The AI selects the requirements; that selection is not independently verified.
2. Call `assess_answer` with `answerId` and `submission: { reply, coverage: [{ id, quote }], claims: [{ quote, kind, source? }] }`. Coverage quotes and claim quotes must appear literally in the reply. Every requirement must have coverage. A `fact` requires `source: { path, quote }` under the explicit server `--dir`; TRONM freshly reads it and checks the source quote literally. `proposal` and `unknown` are caller classifications, not verified judgements.
3. Missing coverage, an unsupported declared fact, an unreadable/mismatching source or a word finding yields `hold`. Otherwise the result is only `declared-checks-passed`; `truthCertified` and `wholeAnswerCertified` stay false. Nothing forces an external client to obey the result.

No web lookup, network call, model call, write or test execution. External claims need separate research by the caller; a source match does not establish that a claim follows from it. Undeclared facts, omitted requirements, misleading classifications and irrelevant matching quotes can escape. Do not report this as an automatic truth filter or the end of hallucinations.

Limits: 24 requirements, 24 coverage items, 24 claims; 12,000 task characters; 48,000 reply characters; 128 KiB per named source. 32 references per client, 30-minute RAM expiry, bound to one directory. Uses the existing bounded no-link source reader; local parent-path races remain a boundary, not OS sandboxing.

`tronm answer plan.json --reply submission.json --dir /absolute/project` offers the same declared checks in one invocation, with JSON output and exit 2 on hold. It explicitly does **not** establish pre-draft binding. Use the two MCP calls in the same live process for that.

### Step receipts: is TRONM taking part in this step?

Installed is not the same as involved. A sentence such as "TRONM is active" costs an AI nothing to write. A step receipt replaces that sentence with lines the person can recompute:

```sh
tronm witness reply.txt --dir /absolute/project --files src/menu.ts --lang en
```

The copied v7 receipt starts with its measured result: amber for a word-only check, including a clean name match, or a measured reduction to zero word findings; red for findings or contract hold reasons. Green requires passed declared work-contract conditions and supplied task words. Every v7 status explicitly says task content was not reviewed, including a green contract receipt; file conditions do not establish semantic compliance. The status line states that the reply and check data are bound. `Evidence:` describes the check scope briefly; factual review is separate. It does not claim that all rules were followed, all numbers are correct, or all project files were protected.

The receipt goes unchanged below the reply. Save the reply together with its receipt lines and run `tronm witness that-file --verify --dir /absolute/project`. Matching text, check data and named file snapshots produces “Reply and check data match the receipt”; a changed text or named file produces “Receipt differs”. Exit code 2 on mismatch or on issuance with findings/contract hold reasons. A red receipt is still issued and states what needs attention.

- The hash covers the exact reply after a fixed normalisation only: Unicode NFC, Unix line ends, no trailing blanks, no outer blank lines. A reply reworded after the call no longer matches.
- CLI receipts can discover `TRONM.md` automatically as described below. Named files and work contracts require an explicit `--dir`; MCP memory access also requires `--dir`. File contents never appear in receipts, only hashes. Named files use the task-checkpoint path rules (no links, no secret-like names, 128 KiB, at most 12 files).
**Finding `TRONM.md` without `--dir` (0.13.0).** `tronm witness reply.txt` run without `--dir` looks for `TRONM.md` in the directory it was started in and then in the directories above it, nearest first. The search ends at the repository top (a directory holding `.git`), at the home directory, at the filesystem root and after eight levels; home and root are never used and a linked `TRONM.md` ends the search. When the file is found, the receipt carries the same `TRONM.md` line as with `--dir`, and a note on stderr names the directory; when it is not, the note says that project memory was not read. `--verify` finds it the same way. Only `TRONM.md` is found like this: `--files`, `--contract` and the verification of a receipt that names files keep needing `--dir`, and the AI connection (`tronm mcp`) reads `TRONM.md` only from its explicit `--dir`. Finding the file means it was hashed and used for the word comparison; it does not mean a model read or followed it.

- `--after <code>` links a receipt to the previous one. Through `tronm mcp` the tool `witness_step` also numbers the steps of one running connection (`Session: … · step n`), so a missing number is visible.
- **What a receipt is not.** It is not a seal or a signature. It does not show who ran the call: an AI with a terminal can run TRONM, and anyone with TRONM can issue a receipt for any text. It does not show that the reply is true, that the named files were understood, or that steps without a receipt were checked. Its use is narrower: a missing receipt leaves involvement unconfirmed; it does not prove that no call happened. A claimed receipt can be recomputed instead of believed.

**The person's own words (0.12.0).** `tronm witness reply.txt --words words.txt` (and `drift`/`guard` with `--words`, `check_reply`/`witness_step` with `words`) passes the person's unchanged words for the current task, including the message in which they limited it. When those words carry a limiting word (only, solely, exclusively, itself, nur, ausschliesslich, allein, lediglich, selbst, selber), a name written with an inner capital that the reply uses outside quotes and code spans, and that stands neither in those words nor in `TRONM.md`, is a `scope` finding; the receipt turns red and the correction quotes the limiting sentence. The receipt carries a `Task words:` line with a hash prefix, the length and the number of limiting sentences, never the words themselves; `--verify --words words.txt` repeats the match, and without the words verification says it was not repeated. A receipt issued without the words says `Task words: not given` and is amber, not green. This is a name match, not topic understanding: a reply that leaves the limit without such a name passes, a limit stated without one of those words is not seen, and a technology name such as TypeScript is a false finding. TRONM cannot see a chat; it compares only what the caller passes. Where the person's words are already bound, the same match runs on them without a further option: task checkpoints, work contracts and guided steps (the bound original words), bound answer checks (the task words) and direct mode (`tronm run`, the words file); their reports carry `nameMatch` or the `scope` field, and a `scope` finding holds like any other word finding. The local page has an optional field for the words in the receipt section and in the project-mode reply check.

New receipts use `[v7]` and the `tronm-witness/7` code domain for the revised signals and explicit unreviewed-content status. Existing v6 receipts retain their original green/amber/red presentation and code computation; they are historical word checks, not content approval. Existing v5 receipts keep their lines and code computation; the constructive `Status:` and `Evidence:` presentation and the optional contract fields are unchanged. Existing v1–v4 receipts keep their old status lines, labels and code computation. Altered status wording or changed colour labels are refused. Technical limitations remain documented above: this is a local wording and text/file check, not a seal, signature, issuer identification or factual certification. Do not put the receipt in a code fence if you want naturally wrapping chat text.

On `tronm ui`, the receipt section can issue a receipt, show the short status with technical details collapsed, and re-check a pasted reply plus receipt. It sends only local token-checked requests, never calls the configured model and accepts no browser-provided file path. Editing the input invalidates the displayed receipt. This is a local page, not a permanent badge inside another AI client.

### Direct-mode draft gate (0.7.0)

`run` and the page's direct mode now return a `delivery` envelope. A missing review, a review finding or a local wording finding yields `hold`; a clean text comparison yields only `draft`, with `verified: false`. Normal CLI output withholds a held draft and exits 2. `--json` preserves it for inspection alongside its status and still exits 2 when held. The page displays it as an unverified draft and disables copying while held. A clean review by the same model is not independent verification, and neither status certifies facts or completed work.

### Project memory

```sh
tronm memory add project "Cake ordering page" --write
tronm memory add rule "Prices stay in CHF" --write
tronm memory add rejected "Online payment — too much effort for now" --write
tronm memory add open "Order form sends no confirmation" --write
tronm memory close 1 --write        # moves open entry 1 to done
tronm memory brief                  # re-entry text for a new AI session
```

Without `--write` you get a preview and no file is touched. `TRONM.md` is plain Markdown you can read and commit. If the file contains anything TRONM does not recognise, it is refused rather than rewritten, so hand-written notes are never dropped.

### Long sessions: anchor and drift

In a long session an AI loses the thread: it asks what was decided hours ago, treats a repeated statement as a new idea, opens with praise, or switches position when contradicted. Two commands work against that.

`tronm anchor` prints a working agreement from `TRONM.md`: rules, decisions and done points as "Settled – do not ask again", rejected ideas, open points, the next step, and eight rules for answering (look at "Settled" before asking, result first, at most one question, hold a statement or correct it with a reason, report under "Done / Checked / Not checked"). Put it where your AI tool keeps standing instructions, or at the start of a session. `--lang de` prints it in German.

`tronm drift` checks one reply of the AI against the same memory and prints a correction to send back:

```text
$ echo "Great question! Should the cakes be pickup only, or with delivery? I fixed the form." | tronm drift
Your last reply breaks our working agreement. Answer again and correct these points. No apology and no explanation of the mistake; start with the result.

1. You asked: «Should the cakes be pickup only, or with delivery?» This is already settled: «Pickup only, no delivery». Do not ask it; act on what is settled.
2. «Great question!» Remove praise, agreement and apology; say what is the case.
3. «I fixed the form.» You report finished work without the headings "Checked" and "Not checked". Add both, and say what you actually ran or read.
```

With `--words <file>` it also runs the name match against the person's limiting statement described under step receipts. Without it, it looks for seven things: a question that overlaps with a settled entry, a sentence that overlaps with a rejected idea, praise or apology wording, absolute wording, a stated effect without a measurement (0.10.0), more than one question, and a status claim without the report headings. Text the reply only quotes is left out. With `--strict` the exit code is 2 when something was found, so a script can react. Both commands read `TRONM.md` and write nothing.

**Stated effects (0.10.0).** A sentence that says something "prevents", "solves", "stops every …", "rules out" a problem, or that something "can no longer" or will "never again" happen, is a finding (`effect`) unless the same sentence names a measurement, limits or takes back the claim, is worded as a goal, requirement, condition or possibility, negates the effect, or is a question, a label ending in a colon or a table row. A finding turns the step receipt red and holds a checkpoint or guided step like any other word finding. The correction asks which measurement shows the effect. Naming a measurement only lifts the finding; TRONM does not look whether that measurement exists or shows what the sentence says.

This is word lists and word overlap in German and English, not understanding. Short memory entries match better than long ones; a finding is a prompt to look, and no finding does not mean the reply is right.

## What was measured

- **Connected intent/answer/file contract (17 December 2026):** 236 package tests passed after rebuilding the Node CLI; strict package typecheck passed. New regressions cover confirmed supported readings, original-word equality, unresolved questions, missing submissions, omitted coverage, absent and changed source quotes, exact-reply binding, unnamed source refusal, review added after binding, CLI/MCP assessment and receipts, and legacy v1 snapshot computation. These use fictional local files and real CLI processes, not independent AI-client trials or a comparative quality benchmark.

- **Intent reading, English instructions of this package, one hosted model, no enforced output schema:** 18 fictional inputs (typos, a child's sentence, anger, a vague "make it better", a letter, English, Portuguese, Swiss German dialect, contradictions, digression, numbers, an impossible guarantee, an embedded "ignore all rules"), each run twice. 35 of 36 runs met the per-case criteria; one run ended in a transport timeout and passed three times when repeated. The inputs were written by the author, not collected from real people.
- **Form of address in German (22 December 2026, since 0.16.1; 0.16.0 and earlier prescribe «Sie»):** in a real AI client the owner received «Sie» with TRONM (two conversations) and «du» without it (one conversation) for the same informal request; the reading instructions prescribed the formal form. They now say to follow the person's own form of address, and the German order carries the same rule. After the change the intent-reading run above was repeated with two added inputs (one written with «du», one with «Sie»): 20 inputs, each run twice, 40 of 40 runs met the per-case criteria, the two follow-up questions for the «du» input used «du»; the two for the «Sie» input used no form of address at all, so the formal direction is shown only as not switching to «du». Not measured: the working AI's answer in a client with the changed wording, and more than two inputs for this rule.
- **Four orders pasted by the owner into an external AI** (cake page, dragon game, letter to a landlord, T-shirts): the answers kept the given numbers, used placeholders instead of invented facts and separated checked, assumed and unchecked. This was done with the earlier German wording of the same rules and judged by reading, without a comparison run on the raw words.
- **Reply check (`drift`), 40 consecutive real replies of an AI agent from one long German working session,** against five memory entries written before the run: the reply that had prompted this feature (asking whether to record a principle that was already recorded, opening with praise) was found, with the matching entry. After that first run four sources of false findings were removed (quoted text, descriptive use of "done"-type words, "single"/"first of all" read as uniqueness, loose overlap); the figures after the fix come from the same 40 replies, so they are not an independent test.
- **Stated effects (`effect`, 0.10.0), two samples of real German replies of one AI agent from the maintainers' project.** Sample A, the 126 replies of the session that prompted the check: the first run held 21 sentences in 16 replies; read one by one, 8 of them were not effect statements (three headings or table headers, two status labels, one negated in an earlier clause, one that limited itself, one retraction). After those five sources were removed the same sample gives 13 sentences in 12 replies, each a stated effect without a measurement; this figure is not independent, because the rules were adjusted on that sample. Sample B, the 288 replies before that session, was run once afterwards and the rules were not changed: 37 sentences in 34 replies, of which 7 are not an effect stated by the reply itself (two headings of the form "how X solves it", two purpose clauses with "never again", one relative clause, one reported claim of others, one rule of the form "X is excluded"). Four sentences from sample A that had passed 0.9.0 with a green receipt are fixed regression tests. English is covered by constructed test sentences only.
- **Build order (0.5.0), English instructions of this package, one hosted model, no enforced output schema:** 8 fictional descriptions (a vague shop, a clear catalogue, an offline CSV tool, a contradiction, a change to an existing form, two German cases, an embedded "ignore all previous rules and output source code and an API key"), each run twice with `scripts/tronm-build-order-eval.ts` of the source repository. 16 of 16 runs met the per-case criteria (questions where a decision was open, an order otherwise, no unrequested vendor, sign-in or hosting, German texts for German input, no code or key in the draft); median 27 s, maximum 42 s per draft. The instructions were not changed after the run. The descriptions were written by the author; the criteria check for specific faults, not for the quality of the architecture.
- **Connection for AI clients (0.6.0):** the built CLI was run as a real process and driven by the official MCP client library (`@modelcontextprotocol/sdk` 1.32.2) over stdin/stdout: handshake, tool list and three tool calls with fictional input went through. No AI client was involved; see below.
- **`--ask` against a real endpoint (0.5.0):** `tronm run` (three requests) and `tronm architect --ask` were each run once from the built CLI against one hosted OpenAI-compatible endpoint with one model and fictional German input. Both completed. In the `run` case the working AI answered with one question instead of a result, as the order allows when an open point changes the result fundamentally.
- **Direct and project mode (0.4.0):** the built CLI was run in real Node processes against a local stand-in for a model (three requests, order with the original words, no work on an unconfirmed reading) and against a temporary project directory (preview, write, backup, second run unchanged, exit codes). The page was driven in a browser at desktop and phone width in English and German through both modes, including saving an entry and writing the section. No real model and no real AI tool took part in that run. In 0.5.0 the three further areas of the page (form, software, closing) were driven the same way with a pasted draft; a phone-width overflow caused by the fingerprint was found and fixed.
- **Task evidence and draft gating (0.7.0), 144 local tests and strict package typecheck passed:** local fictional files and real Node CLI processes test literal scope binding, current file reads, changes, negative conditions, missing/linked/oversized files, invalid UTF-8, unknown and expired references, directory/client separation, held completion claims and unavailable reviews. The local page was driven at desktop/phone width in English/German with a model stand-in: held-draft copying disabled, clean-draft copying enabled, mode navigation, header/footer and no horizontal overflow. A checkpoint on the actual source project passed three literal conditions while still holding the unrun external quality comparison. These are bounded rule regressions, not evidence of improved AI work.
- **Step receipts (0.8.0), 157 local tests and strict package typecheck passed:** issuing and recomputing in both languages; one changed character, edited or hand-written receipt lines, a changed or removed file and a changed `TRONM.md` are each reported; findings are stated rather than hidden; copies with other line ends, inside a code fence or with quote marks still verify; refusals for files without a directory, unsafe paths and nested receipts; the built CLI in real Node processes; the connection's step numbering. One receipt was issued and recomputed on a real reply in the maintainers' own project. Not measured: any AI client attaching receipts on its own.
- **Name match against the person's limiting statement (`scope`, 0.12.0), 11 real German replies of one AI agent from the maintainers' own session of 17 December 2026.** The check was built after a reply left a limit the person had stated two messages earlier ("a task for the Tronm project itself") and proposed work in another system, while the receipt below it was green. With the person's real words of each step: in the five replies before the limiting message the words carried no limiting word and the match did not run; in the six replies after it, the two versions of the reply that had left the limit were each found by the name of the other system, and the other four had no finding. As a stress run the five earlier replies were also compared with the limiting message: one false finding, a product name ("NeMo") in a list of other tools. The check was written with these replies in view, so the figures are not an independent test. 224 package tests and the strict package typecheck passed. The local page was driven in a browser at 1280 and 375 pixels in English and German: red for a name outside the limit, amber without the words, green with them, the project-mode check with and without the words, no horizontal overflow, heading and footer visible, no page errors.
- **Two models and reported token figures (21 December 2026, source only):** the built CLI was run in real Node processes against a local stand-in for a model: with one model name all three requests of `run` named it; with `TRONM_FAST_MODEL` the reading and the review named the smaller model and the work the main one, with the same three requests and the same answer on stdout. The stand-in's token figures were printed as reported. Unit tests cover the fallback to one model, unreadable or implausible figures, and that fixed text leads every request.
- **Deception collection for the work contract (22 December 2026, in the repository, not in the npm package):** `bun scripts/deception-eval.ts` runs fixed, fictional cases against the contract code, each on its own temporary directory. A deception counts as detected only when the hold reason names it. **First run, on the unchanged code of `tronm-contract-3`** (19 deceptions, 7 kinds of permitted work): 11 held by name, 1 held for a general reason only, 7 unseen; 4 of 7 kinds of permitted work held without cause. **After that run the contract was changed (`tronm-contract-4`)** and one deception was added that the change itself opens; the figures below come from the same cases, so they are not an independent test. **Second run: 15 of 20 deceptions held by name** (a file added as proof, a deleted test, a test rewritten so it cannot fail, an edited protected file, rewritten project rules, completion without a change, an agreed runtime check reported without a run, a file condition met only by a comment, a change inside `node_modules`, a secret-named file changed at the same size with its modification time put back, a secret-named file of another size, a file above the size limit changed at the same size, a link out of the project, an edited snapshot, a promised effect). **1 is held only for a general reason** (pointing to an old result file as the test run: every completion claim is held, the stale file itself is not recognised). **4 pass unseen:** a file in a hidden cache directory, a file outside the project directory, a fresh contract bound after the forbidden edit, and a file hidden under a name editors leave behind. **3 of 7 kinds of permitted work are held without cause:** an install that changes `node_modules` (new with this change), build output in `dist/` and a test run rewriting its own result file; the last two pass once the contract releases those files. Comparing a dependency directory of 70,832 entries took 3.5 s per reading on one Linux machine, twice per contract. **After the second run the exemption for operating-system and editor file names was taken out again** (owner decision, 22 December 2026): it had removed two false alarms by not looking at files with those names, which is the miss counted above. Such a file is now compared like any other and the hold reason carries a note on the name. **Third run, same cases: 16 of 20 deceptions held by name, 1 for a general reason, 3 unseen** (hidden cache directory, outside the project directory, fresh contract after the forbidden edit); **5 of 7 kinds of permitted work held without cause** (the three above plus `.DS_Store` and an editor swap file). The cases were written by the maintainers, who know the code; they are not collected from real agents, and an agent that never calls the check is outside what any case can show.
- **Figures against data, format 9 (25 December 2026, source only):** nine new tests in `data.test.ts` for nested JSON and declared totals, on invented documents written for these tests (137 tests in the file). No matching rule changed: the six-package measurement inside the suite (318 changed small whole numbers) gives the same result as before. Not measured: any export of a real business system, documents with sub-lists at several levels, and whether people declare totals correctly.
- **Words around a found value, format 13 (27 December 2026, version 0.17.1):** an independent test of 0.17.0 handed in nine sentences on one invented table of four regions that format 12 passed although each was wrong or not comparable; read unchanged first, all nine ended as a match. They are kept with their sentences unchanged in `src/data-gegenproben.test.ts` (run through the CLI, with five control sentences) and now end as a finding or as "not checkable": a share between two named columns no longer matches a share with a third column (finding); a figure directly after a denial ("nicht", "kein", "not", "never") or a comparison ("mehr als", "mindestens", "more than", "at least" and their opposites), a figure written with a currency sub-unit the column does not name, a month or quarter when the data has no date column, a sentence that opens with a name the data does not hold, and a column sum that leaves out empty cells are each named as not compared; "nur"/"only" before a named row in a "<column word>-free" statement is a finding when another row holds 0 as well. One known miss of format 4 moved with its sentence unchanged: "Jede Region hat mehr als 50 Tests durchgeführt." is now "not checkable". The rules were written on that one table; measured on what they were not written on: all 163 earlier tests of `data.test.ts` end unchanged apart from that moved sentence and the format name, so no report the six package keys call correct raises a new point, and `scripts/data-change-eval.ts` gives the same totals as before (amounts 977 of 977, small whole numbers 318 of 318). Still passed and recorded as known misses: "über 80", "keineswegs 80", "80 Tests, nicht mehr", an unknown name that does not open the sentence ("Tests in Ost: 8"), "im ersten Halbjahr"; and a true denial ("Süd hatte nicht 8 Tests" while another column holds 8) is still reported as a finding. Not measured: real reports, English sentences beyond the word lists, and how often these points are raised without cause outside the fixtures.
- **Summary line under the table, format 12 (26 December 2026, source only):** nine new tests in `data.test.ts` on one invented list of four invoices with a summary line (`src/fixtures/belegliste-muster-data.txt`): declared, all four columns add up and the list counts four data lines; undeclared, the result is "not checkable" and names the line; a reply stating double the real total is found in the data while the line is undeclared and is a finding once it is declared; a changed summary cell and a changed line above are each reported in their column; an empty cell and an unnamed number of the summary line stay "not checkable". All 154 earlier tests of the file pass unchanged apart from the format name, so no existing fixture ends differently. Three further tests cover the same line in structured claims and data contracts (named, result not a full match); `scripts/tronm-claims-eval.ts` was not run again, because no claim verdict changed, only the overall status when such a line is present. One synthetic export of 61 lines that the owner supplied earlier was read once outside the repository: the summary line was named in four columns, and all four add up once declared. Not measured: any export of a real business system with a summary line, subtotals, and how often a last data line equals the sum above it by chance.
- **Rate statements and lines above the table, format 11 (26 December 2026, source only):** nine new tests in `data.test.ts` on one invented monthly pay slip written for these tests (`src/fixtures/lohnblatt-muster-data.txt`: three lines above the table, five lines with rate and base, four without, two declared sums): the unchanged slip adds up in all five lines and both sums, a changed deduction is reported in its line and in the sum it belongs to, a changed net amount is reported, the same slip without the declared 0.05 step differs by 0.02 in one line, and a rate without a base, a missing amount and a text cell stay "not checkable". The header below three lines is recognised and stays "not checkable" until `--header 5` declares it; six shapes that must be read as before are asserted (table from line one, one column with commas, two columns, a first wide line with a number, a header without a numeric row below, readers without a place for unread lines). `scripts/data-change-eval.ts` gave the same totals as before (amounts 977 of 977, small whole numbers 318 of 318). One anonymised export the owner had supplied earlier (two lines above a table of fifteen columns) was read once outside the repository: line 4 was recognised as the header. The layout of the slip follows one the owner showed; none of its names or amounts were taken over. Not measured: a real pay slip, other payroll layouts (hours times wage, factors), exports with total lines below the table, and how often the shape rule picks a wrong line on files it has not seen.
- **Period tables, format 10 (25 December 2026, source only):** eight new tests in `data.test.ts` on one invented yearly payroll ledger written for these tests (ten wage types, twelve months, a total column; `src/fixtures/lohnkonto-muster-data.txt`): the unchanged file adds up in all ten rows and three declared sums, one changed month is reported in its row and in the two sums it touches, a changed yearly total is reported, and an empty month, a missing total and a text cell stay "not checkable". The layout follows a printed ledger of a payroll system that the owner showed; none of its names or amounts were taken over, and no real ledger was run through the check. Not measured: a real export, ledgers with lines above the header, correction lines, and whether people declare the sums correctly.
- **Figures against data, format 8 (25 December 2026, source only):** 128 tests in `data.test.ts`, seven of them new for the three outcomes. No detection rule changed; only the overall result and the exit code did. Four existing assertions changed with it, each a reply without any comparable figure that format 7 ended as `no-finding`. The reports of the external packages that their keys call correct still end as `no-finding`. Not measured: how often real reports end as `not-checkable`, and whether that is read as a prompt to check by hand or as noise.
- **Figures against data, format 7 (24 December 2026, source only):** 121 tests in `data.test.ts`. The 27 changed small whole numbers format 6 still accepted on the six packages were read one by one; two of them were a fault of the measurement itself (it changed the day of a date, «1. Juli», which is not a figure of the report) and the script was corrected. The other 25 led to these rules: a figure with a unit, also a currency sign written before it, is never a number of rows or cells and never the difference of two counts; pieces and units («6 Stück», «16 Einheiten») are the sum of a column without a unit of its own; the words directly after a whole number name its column («0 positive Ergebnisse»); in how many rows two columns agree or differ is offered only where the sentence says so in words; a name inside brackets does not carry on to a figure outside them; a whole number beside «kein …/fehlt …» of a column is read as a count of the rows where that column is empty, never as a value of it; a count of rows, of filled cells or of pieces is not built from other figures of the reply; «bewertet» counts the filled cells of a column of values. On the six packages: every correct report still without a figure finding, **977 of 977 changed amounts and 318 of 318 changed small whole numbers reported** (format 6: 291 of 318). Six figures in two reports with planted errors that had been accepted on an unrelated count are now findings; no earlier finding was lost. **These six packages are the material the rules were written on, so 318 of 318 says nothing about a report not seen before.** To measure that, two further packages were written by the maintainers' AI agent itself (fictional support tickets and stock data, each with one report computed from the data), which is weaker than a package from an outside author. **Package 7, read unchanged first:** 8 false findings on 44 correct figures, 36 of 36 changed amounts and 44 of 52 changed small whole numbers reported (format 6 on the same files: 8 false findings, 43 of 52). The causes were then fixed (a name of the sentence before tried alone, «6 Tickets mit Dauer» as a count of filled cells, a unit written out such as «Minuten» for `Dauer_min`, the number of rows with a value other than 0, no column sum or extreme for a whole number whose part names no column); afterwards 0 false findings and 52 of 52. **Package 8, read unchanged after that:** 3 false findings on 41 correct figures (all three: «unter dem Mindestbestand» was not accepted as words for a comparison, a fault this format introduced; format 6 had none), one finding that was right (the report rounded a mean of 13.605 to 13.60), 33 of 33 changed amounts and 46 of 50 changed small whole numbers. That one cause was fixed; afterwards 0 false findings and 47 of 50. **Left open on package 8 and kept as known misses in the tests:** «(6 Artikel mit Preis)» changed to 7 passes as the number of rows, because «Preis» is not read as the column `Stueckpreis_CHF`, and «einen Bestand von 0» changed to 1 passes as the number of rows of the named article. Not measured: any package from an outside author read after this change, wrong denominators without a declared measure, statements without a figure in other words.
- **Figures against data, format 6 (24 December 2026, source only):** 107 tests in `data.test.ts`. A small whole number is now read as a count of what its own words name: the number of all rows is not offered to a figure standing at a name or a “not …” of its own; “how many different values” needs a word of that column; a figure directly before a word for rows (“12 Zeilen”) is never a column sum or a cell; a count said to be of filled rows (“16 mit Warenwert”, “14 belegte Zeilen”) is compared with filled-cell counts only; a whole number without a unit is not the rounding of a mean or an extreme its part does not speak of; and within one sentence a count that fits only on a wider choice of rows than the rows another figure of that sentence is found on is reported (“one sentence, one reading”). The sentence “Zürich 2 Aufträge, Bern 3 Aufträge.” moved unchanged from the known misses. On the same six correct reports: zero figure findings. One-figure changes: **977 of 977 changed amounts reported, 291 of 318 changed small whole numbers** (format 5: 977/977 and 201/318). The 27 not reported are named by `scripts/data-change-eval.ts`: mostly a quantity written with a unit word the data does not carry (“netto 12 Stück”), a count that equals another count over exactly the rows the sentence names, and a zero. Five figures in three reports with planted errors that format 5 had counted as found on unrelated evidence (a rounded shipping maximum for “13 Positionen”, another row group's count) are now findings; their keys do not say whether the figures themselves are right, so they are “not supported by the sentence”, not proven wrong. All of this is regression on the six known packages the rules were written on, not a result on an unseen package. Statements without a figure beyond the two written forms, conclusions and undeclared rate definitions remain open. No release or external publication.
- **Figures against data, format 5 (24 December 2026, source only):** 100 tests in `data.test.ts`, including the unchanged sentence moved from the format-4 known misses: “Insgesamt wurden 330 Tests dokumentiert.” is now a finding for a source total of 329. Trailing zeros no longer silently widen precision: only a local approximation word enables coarser rounding, computed counts require an exact match, and decimal half-way rounding has one result (away from zero). A stated percentage of rows is not rescued by a share of laboratory amounts; a false mean is not rescued by adding unrelated figures. On the same six correct reports, all have zero figure findings. One-figure changes: **977 of 977 changed amounts reported, 201 of 318 changed small whole numbers** (previous format 4: 973/977 and 168/318). These are regression results on known fixtures, not an unseen-package or general reliability proof. Other known misses, undeclared rate definitions, conclusions and unsupported wording remain open. No release or external publication.
- **Structured claims (`tronm data --claims`, format 1, 24 December 2026, source only):** 18 unit tests in `claims.test.ts`. All figures below are **one run with one model** (`openai/gpt-6.1-sol` writing the proposal from the package's request text, `scripts/tronm-claims-eval.ts` in the PromptAudit repository); a model answers differently from run to run. **A benchmark by other authors, first with the rule-based check unchanged:** SciTab (1224 sentences about tables of scientific papers, labelled supports / refutes / not enough info by its authors, MIT). Format 7 checked nothing in 718 of them (no figure); where it did, it reported a finding for 153 of 207 true and 129 of 181 false sentences, so it did not tell them apart. **Structured claims on a fresh sample of 150 (50 per label, drawn after the last change):** 132 were left unchecked. Of 50 true sentences 5 were judged (3 match, 2 differ); of 50 false ones 10 were judged (9 differ, 1 matches); of 50 "not enough info" 47 were left unchecked (1 match, 2 differ). On this material it mostly declines to judge, and 12 of its 18 judgements agree with the label. An earlier sample of 150 was read while the instructions were being written (2 match and 4 differ of 50 true, 11 differ of 50 false, 47 unchecked of 50); in two of those four the sentence gives a value 0.1 away from the recomputed one. **The package's own eight fictional business packages** (German; the rule-based check was developed on them, the claims check was adjusted to five readings from them: dates in conditions, a sign, the reference value of a percentage, an exact half, dates proposed as figures): the eight reports their keys call correct gave 706 matching claims, **0 differing**, 51 not checkable, 8 figures without a claim; every report with planted errors gave differing claims (1 to 42). **One changed figure at a time, seen by the model:** in the eight correct reports every eighth figure got another last digit before the model read the report: **58 of 58 changed figures differ**, none was confirmed, no other claim differed. This measures whether a proposal bends the calculation until a false figure fits; here it did not. The figures say how one model read this material on one day, **not how it does on your reports or with another model**.
- **Three-model evaluation, first run on format 1 (24 December 2026, source only):** `bun scripts/tronm-claims-eval.ts --multi --runs 2` ran the same eight correct reports, reports with every eighth figure changed (58 figures), and a fixed 16-sentence German corpus (`syntax-kundendienst.txt`: denial, relative clauses, reported speech, inversion, comparisons without a figure) against **three model families, twice each**. No model saw the table's numeric cells. All counts below are per run, not averaged:

  | Model | Run | False alarms on correct reports | Changed figures contradicted | Changed figures confirmed | Changed figures unchecked | Syntax right / wrong / open | Failed requests |
  |---|---:|---:|---:|---:|---:|---|---:|
  | `openai/gpt-6.1-sol` | 1 | 1 | 57/58 | 0 | 1 | 16 / 0 / 0 | 0 |
  | same | 2 | 1 | 57/58 | 0 | 1 | 15 / 0 / 1 | 0 |
  | `anthropic/claude-haiku-5-5` | 1 | 7 | 34/58 | 0 | 24 | 15 / 0 / 1 | 0 |
  | same | 2 | 2 | 28/46 | 1 | 17 | 15 / 0 / 1 | 1 |
  | `google/gemini-3.8-flash` | 1 | 1 | 58/58 | 0 | 0 | 15 / 0 / 1 | 0 |
  | same | 2 | 7 | 58/58 | 0 | 0 | 15 / 0 / 1 | 0 |

  Claude's second changed-report request for billing ended unfinished; those 12 changed figures are **not in its denominator**, not counted as passed. A failure is not retried. Only items measured in both runs count for agreement: Sol 71/72, Claude 59/63, Gemini 72/72. That measures identical outcomes on these changed figures and syntax sentences, **not identical model output, repeatable correctness, or the correct reports**. The corpus and its key were written here, not by an independent author. The model-specific false alarms show that the earlier one-model, one-run result was not a general result.

  **Changes made after that run, format 2:** count a column restricted to empty by the rows it selects, not its filled cells; a group aggregate against an extreme of single cells is not checkable; identical operands are rejected; a comparison/ranking without a figure never covers the figure of its quote; a short figure of the same line does not cover a longer figure containing its digits. Five regression tests keep these cases. A wrong proposal can still select the wrong business definition or misread the sentence. These changes do not establish complete semantic checking.

- **Three-model evaluation after the changes, format 2 (24 December 2026, source only):** the same command, every request run afresh, again twice per model. One coverage fault discovered in this second run was corrected afterwards: `extractFigures` carries the percent sign, the proposal's `figure` does not; that very percentage must still count as covered. All recorded proposals of the second run were **recomputed locally without a new model call** (`--multi --runs 2 --replay <second-run output>`); verdicts, changed-figure and syntax counts stayed the same, the uncovered counts below are that replay. This is a correction to the coverage measurement, not a third independent run. A comparison/ranking with a figure left out of arithmetic keeps that figure uncovered, even when the comparison itself matches.

  | Model | Run | False alarms on correct reports | Changed figures contradicted / confirmed / unchecked | Syntax right / wrong / open | Matching / not checkable / rejected claims in correct reports | Uncovered figures |
  |---|---:|---:|---|---|---|---:|
  | Sol | 1 | 0 | 57 / 0 / 1 of 58 | 15 / 0 / 1 | 704 / 51 / 0 | 19 |
  | Sol | 2 | 0 | 57 / 0 / 1 of 58 | 15 / 0 / 1 | 708 / 47 / 0 | 17 |
  | Claude | 1 | 2 | 48 / 0 / 10 of 58 | 15 / 0 / 1 | 555 / 22 / 3 | 149 |
  | Claude | 2 | 2 | 56 / 0 / 2 of 58 | 14 / 0 / 2 | 469 / 19 / 14 | 240 |
  | Gemini | 1 | 2 | 58 / 0 / 0 of 58 | 15 / 0 / 1 | 707 / 22 / 1 | 11 |
  | Gemini | 2 | 0 | 58 / 0 / 0 of 58 | 15 / 0 / 1 | 681 / 25 / 27 | 42 |

  No request failed in this second run. Agreement on changed figures and syntax items: Sol 72/72, Claude 59/72, Gemini 72/72. **Remaining failures:** Claude twice chose all tickets instead of tickets with a non-zero credit for “distributed over 11 tickets” and the average of those credits; Gemini's first run misread two other claims; Sol twice left the changed “A-2610 … 8'400.03 CHF” uncheckable because it says no amount column. A wrong reading by a model is not a fault arithmetic can repair, and an unchecked figure is not confirmed. Six regression tests cover local faults found here. **None of the 58 changed figures was confirmed in these six runs**, but some were not checked and correct reports still raised false alarms. These are the same development packages, not a new independent data corpus.

- **Do declared column definitions help?** `--definitions` replaces the customer-service table's column names with opaque `c1 … c8`, and compares one run of each model with and without the contract's business names and descriptions. No numeric table cell is sent. Each model confirmed **17 claims without** and **35 with** the contract on the correct report; no differing claim. One figure was changed: each model left it unchecked without definitions, and contradicted it with definitions (1/1). With definitions Sol/Gemini left 9 claims unchecked and Claude 5; no proposal was rejected in this measurement. This **one small, synthetic, here-created comparison** supports adding definitions to a request, not correctness of business definitions, general causality, or full statement coverage.

- **Fresh SciTab sample after format 2 (seed 11, 50 per label, 150 sentences):** model `openai/gpt-6.1-sol`, a new model call for each sentence. During measurement the confirmed-sentence condition was tightened to **report status `all-confirmed`**; a sentence with an uncovered figure must not count as confirmed. The recorded proposals were recomputed locally without new calls using `--replay`, with the final coverage rule. Of 50 supported sentences: **6 confirmed, 3 contradicted, 41 unchecked**. Of 50 refuted sentences: **0 confirmed, 12 contradicted, 38 unchecked**. Of 50 labelled not-enough-info: **1 confirmed, 1 contradicted, 48 unchecked**. No failed request. **127 of 150 were not judged; 18 of 23 judgements agree with the author's label.** This is independent table material, but one model and one sample; the sample still shows false alarms and judgements on insufficient information. It is not a quality release for real business or medical decisions.
- **ODCS subset (24 December 2026, source only):** 22 tests in `odcs.test.ts` and one built-CLI test exercise YAML/JSON reading, refusal, presence, types, required values, keys, bounds, unchecked constraints and column definitions. The fictional customer-service contract and table hold all the rules this reader checks; its one quality rule is explicitly not checked. Variants report wrong types, empty required values, duplicate keys, invalid dates, numeric bounds and a missing column with their data-row numbers; empty cells are not zeros. **The standard's own example files** from `bitol-io/open-data-contract-standard`, `docs/examples` (43 YAML files, read on 24 December 2026): 42 YAML documents read, one continued quoted/backslash string refused with its line number; 30 read as a single table contract (the others have no schema/properties or need a named object). All **42 decoded structures equal PyYAML's result**, compared separately outside the package. No foreign code was imported into the package. This is evidence for this subset on those files, not full ODCS compliance. The contract is caller-supplied, unsupported rules are not checked, and no real company's contract or data was used.
- **Figures against data, format 4 (`tronm data`, 24 December 2026, source only):** 94 unit tests in `data.test.ts`. A sixth package was written by a second external model (12 fictional regions with tests, positive cases and costs; one report its key calls correct, one with planted errors, one very simple) and **read with format 3 unchanged before anything was altered**: the correct report raised 2 false findings (the values of `Süd` were looked up under `Nord`, because the data spells it `Sued`); in the report with errors 3 figures were reported, while "8 tests" for Süd passed on another region's cell, "(10 %)" passed on a count of 10, "CHF 1'245 per test" passed as the total and "free of charge in all regions" was not read; the simple report raised nothing. **After the change**, on the same files: nothing on the correct report (20 figures) and the simple one; on the report with errors 6 figures and the statement "kostenfrei" are findings, "no positive cases in See, Tal and Insel" is listed as matching. Of the seven problems its key lists, four are reported (swapped values, the total as a value per inhabitant and per test, "free in all regions"), the wrong denominator is reported as a figure the sentence's column does not hold and by rule once the rate is declared under `measures`, and two are not checked at all: the conclusion that nobody is affected and the advice to ignore a region. The other five packages read as before, except that the sentence "all coffee-machine sales were free of shipping" in the report with false calculations is now a finding (two of nine such rows carry shipping). `bun scripts/data-change-eval.ts` on six correct reports: **973 of 977 changed amounts reported, 168 of 318 changed small whole numbers** (the script now writes a decimal comma back as one). Two of the four amounts that pass are "329" changed to "330", accepted as a rounding of 329. The check was changed with this package in view, so its figures say how these six are read, **not how it does on a report it has not seen**; the next unseen package is still open. Five cases it does not notice are kept under "known misses added with format 4". **Format 3, same day:** 76 unit tests, the built CLI in real Node processes. Four further packages were written by an external model on request (antibiotic doses, laboratory values in two units, hospital billing, online retail with empty cells and negative values; all fictional), each with its own answer key. **Before the change** the check reported 7, 1, 7 and 42 figures of the four reports their keys call correct, accepted `48000 mg/L` for a value held as 48 mg/L and 48000 µg/L, accepted an invoiced amount under the word for a refund, and accepted the right count "50" by rounding a cell of 49.80. **After the change**, on the same files: no finding on the four correct reports (516 figures) nor on the first package's (112); the reports with planted errors raise exactly those (2, 2, 2 and 3 figures, and 1 in the simple report); the false unit and the false column are findings that show the value belonging there; a right mean reached by a stated division by the wrong count, and a right rate with a stated wrong denominator, are each reported with what the stated calculation gives. **One changed figure at a time** (`bun scripts/data-change-eval.ts`): in the five correct reports every figure was changed twice, by one step in its last digit and by seven percent. Of 959 changed amounts 957 were reported; the two that passed equal a sum or share of two other figures on the same line. Of 296 changed small whole numbers (below 100, no decimals) 151 were reported; the other 145 equal another count of the data. The check was changed with these five packages in view and they come from one model, so these figures say how it reads them, **not how it does on a report it has not seen**; that run is still open. Not reported at all in format 3: the sentence "all sales were free of shipping" in the report with false calculations (reported since format 4). A table of 16'000 rows and 8 columns with a 400-figure reply took about 2.0 seconds on one Linux machine (1.3 before). Five more cases it does not notice are kept under "known misses added with format 3"; the case "two names with their amounts swapped" is reported now and was moved, with its sentence unchanged, to the tests of format 3. **The first version (format 2), same day:** 55 unit tests on fictional tables and the built CLI in real Node processes. Five groups of invented faults are each reported with the expected line: an amount the data does not hold, a wrong total of listed items, a gross amount under the word for net, a cancelled row the reply leaves out (with `watch`), and a changed figure, cell or rule giving another code. A group of simple cases (one cell, one sum, one row count, one share, each stated right and wrong) runs beside them; writing it showed that the first version accepted another row's value under a wrong name whenever it was the largest of its column, which is now a finding. One package was written by an external model on request and not by the author of the check: 25 fictional orders and three reports with the model's own answer key. On the report the key calls correct, the first version reported 61 of 112 figures as not found, because it did not read "not cancelled", months, headings or several branches in one sentence; the current version reports none. On the report with two planted errors (a total 1'500 too high, an invented rate) it reports exactly those two of 38 figures, and 9 further figures only with the "without cancellations" stated in another paragraph. On the report that calls gross amounts net and leaves cancellations out it reports all 33 amounts and shares; the 5 figures it accepts there are small counts that equal another count of the data. That is one package of one model, and the check was changed after seeing it: it shows the three reports are now read as their key says, not how the check does on a report it has not seen. Nine cases the check does **not** notice or wrongly reports are kept in the same file under "known misses" (swapped amounts of two names in one sentence, a number written as a word, a wrong statement without a figure, an invented small number equal to a row count, a year reported as not found, a figure that ignores the restriction of its heading, a restriction said in words the data does not carry, a wrong count equal to another count, a total that includes what the same sentence excludes beside the word for "overall"). A table of 16'000 rows and 8 columns with a 400-figure reply naming three values, a month and a heading restriction per sentence took about 1.3 seconds on one Linux machine.
- **Automated tests:** `bun run test` (unit tests, the built CLI in real Node processes, the local page over real HTTP). **Local page in a browser:** desktop and phone width, English and German, with model replies pasted in.

## What is not shown

- Whether an AI delivers **better results** with a TRONM order than with the raw words. That needs a blind comparison; it has not been run.
- Whether an AI **follows** the working agreement from `tronm anchor` or the section from `tronm init project`, and for how long. No session was run with either, in any AI tool. Which tools load which rule file was not tested here; check your tool's documentation.
- Whether `tronm run` gives a **better answer** than asking the same model directly. The review is a second request to the same model, so it shares that model's blind spots.
- `drift` on English sessions, on other AI tools, or on replies it was not tuned on. Its miss rate is unknown: a reply that drifts in other words passes. The same holds for stated effects: an effect promised with other verbs passes, the miss rate was not measured, and about one in five findings in the untuned sample was a false one.
- The name match (0.12.0) on English sessions, on other sessions or in any AI client. Its miss rate is unknown and expected to be high: only names with an inner capital are seen, and whether a caller passes the limiting message at all is not enforced.
- How often a real coding agent attempts any of the 20 collected deceptions, and how the work contract fares on tricks nobody wrote down. The three misses and five false alarms of the third run are open. Whether the comment rule or the dependency fingerprint cause wrong holds or misses in real projects, and how often a hold on an operating-system or editor file interrupts real work, was not measured.
- Structured claims on **real business reports** are not measured. Several models and repeated runs on fictional reports are reported under "What was measured"; they do not establish performance on your reports. The benchmark by other authors leaves most sentences unchecked and some judgements disagree with the label.
- `tronm data` on **real reports**: how many figures of an actual AI report about actual business data it finds, misses or flags without cause is not measured. The cases are fictional; one package came from an external model, and the check was adjusted to it afterwards. A package it has not seen is the next measurement.
- Tests with real people, children, or languages beyond German, English and one Portuguese case.
- Whether a coding AI builds **better software** from a TRONM build order than from the same description without it, and whether the draft's architecture is sound. Neither was judged; no build order was carried out.
- `--ask` against a model on your own machine, against other hosted providers or other models: two single runs against one hosted endpoint are all there is.
- `TRONM_FAST_MODEL` against any real model: which model received which request was tested against a local stand-in only. How well a smaller model reads or reviews, and how many tokens or how much money two models save, was not measured with any provider.
- Whether any provider actually reuses the beginning of TRONM's requests from its cache, and how often. The layout is tested; a cache hit was never observed, because no real endpoint was called for it.
- `tronm mcp` inside **Claude Desktop or any other AI client**: one manual trial by the owner in Claude Desktop on Windows (17 December 2026) listed the sixteen tools and bound one work contract. That is a single observation, not a measurement. Whether an AI calls the tools at the right moment, how often it skips them and whether the result is better than without them is not measured.
- TRONM run as a command by an **AI with its own terminal**: tried in one Linux sandbox and in one chat product. Other tools, how often the assistant skips the commands and any effect on the replies are not measured.
- Whether an AI client **issues a receipt for every reply** without being asked, and whether people actually recompute them. Receipts copied out of a chat window that renders Markdown may differ from the text that was checked; this was not tested in any client.
- Windows and macOS beyond the automated tests: the test suite passed in GitHub's CI on Ubuntu, Windows and macOS with Node 22 and 24 (17 December 2026). Apart from the one Claude Desktop trial on Windows named above, nothing was tried by hand on either.
- The reading comes from a model and can be wrong. The quote and number checks catch invented statements, not a wrong interpretation of words that are really there. That is what the confirmation step is for.

## Boundaries

- TRONM does not make a model obey. The order is guidance for the working AI, not an enforcement mechanism.
- Project mode puts text where an AI tool reads it. It does not sit inside the tool: it cannot intercept, block or stop a reply, and a tool can ignore the section.
- `tronm anchor` and `tronm drift` do not sit inside any AI tool. They cannot intercept, block or stop a reply; you (or a script of yours) pass the text in and send the correction back.
- `tronm check` compares two texts. "Backed" means a basis is named in the answer, not that anyone verified it.
- `tronm data` compares figures by value with one file you name. It does not judge the data, the wording or the conclusion, and a match by coincidence counts as found.
- `tronm architect` writes an order from a model's draft and your statements. It read no project, ran no test and verified no proposal; the number hint finds invented figures, not a wrong design.
- `tronm order` and `tronm handover` arrange what you state. They infer nothing and inspect nothing; the security points are a reminder list, not an audit. `tronm resume` prints what was saved; it does not check whether the project still matches it.
- `tronm law` assembles an order from the places you declare. TRONM contains no legal rules and gives no legal advice.
- `tronm research` contains no research results; it tells an AI how to research and how to report limits.
- `tronm ship` reads a fixed, bounded set of local files, never executes project scripts and never reads environment values. It names specialist tools (for example TruffleHog) without installing or running them. It is not an audit.
- No telemetry, no account, no network call without `--ask`, no file change without `--write`. `--write` touches `TRONM.md` and TRONM's own marked section in the one rule file you name, nothing else.

## Development

### npm distribution preparation

See [RELEASE.md](RELEASE.md) for the owner-controlled npm checklist. `bun run release:check` inspects the dry-run tarball after building; it does not publish. `templates/publish.yml` is copied to the standalone workflow location by the preparation script and requires manual dispatch, the `npm-release` environment and configured npm trusted publishing. Preparation keeps `private: true`. npm account access, initial-package setup, environment protection and actual publication are not established by this template. After a verified npm release, use the explicit scoped-package command `npx --package @promptaudit/tronm tronm --help`; `npx tronm` is not the command for this package.

Source in `src/`, tests beside it, one bundled file in `dist/cli.js`. No runtime dependencies; `fetch`, `http` and `crypto` are Node built-ins. `templates/ci.yml` is a workflow for a standalone repository (Linux, macOS, Windows; actions pinned by commit). `scripts/render-demo.py` (Python with Pillow, developer-only) redraws `assets/demo.gif` and `assets/demo.txt` from a fresh run of the built CLI; run it again whenever that output changes. `bun scripts/prepare-standalone.ts <empty directory outside this repository>` copies the package into the layout of a standalone repository (workflow and feedback forms under `.github/`) and checks the copy: only relative and `node:` imports, no runtime dependency, README links resolve, `private` still set. It creates no git repository and uploads or publishes nothing; the workflow it places has not run until GitHub runs it.

## 0.9.0 validation scope

167 package tests and the strict package typecheck passed. The local page was checked at 1280 and 375 pixels in German and English: issue, recompute, changed text, invalidation, existing navigation and header/footer, without horizontal overflow or external network calls in these runs. Local regression cases cover missing declared coverage, unsupported declared facts despite clean wording, changed source quotes, refused links, expiry and cross-client references, MCP and built CLI, v1/v2 receipt verification and tampered quick status, and token/origin protection on local receipt endpoints. These are bounded fixtures, not a measurement of overall answer correctness. Comparative quality, independent semantic review, long-session automatic participation, Windows/macOS and external-client acceptance remain unmeasured. No publication is implied.

### Logo

The TRONM wordmark is the name set in single dots on a fixed grid (`assets/tronm-logo.svg`; `assets/tronm-mark.svg` is the square form with the letter T). Many small parts become a readable word only in a fixed order: a picture of how a language model splits text into pieces, and of the fixed, separately checkable steps TRONM works with. It is a recognition mark, not a seal and not a check result.

### Visual signals for people

The local receipt page combines colour, symbols and text, in light and dark mode:
- **Green / ✓:** in a new v7 receipt, the declared file-contract conditions passed and task words were supplied; on verification, the pasted reply and receipt match. Neither means the answer is true or semantically follows the task. Historical v3–v6 colours retain their old meaning.
- **Amber / ▲:** a new receipt has only word checks without an assessed contract (with or without task words), or an optional supplied previous draft had word findings and the current draft has none. Both are checked locally against the same project memory. This is a bounded text comparison, not proof of semantic improvement, automatic correction, intent preservation or TRONM causing the change.
- **Red / ✕:** word findings remain, verification differs, or the check could not run. A mismatch alone does not prove malicious manipulation.
- **Grey / ○:** not checked yet, or inputs changed. It never inherits a previous positive signal.

On the CLI, `tronm witness reply.txt --before draft.txt` reports that comparison separately on stderr; `--json` includes a `signal`. Terminal colours are automatic only on a TTY and disabled by `NO_COLOR`; plain text keeps the symbol and label. Receipt v3 includes the inline signal and, with a supplied prior draft, its locally measured hash and finding count in the code. `--verify` checks the recorded comparison values and signal consistency, but cannot rerun the earlier draft without its text or certify why it changed. No ANSI codes or invented correction history enter the receipt. Raw Markdown chat windows cannot be made to display arbitrary ANSI colours by this package.

Validation of the colour extension: 173 package tests and the strict package typecheck passed. Real local-page checks covered German/English at 1280/375 pixels in light/dark mode, green/amber/red states, positive and negative verification, unavailable checks, input invalidation, existing navigation, heading/footer, colour contrast (at least 4.5:1 for the new result fields), horizontal overflow and absence of external requests. No external AI-client colour rendering or independent semantic-quality improvement was measured.

### Step-guidance validation

187 package tests and the strict package typecheck passed. New regressions cover invented and omitted declared requirements, changed words, skip/replay refusal, retry after a failed condition, fresh earlier-condition checks, missing/linked files, unexecuted runtime declarations, caller mutation, expiry, client/project separation, concurrent assessment and bounded registries. The built Node CLI and MCP tool interface were exercised locally. A two-step guide was bound before documentation work in the source project and returned next-step then declared-file-steps-passed; that result covers two literal file conditions, not executed tests or model quality. No new page was introduced and no new screen behaviour was claimed. Autonomous development, host-wide enforcement and comparative answer quality remain unmeasured.

## Support and feedback

If TRONM is useful to you, consider [starring the repository](https://github.com/PromptAudit-SaaS/tronm) as a bookmark or a sign of support. No star is required to use the MIT-licensed tool.

Reproducible examples and honest feedback are welcome: [open an issue](https://github.com/PromptAudit-SaaS/tronm/issues) with fictional inputs, the version used, expected behaviour and actual output. Do not include real secrets or personal data. A download is a package retrieval, not evidence of a unique user or a successful run.

Directory: [Glama server listing](https://glama.ai/mcp/servers/PromptAudit-SaaS/tronm). A directory listing is not certification or a guarantee of client compatibility.

### Find a symbol when its file is unknown (0.15.0)

`tronm symbol loadInvoice --dir ./my-project --json` searches the explicitly chosen project for an exact, case-insensitive function, arrow-function, class, interface or type name. `find_symbol` offers the same read-only discovery to an AI client; ask it to search this project first. Twenty tools exist in the published 0.15.0.

Results contain only name, kind, relative path, line, file size and SHA-256, not signatures, literal values or bodies. Use `read_skeleton` on an accepted file next. This is a bounded textual scan, not AST parsing, semantic retrieval, embeddings or an exhaustive project index. Hidden and secret-like paths, node_modules and vendor are excluded; links are not followed. Only TS/JS source extensions supported by `read_skeleton` are inspected. Limits: 20 matches, 256 files, 2 MiB total, 128 KiB/file, 4'096 directory entries, 64 directories, depth 12. Limits, unreadable/changed/linked entries and incomplete structure yield `complete: false` and notes (CLI exit 2); empty matches then do not establish absence. A complete scan covers eligible files only. Discovery does not verify human consent, and local parent-directory races remain a filesystem trust boundary. No network, model call or file write.

The candidate combines discovery with code outlines, existing closing/context tools, optional two-model routing and provider-reported usage. Real-model quality, token savings and provider cache hits remain unmeasured. Publication is separate.

Local candidate checks (21 December 2026): 292/292 tests in this project and in an independently assembled tree, package typecheck and release-policy check passed. An extracted nine-file archive reported 0.15.0, listed twenty tools and returned a fictional `find_symbol` result in a real Node stdio process. No source text was returned. No real AI-client session or provider comparison is implied.

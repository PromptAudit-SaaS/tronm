# npm release preparation

This is a preparation checklist, not evidence of publication. The source remains `private: true`. Nothing here uploads a package or changes its licence. The npm name is `@promptaudit/tronm`; the executable is `tronm`. Once publication is verified, the explicit command is `npx --package @promptaudit/tronm tronm --help`, not `npx tronm`.

## Local inspection

In an independently prepared copy, run `bun run build`, `bun run test` and `bun run release:check`. The last command uses `npm pack --dry-run --json --ignore-scripts`, checks every listed file against the distribution allowlist, the required files, size limits and executable header. Inspect an actual `npm pack --ignore-scripts` archive and install it in a fresh temporary directory before approval. Runtime dependencies remain empty; only the CLI, artwork, public documents and mandatory npm manifest are shipped. These checks do not certify AI-client behaviour or model output.

## Owner-controlled publication

1. Review this candidate and explicitly approve npm publication. Do not remove `private` as a side effect of preparation. Commit `private: false` only for the approved candidate; the standalone preparation script intentionally refuses this release state.
2. Put the reviewed `templates/publish.yml` into `.github/workflows/publish.yml` in the standalone repository. Configure GitHub's `npm-release` environment with required reviewer approval before relying on it. A name alone does not create an approval barrier.
3. Confirm npm account access to the `@promptaudit` scope and the ability to publish this new package. An HTTP 404 does not establish name ownership or permission. The first-package bootstrap and trusted-publisher configuration have not been verified for this package. If npm requires an initial interactive publication, the owner performs it locally; never give the agent a password, recovery code or long-lived write token.
4. In npm's trusted-publisher settings use GitHub organisation `PromptAudit-SaaS`, repository `tronm`, workflow `publish.yml`, environment `npm-release`. Confirm that npm offers this configuration for the package before dispatch. Until that is configured, the first publication uses the repository secret `NPM_TOKEN`: a granular npm token limited to the `@promptaudit` scope with an expiry, entered by the owner directly in GitHub and never shown to the agent (owner decision 17 December 2026). npm revokes such 2FA-bypass tokens; move to trusted publishing afterwards and delete the token. See the [official npm trusted-publisher instructions](https://docs.npmjs.com/trusted-publishers/); they require npm 11.5.1+ and Node 22.14+.
5. Only after these checks, create the version tag on the exact approved main commit and manually dispatch the workflow from main with that tag. The workflow refuses mismatched versions, a private manifest and a tag whose tree is not current main. It does not run on ordinary pushes, pull requests or release events.
6. Read back the exact version and integrity from npm, install that exact version in a fresh directory, exercise the CLI and MCP initialization, and inspect provenance before changing public status text. A successful GitHub job alone is not the installation check.

Initial npm authentication, environment protection, actual publication and registry installation remain separate from this preparation. No npm credentials are stored by this package. GitHub source availability does not mean npm availability.

## MCP Registry (0.13.1 listed on 19 December 2026)

The official MCP Registry reads the ownership marker `mcpName` from the npm manifest of the exact version named in `server.json`. npm 0.13.0 carries no marker and cannot be listed. 0.13.1 adds the marker and the descriptor and changes no behaviour.

1. Publish 0.13.1 on npm through the steps above and read back that the served manifest carries `mcpName: io.github.PromptAudit-SaaS/tronm`.
2. Put `templates/publish-registry.yml` into `.github/workflows/publish-registry.yml` of the standalone repository (the assembly script does this) and dispatch it from main with the published tag. It refuses a descriptor that differs from the manifest or from npm, verifies the pinned publisher with Sigstore and authenticates with GitHub OIDC; no long-lived secret is involved.
3. Read back `https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.PromptAudit-SaaS/tronm` before stating a listing anywhere.

Evidence, 19 December 2026: npm served 0.13.1 with the marker and a provenance attestation; the Registry API returned 0.13.1, status `active`, `isLatest: true`, published at `2026-12-19T04:56:04.407909Z`. Not performed: any AI-client session with this version, Windows or macOS installation checks.

A Registry listing is not an entry in an AI client's own directory, and it is neither a certification nor an endorsement. Directories such as Claude's are separate submissions with their own review.


## 0.14.0 publication evidence (21 December 2026)

Owner approval: publish this update so TRONM can be updated and tested in Claude. Public source commit `af10311257663c83b693c3ed8ffa70fd612a4b5d`, tag `v0.14.0`. GitHub run `50708797027` completed successfully. npm served 0.14.0 with integrity `sha512-hw960a3aJhM81g7khNWYiLanbbBu3Un7qGn/HXujnIt+5DZd+RfudRF6dvAs32uKeydYT1g6Z4r1BwMcB2Mz1g==`; its provenance statement names this repository and `.github/workflows/publish.yml` and matches the package digest (attestation read-back, not an independent Sigstore verification).

A fresh npm installation reported 0.14.0, initialized the MCP server, listed eighteen tools including `read_closing` and `suggest_context`, and ran `tronm demo` with exit 0. The local standalone suite passed 263 tests, the package allowlist passed, and an actual tarball was inspected and installed separately. Existing public workflow files were preserved. The monorepo manifest remains private; only the owner-approved standalone release used `private: false`.

Not performed: a real Claude Desktop 0.14.0 session, Windows/macOS installation, comparative context/answer-quality measurements, or submission of 0.14.0 to the MCP Registry. Updating Claude requires the owner’s current TRONM configuration on their own computer; a source-path install is not updated merely by publishing npm.

## 0.15.0 source candidate (not published)

Prepared locally: bounded exact-name symbol discovery (`symbol` / `find_symbol`), one-file textual outlines, optional fast-model reading/review at the same endpoint, fixed instruction order and provider-reported usage. CLI version, package and Registry draft align at 0.15.0. The manifest stays private; no release tag, external upload, npm publication or Registry submission is performed by this preparation. The README recording remains the original measured 0.14.0 recording and is not a simulated 0.15.0 session.

Acceptance requires local package tests, type checking, release-policy validation and an independently assembled package/tarball. Real provider cache savings, real-model quality, Claude Desktop and Windows/macOS checks remain separate and unmeasured here.

Local preparation evidence, 21 December 2026: 292/292 package tests passed in the monorepo and the independently assembled tree; package typecheck and release-policy check passed. A real npm-pack archive contained nine allowlisted regular files; extracted CLI reported 0.15.0 and its Node stdio MCP process listed twenty tools and returned a fictional symbol match with metadata only. Test protocol 0610 records the monorepo tests. This is local preparation, not GitHub CI, publication, an AI-client acceptance run or a real-provider savings measurement.

## 0.15.0 publication evidence (21 December 2026)

Owner approval: publish this update after a before/after byte measurement so TRONM 0.15.0 can be tested directly in Claude. Public source commit `6b0bae38bfac1781e4d302646f61573a299190c0`, tag `v0.15.0`. GitHub run `50780686262` completed successfully. npm served 0.15.0 with integrity `sha512-NDYAZDBhawOJR/14BYMTtp8kkWjn90yWCJMliUZs5QCGjQeZcx//6pKsQ/aA138jKOBsd8rTyqDvKrNOCb5uOg==` and provenance attestation URL `https://registry.npmjs.org/-/npm/v1/attestations/@promptaudit%2ftronm@0.15.0` (read-back, not an independent Sigstore verification).

A fresh npm installation (`@promptaudit/tronm@0.15.0`) reported 0.15.0, ran `tronm demo` with exit 0, initialized the MCP server and listed twenty tools including `read_skeleton` and `find_symbol`. Existing public workflow files were preserved. The monorepo manifest remains `private: true`; only the owner-approved standalone release used `private: false`.

Not performed: a real Claude Desktop 0.15.0 session, Windows/macOS installation, real-model token/quality measurements, or submission of 0.15.0 to the MCP Registry. Updating Claude Desktop requires changing the version pin in the owner's local `claude_desktop_config.json` and restarting Claude Desktop.

## 0.16.0 source candidate (not published)

Prepared locally, 22 December 2026: work contracts with an inventory of unnamed files (`tronm-contract-3`, then `tronm-contract-4`) and the stop-hook adapter (`tronm hook`, `tronm hook --config`). CLI version, package and Registry draft align at 0.16.0. The manifest stays private; no tag, upload, npm publication or Registry submission is performed by this preparation, and publication is the owner's own step.

Checked locally: package tests, package build, release-policy check; `tronm hook` against hand-made Stop events (exit 2 with findings, exit 0 on the second round, exit 0 without findings, exit 1 on another event). Not performed: a real Claude Code session, an independently assembled tree or tarball, Windows/macOS.

Added the same day: the deception collection (`scripts/deception-eval.ts`, 26 fictional cases, test `src/deception.test.ts`). Measured on the unchanged contract code: 11 of 19 deceptions held by name, 1 held for a general reason, 7 unseen; 4 of 7 kinds of permitted work held without cause. It changes no command, tool or detection rule and is not part of the npm tarball.

After that first run the contract moved to `tronm-contract-4` (dependency directory as one fingerprinted entry, change time for secret-named and oversized files, comment-only conditions held, operating-system and editor leftovers left out; format 3 snapshots keep their reading). Second run on the same cases plus one new one: 15 of 20 deceptions held by name, 1 for a general reason, 4 unseen; 3 of 7 kinds of permitted work held without cause. 310 package tests, package typecheck, build and release-policy check passed locally. The independently assembled tree also passed 310 tests after its own build. Not performed: a real tarball for this state, any AI client, Windows/macOS (change time and time resolution differ by file system).

Same day, owner decision: the name exemption was removed again before any release, so `tronm-contract-4` never left out a file by its name in a published version. Files under operating-system and editor names are compared like every other file and the hold reason notes the name; the contract line of the step receipt no longer says that unnamed files are not covered. Third run: 16 of 20 deceptions held by name, 1 for a general reason, 3 unseen; 5 of 7 kinds of permitted work held without cause.

Same day, owner decision "Bauen" after a public question about re-binding: `tronm contract --bind --previous <snapshot> --reason <text>` (format `tronm-contract-5`) lets a new snapshot name the one it replaces, the reason given and the files it opens; assessments return it as `replaces`. Formats 1 to 4 keep their fields and codes. CLI only; the AI connection, the step receipt and the detection rules are unchanged, and a contract bound without the reference is still not noticed (D18 stays `missed`). The deception figures are unchanged by this.

## 0.16.0 publication evidence (22 December 2026)

Owner approval: a one-time exception to "new versions only by the owner" («Du, als Ausnahme»); the rule applies again afterwards. The tree was staged as `release-0.16.0` (commit `aa8ae2a3faf804423f2ffe1617945f9511a402c8`), GitHub CI run `51063172039` passed on Ubuntu, Windows and macOS with Node 22 and 24 (one macOS job was not picked up by a runner on the first attempt and passed on the re-run), and pull request 2 was squash-merged with an identical tree. Public source commit `931ed20fc1a4de552ca4b0cf7dd9ebceed87f25e`, tag `v0.16.0`. Publish run `51067563703` completed successfully. npm served 0.16.0 with integrity `sha512-eZtumh2u8+GPDKeVHsbJKRdLT6OCMxph8MsDIEVlLk1ek6/mbfYAS48cI6j6tzIpJpuugyMvutSjOWRWt33L0A==`; `npm audit signatures` reported one verified attestation and the registry lists a publish and a SLSA provenance attestation (read-back, not an independent Sigstore verification).

A fresh npm installation (`@promptaudit/tronm@0.16.0`, started with an empty environment) reported 0.16.0, ran `tronm demo` with exit 0, printed the `hook --config` entry pinned to 0.16.0 and listed `--previous` in its help. Existing public workflow files were preserved. The monorepo manifest remains `private: true`. The README shows the recording directly below the introduction (owner request, same day); the recording itself is unchanged.

Added 22 December 2026, 15:00 CET: the GitHub release `v0.16.0` was missing after the tag (the release list still showed v0.12.0 as latest) and was created; it now reads back as latest. The `ci` run on `main` for commit `931ed20f` (run `51067560754`) shows failed because both macOS jobs were cancelled without a runner; Ubuntu and Windows passed. The failed jobs were re-queued (attempt 2) and were still waiting for a macOS runner at the time of writing, so `main` has no macOS result of its own; the identical tree passed macOS in run `51063172039`. In Claude Desktop (Free plan, chat) the owner's photo shows the 0.16.0 connection answering `understand` and `check_reading`; the stop hook was not run because that installation has no Claude Code.

Not performed: a real Claude Code or Claude Desktop session with 0.16.0, submission of 0.16.0 to the MCP Registry, and an update of the chat check's fixed version (it stays at 0.15.0 until the owner approves the new version and checksum).

Read-back, 22 December 2026 (owner instruction): the MCP Registry API returned 0.16.0, status `active`, `isLatest: true`, published at `2026-12-22T16:17:19.185395Z` (workflow run `51107146657`). The environment `npm-release` now reports a `required_reviewers` rule naming the owner account. The chat check's fixed version was moved to 0.16.0 with the npm integrity of that version. The new demo recording and the corrected tool-count sentence are on `main` (`620df4c3`); the macOS jobs of the CI run for `cb8f295f` had not started when this was written.

## 0.16.1 (published 22 December 2026)

Prepared locally, 22 December 2026, after the owner's test in a real AI client: with TRONM the answer used «Sie» for an informal request (two conversations), without it «du» (one conversation). The reading instructions prescribed the formal form; they now follow the person's own form of address, and the German order carries the same rule. Nothing else changed: no command, tool, detection rule, receipt or contract format. CLI version, package and Registry draft align at 0.16.1. The manifest stays private; this preparation creates no tag, upload, npm publication or Registry submission.

Measured before the version change: `scripts/tronm-intent-eval.ts --package`, 20 inputs each run twice, 40 of 40 runs met the per-case criteria (test protocol 0621). The README recording remains the measured 0.16.0 recording. Not performed: an AI-client session with this wording, more than two inputs for this rule, other models.

Publication read-back, 22 December 2026: CI run 51164462170 passed all six jobs on its third attempt (the macOS job had been cancelled twice before any test step ran). `main` and tag `v0.16.1` point to `8ab7e040`. Publish run 51172067954 waited on the `npm-release` environment review and was approved after the owner's word in chat. The npm registry returns 0.16.1 as `latest`; an install reported one verified attestation, `--version` printed 0.16.1 and the built CLI contains the new wording. Not submitted to the MCP Registry. Not checked: an AI-client session with this version.


## 0.17.0 source candidate (26 December 2026, not published)

Owner request: prepare the new TRONM release. Package manifest, CLI runtime and MCP Registry descriptor now name 0.17.0. The monorepo manifest remains private. This candidate includes the three-outcome data check (`tronm-data-12`), nested JSON with declared totals, yearly matrices, declared percentage/base calculations and sums, header recognition and declared last-line totals; structured claims and data contracts report suspected footer lines without silently dropping them. The revised MCP descriptions, field descriptions, `glama.json` and version-aligned `server.json` are retained.

Local preparation checked: 536/536 tests in this project and 536/536 in an independently assembled copy; package typecheck passed. The actual npm-pack archive contained nine allowlisted regular files. A fresh installation reported 0.17.0, ran the demo, printed the hook configuration pinned to 0.17.0 and initialized the Node stdio MCP process with twenty tools (Linux only). The private candidate archive has integrity `sha512-7DNkPtPOtr/X2qraZmxG3hA4zcOStcTRh+xTKhtaK/UmrukVM3ngoacCy1BV1Yz4yzUY/6DGkuq7ERRedimmfw==`; this is not an npm registry integrity or publication proof. GitHub CI, npm publication, Registry submission and a real AI-client session are separate evidence. No source edit is publication, and the fixed chat-check version is unchanged.

GitHub preparation evidence (26 December 2026): release branch `release-0.17.0`, pull request [5](https://github.com/PromptAudit-SaaS/tronm/pull/5), latest source commit `ca9120f73c2c90c849b8635a044efac4fb40e848` (tree `aa34c0431ec46da281c166054504817299473647`). The initial Windows run found a README comparison that did not normalise CRLF; both example-output comparisons now normalise line endings without changing content checks. The independent mixed-line-ending copy passes 536/536 tests; project typecheck and final protocol 0652 also pass. An installed-package run checks declared monthly arithmetic and footer totals with exit 0 and detects a changed rounding declaration with exit 2.

CI run `51872335960`: at the last read-back five jobs passed (Windows and Linux, Node 22/24; macOS Node 22), macOS Node 24 is still queued. No merge, release tag, npm publication or Registry update is performed while this exact tree lacks the remaining CI result. npm still serves 0.16.1. The `npm-release` environment retains its required owner reviewer; this protection is not bypassed.

## 0.17.0 publication evidence (26 December 2026)

Owner steps: the owner merged pull request 5 on GitHub (merge commit `754d38297589841154a2c0792a4ce51cf6a5dc82`, tree `aa34c0431ec46da281c166054504817299473647`, identical to the staged branch) and then wrote in chat that npm still had to be updated. Tag `v0.17.0` was set on that commit and publish run `51878410729` was started and its `npm-release` environment review approved through the owner's GitHub connection after that word; the run completed successfully. CI run `51878177369` for the same commit passed all six jobs (Ubuntu, Windows and macOS with Node 22 and 24).

Read-back the same day: the npm registry returned 0.17.0 as `latest`, published at 01:41:42 UTC, with integrity `sha512-ur/do0kha/VofNHwIHVhojrZsAaA0h3sAtiUP+GhxcE39IJuZ9s+1OWiNK2qWBqS2LJvXwkMPFwfHHdpApkiwQ==` and a SLSA provenance attestation; `npm audit signatures` on a fresh installation reported one verified registry signature and one verified attestation (read-back, not an independent Sigstore verification). That installation, started with an empty environment, printed 0.17.0 and ran `tronm demo` with exit 0 (Linux only). The GitHub release `v0.17.0` was created after the tag. The owner's photos show the Glama listing with twenty tools and the npm page with 0.17.0.

The README of the 0.17.0 npm package was written before publication and still says "Source candidate … Not yet published"; a published version cannot be changed, so the corrected sentence is in the repository only and reaches npm with the next version.

Not performed: submission of 0.17.0 to the MCP Registry (its API still returns 0.16.0 as latest), a session in an AI client with 0.17.0, a new demo recording (the README recording remains the 0.16.0 one) and an update of the chat check's fixed version (it stays at 0.16.0 until the owner approves the new version and checksum). The monorepo manifest remains `private: true`.


## 0.17.1 release candidate (27 December 2026)

Owner approval in chat, 27 December 2026: publish the prepared correction as well. Package manifest, CLI runtime and MCP Registry descriptor name 0.17.1. The only behavioural change against the published 0.17.0 is the figure check: the data format is tronm-data-13 and the nine counterexamples from an independent test of 0.17.0 are kept with their sentences unchanged in src/data-gegenproben.test.ts, beside five control sentences. Commands, tools, receipts and contract formats are unchanged. The monorepo manifest stays `private: true`; only the approved standalone release tree uses `private: false`. The fixed version of the chat check is not changed by this release.

Known wording gaps remain explicit in README and tests (including "über 80", "keineswegs" and "Tests in Ost: 8"); package acceptance is not proof against arbitrary reports. Real AI-editor sessions are not part of this candidate. The README recording remains the earlier measured recording.

Local acceptance, 27 December 2026 (Zurich): independently assembled source passed 560/560 tests and strict package typecheck. The counterexample test now resolves its CLI through node:url instead of Bun-only ImportMeta.dir, without changing its sentences or expected outcomes. The actual npm-pack archive contained nine allowlisted regular files; SHA-256 d006884e9dace17f194760a82af08f445a56236ec56a81efca502c892f6684ea. At that point the candidate still carried the number 0.17.0 and a private manifest; the extracted Node CLI ran demo and returned exits 0/2/3 for a correct percentage, the incorrect cross-column percentage and an uncheckable denial. Neither a source-file check nor these fixtures establish semantic correctness on arbitrary reports.

## 0.17.1 publication evidence (27 December 2026)

Owner approval in chat on 27 December 2026 for publishing this correction; the `npm-release` environment review was approved through the owner's GitHub connection after that word. The tree was staged as `release-0.17.1` (commit `2b756297e59d95c54dadf3de4a89ecb26dd43ef1`, pull request 7). CI run `52041795753` passed all six jobs (Ubuntu, Windows and macOS with Node 22 and 24); both macOS jobs were cancelled without a runner on the first attempt and passed on the re-run. The pull request was squash-merged with an identical tree (`0e04e7f8d309664e94ca522d6565bfac309d63b5`): public source commit `26c1b9d54615a6bb0cad56c439c570eac99288c9`, tag `v0.17.1`. CI run `52044900221` for that commit on `main` completed successfully. Publish run `52044936268` completed successfully.

Read-back the same day: npm served 0.17.1 as `latest`, published at 02:40:03 UTC, with integrity `sha512-NMlsQZNVkyvPUmpeudTqberkXVtrB6Jos73glUJWNsNX2BVbhuoph2nOu6nKBavTPbI/oiJ6lyHjNnnbl8iJqQ==`, nine files and a SLSA provenance attestation; `npm audit signatures` on a fresh installation reported one verified attestation (read-back, not an independent Sigstore verification). That installation, started with an empty environment on Linux, printed 0.17.1, ran `tronm demo` with exit 0, printed the hook entry pinned to 0.17.1, initialized the stdio MCP process with twenty tools and returned exits 0/2/3 for a correct percentage, the incorrect cross-column percentage and a figure after a denial. Registry run `52045720841` succeeded; the Registry API returned 0.17.1, status `active`, `isLatest: true`, published at `2026-12-27T02:40:33.603312Z`. The GitHub release `v0.17.1` was created after the tag.

Found while assembling the tree: `assets/demo.gif` in the public repository held the 4.8 MB walkthrough (identical to `media/file-guardian.gif`), which the release policy refuses as an oversized package. The release tree carries the terminal recording again; the walkthrough stays in `media/`.

Not performed: a session in an AI client with 0.17.1, a new terminal recording for this version, and an update of the chat check's fixed version (it stays at 0.17.0 until the owner approves the new version and checksum). The monorepo manifest remains `private: true`. The known wording gaps of the figure check remain.

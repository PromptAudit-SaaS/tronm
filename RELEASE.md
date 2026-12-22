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

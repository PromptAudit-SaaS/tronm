# npm release preparation

The owner approved this Open-Source update on 19 December 2026. This candidate sets `private: false`; that is not evidence of publication. Nothing here uploads a package or changes its licence. The npm name is `@promptaudit/tronm`; the executable is `tronm`. Once publication is verified, the explicit command is `npx --package @promptaudit/tronm tronm --help`, not `npx tronm`.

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

# npm release preparation

The owner approved npm publication on 17 December 2026. This candidate sets `private: false`, but that is not evidence of publication. Nothing here uploads a package or changes its licence. The npm name is `@promptaudit/tronm`; the executable is `tronm`. Once publication is verified, the explicit command is `npx --package @promptaudit/tronm tronm --help`, not `npx tronm`.

## Local inspection

In an independently prepared copy, run `bun run build`, `bun run test` and `bun run release:check`. The last command uses `npm pack --dry-run --json --ignore-scripts`, checks every listed file against the distribution allowlist, the required files, size limits and executable header. Inspect an actual `npm pack --ignore-scripts` archive and install it in a fresh temporary directory before approval. Runtime dependencies remain empty; only the CLI, artwork, public documents and mandatory npm manifest are shipped. These checks do not certify AI-client behaviour or model output.

## Owner-controlled publication

1. Review this candidate and explicitly approve npm publication. Do not remove `private` as a side effect of preparation. Commit `private: false` only for the approved candidate; the standalone preparation script intentionally refuses this release state.
2. Put the reviewed `templates/publish.yml` into `.github/workflows/publish.yml` in the standalone repository. Configure GitHub's `npm-release` environment with required reviewer approval before relying on it. A name alone does not create an approval barrier.
3. Confirm npm account access to the `@promptaudit` scope and the ability to publish this new package. An HTTP 404 does not establish name ownership or permission. The first-package bootstrap and trusted-publisher configuration have not been verified for this package. If npm requires an initial interactive publication, the owner performs it locally; never give the agent a password, recovery code or long-lived write token.
4. In npm's trusted-publisher settings use GitHub organisation `PromptAudit-SaaS`, repository `tronm`, workflow `publish.yml`, environment `npm-release`. Confirm that npm offers this configuration for the package before dispatch. The workflow uses GitHub OIDC, not an npm token. See the [official npm trusted-publisher instructions](https://docs.npmjs.com/trusted-publishers/); they require npm 11.5.1+ and Node 22.14+.
5. Only after these checks, create the version tag on the exact approved main commit and manually dispatch the workflow from main with that tag. The workflow refuses mismatched versions, a private manifest and a tag whose tree is not current main. It does not run on ordinary pushes, pull requests or release events.
6. Read back the exact version and integrity from npm, install that exact version in a fresh directory, exercise the CLI and MCP initialization, and inspect provenance before changing public status text. A successful GitHub job alone is not the installation check.

Initial npm authentication, environment protection, actual publication and registry installation remain separate from this preparation. No npm credentials are stored by this package. GitHub source availability does not mean npm availability.
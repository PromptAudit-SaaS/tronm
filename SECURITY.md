# Security policy

## Reporting a vulnerability

Do not post real credentials, personal records or confidential project text in issues, discussions or pull requests.

Use GitHub's private vulnerability reporting **if enabled** for this repository. Otherwise contact **info@promptaudit-vault.ch** with the package version, the affected command or tool, the expected boundary and a minimal reproduction using fictional data. Do not attach live keys or memory dumps. No response-time or remediation-time guarantee is offered here.

## Scope and limits

- TRONM is a local MIT CLI and stdio MCP server. It cannot intercept, block or stop another tool or model.
- No command opens a network connection without `--ask`; requests then go only to the endpoint the user configured. Package installation tools such as npm/npx may download artifacts.
- No command changes a file without `--write`, and then only `TRONM.md`, `HANDOVER.md` and TRONM's own marked section in one allowlisted rule file of the chosen directory.
- A step receipt documents a local word-pattern result and binds the reply and named file states with SHA-256. It is not a check of facts, of task fidelity or of correct intent.
- Work contracts and the hook report changes outside the named files after they happened. They do not prevent a write, and a rebind reason is the caller's own statement.
- The connected AI's `confirmed` flag and session reference are its own report, not a verified identity.
- Local hooks and rule-file sections can be removed or bypassed by anyone with access to the project directory.

## Versions

Reports for all versions are welcome. Fixes are normally prepared for the current development line; no older-version support window is promised. Published versions remain immutable. The proprietary PromptAudit platform is not part of this repository.

# redirect-trace verification map

This directory is the maintained source for verifying redirect-trace's user-facing behavior.
Read this index before driving, then use the matching feature file for scope and gotchas.
The `verify-case` blocks in those files are executable contracts, not examples.

## Baseline preconditions

- `pnpm run build` has produced `dist/` in this checkout.
- `node dist/cli.js --version` equals the `version` field in `package.json`.
- `VERIFY_RUN_ID` or `--evidence` is set when transcripts need to land in a chosen directory.
- Never claim a result from `src/` or a test shim - drives run the built `dist/cli.js` only.

## Driving conventions

- Run the full executable map with `node scripts/verify-cli.mjs`.
- Run one case with `node scripts/verify-cli.mjs --case <sub-feature-id>`.
- Run the fast structure check with `node scripts/verify-cli.mjs --check-only`.
- CLI proof requires the exact spawned argv, stdin mode, exit code, stdout, and stderr - the transcript captures all five.
- Exit codes are the assertion channel: 0 clean, 1 flagged, 2 usage/environment, 3 transport/malformed/hop-limit, 4 assertion failure.
- Restore nothing after a drive: the CLI is stateless and the fixture has no mutable state.

## Map maintenance

- Every `Sub-features` bullet needs a `verify-case` block or a reasoned `verify-documented-only` block in the same file.
- Keep behavior expectations inside the JSON blocks so the runner can enforce them.
- Every step needs at least one meaningful non-exit oracle; an exit code alone is not behavioral proof.
- Use `covers` when one drive proves multiple sub-features.
- A drive that cannot run is reported as blocked with the doctor output, not skipped silently.
- Do not report an entry point as verified through a different path (for example, batch coverage does not prove single-URL coverage).

## Features

- [Trace a redirect chain](./trace-redirect-chain.md) covers chain following, loop detection, terminal status, and transport/malformed failures.
- [Output formats](./output-formats.md) covers terminal, markdown, and JSON rendering of the same trace.
- [Assertions and exit codes](./assertions-and-exit-codes.md) covers `--expect-final`, `--expect-status`, `--max-hops`, and `--lax`.
- [Batch input](./batch-input.md) covers `--input <file>`, `--input -`, piped stdin, per-row expectations, JSON output, and batch exit precedence.
- [Masking and flags](./masking-and-flags.md) covers sensitive-value masking, `--show-secrets`, and the observation flags.

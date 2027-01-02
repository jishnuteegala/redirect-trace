---
name: verify-redirect-trace
description: Drive the redirect-trace CLI end to end against a local redirect fixture and capture proof transcripts. Use when a change touches CLI behavior, exit codes, output formats, batch mode, or release packaging and you need executable evidence, not a claim.
---

# Verify redirect-trace

redirect-trace is a short-lived CLI.
Verification means building once, spawning `node dist/cli.js` per drive, and capturing stdout, stderr, and exit code.
The executable verification map in `features/` is the primary harness.
It starts deterministic loopback fixture servers inside the runner (numeric-loopback HTTP, localhost HTTP, and HTTPS), so mapped drives need no external network and leave no fixture process behind.

## Launch

One-time setup per verification run:

```bash
pnpm install      # only if node_modules is missing
pnpm run build    # tsc -b -> dist/
```

The app is ready when `dist/cli.js` exists and answers `--version`.

## Executable verification map

Run the fast map-structure check first:

```bash
node scripts/verify-cli.mjs --check-only
```

Run every executable case:

```bash
node scripts/verify-cli.mjs
```

Run one case while developing:

```bash
node scripts/verify-cli.mjs --case <sub-feature-id>
```

`pnpm run verify:cli` runs the full map.
`pnpm run verify:docs` runs the structure check.
Both are part of `pnpm run check`, so a behavior change that is not reflected in the map fails locally and in CI.

The runner prints `ALL CHECKS HOLD` only when every case exits with its declared code and output shape.
Transcripts go to `<os.tmpdir()>/verify-redirect-trace/<RUN_ID>/<case>-<step>.txt` and contain the exact spawned argv as JSON, stdin mode, exit code, stdout, and stderr.
Set `VERIFY_RUN_ID` or pass `--evidence <dir>` to choose the evidence directory.

## Map contract

Read `features/README.md` before driving or editing the map.
Every sub-feature bullet in a feature file must have either:

1. a `verify-case` JSON block in the same file, or
2. a `verify-documented-only` JSON block with a reason and file/text references to lower-level coverage that the runner verifies still exist.

`coveredBy` references must point outside the verification harness; self-citation is not lower-level coverage.
A case can cover multiple sub-features through its `covers` array when one CLI drive proves several behaviors.
Every step must declare at least one meaningful non-exit oracle: stdout or stderr content, a regex or positive occurrence count, a JSON shape assertion, or `fixtureSequence`.
Exclusion-only and zero-count assertions can supplement that oracle but cannot satisfy the requirement by themselves; an empty `fixtureSequence` can because it exactly proves that no fixture request occurred.
Case arguments and expectations can use `{base}`, `{base2}`, `{base2Port}`, `{baseLocalhost}`, `{baseHttps}`, `{expectedHttps}`, `{closedPort}`, `{inputFile}`, and `{missingFile}`.
A placeholder-shaped token is any brace-delimited string without nested braces that contains at least one JavaScript Unicode `Letter` character.
Every token in that shape is reserved for these placeholders, and unknown tokens fail validation instead of passing through literally.
Literal alphabetic brace tokens are not available for use; percent-encode braces in URLs instead.
In `stdoutMatches`, placeholder values are inserted as regex-escaped literals; the surrounding pattern remains regex syntax.
`{baseHttps}` is the real localhost HTTPS fixture; `{expectedHttps}` is the same URL as `{base}` with only the scheme changed, for final-URL normalization assertions that never connect to the expected URL.
`{closedPort}` allocates an ephemeral loopback port and closes it immediately before that step, giving connection-refused cases a harness-owned port instead of a fixed well-known port.
`{inputFile}` is the per-step input path and is valid only with `inputFileContent`; the harness writes that content immediately before spawning the CLI.
`{missingFile}` is a unique per-step path inside the evidence directory that the harness never creates, so missing-file cases do not depend on stale evidence state.
CLI children trust the fixture certificate through `NODE_EXTRA_CA_CERTS`; the runner does not disable TLS verification.
Before spawning each child, the runner case-insensitively strips inherited `NODE_*` variables, color controls, OpenSSL and certificate-store variables, TLS keylog controls, and proxy variables.
It then installs only the fixture `NODE_EXTRA_CA_CERTS` value needed for the localhost HTTPS fixture.
`fixtureSequence` asserts the exact first-fixture request methods and paths observed during a step when output alone cannot distinguish the wire behavior.
A multi-step case uses `steps` when the proof needs a strict/failing drive before a lax/passing drive.

When changing CLI behavior, update the executable expectation in the same diff as the behavior.
When adding user-facing behavior, add its sub-feature and case in the same diff.
A documented-only entry is for behavior that cannot be driven truthfully through the real CLI fixture, not for convenience.

## Doctor

Run this first whenever anything looks off; all three checks are read-only:

```bash
node --version                                    # must be >= 18
node dist/cli.js --version                        # must equal package.json "version"
pnpm run build                                    # must exit 0 (build is stale or broken otherwise)
```

If `--version` disagrees with `package.json`, `src/version.ts` drifted (release-please owns it).
If the runner cannot bind a fixture port, the error appears before any drive.

## Ad hoc drives

The older harness remains useful for one-off experiments that are not yet mapped.
Start `helpers/fixture-server.mjs` in the background and keep its PID, then use `helpers/drive.mjs`:

```bash
node .agents/skills/verify-redirect-trace/helpers/fixture-server.mjs > /tmp/fixture-$RUN_ID.log &
FIXTURE_PID=$!
node .agents/skills/verify-redirect-trace/helpers/drive.mjs --name <label> -- <cli args>
kill "$FIXTURE_PID"
```

The helper prints the transcript path and `exit=<code>`, and exits with the CLI's own code so `&&`/`||` work.
The child gets stdin `"ignore"` unless `--stdin-file` is given, so a drive with no positional URL and no `--input` becomes an empty-stdin batch run rather than the flag's own usage error.
For a second origin, start a second fixture and use its port in `/to/<port>/...` URLs.
Do not verify a mapped feature only through an ad hoc drive; encode it as a `verify-case` instead.
Remove scratch input files created for ad hoc batch rows, but do not remove the evidence directory.

## Fixture menu

All paths are on a fixture origin:

| Path                | Behavior                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `/r/<n>`            | 302 to `/r/<n-1>`; `/r/0` lands on `/end`. `/r/2` yields 3 redirects then 200.              |
| `/end`              | 200 `ok` (terminal). Any unmatched path also returns 200.                                   |
| `/terminal-error`   | 500 terminal response (terminal-error-status flag).                                         |
| `/loop`             | 302 to itself (loop detection).                                                             |
| `/m/<301            | 302                                                                                         | 303>` | That status redirect to `/end` (method-transition flags). |
| `/no-location`      | 302 with no `Location` (malformed redirect, exit 3).                                        |
| `/bad-location`     | 302 with `Location: ht!tp://bad` (invalid target, exit 3).                                  |
| `/head-405`         | HEAD gets 405, GET gets 302 to `/end` (proves HEAD->GET fallback).                          |
| `/head-501`         | HEAD gets 501, GET gets 302 to `/end` (proves HEAD->GET fallback).                          |
| `/head-reset`       | HEAD's socket is destroyed, GET gets 302 to `/end` (proves non-timeout transport fallback). |
| `/head-hang`        | HEAD never answers, GET gets 302 to `/end` (proves a timed-out HEAD is not retried).        |
| `/to/<port>/<path>` | 302 to `http://127.0.0.1:<port><path>` (cross-port/cross-origin flags).                     |

Query strings on the start URL survive into rendered hops, so `?token=abc` exercises masking.

## Proof standards

- Exercise the real user path: invoke the built `dist/cli.js`, never `src/` internals or test-only shims.
- Assert on exit code plus output content, not output alone. The exit-code contract (0/1/2/3/4) is the product's CI contract.
- For batch drives, capture both the streamed terminal lines and the final summary.
- Cleanup never deletes evidence; a proof that dies with teardown is not proof.

## Helpers

- `scripts/verify-cli.mjs` - parses and enforces the executable verification map, starts the fixtures, runs the CLI, and writes transcripts.
- `scripts/fixture-server.mjs` - deterministic HTTP/HTTPS redirect fixture module used by the runner.
- `helpers/fixture-server.mjs` - compatibility entry point for ad hoc manual fixture use.
- `helpers/drive.mjs` - ad hoc single-drive transcript harness.

# Trace a redirect chain

The core feature: follow a URL's redirect chain hop by hop and report each status, destination, and the terminal response.

## Sub-features

- `chain-follow` follows each redirect and lists hops numbered from 1.
- `chain-terminal` reports the final non-redirect status and URL.
- `chain-loop` detects a repeated URL, flags `loop`, and stops.
- `chain-hop-limit` stops at the engine limit (10 hops unprompted) and exits 3.
- `chain-no-location` exits 3 when a redirect response has no `Location`.
- `chain-bad-location` exits 3 when `Location` is invalid.
- `chain-head-fallback` retries with GET when HEAD throws a non-timeout error or returns 405/501 (other HTTP error statuses are returned as HEAD results, not retried).
- `chain-offline` exits 3 when the host cannot be reached.

## How to get to it (user POV)

- Run `redirect-trace <url>` in a terminal - the single-URL entry point.
- Batch input (`--input`/piped stdin) is a second entry point covered by the batch feature file.

## Driving it with the CLI harness

Preconditions:

- Baseline preconditions hold.
- Run every case with `node scripts/verify-cli.mjs` or one case with `node scripts/verify-cli.mjs --case <id>`.
- The `verify-case` blocks are the executable source of truth; do not copy their CLI arguments into prose.

```verify-case
{
  "id": "chain-follow",
  "summary": "A three-redirect chain renders every hop and the terminal response.",
  "covers": ["chain-terminal"],
  "args": ["{base}/r/2"],
  "exit": 0,
  "stdoutIncludes": [
    "1. 302 {base}/r/2 -> {base}/r/1\n2. 302 {base}/r/1 -> {base}/r/0\n3. 302 {base}/r/0 -> {base}/end\n4. 200 {base}/end completed"
  ],
  "fixtureSequence": ["HEAD /r/2", "HEAD /r/1", "HEAD /r/0", "HEAD /end"]
}
```

```verify-case
{
  "id": "chain-loop",
  "summary": "A self-redirect stops on the repeated URL and reports the loop flag.",
  "args": ["{base}/loop"],
  "exit": 1,
  "stdoutIncludes": [
    "1. 302 {base}/loop -> {base}/loop",
    "2. 302 {base}/loop -> {base}/loop",
    "flag: loop: URL repeats a previous hop"
  ],
  "fixtureSequence": ["HEAD /loop", "HEAD /loop"]
}
```

```verify-case
{
  "id": "chain-hop-limit",
  "summary": "A chain beyond the unprompted ten-hop engine limit exits as a transport-class failure.",
  "args": ["{base}/r/20"],
  "exit": 3,
  "stdoutIncludes": ["ERROR: hop limit of 10 exceeded"],
  "stderrIncludes": ["hop limit of 10 exceeded"],
  "fixtureSequence": [
    "HEAD /r/20",
    "HEAD /r/19",
    "HEAD /r/18",
    "HEAD /r/17",
    "HEAD /r/16",
    "HEAD /r/15",
    "HEAD /r/14",
    "HEAD /r/13",
    "HEAD /r/12",
    "HEAD /r/11"
  ]
}
```

```verify-case
{
  "id": "chain-no-location",
  "summary": "A redirect without a Location header exits as malformed redirect input.",
  "args": ["{base}/no-location"],
  "exit": 3,
  "stdoutIncludes": ["redirect response has no Location header"],
  "stderrIncludes": ["redirect response has no Location header"]
}
```

```verify-case
{
  "id": "chain-bad-location",
  "summary": "A Location value that cannot resolve to HTTP or HTTPS exits as malformed redirect input.",
  "args": ["{base}/bad-location"],
  "exit": 3,
  "stdoutIncludes": ["invalid Location header"],
  "stderrIncludes": ["invalid Location header"]
}
```

```verify-case
{
  "id": "chain-head-fallback",
  "summary": "A 405, 501, or non-timeout HEAD failure retries with GET, while other HTTP statuses and timed-out HEADs do not.",
  "steps": [
    {
      "args": ["--format", "json", "{base}/head-405"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutIncludes": ["\"requestMethod\": \"GET\""],
      "fixtureSequence": ["HEAD /head-405", "GET /head-405", "HEAD /end"]
    },
    {
      "args": ["--format", "json", "{base}/head-501"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutIncludes": ["\"requestMethod\": \"GET\""],
      "fixtureSequence": ["HEAD /head-501", "GET /head-501", "HEAD /end"]
    },
    {
      "args": ["--format", "json", "{base}/head-reset"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutIncludes": ["\"requestMethod\": \"GET\""],
      "fixtureSequence": ["HEAD /head-reset", "GET /head-reset", "HEAD /end"]
    },
    {
      "args": ["--format", "json", "{base}/terminal-error"],
      "exit": 1,
      "stdoutJson": true,
      "stdoutIncludes": ["\"requestMethod\": \"HEAD\"", "\"status\": 500"],
      "fixtureSequence": ["HEAD /terminal-error"]
    },
    {
      "args": ["--timeout", "100", "{base}/head-hang"],
      "exit": 3,
      "stdoutIncludes": ["request timed out"],
      "stdoutExcludes": ["{base}/end"],
      "stderrIncludes": ["request timed out"],
      "fixtureSequence": ["HEAD /head-hang"]
    }
  ]
}
```

```verify-case
{
  "id": "chain-offline",
  "summary": "A connection failure on a harness-owned closed loopback port exits as a transport failure.",
  "args": ["http://127.0.0.1:{closedPort}/end"],
  "exit": 3,
  "stdoutIncludes": ["request failed"],
  "stderrIncludes": ["request failed"]
}
```

## Gotchas

- `/r/<n>` counts down: `/r/0` itself redirects to `/end`, so `/r/2` is a 3-redirect chain.
  Pick `n` accordingly for hop-limit proofs.
- The unprompted limit is 10 hops (requests), not 10 redirects - a completed chain can contain at most 9 redirects under it.
- Transports print the error to stderr AND as the terminal hop detail on stdout; check both.
  The transport strings are `request failed` (any non-timeout request-execution error; Location-header failures carry their own strings) and `request timed out` (a timeout is never retried with GET - non-timeout errors are).
  A redirect target that resolves to a loopback, private, link-local, or unspecified address carries its own reason string and a `private-address-blocked` flag.
  `--allow-private` opts out, and a start URL resolving only to private addresses auto-allows private targets, so the loopback fixture cannot produce the block (see masking-and-flags for the flag claim).
- On a loop the `terminal` object holds the repeated redirect's own status (302 at the fixture), not a non-redirect status - `chain-terminal`'s "final non-redirect status" only holds for chains that terminate.
- `--timeout <ms>` (default 10000) bounds the shared HEAD+GET deadline per hop; `--method` is an analysis label only - the wire method is always HEAD with GET fallback.
- Windows process spawn is slow; do not mistake spawn latency for a hang.

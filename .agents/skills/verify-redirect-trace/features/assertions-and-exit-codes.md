# Assertions and exit codes

CI-facing expectations: assert the final URL, terminal status, or chain length and get exit 4 (not 0/1) when they fail.

## Sub-features

- `expect-final-pass` exits 0 when the terminal URL matches.
- `expect-final-fail` exits 4 and prints `expect-final: expected ..., got ...`.
- `expect-status-fail` exits 4 on a terminal-status mismatch.
- `max-hops-fail` exits 4 when the chain exceeds the asserted redirect count.
- `lax-trailing-slash` turns a trailing-slash strict failure into a pass under `--lax`.
- `lax-http-https` turns an http->https strict failure into a pass under `--lax`.
- `lax-tracking-params` turns a tracking-parameter strict failure into a pass under `--lax`.
- `lax-requires-expect` rejects bare `--lax` with exit 2.

## How to get to it (user POV)

- `redirect-trace <url> --expect-final <url> [--lax] [--expect-status <code>] [--max-hops <n>]`.

## Driving it with the CLI harness

Preconditions:

- Baseline preconditions hold.
- Run every case with `node scripts/verify-cli.mjs` or one case with `node scripts/verify-cli.mjs --case <id>`.
- The `verify-case` blocks are the executable source of truth; do not copy their CLI arguments into prose.

```verify-case
{
  "id": "expect-final-pass",
  "summary": "A matching terminal URL passes the final-URL assertion.",
  "args": ["--format", "json", "--expect-final", "{base}/end", "{base}/r/0"],
  "exit": 0,
  "stdoutJson": true,
  "stdoutIncludes": ["\"kind\": \"expect-final\"", "\"passed\": true"]
}
```

```verify-case
{
  "id": "expect-final-fail",
  "summary": "A mismatched terminal URL fails with exit 4 and prints the expectation.",
  "args": ["--expect-final", "{base}/elsewhere", "{base}/r/0"],
  "exit": 4,
  "stdoutIncludes": ["expect-final: expected {base}/elsewhere, got {base}/end"]
}
```

```verify-case
{
  "id": "expect-status-fail",
  "summary": "A mismatched terminal status fails with exit 4 and prints the expectation.",
  "args": ["--expect-status", "201", "{base}/end"],
  "exit": 4,
  "stdoutIncludes": ["expect-status: expected 201, got 200"]
}
```

```verify-case
{
  "id": "max-hops-fail",
  "summary": "A supplied max-hops assertion treats an over-long chain as an assertion failure.",
  "args": ["--max-hops", "1", "{base}/r/2"],
  "exit": 4,
  "stdoutIncludes": ["max-hops: expected 1, got 2"]
}
```

```verify-case
{
  "id": "lax-trailing-slash",
  "summary": "A trailing-slash mismatch fails strict comparison and passes under lax normalization.",
  "steps": [
    {
      "args": ["--format", "json", "--expect-final", "{base}/end/", "{base}/r/0"],
      "exit": 4,
      "stdoutJson": true,
      "stdoutIncludes": ["\"passed\": false", "\"normalization\": \"trailing-slash\""]
    },
    {
      "args": ["--format", "json", "--lax", "--expect-final", "{base}/end/", "{base}/r/0"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutIncludes": ["\"kind\": \"expect-final\"", "\"passed\": true"]
    }
  ]
}
```

```verify-case
{
  "id": "lax-http-https",
  "summary": "An otherwise matching http/https mismatch fails strict comparison and passes under lax normalization.",
  "steps": [
    {
      "args": ["--format", "json", "--expect-final", "{expectedHttps}/end", "{base}/end"],
      "exit": 4,
      "stdoutJson": true,
      "stdoutIncludes": ["\"passed\": false", "\"normalization\": \"http-to-https\""]
    },
    {
      "args": ["--format", "json", "--lax", "--expect-final", "{expectedHttps}/end", "{base}/end"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutIncludes": ["\"kind\": \"expect-final\"", "\"passed\": true"]
    }
  ]
}
```

```verify-case
{
  "id": "lax-tracking-params",
  "summary": "A tracking-parameter-only mismatch fails strict comparison and passes under lax normalization.",
  "steps": [
    {
      "args": ["--format", "json", "--expect-final", "{base}/end?ok=1", "{base}/end?utm_source=dev&ok=1"],
      "exit": 4,
      "stdoutJson": true,
      "stdoutIncludes": ["\"passed\": false", "\"normalization\": \"tracking-params\""]
    },
    {
      "args": ["--format", "json", "--lax", "--expect-final", "{base}/end?ok=1", "{base}/end?utm_source=dev&ok=1"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutIncludes": ["\"kind\": \"expect-final\"", "\"passed\": true"]
    }
  ]
}
```

```verify-case
{
  "id": "lax-requires-expect",
  "summary": "The lax flag without a final-URL assertion is a usage error.",
  "args": ["--lax", "{base}/r/0"],
  "exit": 2,
  "stderrIncludes": ["--lax requires --expect-final"]
}
```

## Gotchas

- With `--max-hops` supplied, exceeding it is an assertion failure (4); without it, the engine limit is transport-class (3). Same chain, different exit.
- `--expect-final` is single-trace only; batch rows carry their own expected column instead.
- `--lax` relaxes only final-URL comparison, not status or hops.
- `normalization` is not a lax-only field: a strict `expect-final` failure already carries `normalization` in JSON when a single rule would match (terminal shows ` (would pass under lax rule: <rule>)`); a lax pass via combined rules carries no `normalization` field.
- A non-terminating chain makes assertions indeterminate, not just failing: a loop plus `--expect-final` yields `expect-final: expected X, got null (not evaluated: chain did not terminate)` and `max-hops` yields `actual: "loop"` - both exit 4, so a loop-plus-expect run upgrades exit 1 to 4.
- An Assertions section renders only when assertions were actually evaluated - a transport-failed trace with `--expect-final` produces no Assertions output and exits 3.

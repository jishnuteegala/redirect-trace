# Masking and flags

Sensitive query values are masked by default, and noteworthy chain observations surface as named flags.

## Sub-features

- `mask-default` renders values of sensitive keys (`token`, `code`, `session`, ...) as `***`.
- `mask-reveal` shows real values under `--show-secrets`.
- `mask-diff` masks values inside params diff lines too.
- `flag-loop` reports `loop` on a repeated URL.
- `flag-port-change` reports `port-change` when a redirect crosses ports on one host.
- `flag-cross-origin` reports `cross-origin` alongside port-change for a port-cross.
- `flag-host-change` reports `host-change` when a redirect changes hostname.
- `flag-https-downgrade` reports `https-downgrade` when an HTTPS redirect moves to HTTP.
- `flag-exit` sets exit 1 when any flag fires and nothing worse happened.
- `flag-method-transition` reports `method-semantic-transition` when `--method` names a non-GET method and a 301/302/303 hop would drop it to GET (analysis label only; the wire method is always HEAD).
- `flag-loop-ignoring-params` reports `loop-ignoring-params` under `--ignore-params-loop` when URLs repeat modulo query.
- `flag-terminal-error` reports `terminal-error-status` when the last hop is >= 400.
- `flag-private-block` reports `private-address-blocked` when a redirect target resolves to a loopback, private, link-local, or unspecified address, and the trace fails transport-class (exit 3).

## How to get to it (user POV)

- `redirect-trace '<url>?token=secret'` masks by default; add `--show-secrets` to reveal.
  Flags appear automatically on the trace.

## Driving it with the CLI harness

Preconditions:

- Baseline preconditions hold.
- Run every case with `node scripts/verify-cli.mjs` or one case with `node scripts/verify-cli.mjs --case <id>`.
- The `verify-case` blocks are the executable source of truth; do not copy their CLI arguments into prose.

```verify-case
{
  "id": "mask-default",
  "summary": "Every recognized sensitive query key is masked by default while ordinary values remain visible.",
  "args": ["{base}/end?token=v&access_token=v&refresh_token=v&code=v&secret=v&client_secret=v&key=v&api_key=v&password=v&pwd=v&sig=v&signature=v&auth=v&session=v&sid=v&id_token=v&jwt=v&apikey=v&x-api-key=v&assertion=v&keep=1"],
  "exit": 0,
  "stdoutIncludes": ["token=***&access_token=***&refresh_token=***&code=***&secret=***&client_secret=***&key=***&api_key=***&password=***&pwd=***&sig=***&signature=***&auth=***&session=***&sid=***&id_token=***&jwt=***&apikey=***&x-api-key=***&assertion=***&keep=1"],
  "stdoutExcludes": ["=v"],
  "stderrExcludes": ["=v"]
}
```

```verify-case
{
  "id": "mask-reveal",
  "summary": "The show-secrets flag renders the real sensitive query value.",
  "args": ["--show-secrets", "{base}/end?token=abc123"],
  "exit": 0,
  "stdoutIncludes": ["token=abc123"]
}
```

```verify-case
{
  "id": "mask-diff",
  "summary": "Dropped sensitive parameters are masked in param diff output.",
  "args": ["{base}/r/1?token=abc&keep=1"],
  "exit": 0,
  "stdoutIncludes": ["params: dropped token=***", "params: dropped keep=1"],
  "stdoutExcludes": ["token=abc"],
  "stderrExcludes": ["token=abc", "abc"]
}
```

```verify-case
{
  "id": "flag-loop",
  "summary": "A repeated URL reports the loop flag.",
  "args": ["{base}/loop"],
  "exit": 1,
  "stdoutIncludes": ["flag: loop:"]
}
```

```verify-case
{
  "id": "flag-port-change",
  "summary": "A redirect to another port reports cross-origin and port-change flags and exits 1 when nothing worse happened.",
  "covers": ["flag-cross-origin", "flag-exit"],
  "args": ["{base}/to/{base2Port}/end"],
  "exit": 1,
  "stdoutIncludes": ["flag: cross-origin", "flag: port-change"],
  "fixtureSequence": ["HEAD /to/{base2Port}/end"]
}
```

```verify-case
{
  "id": "flag-host-change",
  "summary": "A redirect from localhost to numeric loopback reports the host-change flag.",
  "args": ["{baseLocalhost}/to/{base2Port}/end"],
  "exit": 1,
  "stdoutIncludes": ["flag: host-change", "flag: cross-origin"]
}
```

```verify-case
{
  "id": "flag-https-downgrade",
  "summary": "An HTTPS redirect to HTTP reports the downgrade flag.",
  "args": ["{baseHttps}/to/{base2Port}/end"],
  "exit": 1,
  "stdoutIncludes": ["flag: https-downgrade"]
}
```

```verify-case
{
  "id": "flag-method-transition",
  "summary": "A non-GET analysis label reports the historical method transition for 301, 302, and 303 hops.",
  "steps": [
    {
      "args": ["--method", "POST", "{base}/m/301"],
      "exit": 1,
      "stdoutIncludes": ["flag: method-semantic-transition: 301 may historically change POST to GET"],
      "fixtureSequence": ["HEAD /m/301", "HEAD /end"]
    },
    {
      "args": ["--method", "POST", "{base}/m/302"],
      "exit": 1,
      "stdoutIncludes": ["flag: method-semantic-transition: 302 may historically change POST to GET"],
      "fixtureSequence": ["HEAD /m/302", "HEAD /end"]
    },
    {
      "args": ["--method", "POST", "{base}/m/303"],
      "exit": 1,
      "stdoutIncludes": ["flag: method-semantic-transition: 303 changes POST to GET"],
      "fixtureSequence": ["HEAD /m/303", "HEAD /end"]
    }
  ]
}
```

```verify-case
{
  "id": "flag-loop-ignoring-params",
  "summary": "Loop detection with query parameters ignored reports the parameter-insensitive loop flag beside the exact loop flag.",
  "args": ["--ignore-params-loop", "{base}/loop?x=1"],
  "exit": 1,
  "stdoutIncludes": ["2. 302 {base}/loop -> {base}/loop\n   params: dropped x=1\n   flag: loop-ignoring-params: URL path repeats when query parameters are ignored\n3. 302 {base}/loop -> {base}/loop\n   flag: loop: URL repeats a previous hop"]
}
```

```verify-case
{
  "id": "flag-terminal-error",
  "summary": "A terminal response with status 500 reports the terminal-error flag.",
  "args": ["{base}/terminal-error"],
  "exit": 1,
  "stdoutIncludes": ["flag: terminal-error-status: terminal status is 500"]
}
```

```verify-documented-only
{
  "id": "flag-private-block",
  "reason": "A truthful end-to-end drive needs a public start host that redirects into private address space; the deterministic fixture is loopback, and the engine intentionally auto-allows private targets when the start host itself resolves only to private addresses.",
  "coveredBy": [
    {
      "file": "test/engine.test.ts",
      "includes": "expect(result.trace.hops[0]?.securityBlock).toContain(\"private\")"
    },
    {
      "file": "test/engine.test.ts",
      "includes": "expect(targetRequests).toBe(0)"
    }
  ]
}
```

## Gotchas

- Masking keys are case-insensitive on the decoded key; `Token=` masks too.
- `+` in a query is a literal plus, not a space - fixture URLs do not need `%20` tricks.
- A second fixture is required for port/cross-origin flags; a single origin cannot produce them.
- Flags coexist with masking; a flagged hop still masks its URL.
- Loop detection normalizes scheme/host case, default ports, and fragments before comparing - a loop modulo those counts.
- `--method` changes only the analysis label (it feeds `method-semantic-transition` and JSON `initialMethod`); the wire request is always HEAD (GET fallback on 405/501 or a non-timeout transport error; a timed-out HEAD is never retried) regardless of --method.
- `private-address-blocked` needs a public start URL redirecting into private space: the engine auto-allows private targets only when every resolved start-host address is private, so every loopback drive silently has `--allow-private` behavior.
  Report it as not covered rather than proving it elsewhere.

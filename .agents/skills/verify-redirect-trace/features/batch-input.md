# Batch input

Trace many URLs in one run from a file or stdin, with a per-row expected destination and a summary table.

## Sub-features

- `batch-file` reads rows from `--input <file>`.
- `batch-stdin-flag` reads rows from `--input -`.
- `batch-stdin-piped` reads piped stdin with no flag at all.
- `batch-json` renders batch results as a machine-readable JSON array.
- `batch-expected` uses a second whitespace-separated column as that row's expected final URL.
- `batch-summary` prints a `| URL | Final | Hops | Result | Detail |` table (also the markdown form).
- `batch-exit-precedence` returns 3 when any row is transport, parse, or unprompted hop-limit, else 4 on assertion failure (including a hop-limit row under a supplied `--max-hops`), else 1 on flags, else 0.
- `batch-bad-row` marks a malformed row `FAIL` in the table without aborting the rest - other row errors that also land as `FAIL`: `input row has more than two columns` and `expected-final column must be a valid http or https URL`.
  `#`-first-column lines are skipped as comments.
- `batch-missing-file` exits 2 with `could not read batch input: <os error>` on stderr.
- `batch-empty-input` exits 2 with `batch input contains no usable rows` when input has only comments or blank lines.
- `batch-input-cap` exits 2 with `batch input exceeds the 10000-line cap` before tracing.

## How to get to it (user POV)

- `redirect-trace --input redirects.txt`, `redirect-trace --input -`, or `cat redirects.txt | redirect-trace`.

## Driving it with the CLI harness

Preconditions:

- Baseline preconditions hold.
- Run every case with `node scripts/verify-cli.mjs` or one case with `node scripts/verify-cli.mjs --case <id>`.
- The `verify-case` blocks are the executable source of truth; do not copy their CLI arguments into prose.

```verify-case
{
  "id": "batch-file",
  "summary": "A batch input file traces rows and renders their summary rows.",
  "args": ["--input", "{inputFile}"],
  "inputFileContent": "{base}/r/0 {base}/end\n",
  "exit": 0,
  "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | PASS | - |"]
}
```

```verify-case
{
  "id": "batch-stdin-flag",
  "summary": "The explicit stdin input flag reads rows from standard input.",
  "args": ["--input", "-"],
  "stdin": "{base}/r/0 {base}/end\n",
  "exit": 0,
  "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | PASS | - |"]
}
```

```verify-case
{
  "id": "batch-stdin-piped",
  "summary": "Piped standard input selects batch mode without any input flag.",
  "args": [],
  "stdin": "{base}/r/0 {base}/end\n",
  "exit": 0,
  "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | PASS | - |"]
}
```

```verify-case
{
  "id": "batch-json",
  "summary": "Batch JSON output is a top-level array in input order, including malformed rows as minimal failure objects.",
  "args": ["--input", "-", "--format", "json"],
  "stdin": "{base}/r/0 {base}/end\n{base}/loop\nnot-a-url\n",
  "exit": 3,
  "stdoutJson": true,
  "stdoutJsonType": "array",
  "stdoutJsonLength": 3,
  "stdoutIncludes": ["\"startUrl\": \"{base}/r/0\"", "\"startUrl\": \"{base}/loop\"", "\"startUrl\": \"not-a-url\"", "\"failure\": \"URL must be valid and use http or https\"", "\"hops\": []"],
  "stdoutMatches": ["\"startUrl\": \"{base}/r/0\"[\\s\\S]*\"startUrl\": \"{base}/loop\"[\\s\\S]*\"startUrl\": \"not-a-url\""]
}
```

```verify-case
{
  "id": "batch-expected",
  "summary": "A correct second-column expectation passes and a wrong one fails that row as an assertion failure.",
  "steps": [
    {
      "args": ["--input", "-"],
      "stdin": "{base}/r/0 {base}/end\n",
      "exit": 0,
      "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | PASS | - |"]
    },
    {
      "args": ["--input", "-"],
      "stdin": "{base}/r/0 {base}/wrong\n",
      "exit": 4,
      "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | FAIL | expect-final |"]
    }
  ]
}
```

```verify-case
{
  "id": "batch-summary",
  "summary": "The summary table carries the input rows in input order.",
  "args": ["--input", "-"],
  "stdin": "{base}/r/0 {base}/end\n{base}/loop\n",
  "exit": 1,
  "stdoutIncludes": [
    "| URL | Final | Hops | Result | Detail |",
    "| {base}/r/0 | {base}/end | 1 | PASS | - |",
    "| {base}/loop | {base}/loop | 2 | FLAG | loop |"
  ],
  "stdoutMatches": ["\\| {base}/r/0[\\s\\S]*\\| {base}/loop"]
}
```

```verify-case
{
  "id": "batch-exit-precedence",
  "summary": "Batch exits prefer transport and unprompted hop-limit failures over assertion failures, assertion failures over flags, and flags over clean rows.",
  "steps": [
    {
      "args": ["--input", "-"],
      "stdin": "{base}/r/0 {base}/end\n",
      "exit": 0,
      "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | PASS | - |"]
    },
    {
      "args": ["--input", "-"],
      "stdin": "{base}/loop\n",
      "exit": 1,
      "stdoutIncludes": ["| {base}/loop | {base}/loop | 2 | FLAG | loop |"]
    },
    {
      "args": ["--input", "-"],
      "stdin": "{base}/loop\n{base}/r/0 {base}/wrong\n",
      "exit": 4,
      "stdoutIncludes": ["| {base}/r/0 | {base}/end | 1 | FAIL | expect-final |", "| {base}/loop | {base}/loop | 2 | FLAG | loop |"]
    },
    {
      "args": ["--input", "-"],
      "stdin": "{base}/no-location\n{base}/r/0 {base}/wrong\n",
      "exit": 3,
      "stdoutIncludes": [
        "FAIL {base}/no-location -> {base}/no-location (redirect response has no Location header)",
        "| {base}/no-location | {base}/no-location | 1 | FAIL | redirect response has no Location header |",
        "| {base}/r/0 | {base}/end | 1 | FAIL | expect-final |"
      ]
    },
    {
      "args": ["--input", "-"],
      "stdin": "not-a-url\n{base}/r/0 {base}/wrong\n",
      "exit": 3,
      "stdoutIncludes": ["URL must be valid and use http or https", "| {base}/r/0 | {base}/end | 1 | FAIL | expect-final |"]
    },
    {
      "args": ["--input", "-"],
      "stdin": "{base}/r/10\n{base}/r/0 {base}/wrong\n",
      "exit": 3,
      "stdoutIncludes": ["hop limit of 10 exceeded", "| {base}/r/0 | {base}/end | 1 | FAIL | expect-final |"]
    },
    {
      "args": ["--input", "-", "--max-hops", "1"],
      "stdin": "{base}/r/2\n",
      "exit": 4,
      "stdoutIncludes": ["| {base}/r/2 | {base}/r/2 | 2 | FAIL | hop limit of 1 exceeded |"]
    }
  ]
}
```

```verify-case
{
  "id": "batch-bad-row",
  "summary": "Every malformed row class lands as a FAIL row without aborting later rows, and comment lines are skipped.",
  "args": ["--input", "-"],
  "stdin": "# redirect map\n\nnot-a-url\n{base}/r/0 {base}/end extra\n{base}/r/0 not-a-url\n{base}/r/0 {base}/end\n",
  "exit": 3,
  "stdoutIncludes": [
    "| not-a-url | URL must be valid and use http or https | - | FAIL | URL must be valid and use http or https |",
    "| {base}/r/0 | input row has more than two columns | - | FAIL | input row has more than two columns |",
    "| {base}/r/0 | expected-final column must be a valid http or https URL | - | FAIL | expected-final column must be a valid http or https URL |",
    "| {base}/r/0 | {base}/end | 1 | PASS | - |"
  ],
  "stdoutExcludes": ["| #"]
}
```

```verify-case
{
  "id": "batch-missing-file",
  "summary": "An unreadable input file is a usage or environment failure.",
  "args": ["--input", "{missingFile}"],
  "exit": 2,
  "stderrIncludes": ["could not read batch input:"]
}
```

```verify-case
{
  "id": "batch-empty-input",
  "summary": "Input with no usable rows is a usage failure.",
  "args": ["--input", "-"],
  "stdin": "# no rows\n\n",
  "exit": 2,
  "stderrIncludes": ["batch input contains no usable rows"]
}
```

```verify-case
{
  "id": "batch-input-cap",
  "summary": "Input over the line cap is rejected before any row is traced.",
  "args": ["--input", "-"],
  "stdinRepeat": { "text": "{base}/end\n", "count": 10001 },
  "exit": 2,
  "stderrIncludes": ["batch input exceeds the 10000-line cap"],
  "fixtureSequence": []
}
```

## Gotchas

- Terminal mode streams per-row completion lines before the summary; summary order follows input order, not completion order.
- A bad row does not abort the batch - it lands as a `FAIL` row and the exit code still reaches 3.
- `--expect-final` is rejected with batch input (exit 2); per-row expectations live in column 2.
  `--expect-status`, `--max-hops`, and `--lax` are batch-legal and apply per row; `--concurrency` itself requires batch input (exit 2 otherwise).
- Same-host rows serialize; only distinct hosts run concurrently - grouping is by hostname, not origin, so two fixture ports still serialize.
- In terminal format, parse-error rows stream their FAIL line before any tracing starts, regardless of input position; summary order stays input order.
- Batch JSON parse-error rows are minimal objects (`startUrl`, `initialMethod`, `terminal`, `loopDetected`, `failure`, empty `hops`/`flags`/`assertions`) and omit `truncated`, which normal rows carry.

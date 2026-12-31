# Output formats

The same trace renders as human terminal output, a Markdown document, or machine-readable JSON.

## Sub-features

- `format-terminal` renders numbered hops with `->` destinations (default).
- `format-markdown` renders a `# Redirect trace` document with Hops and Flags sections (an Assertions section appears only when `--expect-*`/`--max-hops` assertions were actually evaluated).
- `format-json` renders a single JSON object with `hops`, `flags`, `assertions`, `terminal`.
- `format-invalid` rejects an unknown `--format` with exit 2.
- `format-timing` adds `timingMs` to JSON and `- Timing: <n>ms` to markdown only under `--include-timing` (both are scoped to the terminal hop; terminal renders `elapsed` plus a trailing `Terminal elapsed: <n>ms` line only when the trace ends in a non-redirect response).

## How to get to it (user POV)

- Run `redirect-trace <url>` (terminal default), `redirect-trace <url> --format markdown`, or `--format json`.

## Driving it with the CLI harness

Preconditions:

- Baseline preconditions hold.
- Run every case with `node scripts/verify-cli.mjs` or one case with `node scripts/verify-cli.mjs --case <id>`.
- The `verify-case` blocks are the executable source of truth; do not copy their CLI arguments into prose.

```verify-case
{
  "id": "format-terminal",
  "summary": "The default output renders numbered redirect hops with destinations.",
  "args": ["{base}/r/1"],
  "exit": 0,
  "stdoutIncludes": [
    "1. 302 {base}/r/1 -> {base}/r/0\n2. 302 {base}/r/0 -> {base}/end\n3. 200 {base}/end completed"
  ]
}
```

```verify-case
{
  "id": "format-markdown",
  "summary": "Markdown output renders a non-empty trace document and includes Assertions only when assertions were evaluated.",
  "steps": [
    {
      "args": ["--format", "markdown", "{base}/r/1"],
      "exit": 0,
      "stdoutIncludes": [
        "# Redirect trace",
        "## Hops\n\n### 1. 302\n\n- URL: {base}/r/1\n- Destination: {base}/r/0\n\n### 2. 302\n\n- URL: {base}/r/0\n- Destination: {base}/end\n\n### 3. 200\n\n- URL: {base}/end\n\n## Flags"
      ],
      "stdoutExcludes": ["## Assertions", "- Timing:"]
    },
    {
      "args": ["--format", "markdown", "--expect-final", "{base}/end", "{base}/r/0"],
      "exit": 0,
      "stdoutIncludes": ["## Assertions", "- expect-final: passed"]
    }
  ]
}
```

```verify-case
{
  "id": "format-json",
  "summary": "JSON output parses as one object and carries the terminal status.",
  "args": ["--format", "json", "{base}/r/1"],
  "exit": 0,
  "stdoutJson": true,
  "stdoutJsonType": "object",
  "stdoutIncludes": [
    "\"flags\": [",
    "\"assertions\": [",
    "\"terminal\": {\n    \"status\": 200,\n    \"url\": \"{base}/end\"\n  }"
  ],
  "stdoutExcludes": ["\"timingMs\""],
  "stdoutMatches": [
    "\"hops\":\\s*\\[\\s*[{]\\s*\"index\": 0,\\s*\"requestMethod\": \"HEAD\",\\s*\"requestUrl\": \"{base}/r/1\",\\s*\"status\": 302,[\\s\\S]*?\"index\": 1,\\s*\"requestMethod\": \"HEAD\",\\s*\"requestUrl\": \"{base}/r/0\",\\s*\"status\": 302,[\\s\\S]*?\"index\": 2,\\s*\"requestMethod\": \"HEAD\",\\s*\"requestUrl\": \"{base}/end\",\\s*\"status\": 200"
  ],
  "stdoutOccurrences": [{ "text": "\"requestUrl\"", "count": 3 }]
}
```

```verify-case
{
  "id": "format-invalid",
  "summary": "An unknown format is a usage error.",
  "args": ["--format", "yaml", "{base}/r/1"],
  "exit": 2,
  "stderrIncludes": ["--format must be terminal, markdown, or json"]
}
```

```verify-case
{
  "id": "format-timing",
  "summary": "Timing is opt-in and terminal-scoped in JSON and markdown, while terminal output renders elapsed time for a completed trace.",
  "steps": [
    {
      "args": ["--format", "json", "--include-timing", "{base}/r/0"],
      "exit": 0,
      "stdoutJson": true,
      "stdoutMatches": ["\"index\": 1,(?:(?!\\n\\s{4}\\},?)[\\s\\S])*\"timingMs\": \\d+"],
      "stdoutOccurrences": [{ "text": "\"timingMs\"", "count": 1 }]
    },
    {
      "args": ["--format", "markdown", "--include-timing", "{base}/r/0"],
      "exit": 0,
      "stdoutMatches": ["### 2\\. 200(?:(?!\\n#)[\\s\\S])*- Timing: \\d+ms"],
      "stdoutOccurrences": [{ "text": "- Timing:", "count": 1 }]
    },
    {
      "args": ["{base}/r/1"],
      "exit": 0,
      "stdoutMatches": ["elapsed: \\d+ms", "Terminal elapsed: \\d+ms"],
      "stdoutOccurrences": [{ "text": "   elapsed: ", "count": 1 }]
    },
    {
      "args": ["{base}/loop"],
      "exit": 1,
      "stdoutIncludes": ["flag: loop:"],
      "stdoutExcludes": ["Terminal elapsed:"]
    }
  ]
}
```

## Gotchas

- `--include-timing` output is not deterministic; assert on presence, never on values.
- JSON renders masked URLs; query secrets appear as `***` unless `--show-secrets`.
- Markdown is a document, not lines - match headings, not prefixes.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureCertificate } from "./fixture-certificate.mjs";
import { startFixtureServer } from "./fixture-server.mjs";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const featuresDir = join(repoRoot, ".agents/skills/verify-redirect-trace/features");
const cliPath = join(repoRoot, "dist/cli.js");
const stepKeys = new Set([
  "args",
  "stdin",
  "stdinRepeat",
  "inputFileContent",
  "exit",
  "stdoutIncludes",
  "stdoutExcludes",
  "stderrIncludes",
  "stderrExcludes",
  "stdoutMatches",
  "stdoutJson",
  "stdoutJsonType",
  "stdoutJsonLength",
  "stdoutOccurrences",
  "fixtureSequence",
]);
const meaningfulOracleKeys = [
  "stdoutIncludes",
  "stderrIncludes",
  "stdoutMatches",
  "stdoutJson",
  "stdoutOccurrences",
  "fixtureSequence",
];
const caseKeys = new Set(["id", "summary", "covers", "steps", ...stepKeys]);
const documentedOnlyKeys = new Set(["id", "reason", "coveredBy"]);
const placeholderNames = new Set([
  "base",
  "base2",
  "base2Port",
  "baseLocalhost",
  "baseHttps",
  "expectedHttps",
  "closedPort",
  "inputFile",
  "missingFile",
]);
const placeholderPattern = /\{[^{}]*\p{Letter}[^{}]*\}/gu;

function parseJsonBlocks(text, marker, file, errors) {
  const blocks = [];
  const pattern = new RegExp(`\`\`\`${marker}\\s*\\n([\\s\\S]*?)\\n\`\`\``, "g");
  let blockIndex = 0;
  for (const match of text.matchAll(pattern)) {
    blockIndex += 1;
    try {
      blocks.push(JSON.parse(match[1]));
    } catch (error) {
      errors.push(`${file}: invalid JSON in ${marker} block ${blockIndex}: ${error.message}`);
    }
  }
  return blocks;
}

function strings(value) {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function validatePlaceholders(value, label, errors, path = "value") {
  if (typeof value === "string") {
    for (const match of value.matchAll(placeholderPattern)) {
      const name = match[0].slice(1, -1);
      if (!placeholderNames.has(name))
        errors.push(`${label}: unknown placeholder ${match[0]} in ${path}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries())
      validatePlaceholders(entry, label, errors, `${path}[${index}]`);
    return;
  }
  if (value !== null && typeof value === "object")
    for (const [key, entry] of Object.entries(value))
      validatePlaceholders(entry, label, errors, `${path}.${key}`);
}

function validateStep(step, label, errors) {
  if (step === null || typeof step !== "object" || Array.isArray(step)) {
    errors.push(`${label}: step must be an object`);
    return;
  }
  validatePlaceholders(step, label, errors);
  for (const key of Object.keys(step))
    if (!stepKeys.has(key)) errors.push(`${label}: unknown step key ${key}`);
  const hasOracle = meaningfulOracleKeys.some((key) => {
    const value = step[key];
    if (value === undefined) return false;
    if (key === "stdoutJson") return value === true;
    if (key === "fixtureSequence") return Array.isArray(value);
    if (key === "stdoutOccurrences")
      return (
        Array.isArray(value) &&
        value.some(
          (occurrence) =>
            occurrence !== null &&
            typeof occurrence === "object" &&
            !Array.isArray(occurrence) &&
            typeof occurrence.text === "string" &&
            occurrence.text.length > 0 &&
            Number.isInteger(occurrence.count) &&
            occurrence.count > 0,
        )
      );
    return (
      Array.isArray(value) && value.some((entry) => typeof entry === "string" && entry.length > 0)
    );
  });
  if (!hasOracle)
    errors.push(
      `${label}: step must declare at least one meaningful stdout, stderr, JSON, or fixture oracle`,
    );
  if (!Array.isArray(step.args) || !step.args.every((entry) => typeof entry === "string"))
    errors.push(`${label}: args must be an array of strings`);
  if (!Number.isInteger(step.exit) || step.exit < 0 || step.exit > 255)
    errors.push(`${label}: exit must be an integer from 0 to 255`);
  for (const key of [
    "stdoutIncludes",
    "stdoutExcludes",
    "stderrIncludes",
    "stderrExcludes",
    "stdoutMatches",
    "fixtureSequence",
  ]) {
    if (step[key] === undefined) continue;
    if (!strings(step[key])) {
      errors.push(`${label}: ${key} must be a string array`);
      continue;
    }
    if (key !== "fixtureSequence" && step[key].length === 0)
      errors.push(`${label}: ${key} must not be empty`);
    if (step[key].some((entry) => entry.length === 0))
      errors.push(`${label}: ${key} entries must be non-empty strings`);
  }
  if (strings(step.stdoutMatches))
    for (const pattern of step.stdoutMatches) {
      try {
        new RegExp(pattern);
      } catch (error) {
        errors.push(`${label}: invalid regex in stdoutMatches: ${error.message}`);
      }
    }
  for (const key of ["stdin", "inputFileContent"])
    if (step[key] !== undefined && typeof step[key] !== "string")
      errors.push(`${label}: ${key} must be a string`);
  if (step.inputFileContent === undefined && JSON.stringify(step).includes("{inputFile}"))
    errors.push(`${label}: using {inputFile} requires inputFileContent`);
  if (step.stdin !== undefined && step.stdinRepeat !== undefined)
    errors.push(`${label}: use either stdin or stdinRepeat, not both`);
  if (step.stdinRepeat !== undefined) {
    if (
      step.stdinRepeat === null ||
      typeof step.stdinRepeat !== "object" ||
      Array.isArray(step.stdinRepeat)
    ) {
      errors.push(`${label}: stdinRepeat must be an object`);
    } else {
      for (const key of Object.keys(step.stdinRepeat))
        if (key !== "text" && key !== "count")
          errors.push(`${label}: unknown stdinRepeat key ${key}`);
      if (typeof step.stdinRepeat.text !== "string" || step.stdinRepeat.text.length === 0)
        errors.push(`${label}: stdinRepeat.text must be a non-empty string`);
      if (!Number.isInteger(step.stdinRepeat.count) || step.stdinRepeat.count <= 0)
        errors.push(`${label}: stdinRepeat.count must be a positive integer`);
    }
  }
  if (step.stdoutJson !== undefined && step.stdoutJson !== true)
    errors.push(`${label}: stdoutJson must be true when present`);
  if (
    step.stdoutJsonType !== undefined &&
    step.stdoutJsonType !== "array" &&
    step.stdoutJsonType !== "object"
  )
    errors.push(`${label}: stdoutJsonType must be "array" or "object"`);
  if (
    step.stdoutJsonLength !== undefined &&
    (!Number.isInteger(step.stdoutJsonLength) || step.stdoutJsonLength < 0)
  )
    errors.push(`${label}: stdoutJsonLength must be a non-negative integer`);
  if (
    (step.stdoutJsonType !== undefined || step.stdoutJsonLength !== undefined) &&
    step.stdoutJson !== true
  )
    errors.push(`${label}: stdoutJsonType and stdoutJsonLength require stdoutJson: true`);
  if (step.stdoutJsonLength !== undefined && step.stdoutJsonType !== "array")
    errors.push(`${label}: stdoutJsonLength requires stdoutJsonType: "array"`);
  if (step.stdoutOccurrences !== undefined) {
    if (!Array.isArray(step.stdoutOccurrences)) {
      errors.push(`${label}: stdoutOccurrences must be an array`);
    } else {
      if (step.stdoutOccurrences.length === 0)
        errors.push(`${label}: stdoutOccurrences must not be empty`);
      for (const [index, occurrence] of step.stdoutOccurrences.entries()) {
        const occurrenceLabel = `${label} stdoutOccurrences ${index + 1}`;
        if (occurrence === null || typeof occurrence !== "object" || Array.isArray(occurrence)) {
          errors.push(`${occurrenceLabel}: must be an object`);
          continue;
        }
        for (const key of Object.keys(occurrence))
          if (key !== "text" && key !== "count")
            errors.push(`${occurrenceLabel}: unknown key ${key}`);
        if (typeof occurrence.text !== "string" || occurrence.text.length === 0)
          errors.push(`${occurrenceLabel}: text must be a non-empty string`);
        if (!Number.isInteger(occurrence.count) || occurrence.count < 0)
          errors.push(`${occurrenceLabel}: count must be a non-negative integer`);
      }
    }
  }
}

function normalizeCase(config, file, errors) {
  const label = `${file}: case ${config?.id ?? "<missing id>"}`;
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    errors.push(`${file}: verify-case block must contain an object`);
    return null;
  }
  for (const key of Object.keys(config))
    if (!caseKeys.has(key)) errors.push(`${label}: unknown case key ${key}`);
  if (typeof config.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.id))
    errors.push(`${label}: id must be lowercase kebab case`);
  if (typeof config.summary !== "string" || config.summary.length === 0)
    errors.push(`${label}: summary must be a non-empty string`);
  if (config.covers !== undefined && !strings(config.covers))
    errors.push(`${label}: covers must be a string array`);
  const covers = strings(config.covers) ? config.covers : [];
  for (const covered of covers)
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(covered))
      errors.push(`${label}: covered id ${covered} must be lowercase kebab case`);
  if (covers.includes(config.id)) errors.push(`${label}: covers must not repeat the case id`);
  if (config.steps !== undefined && !Array.isArray(config.steps))
    errors.push(`${label}: steps must be an array`);
  if (config.steps !== undefined && [...stepKeys].some((key) => config[key] !== undefined))
    errors.push(`${label}: use either steps or top-level step fields, not both`);
  const rawSteps =
    config.steps === undefined
      ? [Object.fromEntries(Object.entries(config).filter(([key]) => stepKeys.has(key)))]
      : Array.isArray(config.steps)
        ? config.steps
        : [];
  if (rawSteps.length === 0) errors.push(`${label}: at least one step is required`);
  const steps = [];
  for (const [index, step] of rawSteps.entries()) {
    validateStep(step, `${label} step ${index + 1}`, errors);
    steps.push(step);
  }
  return { id: config.id, summary: config.summary, covers, file, steps };
}

function validateDocumentedOnly(config, file, errors) {
  const label = `${file}: documented-only ${config?.id ?? "<missing id>"}`;
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    errors.push(`${file}: verify-documented-only block must contain an object`);
    return null;
  }
  for (const key of Object.keys(config))
    if (!documentedOnlyKeys.has(key)) errors.push(`${label}: unknown key ${key}`);
  if (typeof config.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.id))
    errors.push(`${label}: id must be lowercase kebab case`);
  if (typeof config.reason !== "string" || config.reason.length < 20)
    errors.push(`${label}: reason must explain why an executable CLI drive is impossible`);
  const coverageReferences = [];
  if (!Array.isArray(config.coveredBy) || config.coveredBy.length === 0) {
    errors.push(`${label}: coveredBy must be a non-empty array of file coverage references`);
  } else {
    for (const [index, reference] of config.coveredBy.entries()) {
      const referenceLabel = `${label} coveredBy ${index + 1}`;
      if (reference === null || typeof reference !== "object" || Array.isArray(reference)) {
        errors.push(`${referenceLabel}: must be an object`);
        continue;
      }
      for (const key of Object.keys(reference))
        if (key !== "file" && key !== "includes")
          errors.push(`${referenceLabel}: unknown key ${key}`);
      const normalizedFile =
        typeof reference.file === "string"
          ? reference.file
              .replaceAll("\\", "/")
              .split("/")
              .filter((segment) => segment !== "" && segment !== ".")
              .join("/")
          : "";
      const fileValid =
        typeof reference.file === "string" &&
        reference.file.length > 0 &&
        !isAbsolute(reference.file) &&
        !reference.file.split(/[\\/]/).includes("..");
      if (!fileValid) errors.push(`${referenceLabel}: file must be a repository-relative path`);
      const outsideHarness =
        normalizedFile !== "" &&
        !normalizedFile.toLowerCase().startsWith(".agents/skills/verify-redirect-trace/");
      if (fileValid && !outsideHarness)
        errors.push(
          `${referenceLabel}: file must reference coverage outside the verification harness`,
        );
      const includesValid = typeof reference.includes === "string" && reference.includes.length > 0;
      if (!includesValid) errors.push(`${referenceLabel}: includes must be a non-empty string`);
      if (fileValid && outsideHarness && includesValid)
        coverageReferences.push({ file: normalizedFile, includes: reference.includes });
    }
  }
  return { id: config.id, reason: config.reason, coveredBy: coverageReferences, file };
}

export async function loadVerificationMap() {
  const errors = [];
  const cases = [];
  const documentedOnly = [];
  const declaredSubfeatures = new Map();
  const files = (await readdir(featuresDir))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .sort();
  if (files.length === 0) errors.push("features: no Markdown feature files found");
  for (const file of files) {
    const text = await readFile(join(featuresDir, file), "utf8");
    const lines = text.split(/\r?\n/);
    const subfeatureStart = lines.findIndex((line) => line.trimEnd() === "## Sub-features");
    const nextHeading = lines.findIndex(
      (line, index) => index > subfeatureStart && line.startsWith("## "),
    );
    const subfeatureLines =
      subfeatureStart === -1
        ? []
        : lines.slice(subfeatureStart + 1, nextHeading === -1 ? undefined : nextHeading);
    const subfeatures = [];
    for (const line of subfeatureLines) {
      if (line.trim() === "") continue;
      const bullet = /^- `([a-z0-9]+(?:-[a-z0-9]+)*)`\s+\S/.exec(line);
      if (bullet !== null) {
        const id = bullet[1];
        const firstDeclaration = declaredSubfeatures.get(id);
        if (firstDeclaration !== undefined)
          errors.push(
            `${file}: duplicate sub-feature declaration for ${id} already declared in ${firstDeclaration}`,
          );
        else declaredSubfeatures.set(id, file);
        subfeatures.push(id);
        continue;
      }
      if (/^\s*(?:(?:>\s*)+)?(?:[-+*]|\d{1,9}[.)])(?:\s+|$)/.test(line) || !/^\s+/.test(line))
        errors.push(`${file}: malformed sub-feature line ${JSON.stringify(line)}`);
    }
    if (subfeatures.length === 0) errors.push(`${file}: no sub-feature bullets found`);
    const fileCases = parseJsonBlocks(text, "verify-case", file, errors)
      .map((config) => normalizeCase(config, file, errors))
      .filter(Boolean);
    const fileDocumentedOnly = parseJsonBlocks(text, "verify-documented-only", file, errors)
      .map((config) => validateDocumentedOnly(config, file, errors))
      .filter(Boolean);
    const executableCoverage = new Set();
    for (const entry of fileCases) {
      for (const id of [entry.id, ...entry.covers]) {
        executableCoverage.add(id);
        if (!subfeatures.includes(id))
          errors.push(`${file}: executable coverage ${id} is not declared as a sub-feature`);
      }
    }
    const documentedIds = new Set(fileDocumentedOnly.map((entry) => entry.id));
    for (const id of documentedIds)
      if (!subfeatures.includes(id))
        errors.push(`${file}: documented-only entry ${id} is not declared as a sub-feature`);
    for (const id of subfeatures) {
      if (!executableCoverage.has(id) && !documentedIds.has(id))
        errors.push(
          `${file}: sub-feature ${id} has no executable verify-case or reasoned verify-documented-only block`,
        );
    }
    cases.push(...fileCases);
    documentedOnly.push(...fileDocumentedOnly);
  }
  if (cases.length === 0) errors.push("features: no executable verification cases found");
  for (const entry of documentedOnly) {
    for (const reference of entry.coveredBy) {
      let coverageText;
      try {
        coverageText = await readFile(join(repoRoot, reference.file), "utf8");
      } catch {
        errors.push(
          `${entry.file}: documented-only ${entry.id} coverage file ${reference.file} is unreadable`,
        );
        continue;
      }
      if (!coverageText.includes(reference.includes))
        errors.push(
          `${entry.file}: documented-only ${entry.id} coverage ${reference.file} does not contain ${JSON.stringify(reference.includes)}`,
        );
    }
  }
  const seen = new Set();
  const covered = new Set();
  for (const entry of cases) {
    const duplicateVerificationId = seen.has(entry.id);
    if (duplicateVerificationId)
      errors.push(`${entry.file}: duplicate verification id ${entry.id}`);
    seen.add(entry.id);
    if (duplicateVerificationId) continue;
    for (const id of [entry.id, ...entry.covers]) {
      if (covered.has(id)) errors.push(`${entry.file}: duplicate executable coverage for ${id}`);
      covered.add(id);
    }
  }
  for (const entry of documentedOnly) {
    if (covered.has(entry.id))
      errors.push(`${entry.file}: documented-only ${entry.id} is also executable coverage`);
    else if (seen.has(entry.id))
      errors.push(`${entry.file}: duplicate verification id ${entry.id}`);
    seen.add(entry.id);
  }
  return { cases, documentedOnly, errors };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function interpolate(value, context, { regex = false } = {}) {
  const replacements = {
    base: context.base,
    base2: context.base2,
    base2Port: new URL(context.base2).port,
    baseLocalhost: context.baseLocalhost,
    baseHttps: context.baseHttps,
    expectedHttps: context.expectedHttps,
    closedPort: context.closedPort ?? "",
    inputFile: context.inputFile ?? "",
    missingFile: context.missingFile ?? "",
  };
  return value.replace(placeholderPattern, (token) => {
    const replacement = replacements[token.slice(1, -1)];
    if (replacement === undefined) return token;
    return regex ? escapeRegExp(replacement) : replacement;
  });
}

function interpolateList(values, context, options) {
  return (values ?? []).map((value) => interpolate(value, context, options));
}

async function allocateClosedLoopbackPort() {
  const probe = createServer();
  await new Promise((resolvePromise, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolvePromise);
  });
  const address = probe.address();
  await new Promise((resolvePromise, reject) =>
    probe.close((error) => (error ? reject(error) : resolvePromise())),
  );
  if (address === null || typeof address === "string")
    throw new Error("closed-port probe did not bind a TCP port");
  return String(address.port);
}

function isControlledChildEnvironment(key) {
  const normalized = key.toUpperCase();
  return (
    normalized.startsWith("NODE_") ||
    normalized.startsWith("OPENSSL") ||
    normalized.startsWith("SSL_CERT") ||
    normalized === "SSLKEYLOGFILE" ||
    normalized === "FORCE_COLOR" ||
    normalized === "NO_COLOR" ||
    normalized.endsWith("_PROXY")
  );
}

function cliChildEnvironment(caCertificateFile) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !isControlledChildEnvironment(key)),
  );
  env.NODE_EXTRA_CA_CERTS = caCertificateFile;
  return env;
}

function isExpectedStdinClose(error) {
  return error?.code === "EPIPE" || error?.code === "EOF" || error?.message === "write EOF";
}

function runCli(step, context, transcriptFile, fixtureLog) {
  return new Promise((resolvePromise) => {
    const args = step.args.map((arg) => interpolate(arg, context));
    const stdin =
      step.stdin ??
      (step.stdinRepeat === undefined
        ? undefined
        : step.stdinRepeat.text.repeat(step.stdinRepeat.count));
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: repoRoot,
      env: cliChildEnvironment(context.caCertificateFile),
      stdio: [stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let stdinError;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, 20_000);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    if (stdin !== undefined) {
      child.stdin.on("error", (error) => {
        if (!isExpectedStdinClose(error))
          stdinError = error instanceof Error ? error.message : String(error);
      });
      child.stdin.end(interpolate(stdin, context));
    }
    child.on("close", async (code) => {
      clearTimeout(timer);
      const fixtureSequence = fixtureLog.entries.slice(fixtureLog.start);
      const transcript = [
        `argv: ${JSON.stringify([process.execPath, cliPath, ...args])}`,
        `stdin: ${stdin === undefined ? "ignored" : "piped"}`,
        `exit: ${code ?? "signal"}`,
        "--- stdout ---",
        stdout.trimEnd(),
        "--- stderr ---",
        stderr.trimEnd(),
        "--- fixture requests ---",
        fixtureSequence.join("\n"),
      ].join("\n");
      let transcriptError;
      try {
        await writeFile(transcriptFile, `${transcript}\n`, "utf8");
      } catch (error) {
        transcriptError = error instanceof Error ? error.message : String(error);
      }
      resolvePromise({
        code,
        stdout,
        stderr,
        stdinError,
        timedOut,
        fixtureSequence,
        transcriptError,
      });
    });
  });
}

function checkResult(result, step, context, label) {
  const problems = [];
  if (result.transcriptError !== undefined)
    problems.push(`${label}: transcript write failed: ${result.transcriptError}`);
  if (result.stdinError !== undefined)
    problems.push(`${label}: stdin write failed: ${result.stdinError}`);
  if (result.timedOut) problems.push(`${label}: process timed out`);
  if (result.code !== step.exit) problems.push(`${label}: exit ${result.code} want ${step.exit}`);
  const channels = [
    ["stdout", result.stdout],
    ["stderr", result.stderr],
  ];
  for (const [channel, text] of channels) {
    for (const expected of interpolateList(step[`${channel}Includes`], context))
      if (!text.includes(expected))
        problems.push(`${label}: ${channel} missing ${JSON.stringify(expected)}`);
    for (const forbidden of interpolateList(step[`${channel}Excludes`], context))
      if (text.includes(forbidden))
        problems.push(`${label}: ${channel} unexpectedly contains ${JSON.stringify(forbidden)}`);
  }
  for (const pattern of interpolateList(step.stdoutMatches, context, { regex: true }))
    if (!new RegExp(pattern).test(result.stdout))
      problems.push(`${label}: stdout does not match /${pattern}/`);
  for (const occurrence of step.stdoutOccurrences ?? []) {
    const expected = interpolate(occurrence.text, context);
    const actual = result.stdout.split(expected).length - 1;
    if (actual !== occurrence.count)
      problems.push(
        `${label}: stdout contains ${JSON.stringify(expected)} ${actual} times, want ${occurrence.count}`,
      );
  }
  if (step.stdoutJson === true) {
    let parsed;
    try {
      parsed = JSON.parse(result.stdout);
    } catch (error) {
      problems.push(`${label}: stdout is not valid JSON: ${error.message}`);
    }
    if (parsed !== undefined) {
      const actualType = Array.isArray(parsed) ? "array" : parsed === null ? "null" : typeof parsed;
      if (step.stdoutJsonType !== undefined && actualType !== step.stdoutJsonType)
        problems.push(`${label}: stdout JSON is ${actualType}, want ${step.stdoutJsonType}`);
      if (
        step.stdoutJsonLength !== undefined &&
        (!Array.isArray(parsed) || parsed.length !== step.stdoutJsonLength)
      )
        problems.push(
          `${label}: stdout JSON length ${Array.isArray(parsed) ? parsed.length : "not an array"} want ${step.stdoutJsonLength}`,
        );
    }
  }
  if (step.fixtureSequence !== undefined) {
    const expectedSequence = interpolateList(step.fixtureSequence, context);
    if (JSON.stringify(result.fixtureSequence) !== JSON.stringify(expectedSequence))
      problems.push(
        `${label}: fixture requests ${JSON.stringify(result.fixtureSequence)} want ${JSON.stringify(expectedSequence)}`,
      );
  }
  return problems;
}

function closeServer(server) {
  return new Promise((resolvePromise, reject) => {
    server.close((error) => (error ? reject(error) : resolvePromise()));
    server.closeAllConnections?.();
  });
}

function parseOptions(args) {
  const options = { checkOnly: false, caseFilter: [], evidence: undefined };
  const errors = [];
  for (const [index, arg] of args.entries()) {
    if (arg === "--check-only") {
      options.checkOnly = true;
      continue;
    }
    if (arg === "--case" || arg === "--evidence") {
      const value = args[index + 1];
      if (value === undefined || value.startsWith("--")) {
        errors.push(`${arg} requires a value`);
        continue;
      }
      if (arg === "--case") options.caseFilter.push(value);
      else options.evidence = value;
      continue;
    }
    if (index > 0 && (args[index - 1] === "--case" || args[index - 1] === "--evidence")) continue;
    errors.push(`unknown argument ${arg}`);
  }
  return { options, errors };
}

async function main() {
  const { options, errors: optionErrors } = parseOptions(process.argv.slice(2));
  if (optionErrors.length > 0) {
    for (const error of optionErrors) console.error(`FAIL verify-cli arguments: ${error}`);
    process.exitCode = 1;
    return;
  }
  const map = await loadVerificationMap();
  if (map.errors.length > 0) {
    for (const error of map.errors) console.error(`FAIL verification map: ${error}`);
    process.exitCode = 1;
    return;
  }
  if (options.checkOnly) {
    console.log(
      `PASS verification map: ${map.cases.length} executable cases cover every mapped sub-feature; ${map.documentedOnly.length} documented-only entries carry reasons`,
    );
    return;
  }
  const byId = new Map();
  for (const entry of map.cases) for (const id of [entry.id, ...entry.covers]) byId.set(id, entry);
  const unknownCases = options.caseFilter.filter((id) => !byId.has(id));
  if (unknownCases.length > 0) {
    for (const id of unknownCases) console.error(`unknown verification case: ${id}`);
    process.exitCode = 1;
    return;
  }
  const selected =
    options.caseFilter.length === 0
      ? map.cases
      : [...new Set(options.caseFilter.map((id) => byId.get(id)))];
  try {
    await access(cliPath);
  } catch {
    console.error("dist/cli.js is missing; run pnpm run build before verify:cli");
    process.exitCode = 1;
    return;
  }
  let evidenceDir;
  if (options.evidence !== undefined) {
    evidenceDir = resolve(options.evidence);
    await mkdir(evidenceDir, { recursive: true });
  } else {
    const runPrefix = process.env.VERIFY_RUN_ID
      ? `verify-redirect-trace-${process.env.VERIFY_RUN_ID.replace(/[^A-Za-z0-9._-]/g, "-")}-`
      : "verify-redirect-trace-";
    evidenceDir = await mkdtemp(join(tmpdir(), runPrefix));
  }
  const fixtures = [];
  const problems = [];
  let stepCount = 0;
  try {
    const first = await startFixtureServer({ log: false });
    fixtures.push(first);
    const second = await startFixtureServer({ log: false });
    fixtures.push(second);
    const localhost = await startFixtureServer({ log: false, host: "localhost" });
    fixtures.push(localhost);
    const secure = await startFixtureServer({ log: false, host: "localhost", secure: true });
    fixtures.push(secure);
    const caCertificateFile = join(evidenceDir, "fixture-ca.pem");
    await writeFile(caCertificateFile, `${fixtureCertificate}\n`, "utf8");
    const context = {
      base: first.base,
      base2: second.base,
      baseLocalhost: localhost.base,
      baseHttps: secure.base,
      expectedHttps: first.base.replace(/^http:/, "https:"),
      closedPort: undefined,
      inputFile: undefined,
      caCertificateFile,
    };
    for (const entry of selected) {
      for (const [index, step] of entry.steps.entries()) {
        stepCount += 1;
        const label = `${entry.id} step ${index + 1}`;
        const inputFile = join(evidenceDir, `${entry.id}-${index + 1}-input.txt`);
        const missingFile = join(
          evidenceDir,
          `${entry.id}-${index + 1}-missing-${randomUUID()}.txt`,
        );
        let stepContext = { ...context, inputFile, missingFile };
        if (JSON.stringify(step).includes("{closedPort}"))
          stepContext = { ...stepContext, closedPort: await allocateClosedLoopbackPort() };
        if (step.inputFileContent !== undefined)
          await writeFile(inputFile, interpolate(step.inputFileContent, stepContext), "utf8");
        const transcriptFile = join(evidenceDir, `${entry.id}-${index + 1}.txt`);
        const fixtureLog = { entries: first.requests, start: first.requests.length };
        const result = await runCli(step, stepContext, transcriptFile, fixtureLog);
        problems.push(
          ...checkResult(result, step, stepContext, label).map(
            (problem) => `${problem} (${transcriptFile})`,
          ),
        );
      }
    }
  } finally {
    await Promise.all(fixtures.map((fixture) => closeServer(fixture.server)));
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(`FAIL ${problem}`);
    console.error(`\n${problems.length} verification problem(s)`);
    process.exitCode = 1;
    return;
  }
  const completionLabel =
    options.caseFilter.length === 0 ? "ALL CHECKS HOLD" : "ALL SELECTED CHECKS HOLD";
  console.log(
    `${completionLabel}: ${selected.length} executable cases, ${stepCount} CLI drives, ${map.documentedOnly.length} documented-only entries`,
  );
  console.log(`evidence: ${evidenceDir}`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]))
  await main();

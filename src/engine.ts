import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { HopRecord, Trace, TraceResult } from "./model.js";

export type TraceOptions = {
  initialMethod: string;
  maxHops: number;
  maxHopsSupplied?: boolean;
  timeoutMs: number;
  allowPrivate?: boolean;
  resolveAddresses?: ResolveAddresses;
  probe?: ProbeRequest;
};

type LookupAddress = { address: string; family: number };
export type ResolveAddresses = (hostname: string) => Promise<LookupAddress[]>;

function originOf(url: URL) {
  return {
    scheme: url.protocol.slice(0, -1),
    host: url.hostname,
    port: url.port || (url.protocol === "https:" ? "443" : "80"),
  };
}

function failure(trace: Trace, hop: HopRecord, error: string): TraceResult {
  trace.hops.push({ ...hop, error });
  trace.truncated = true;
  return { trace, outcome: "transport" };
}

function limitFailure(trace: Trace, error: string): TraceResult {
  trace.failure = error;
  trace.truncated = true;
  return { trace, outcome: "hop-limit" };
}

function resolveLocation(location: string, base: URL): string {
  const resolved = new URL(location, base);
  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw new TypeError("Location must resolve to HTTP(S)");
  }

  // Invalid schemes (such as ht!tp://x) are otherwise treated as relative paths.
  if (/^[^/?#]*:\/\//.test(location)) {
    const standalone = new URL(location);
    if (standalone.protocol !== "http:" && standalone.protocol !== "https:") {
      throw new TypeError("Location must use HTTP(S)");
    }
  }

  return resolved.href;
}

function normalizedUrl(url: URL): string {
  const normalized = new URL(url);
  normalized.protocol = normalized.protocol.toLowerCase();
  normalized.hostname = normalized.hostname.toLowerCase();
  if (
    (normalized.protocol === "http:" && normalized.port === "80") ||
    (normalized.protocol === "https:" && normalized.port === "443")
  )
    normalized.port = "";
  normalized.hash = "";
  return normalized.href;
}

function hostnameKey(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

function ipv4Bytes(address: string): number[] | null {
  if (!isIP(address) || !address.includes(".")) return null;
  const parts = address.split(".").map((part) => Number(part));
  return parts.length === 4 && parts.every((part) => part >= 0 && part <= 255) ? parts : null;
}

function ipv6Hextets(address: string): number[] | null {
  const clean = address.split("%")[0]!.toLowerCase();
  if (!isIP(clean) || !clean.includes(":")) return null;
  const last = clean.split(":").at(-1)!;
  let text = clean;
  if (last.includes(".")) {
    const bytes = ipv4Bytes(last);
    if (bytes === null) return null;
    const high = ((bytes[0]! << 8) | bytes[1]!).toString(16);
    const low = ((bytes[2]! << 8) | bytes[3]!).toString(16);
    text = `${clean.slice(0, -last.length)}${high}:${low}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] === "" ? [] : halves[0]!.split(":");
  const tail = halves.length === 2 && halves[1] !== "" ? halves[1]!.split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (missing < (halves.length === 2 ? 1 : 0)) return null;
  const parts = halves.length === 2 ? [...head, ...Array(missing).fill("0"), ...tail] : head;
  if (parts.length !== 8) return null;
  const values = parts.map((part) => Number.parseInt(part, 16));
  return values.every((value) => Number.isInteger(value) && value >= 0 && value <= 0xffff)
    ? values
    : null;
}

function privateIpv4(address: string): boolean {
  const bytes = ipv4Bytes(address);
  if (bytes === null) return false;
  const [a, b] = bytes;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    a! >= 224
  );
}

function privateIpv6(address: string): boolean {
  const parts = ipv6Hextets(address);
  if (parts === null) return false;
  if (parts.every((part) => part === 0)) return true;
  if (parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1) return true;
  if ((parts[0]! & 0xfe00) === 0xfc00) return true;
  if ((parts[0]! & 0xffc0) === 0xfe80) return true;
  if (parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff) {
    const mapped = [parts[6]! >> 8, parts[6]! & 0xff, parts[7]! >> 8, parts[7]! & 0xff].join(".");
    return privateIpv4(mapped);
  }
  return false;
}

function privateAddress(address: string): boolean {
  return address.includes(":") ? privateIpv6(address) : privateIpv4(address);
}

async function resolveHost(hostname: string): Promise<LookupAddress[]> {
  const key = hostnameKey(hostname);
  const family = isIP(key);
  if (family !== 0) return [{ address: key, family }];
  try {
    return (await dnsLookup(key, { all: true, verbatim: true })) as LookupAddress[];
  } catch {
    return [];
  }
}

class EgressGuard {
  private addresses = new Map<string, LookupAddress[]>();
  allowPrivate = false;

  constructor(private readonly resolve: ResolveAddresses) {}

  async inspect(url: URL): Promise<{ private: boolean; allPrivate: boolean }> {
    const key = hostnameKey(url.hostname);
    if (!this.addresses.has(key)) this.addresses.set(key, await this.resolve(key));
    const addresses = this.addresses.get(key)!;
    return {
      private: addresses.some((entry) => privateAddress(entry.address)),
      allPrivate: addresses.length > 0 && addresses.every((entry) => privateAddress(entry.address)),
    };
  }

  async blockedReason(url: URL): Promise<string | null> {
    if (this.allowPrivate) return null;
    return (await this.inspect(url)).private
      ? "redirect target resolves to a loopback, private, link-local, or unspecified address"
      : null;
  }

  readonly lookup: LookupFunction = (hostname, options, callback) => {
    const key = hostnameKey(hostname);
    const finish = (addresses: LookupAddress[]) => {
      if (!this.allowPrivate && addresses.some((entry) => privateAddress(entry.address))) {
        const error = new Error("private network address blocked") as NodeJS.ErrnoException;
        error.code = "ERR_BLOCKED_PRIVATE_ADDRESS";
        callback(error, "", 0);
        return;
      }
      const family = typeof options.family === "number" ? options.family : 0;
      const candidates = addresses.filter((entry) => family === 0 || entry.family === family);
      if (candidates.length === 0) {
        const error = new Error(`no address found for ${hostname}`) as NodeJS.ErrnoException;
        error.code = "ENOTFOUND";
        callback(error, "", 0);
        return;
      }
      if (options.all === true) {
        callback(null, candidates);
        return;
      }
      callback(null, candidates[0]!.address, candidates[0]!.family);
    };
    const cached = this.addresses.get(key);
    if (cached !== undefined) {
      finish(cached);
      return;
    }
    this.resolve(key).then(
      (addresses) => {
        this.addresses.set(key, addresses);
        finish(addresses);
      },
      (error: NodeJS.ErrnoException) => callback(error, "", 0),
    );
  };
}

export type ProbeResponse = { status: number; location: string | null };
export type ProbeRequest = (
  url: URL,
  timeoutMs: number,
  lookup: LookupFunction,
) => Promise<{ response: ProbeResponse; method: "HEAD" | "GET" }>;

function timeoutError(): Error {
  const error = new Error("request timed out");
  error.name = "TimeoutError";
  return error;
}

async function withinTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timeoutError()), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}

function failureMessage(error: unknown): string {
  return error instanceof Error && error.name === "TimeoutError"
    ? "request timed out"
    : "request failed";
}

function transportFailureHop(index: number, url: URL): HopRecord {
  return {
    index,
    requestMethod: "HEAD",
    requestUrl: url.href,
    status: null,
    location: null,
    resolvedUrl: null,
    origin: originOf(url),
    fragment: url.hash || null,
  };
}

function requestOnce(
  url: URL,
  method: "HEAD" | "GET",
  timeoutMs: number,
  lookup: LookupFunction,
): Promise<ProbeResponse> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = transport(
      url,
      {
        method,
        agent: false,
        lookup,
        headers: { "user-agent": "redirect-trace" },
      },
      (response) => {
        clearTimeout(timer);
        const location = response.headers.location;
        resolve({
          status: response.statusCode ?? 0,
          location: Array.isArray(location) ? (location[0] ?? null) : (location ?? null),
        });
        response.destroy();
      },
    );
    const timer = setTimeout(() => request.destroy(timeoutError()), timeoutMs);
    request.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    request.end();
  });
}

async function request(url: URL, timeoutMs: number, lookup: LookupFunction) {
  const deadline = performance.now() + timeoutMs;
  const fetchWithTimeout = (method: "HEAD" | "GET") => {
    const remainingMs = Math.ceil(deadline - performance.now());
    if (remainingMs <= 0) throw timeoutError();
    return requestOnce(url, method, remainingMs, lookup);
  };

  try {
    const response = await fetchWithTimeout("HEAD");
    if (response.status !== 405 && response.status !== 501)
      return { response, method: "HEAD" as const };
    return {
      response: await fetchWithTimeout("GET"),
      method: "GET" as const,
    };
  } catch (error: unknown) {
    if (error instanceof Error && error.name === "TimeoutError") throw error;
    return { response: await fetchWithTimeout("GET"), method: "GET" as const };
  }
}

export async function traceRedirects(startUrl: URL, options: TraceOptions): Promise<TraceResult> {
  const trace: Trace = {
    startUrl: startUrl.href,
    initialMethod: options.initialMethod,
    hops: [],
    terminal: { status: null, url: startUrl.href },
    hopLimit: options.maxHops,
    timeoutMs: options.timeoutMs,
    truncated: false,
    loopDetected: false,
  };
  const guard = new EgressGuard(options.resolveAddresses ?? resolveHost);
  const probe = options.probe ?? request;
  const resolutionStartedAt = performance.now();
  let firstTimeoutMs = options.timeoutMs;
  try {
    const startAddresses = await withinTimeout(guard.inspect(startUrl), firstTimeoutMs);
    guard.allowPrivate = options.allowPrivate === true || startAddresses.allPrivate;
  } catch (error: unknown) {
    return failure(trace, transportFailureHop(0, startUrl), failureMessage(error));
  }
  firstTimeoutMs = Math.max(
    1,
    Math.ceil(options.timeoutMs - (performance.now() - resolutionStartedAt)),
  );
  let url = startUrl;
  let pendingTimeoutMs = firstTimeoutMs;
  const seen = new Set<string>();

  for (let index = 0; ; index += 1) {
    if (index >= options.maxHops && (!options.maxHopsSupplied || index > options.maxHops)) {
      return limitFailure(trace, `hop limit of ${options.maxHops} exceeded`);
    }
    const repeatsUrl = seen.has(normalizedUrl(url));
    seen.add(normalizedUrl(url));

    let response: ProbeResponse;
    let requestMethod: "HEAD" | "GET";
    const timeoutMs = pendingTimeoutMs;
    pendingTimeoutMs = options.timeoutMs;
    const startedAt = performance.now();
    try {
      ({ response, method: requestMethod } = await probe(url, timeoutMs, guard.lookup));
    } catch (error: unknown) {
      return failure(trace, transportFailureHop(index, url), failureMessage(error));
    }

    const location = response.location;
    const isRedirect = response.status >= 300 && response.status < 400;
    let resolvedUrl: string | null = null;
    if (location !== null) {
      try {
        resolvedUrl = resolveLocation(location, url);
      } catch {
        const hop: HopRecord = {
          index,
          requestMethod,
          requestUrl: url.href,
          status: response.status,
          location,
          resolvedUrl: null,
          origin: originOf(url),
          fragment: url.hash || null,
        };
        return failure(trace, hop, "invalid Location header");
      }
    }
    const hop: HopRecord = {
      index,
      requestMethod,
      requestUrl: url.href,
      status: response.status,
      location,
      resolvedUrl,
      origin: originOf(url),
      fragment: url.hash || null,
    };

    if (isRedirect && location === null) {
      return failure(trace, hop, "redirect response has no Location header");
    }
    if (!isRedirect) {
      trace.hops.push({ ...hop, timingMs: Math.round(performance.now() - startedAt) });
      trace.terminal = { status: response.status, url: url.href };
      return { trace, outcome: "complete" };
    }
    if (repeatsUrl) {
      trace.hops.push(hop);
      trace.loopDetected = true;
      trace.terminal = { status: response.status, url: url.href };
      return { trace, outcome: "complete" };
    }
    const nextIndex = index + 1;
    const willRequest =
      nextIndex < options.maxHops ||
      (options.maxHopsSupplied === true && nextIndex === options.maxHops);
    if (willRequest) {
      const validationStartedAt = performance.now();
      let blockedReason: string | null;
      try {
        blockedReason = await withinTimeout(
          guard.blockedReason(new URL(resolvedUrl!)),
          options.timeoutMs,
        );
      } catch (error: unknown) {
        return failure(trace, hop, failureMessage(error));
      }
      if (blockedReason !== null) {
        hop.securityBlock = blockedReason;
        return failure(trace, hop, blockedReason);
      }
      pendingTimeoutMs = Math.max(
        1,
        Math.ceil(options.timeoutMs - (performance.now() - validationStartedAt)),
      );
    }
    trace.hops.push(hop);
    url = new URL(resolvedUrl!);
  }
}

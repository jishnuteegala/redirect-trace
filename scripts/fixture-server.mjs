import { createServer } from "node:http";
import { createServer as createSecureServer } from "node:https";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureCertificate, fixturePrivateKey } from "./fixture-certificate.mjs";

export function createFixtureServer({ secure = false } = {}) {
  const requests = [];
  const handler = (request, response) => {
    const path = new URL(request.url, "http://fixture").pathname;
    requests.push(`${request.method} ${path}`);

    if (request.method === "HEAD" && path === "/head-405") {
      response.writeHead(405).end();
      return;
    }
    if (path === "/head-405") {
      response.writeHead(302, { location: "/end" }).end();
      return;
    }
    if (request.method === "HEAD" && path === "/head-501") {
      response.writeHead(501).end();
      return;
    }
    if (path === "/head-501") {
      response.writeHead(302, { location: "/end" }).end();
      return;
    }
    if (request.method === "HEAD" && path === "/head-reset") {
      request.socket.destroy();
      return;
    }
    if (path === "/head-reset") {
      response.writeHead(302, { location: "/end" }).end();
      return;
    }
    if (request.method === "HEAD" && path === "/head-hang") return;
    if (path === "/head-hang") {
      response.writeHead(302, { location: "/end" }).end();
      return;
    }

    const methodTransition = /^\/m\/(301|302|303)$/.exec(path);
    if (methodTransition) {
      response.writeHead(Number(methodTransition[1]), { location: "/end" }).end();
      return;
    }

    const hop = /^\/r\/(\d+)$/.exec(path);
    if (hop) {
      const remaining = Number(hop[1]);
      response.writeHead(302, { location: remaining === 0 ? "/end" : `/r/${remaining - 1}` }).end();
      return;
    }

    const forward = /^\/to\/(\d+)(\/.*)$/.exec(path);
    if (forward) {
      response.writeHead(302, { location: `http://127.0.0.1:${forward[1]}${forward[2]}` }).end();
      return;
    }

    if (path === "/loop") {
      response.writeHead(302, { location: "/loop" }).end();
      return;
    }
    if (path === "/no-location") {
      response.writeHead(302).end();
      return;
    }
    if (path === "/bad-location") {
      response.writeHead(302, { location: "ht!tp://bad" }).end();
      return;
    }
    if (path === "/terminal-error") {
      response.writeHead(500).end();
      return;
    }

    response.writeHead(200, { "content-type": "text/plain" }).end("ok\n");
  };
  const server = secure
    ? createSecureServer({ key: fixturePrivateKey, cert: fixtureCertificate }, handler)
    : createServer(handler);
  server.fixtureRequests = requests;
  return server;
}

export async function startFixtureServer({ log = true, host = "127.0.0.1", secure = false } = {}) {
  const server = createFixtureServer({ secure });
  await new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, host, resolvePromise);
  });
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("fixture server did not bind a TCP port");
  const base = `${secure ? "https" : "http"}://${host.includes(":") ? `[${host}]` : host}:${address.port}`;
  if (log) process.stdout.write(`FIXTURE_BASE=${base}\n`);
  return { server, base, requests: server.fixtureRequests };
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]))
  await startFixtureServer();

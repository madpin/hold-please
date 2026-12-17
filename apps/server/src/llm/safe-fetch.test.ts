// Real TLS, resolver policy, and bounded response tests.

import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { RequestListener } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import type { TLSSocket } from "node:tls";
import { createServer as createTlsServer } from "node:tls";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { parseConfig } from "../config";
import { callCustomEndpoint, safeFetch, validateEndpoint } from "./safe-fetch";
import { makeTestTls } from "./test-tls";

const { cert, key } = makeTestTls();
const local = { address: "127.0.0.1", family: 4 };
const publicIP = { address: "1.1.1.1", family: 4 };
const init = { key: "test-secret", body: "{}" };
let server: Server;
let handle: RequestListener;
let url: string;
beforeEach(async () => {
  handle = (_req, res) => {
    res.end("ok");
  };
  server = createServer({ key, cert }, (req, res) => handle(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `https://endpoint.invalid:${(server.address() as AddressInfo).port}/v1`;
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
});
const deps = {
  ca: cert,
  allowPrivateLlmHosts: parseConfig({ ALLOW_PRIVATE_LLM_HOSTS: "1" })
    .allowPrivateLlmHosts,
  resolve: async () => [local],
};
test("pins the first answer and authenticates the original host", async () => {
  const seen: unknown[] = [];
  handle = (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const socket = req.socket as TLSSocket & { servername: string };
      seen.push(
        socket.localAddress,
        socket.servername,
        req.headers.host,
        req.url,
        req.headers.authorization,
        JSON.parse(Buffer.concat(chunks).toString()),
      );
      res.end("ok");
    });
  };
  let calls = 0;
  const resolve = mock(async () => (++calls === 1 ? [local] : [publicIP]));
  const res = await callCustomEndpoint(
    { provider: "custom", baseUrl: url, key: init.key, model: "demo" },
    { messages: [] },
    { ...deps, resolve },
  );
  expect(await res.text()).toBe("ok");
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([
    "127.0.0.1",
    "endpoint.invalid",
    new URL(url).host,
    "/v1/chat/completions",
    "Bearer test-secret",
    { messages: [], model: "demo" },
  ]);
  await expect(
    safeFetch(url.replace("endpoint.invalid", "wrong.invalid"), init, deps),
  ).rejects.toMatchObject({ code: "upstream" });
  expect(seen.length).toBe(6);
});
test("validates all DNS results again for every call", async () => {
  let calls = 0;
  const resolve = async () => (++calls === 1 ? [publicIP] : [local]);
  expect((await validateEndpoint(url, { resolve })).address).toBe(
    publicIP.address,
  );
  await expect(safeFetch(url, init, { resolve })).rejects.toMatchObject({
    code: "blocked_host",
  });
  for (const answers of [
    [publicIP, local],
    [],
    Array(65).fill(publicIP),
    [{ address: "localhost", family: 4 }],
    [{ address: "::1", family: 4 }],
  ]) {
    await expect(
      validateEndpoint(url, { resolve: async () => answers }),
    ).rejects.toMatchObject({
      code: answers.includes(local) ? "blocked_host" : "dns_failed",
    });
  }
  expect(
    (
      await validateEndpoint(url, {
        resolve: async () => [{ address: "2606:4700:4700::1111", family: 6 }],
      })
    ).family,
  ).toBe(6);
});
test("rejects redirects before requesting Location", async () => {
  let requests = 0;
  handle = (_req, res) => {
    requests++;
    res.writeHead(302, { Location: url.replace("/v1", "/private") });
    res.end();
  };
  await expect(safeFetch(url, init, deps)).rejects.toMatchObject({
    code: "redirect",
  });
  expect(requests).toBe(1);
});
test.each(["fixed", "chunked", "gzip"])("bounds %s responses", async (mode) => {
  const data = Buffer.alloc(256 * 1024 + 1);
  handle = (_req, res) => {
    if (mode === "gzip") {
      res.setHeader("Content-Encoding", "gzip");
      res.end(gzipSync(data));
    } else if (mode === "chunked") {
      res.write(data.subarray(0, 100));
      res.end(data.subarray(100));
    } else {
      res.setHeader("Content-Length", data.length);
      res.end(data);
    }
  };
  await expect(safeFetch(url, init, deps)).rejects.toMatchObject({
    code: mode === "gzip" ? "upstream" : "too_large",
  });
});
test("bounds DNS, stalled response headers and stalled body", async () => {
  for (const stage of ["dns", "headers", "body"]) {
    handle = (_req, res) => {
      if (stage === "body") res.write("start");
    };
    await expect(
      safeFetch(url, init, {
        ...deps,
        resolve: stage === "dns" ? () => new Promise(() => {}) : deps.resolve,
        timeoutMs: 100,
      }),
    ).rejects.toMatchObject({ code: "timeout" });
  }
});
test("rejects header injection and oversized requests before DNS", async () => {
  const resolve = mock(deps.resolve);
  for (const input of [
    { key: "a\r\nX: b", body: "{}" },
    { ...init, body: "x".repeat(256 * 1024 + 1) },
  ])
    await expect(safeFetch(url, input, { resolve })).rejects.toThrow();
  expect(resolve).not.toHaveBeenCalled();
});

test("uses a pinned IPv6 answer for a DNS endpoint", async () => {
  const v6 = createServer({ key, cert }, (_req, res) => {
    res.end("IPv6");
  });
  try {
    await new Promise<void>((ok, fail) => {
      v6.once("error", fail);
      v6.listen(0, "::1", ok);
    });
    const endpoint = `https://endpoint.invalid:${(v6.address() as AddressInfo).port}/`;
    const res = await safeFetch(endpoint, init, {
      ...deps,
      resolve: async () => [{ address: "::1", family: 6 }],
    });
    expect(await res.text()).toBe("IPv6");
  } finally {
    v6.closeAllConnections();
    v6.close();
  }
});
test("accepts exactly 256 KiB and redacts upstream failures", async () => {
  handle = (_req, res) => {
    res.end(Buffer.alloc(256 * 1024));
  };
  expect(
    (await (await safeFetch(url, init, deps)).arrayBuffer()).byteLength,
  ).toBe(256 * 1024);
  handle = (_req, res) => {
    res.writeHead(401, { "X-Reason": init.key });
    res.end(init.key);
  };
  await expect(safeFetch(url, init, deps)).rejects.toMatchObject({
    code: "upstream",
    message: "Endpoint unavailable",
  });
  await expect(
    validateEndpoint(url, {
      resolve: async () => {
        throw new Error(init.key);
      },
    }),
  ).rejects.toMatchObject({
    code: "dns_failed",
    message: "Endpoint lookup failed",
  });
});

test("ignores proxy environment variables", async () => {
  const { createServer: listen } = await import("node:net");
  let proxied = 0;
  const proxy = listen((socket) => {
    proxied += 1;
    socket.destroy();
  });
  await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
  const proxyUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const names = [
    "HTTPS_PROXY",
    "https_proxy",
    "HTTP_PROXY",
    "http_proxy",
    "ALL_PROXY",
    "all_proxy",
  ];
  const saved = names.map((n) => process.env[n]);
  for (const n of names) process.env[n] = proxyUrl;
  try {
    const res = await safeFetch(url, init, deps);
    expect(await res.text()).toBe("ok");
    expect(proxied).toBe(0);
  } finally {
    names.forEach((n, i) => {
      const old = saved[i];
      if (old === undefined) delete process.env[n];
      else process.env[n] = old;
    });
    proxy.close();
  }
});

test.each([300, 301, 302, 303, 304, 307, 308])(
  "never follows a %i redirect to a private address",
  async (status) => {
    let requests = 0;
    let followed = 0;
    const target = createServer({ key, cert }, (_req, res) => {
      followed++;
      res.end("internal");
    });
    await new Promise<void>((r) => target.listen(0, "127.0.0.1", r));
    const port = (target.address() as AddressInfo).port;
    try {
      for (const location of [
        `https://127.0.0.1:${port}/`,
        `https://endpoint.invalid:${port}/`,
        "https://169.254.169.254/latest/meta-data/",
        "/v1/other",
      ]) {
        handle = (_req, res) => {
          requests++;
          res.writeHead(status, { Location: location });
          res.end("redirect body");
        };
        const err = await safeFetch(url, init, deps).catch((e) => e);
        expect(err).toMatchObject({ code: "redirect" });
        expect(String(err.message)).toBe("Endpoint redirected");
      }
      expect(requests).toBe(4);
      expect(followed).toBe(0);
    } finally {
      target.closeAllConnections();
      target.close();
    }
  },
);
test("requests identity encoding and refuses every other content coding", async () => {
  const bomb = Buffer.alloc(512 * 1024);
  const bodies: Record<string, Buffer> = {
    gzip: gzipSync(bomb),
    GZIP: gzipSync(bomb),
    "x-gzip": gzipSync(bomb),
    deflate: deflateSync(bomb),
    br: brotliCompressSync(bomb),
    "gzip, identity": gzipSync(bomb),
    "identity, gzip": gzipSync(bomb),
    compress: Buffer.from("x"),
    zstd: Buffer.from("x"),
  };
  let accept: string | undefined;
  for (const [coding, body] of Object.entries(bodies)) {
    handle = (req, res) => {
      accept = req.headers["accept-encoding"] as string;
      res.setHeader("Content-Encoding", coding);
      res.end(body);
    };
    await expect(safeFetch(url, init, deps), coding).rejects.toMatchObject({
      code: "upstream",
    });
    expect(accept).toBe("identity");
  }
  handle = (_req, res) => {
    res.setHeader("Content-Encoding", "identity");
    res.end("plain");
  };
  expect(await (await safeFetch(url, init, deps)).text()).toBe("plain");
});
test("bounds many small chunks and a slow drip", async () => {
  handle = (_req, res) => {
    for (let i = 0; i < 300; i++) res.write(Buffer.alloc(1024, 1));
    res.end();
  };
  await expect(safeFetch(url, init, deps)).rejects.toMatchObject({
    code: "too_large",
  });
  let timer: ReturnType<typeof setInterval> | undefined;
  handle = (req, res) => {
    res.write("x");
    timer = setInterval(() => res.write("x"), 20);
    req.socket.on("close", () => clearInterval(timer));
  };
  const started = performance.now();
  await expect(
    safeFetch(url, init, { ...deps, timeoutMs: 300 }),
  ).rejects.toMatchObject({ code: "timeout" });
  expect(performance.now() - started).toBeLessThan(2000);
  clearInterval(timer);
});
test("does not trust a lying Content-Length", async () => {
  const raw = createTlsServer({ key, cert }, (socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      const mode = modes.shift();
      if (mode === "huge")
        socket.end("HTTP/1.1 200 OK\r\nContent-Length: 99999999\r\n\r\nabc");
      else if (mode === "short")
        socket.end("HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nabc");
      else
        socket.end(
          `HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\nabcd${"x".repeat(300 * 1024)}`,
        );
    });
  });
  const modes = ["huge", "short", "understated"];
  await new Promise<void>((r) => raw.listen(0, "127.0.0.1", r));
  const endpoint = `https://endpoint.invalid:${(raw.address() as AddressInfo).port}/`;
  try {
    await expect(safeFetch(endpoint, init, deps)).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(safeFetch(endpoint, init, deps)).rejects.toMatchObject({
      code: "upstream",
    });
    const res = await safeFetch(endpoint, init, deps).catch(() => null);
    if (res)
      expect((await res.arrayBuffer()).byteLength).toBeLessThanOrEqual(4);
  } finally {
    raw.close();
  }
});
test("keeps CRLF in the model, key, and URL out of the request", async () => {
  const seen: { url?: string; headers: string[]; body: string }[] = [];
  handle = (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({
        url: req.url,
        headers: Object.keys(req.headers),
        body: Buffer.concat(chunks).toString(),
      });
      res.end("ok");
    });
  };
  const resolve = mock(deps.resolve);
  for (const bad of [
    "key\r\nX-Injected: 1",
    "key\nX-Injected: 1",
    "key\0",
    "kéy",
    "",
    " ",
  ])
    await expect(
      safeFetch(url, { key: bad, body: "{}" }, { ...deps, resolve }),
    ).rejects.toThrow();
  for (const raw of [
    `${url}/a\r\nX-Injected: 1`,
    `${url}/a\nX-Injected: 1`,
    `${url}/a\u0085b`,
    `${url}/a\u2028b`,
    `${url} HTTP/1.1\r\nX-Injected: 1`,
    `${url}/a b`,
  ])
    await expect(
      safeFetch(raw, init, { ...deps, resolve }),
      JSON.stringify(raw),
    ).rejects.toMatchObject({ code: "invalid_url" });
  expect(resolve).not.toHaveBeenCalled();
  expect(seen).toEqual([]);
  const res = await callCustomEndpoint(
    {
      provider: "custom",
      baseUrl: `${url}/a%0d%0aX-Injected:%201`,
      key: init.key,
      model: "m\r\nX-Injected: 1\n\u2028",
    },
    { messages: [] },
    deps,
  );
  expect(await res.text()).toBe("ok");
  expect(seen).toHaveLength(1);
  expect(seen[0].url).toBe("/v1/a%0d%0aX-Injected:%201/chat/completions");
  expect(seen[0].headers).not.toContain("x-injected");
  expect(JSON.parse(seen[0].body).model).toBe("m\r\nX-Injected: 1\n\u2028");
});
test("never connects to an address other than the pinned one", async () => {
  const v6 = createServer({ key, cert }, (_req, res) => {
    res.end("reached the second answer");
  });
  try {
    await new Promise<void>((ok, fail) => {
      v6.once("error", fail);
      v6.listen(0, "::1", ok);
    });
    // Nothing listens on 127.0.0.1:port; only ::1:port answers. The host
    // endpoint.invalid cannot resolve, so success would need a second lookup
    // or a happy-eyeballs fallback to another answer.
    const endpoint = `https://endpoint.invalid:${(v6.address() as AddressInfo).port}/`;
    const resolve = mock(async () => [
      local,
      { address: "::1", family: 6 },
      publicIP,
    ]);
    await expect(
      safeFetch(endpoint, init, { ...deps, resolve }),
    ).rejects.toMatchObject({ code: "upstream" });
    expect(resolve).toHaveBeenCalledTimes(1);
  } finally {
    v6.closeAllConnections();
    v6.close();
  }
});

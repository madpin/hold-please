// DNS validation and pinned HTTPS transport for custom completions.

import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { addressFamily, EndpointError, parseEndpointUrl } from "./ssrf";

const LIMIT = 256 * 1024;
type Answer = { address: string; family: number };
export type EndpointDeps = {
  resolve?: (hostname: string) => Promise<Answer[]>;
  allowPrivateLlmHosts?: boolean;
  timeoutMs?: number;
  ca?: string;
};

export async function validateEndpoint(
  input: string,
  deps: EndpointDeps = {},
  signal = AbortSignal.timeout(deps.timeoutMs ?? 30000),
) {
  const url = parseEndpointUrl(input, deps.allowPrivateLlmHosts);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(hostname))
    return {
      url,
      address: hostname,
      family: addressFamily(hostname, deps.allowPrivateLlmHosts),
    };
  let onAbort = () => {};
  try {
    const deadline = new Promise<never>((_, reject) => {
      onAbort = () => reject(new EndpointError("timeout"));
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    const answers = await Promise.race([
      deadline,
      deps.resolve ? deps.resolve(hostname) : lookup(hostname, { all: true }),
    ]);
    if (!answers.length || answers.length > 64)
      throw new EndpointError("dns_failed");
    for (const answer of answers) {
      if (
        !isIP(answer.address) ||
        isIP(answer.address) !== answer.family ||
        answer.address.includes("%")
      )
        throw new EndpointError("dns_failed");
      addressFamily(answer.address, deps.allowPrivateLlmHosts);
    }
    const { address, family } = answers[0];
    return { url, address, family };
  } catch (e) {
    if (e instanceof EndpointError) throw e;
    throw new EndpointError("dns_failed");
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export function validEndpointKey(key: string) {
  return (
    key.trim().length > 0 && key.length <= 512 && !/[^\x20-\x7e]/.test(key)
  );
}

export async function safeFetch(
  input: string,
  init: { key: string; body: string },
  deps: EndpointDeps = {},
  suffix: "" | "/chat/completions" = "",
): Promise<Response> {
  if (!validEndpointKey(init.key)) throw new EndpointError("upstream");
  if (Buffer.byteLength(init.body) > LIMIT)
    throw new EndpointError("too_large");
  const signal = AbortSignal.timeout(deps.timeoutMs ?? 30000);
  const { url, address, family } = await validateEndpoint(input, deps, signal);
  if (suffix) url.pathname = url.pathname.replace(/\/+$/, "") + suffix;
  try {
    return await new Promise<Response>((resolve, reject) => {
      const req = request(
        url,
        {
          method: "POST",
          agent: false,
          ca: deps.ca,
          rejectUnauthorized: true,
          signal,
          lookup: (_name, options, callback) =>
            options.all
              ? callback(null, [{ address, family }])
              : callback(null, address, family),
          headers: {
            Authorization: `Bearer ${init.key}`,
            "Content-Type": "application/json",
            "Accept-Encoding": "identity",
            "Content-Length": Buffer.byteLength(init.body),
          },
        },
        (res) => {
          function fail(code: EndpointError["code"]) {
            reject(new EndpointError(code));
            res.destroy();
            req.destroy();
          }
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400) return fail("redirect");
          if (status < 200 || status > 599 || (status >= 400 && !suffix))
            return fail("upstream");
          if (Number(res.headers["content-length"]) > LIMIT)
            return fail("too_large");
          // Refuse unsolicited encodings before any decompression can expand them.
          if (
            res.headers["content-encoding"] &&
            res.headers["content-encoding"] !== "identity"
          )
            return fail("upstream");
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > LIMIT) return fail("too_large");
            chunks.push(chunk);
          });
          res.on("error", () => reject(new EndpointError("upstream")));
          res.on("close", () => {
            if (!res.complete) reject(new EndpointError("upstream"));
          });
          res.on("end", () =>
            resolve(
              new Response(
                status === 204 || status === 205 ? null : Buffer.concat(chunks),
                {
                  status,
                  headers: res.headers["retry-after"]
                    ? { "Retry-After": res.headers["retry-after"] }
                    : {},
                },
              ),
            ),
          );
        },
      );
      req.on("upgrade", (_res, socket) => {
        socket.destroy();
        reject(new EndpointError("upstream"));
      });
      req.on("error", () => reject(new EndpointError("upstream")));
      req.end(init.body);
    });
  } catch (e) {
    if (signal.aborted) throw new EndpointError("timeout");
    throw e instanceof EndpointError ? e : new EndpointError("upstream");
  }
}

export function callCustomEndpoint(
  session: { baseUrl?: string; key: string; model: string; provider: string },
  payload: Record<string, unknown>,
  deps: EndpointDeps = {},
) {
  if (session.provider !== "custom" || !session.baseUrl)
    throw new EndpointError("invalid_url");
  return safeFetch(
    session.baseUrl,
    {
      key: session.key,
      body: JSON.stringify({ ...payload, model: session.model }),
    },
    deps,
    "/chat/completions",
  );
}

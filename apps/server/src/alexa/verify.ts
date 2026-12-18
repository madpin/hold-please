// Verification of Alexa request envelopes and their certificate chains.
import { verify, X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";
import { z } from "zod";
import type { ExchangeFetch } from "../llm/exchange";
import { boundedBytes, boundedText } from "../nl/body";

const application = z
  .object({ applicationId: z.string().optional() })
  .optional();
const slot = z.object({
  value: z.string().optional(),
  resolutions: z
    .object({
      resolutionsPerAuthority: z.array(
        z.object({
          status: z.object({ code: z.string() }),
          values: z
            .array(z.object({ value: z.object({ id: z.string().optional() }) }))
            .optional(),
        }),
      ),
    })
    .optional(),
});
export const envelope = z.object({
  context: z
    .object({
      System: z.object({ application }).optional(),
      AudioPlayer: z.object({ token: z.string().optional() }).optional(),
    })
    .optional(),
  session: z.object({ application }).optional(),
  request: z.object({
    type: z.string(),
    timestamp: z.string(),
    locale: z.string().optional(),
    token: z.string().optional(),
    currentPlaybackState: z.object({ token: z.string().optional() }).optional(),
    error: z.object({ type: z.string().optional() }).optional(),
    intent: z
      .object({
        name: z.string(),
        slots: z.record(z.string(), slot).optional(),
      })
      .optional(),
  }),
});
export type Envelope = z.infer<typeof envelope>;
export type VerificationDeps = {
  fetch?: ExchangeFetch;
  roots?: readonly string[];
  now?: () => number;
};
export class Rejection extends Error {
  constructor(
    readonly status: 400 | 403 | 413,
    readonly reason: string,
  ) {
    super(reason);
  }
}
function reject(status: 400 | 403 | 413, reason: string): never {
  throw new Rejection(status, reason);
}
function certUrl(raw: string) {
  const url = URL.parse(raw);
  if (url) {
    url.pathname = url.pathname.replace(/\/{2,}/g, "/");
    url.hash = "";
  }
  if (
    !url ||
    !/^https:\/\/s3\.amazonaws\.com(?::443)?\//i.test(raw) ||
    /[%\\\s]/.test(raw) ||
    url.hostname !== "s3.amazonaws.com" ||
    !url.pathname.startsWith("/echo.api/") ||
    url.search
  )
    reject(403, "cert_url");
  return url.href;
}
const MAX_BODY = 16 * 1024,
  MAX_CHAIN = 8,
  CACHE_SIZE = 16,
  FAILURE_TTL = 60000,
  FAILURE_SIZE = 64;
export function createVerifier(skillId: string, deps: VerificationDeps = {}) {
  const now = deps.now ?? Date.now;
  const roots = (deps.roots ?? rootCertificates).map(
    (p) => new X509Certificate(p),
  );
  const cache = new Map<string, { leaf: X509Certificate; expires: number }>();
  function valid(cert: X509Certificate) {
    return (
      Date.parse(cert.validFrom) <= now() && now() < Date.parse(cert.validTo)
    );
  }
  // Failed downloads are remembered briefly so unsigned POSTs cannot make the
  // server fetch the same URL over and over.
  const failures = new Map<string, { expires: number; rejection: Rejection }>();
  async function certificate(url: string) {
    const hit = cache.get(url);
    if (hit && now() < hit.expires && valid(hit.leaf)) return hit.leaf;
    const failed = failures.get(url);
    if (failed && now() < failed.expires) throw failed.rejection;
    failures.delete(url);
    try {
      return await download(url);
    } catch (e) {
      const rejection =
        e instanceof Rejection ? e : new Rejection(403, "certificate");
      if (failures.size >= FAILURE_SIZE)
        failures.delete(failures.keys().next().value as string);
      failures.set(url, { expires: now() + FAILURE_TTL, rejection });
      throw rejection;
    }
  }
  async function download(url: string) {
    const response = await (deps.fetch ?? fetch)(url, {
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    if (
      !response.ok ||
      response.redirected ||
      Number(response.headers.get("content-length")) > 65536
    )
      reject(403, "cert_download");
    const pem = await boundedText(response.body, 65536);
    const blocks = pem.match(
      /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,
    );
    if (!blocks?.length || blocks.length > MAX_CHAIN) reject(403, "cert_chain");
    const chain = blocks.map((p) => new X509Certificate(p));
    const leaf = chain[0];
    if (
      !chain.every(valid) ||
      leaf.ca ||
      leaf.publicKey.asymmetricKeyType !== "rsa" ||
      leaf.checkHost("echo-api.amazon.com", {
        subject: "never",
        wildcards: false,
      }) !== "echo-api.amazon.com"
    )
      reject(403, "cert_leaf");
    // Walk up from the leaf until a certificate is anchored in the root store.
    // Amazon's chains end in a cross-signed Starfield certificate whose
    // self-signed twin is the store entry, so the last element need not be a root.
    const anchored = (c: X509Certificate) =>
      roots.find(
        (r) =>
          r.ca &&
          valid(r) &&
          (c.raw.equals(r.raw) || (c.checkIssued(r) && c.verify(r.publicKey))),
      );
    let current = leaf;
    let root = anchored(current);
    for (let i = 1; !root; i++) {
      const issuer = chain[i];
      if (
        !issuer?.ca ||
        !current.checkIssued(issuer) ||
        !current.verify(issuer.publicKey)
      )
        reject(403, "cert_chain");
      current = issuer;
      root = anchored(current);
    }
    if (!root) reject(403, "cert_chain");
    if (cache.size >= CACHE_SIZE)
      cache.delete(cache.keys().next().value as string);
    cache.set(url, {
      leaf,
      expires: Math.min(
        now() + 3600000,
        ...[...chain, root].map((c) => Date.parse(c.validTo)),
      ),
    });
    return leaf;
  }
  return async (request: Request) => {
    const url = request.headers.get("SignatureCertChainUrl");
    const modern = request.headers.get("Signature-256");
    const signature = modern ?? request.headers.get("Signature");
    if (!url || signature === null) reject(400, "headers");
    const href = certUrl(url);
    if (
      !signature ||
      signature.length > 2048 ||
      Buffer.from(signature, "base64").toString("base64") !== signature
    )
      reject(403, "signature");
    if (Number(request.headers.get("content-length")) > MAX_BODY)
      reject(413, "body_size");
    const bytes = await boundedBytes(request.body, MAX_BODY).catch((e) =>
      reject(
        e instanceof RangeError ? 413 : 400,
        e instanceof RangeError ? "body_size" : "body",
      ),
    );
    try {
      const leaf = await certificate(href);
      if (
        !verify(
          modern === null ? "RSA-SHA1" : "RSA-SHA256",
          bytes,
          leaf.publicKey,
          Buffer.from(signature, "base64"),
        )
      )
        reject(403, "signature");
    } catch (e) {
      if (e instanceof Rejection) throw e;
      reject(403, "certificate");
    }
    let json: unknown;
    try {
      json = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
    } catch {
      reject(400, "json");
    }
    const parsed = envelope.safeParse(json);
    if (!parsed.success) reject(400, "envelope");
    const data = parsed.data;
    const time = Date.parse(data.request.timestamp);
    if (
      !z.iso.datetime({ offset: true }).safeParse(data.request.timestamp)
        .success ||
      !Number.isFinite(time) ||
      Math.abs(now() - time) > 150000
    )
      reject(400, "timestamp");
    if (
      data.context?.System?.application?.applicationId !== skillId ||
      (data.session && data.session.application?.applicationId !== skillId)
    )
      reject(403, "application");
    return data;
  };
}

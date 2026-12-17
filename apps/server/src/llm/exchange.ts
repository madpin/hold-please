// OpenRouter PKCE request validation and key exchange.

import { z } from "zod";

export const exchangeRequest = z.strictObject({
  code: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[A-Za-z0-9._~-]+$/),
  verifier: z
    .string()
    .min(43)
    .max(128)
    .regex(/^[A-Za-z0-9._~-]+$/),
});
export type ExchangeFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;
const KEYS_URL = "https://openrouter.ai/api/v1/auth/keys";
const responseSchema = z.object({ key: z.string() });

export async function exchangeKey(
  input: z.infer<typeof exchangeRequest>,
  fetcher: ExchangeFetch,
  timeoutMs: number,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(KEYS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: controller.signal,
      body: JSON.stringify({
        code: input.code,
        code_verifier: input.verifier,
        code_challenge_method: "S256",
      }),
    });
    if (
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 429
    )
      return null;
    if (!response.ok || response.redirected || !response.body)
      throw new Error("Invalid upstream response");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) throw new Error("Upstream response exceeds limit");
      chunks.push(value);
    }
    return responseSchema.parse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    ).key;
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

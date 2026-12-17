// Authenticated LLM session cookies.

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { z } from "zod";

const MAX_AGE = 30 * 86400;
const MAX_VALUE = 4000;
export class SessionTooLarge extends Error {}
const AAD = Buffer.from("hp_llm.v1");
const session = z
  .strictObject({
    provider: z.enum(["openrouter", "custom"]),
    baseUrl: z.string().url().optional(),
    model: z.string().min(1).max(200),
    mode: z
      .enum(["json_schema", "json_object", "prompt"])
      .default("json_schema"),
    key: z
      .string()
      .min(1)
      .max(512)
      .regex(/^\P{Cc}+$/u),
    iat: z.number().int().nonnegative(),
  })
  .refine(
    (value) => value.provider !== "custom" || value.baseUrl !== undefined,
  );

function validValue(value: string) {
  return (
    value.length > 0 &&
    value.length <= MAX_VALUE &&
    !/[^A-Za-z0-9_-]/.test(value)
  );
}

export function createSessionCookies(
  secret: string,
  publicUrl: URL,
  now = Date.now,
) {
  const secretBytes = Buffer.from(secret, "base64");
  if (secretBytes.length !== 32) throw new Error("SECRET must be 32 bytes");
  const key = Buffer.from(
    hkdfSync("sha256", secretBytes, "", "hold-please/hp_llm/v1", 32),
  );
  const attrs = `HttpOnly;${publicUrl.protocol === "https:" ? " Secure;" : ""} SameSite=Lax; Path=/api`;

  return {
    sealSession(input: z.input<typeof session>) {
      const parsed = session.safeParse(input);
      if (!parsed.success) throw new Error("Invalid LLM session");
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, nonce, {
        authTagLength: 16,
      });
      cipher.setAAD(AAD);
      const value = Buffer.concat([
        nonce,
        cipher.update(JSON.stringify(parsed.data), "utf8"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64url");
      if (!validValue(value))
        throw new SessionTooLarge("LLM session exceeds cookie limit");
      return value;
    },
    openSession(cookieHeader?: string | null) {
      const matches = cookieHeader
        ?.split(";")
        .map((part) => part.trim())
        .filter((part) => part.startsWith("hp_llm="));
      if (matches?.length !== 1) return null;
      const value = matches[0].slice(7);
      if (!validValue(value)) return null;
      try {
        const bytes = Buffer.from(value, "base64url");
        if (bytes.length <= 28 || bytes.toString("base64url") !== value)
          return null;
        const cipher = createDecipheriv(
          "aes-256-gcm",
          key,
          bytes.subarray(0, 12),
          { authTagLength: 16 },
        );
        cipher.setAAD(AAD);
        cipher.setAuthTag(bytes.subarray(-16));
        const plain = Buffer.concat([
          cipher.update(bytes.subarray(12, -16)),
          cipher.final(),
        ]);
        const parsed = session.safeParse(JSON.parse(plain.toString("utf8")));
        const time = Math.floor(now() / 1000);
        if (
          !parsed.success ||
          parsed.data.iat < time - MAX_AGE ||
          parsed.data.iat > time + 60
        )
          return null;
        return parsed.data;
      } catch {
        return null;
      }
    },
    setCookie(value: string) {
      if (!validValue(value)) throw new Error("Invalid LLM cookie value");
      return `hp_llm=${value}; ${attrs}; Max-Age=${MAX_AGE}`;
    },
    clearCookie() {
      return `hp_llm=; ${attrs}; Max-Age=0`;
    },
  };
}

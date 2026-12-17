// Tests for LLM session encryption, validation, and cookie attributes.

import { expect, test } from "bun:test";
import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import { createSessionCookies } from "./cookie";

const secret = Buffer.alloc(32, 1).toString("base64");
const url = new URL("https://example.test");
const time = 3_000_000;
const cookies = createSessionCookies(secret, url, () => time * 1000);
const input = {
  provider: "openrouter",
  model: "test",
  key: "private",
  iat: time,
} as const;

test("round trips amid other cookies and uses fresh nonces", () => {
  const value = cookies.sealSession(input);
  expect(cookies.sealSession(input)).not.toBe(value);
  expect(cookies.openSession(`a=1; hp_llm=${value}; b=2`)).toEqual({
    ...input,
    mode: "json_schema",
  });
  for (const other of ["invalid", value])
    expect(cookies.openSession(`hp_llm=${value}; hp_llm=${other}`)).toBeNull();
  expect(
    createSessionCookies(
      Buffer.alloc(32, 2).toString("base64"),
      url,
      () => time * 1000,
    ).openSession(`hp_llm=${value}`),
  ).toBeNull();
});

test("rejects altered nonce, ciphertext, tag and malformed encodings", () => {
  const value = cookies.sealSession(input);
  for (const offset of [0, 12, -1]) {
    const bytes = Buffer.from(value, "base64url");
    const i = offset < 0 ? bytes.length - 1 : offset;
    bytes[i] ^= 1;
    expect(
      cookies.openSession(`hp_llm=${bytes.toString("base64url")}`),
    ).toBeNull();
  }
  for (const bad of [
    "",
    value.slice(0, -8),
    value.slice(0, 12),
    `${value}=`,
    "a".repeat(4001),
  ])
    expect(cookies.openSession(`hp_llm=${bad}`)).toBeNull();
});

test("enforces session lifetime", () => {
  for (const iat of [time - 2592001, time + 61])
    expect(
      cookies.openSession(`hp_llm=${cookies.sealSession({ ...input, iat })}`),
    ).toBeNull();
});

test("requires the session purpose, AAD and payload schema", () => {
  function encode(payload: unknown, info: string, aad: string) {
    const key = Buffer.from(
      hkdfSync("sha256", Buffer.from(secret, "base64"), "", info, 32),
    );
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(aad));
    return (
      "hp_llm=" +
      Buffer.concat([
        nonce,
        cipher.update(JSON.stringify(payload)),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64url")
    );
  }
  const info = "hold-please/hp_llm/v1";
  expect(cookies.openSession(encode(input, info, "other"))).toBeNull();
  expect(cookies.openSession(encode(input, "other", "hp_llm.v1"))).toBeNull();
  for (const fields of [
    { key: "a\n" },
    { key: "a".repeat(513) },
    { provider: "custom" },
    { mode: "other" },
    { model: "m".repeat(201) },
    { iat: "1" },
  ])
    expect(
      cookies.openSession(encode({ ...input, ...fields }, info, "hp_llm.v1")),
    ).toBeNull();
});

test("scopes issuance and deletion to the API and transport", () => {
  for (const protocol of ["https", "http"]) {
    const jar = createSessionCookies(
      secret,
      new URL(`${protocol}://localhost`),
    );
    const attrs =
      "HttpOnly; " +
      (protocol === "https" ? "Secure; " : "") +
      "SameSite=Lax; Path=/api";
    expect(jar.setCookie("abc")).toBe(`hp_llm=abc; ${attrs}; Max-Age=2592000`);
    expect(jar.clearCookie()).toBe(`hp_llm=; ${attrs}; Max-Age=0`);
    expect(() => jar.setCookie("abc\r\nSet-Cookie: x=1")).toThrow();
  }
});

test("rejects a secret that is not 32 bytes", () => {
  expect(() =>
    createSessionCookies(Buffer.alloc(16).toString("base64"), url),
  ).toThrow();
});

test("treats a truncated or lengthened tag as invalid", () => {
  const bytes = Buffer.from(cookies.sealSession(input), "base64url");
  for (const forged of [
    bytes.subarray(0, -4),
    Buffer.concat([bytes, Buffer.alloc(4)]),
  ])
    expect(
      cookies.openSession(`hp_llm=${forged.toString("base64url")}`),
    ).toBeNull();
});

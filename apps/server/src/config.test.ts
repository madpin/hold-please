// Tests for the server environment and data directory.

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configWarnings, parseConfig, prepareDataDir } from "./config";

describe("parseConfig", () => {
  const validSecret = Buffer.alloc(32, 1).toString("base64");

  test("uses local defaults and a generated 32-byte secret", () => {
    const config = parseConfig({});
    expect(config.llmFallbackDaily).toBe(40);
    expect(config.llmModels).toEqual([
      "nvidia/nemotron-3.5-super-vl:free",
      "z-ai/glm-5.3:free",
      "google/gemma-4-31b-it:free",
      "openrouter/free",
    ]);
    expect(config.allowPrivateLlmHosts).toBe(false);
    expect(config.openrouterApiKey).toBeUndefined();
    expect(config.maxRenders).toBe(2);
    expect(config.maxListeners).toBe(50);
    expect(config.port).toBe(3000);
    expect(config.trustProxyHops).toBe(1);
    expect(config.dataDir).toBe("/data");
    expect(config.publicUrl.href).toBe("http://localhost:3000/");
    expect(config.nodeEnv).toBe("development");
    expect(Buffer.from(config.secret, "base64")).toHaveLength(32);
    expect(config.secretGenerated).toBe(true);
    expect(parseConfig({}).secret).not.toBe(config.secret);
  });

  test("warns about a generated secret and an http PUBLIC_URL in production", () => {
    expect(configWarnings(parseConfig({}))).toEqual([
      expect.stringContaining("SECRET is not set"),
    ]);
    expect(configWarnings(parseConfig({ SECRET: validSecret }))).toEqual([]);
    const production = {
      NODE_ENV: "production",
      SECRET: validSecret,
      PUBLIC_URL: "http://hold-please.example",
    };
    expect(configWarnings(parseConfig(production))).toEqual([
      expect.stringContaining("PUBLIC_URL uses http:"),
    ]);
    const https = { ...production, PUBLIC_URL: "https://hold-please.example" };
    expect(configWarnings(parseConfig(https))).toEqual([]);
  });

  test("accepts production environment values", () => {
    const config = parseConfig({
      NODE_ENV: "production",
      PORT: "3100",
      MAX_RENDERS: "0",
      MAX_LISTENERS: "7",
      STREAM_OPUS: "0",
      TIMELINE_CACHE_ENTRIES: "16",
      TIMELINE_CACHE_BYTES: "0",
      TRUST_PROXY_HOPS: "2",
      DATA_DIR: "/mnt/data",
      PUBLIC_URL: "https://hold-please.madpin.dev",
      SECRET: validSecret,
      LLM_FALLBACK_DAILY: "0",
      LLM_MODELS: " one , , two, ",
      ALLOW_PRIVATE_LLM_HOSTS: "1",
      OPENROUTER_API_KEY: "test-key",
    });
    expect(config).toEqual({
      llmFallbackDaily: 0,
      llmModels: ["one", "two"],
      openrouterApiKey: "test-key",
      allowPrivateLlmHosts: true,
      nodeEnv: "production",
      port: 3100,
      maxRenders: 0,
      maxRenderUnits: 0,
      fire: false,
      maxListeners: 7,
      streamOpus: false,
      timelineCacheEntries: 16,
      timelineCacheBytes: 0,
      trustProxyHops: 2,
      dataDir: "/mnt/data",
      publicUrl: new URL("https://hold-please.madpin.dev"),
      secret: validSecret,
      secretGenerated: false,
    });
  });

  test.each(["", "0", "65536", "1.5", "3e3", "3000 ", "foo"])(
    "rejects PORT %j",
    (port) => {
      expect(() => parseConfig({ PORT: port })).toThrow("PORT");
    },
  );

  test.each(["", "-1", "1.5", "1e2", " 1", "9007199254740992"])(
    "rejects TRUST_PROXY_HOPS %j",
    (hops) =>
      expect(() => parseConfig({ TRUST_PROXY_HOPS: hops })).toThrow(
        "TRUST_PROXY_HOPS",
      ),
  );

  test("rejects unusable model lists and invalid private-host flags", () => {
    for (const list of [" , ", "m".repeat(201)])
      expect(() => parseConfig({ LLM_MODELS: list })).toThrow("LLM_MODELS");
    expect(() => parseConfig({ ALLOW_PRIVATE_LLM_HOSTS: "true" })).toThrow(
      "ALLOW_PRIVATE_LLM_HOSTS",
    );
  });

  test.each(["", "-1", "3.5", "1e2", "9007199254740992"])(
    "rejects daily quota %j",
    (value) => {
      expect(() => parseConfig({ LLM_FALLBACK_DAILY: value })).toThrow(
        "LLM_FALLBACK_DAILY",
      );
    },
  );

  test.each(["MAX_RENDERS", "MAX_RENDER_UNITS", "MAX_LISTENERS"])(
    "validates %s",
    (key) => {
      for (const value of ["", "-1", "1.5", "1e2", "9007199254740992"])
        expect(() => parseConfig({ [key]: value })).toThrow(key);
    },
  );

  test("FIRE_ENABLED defaults to off and accepts only 0 or 1", () => {
    expect(parseConfig({}).fire).toBe(false);
    expect(parseConfig({ FIRE_ENABLED: "0" }).fire).toBe(false);
    expect(parseConfig({ FIRE_ENABLED: "1" }).fire).toBe(true);
    for (const value of ["", "true", "2", " 1", "yes"])
      expect(() => parseConfig({ FIRE_ENABLED: value })).toThrow(
        "FIRE_ENABLED",
      );
  });

  test("MAX_RENDER_UNITS follows MAX_RENDERS unless set", () => {
    expect(parseConfig({}).maxRenderUnits).toBe(2);
    expect(parseConfig({ MAX_RENDERS: "5" }).maxRenderUnits).toBe(5);
    expect(
      parseConfig({ MAX_RENDERS: "5", MAX_RENDER_UNITS: "3" }).maxRenderUnits,
    ).toBe(3);
    expect(parseConfig({ MAX_RENDER_UNITS: "3" }).maxRenders).toBe(2);
  });

  test("accepts zero trusted proxies", () => {
    expect(parseConfig({ TRUST_PROXY_HOPS: "0" }).trustProxyHops).toBe(0);
  });

  test.each([
    "ftp://example.com",
    "example.com",
    "https://u:p@example.com",
    "",
  ])("rejects PUBLIC_URL %j", (publicUrl) => {
    expect(() => parseConfig({ PUBLIC_URL: publicUrl })).toThrow("PUBLIC_URL");
  });

  test("requires both PUBLIC_URL and SECRET in production", () => {
    expect(() =>
      parseConfig({ NODE_ENV: "production", SECRET: validSecret }),
    ).toThrow("PUBLIC_URL");
    expect(() =>
      parseConfig({
        NODE_ENV: "production",
        PUBLIC_URL: "https://example.com",
      }),
    ).toThrow("SECRET");
  });

  test("validation messages omit secret values", () => {
    const invalidSecret = "sensitive-invalid-value";
    expect(() => parseConfig({ SECRET: invalidSecret })).toThrow(
      /^SECRET must be a base64-encoded 32-byte key$/,
    );
  });

  test("rejects an empty data directory and an unknown environment", () => {
    expect(() => parseConfig({ DATA_DIR: "" })).toThrow("DATA_DIR");
    expect(() => parseConfig({ NODE_ENV: "staging" })).toThrow("NODE_ENV");
  });
});

test("prepareDataDir creates missing directories and leaves existing files intact", async () => {
  const temp = await mkdtemp(join(tmpdir(), "hold-please-config-"));
  try {
    const data = join(temp, "new", "data");
    await prepareDataDir(data);
    expect(await readdir(data)).toEqual([]);

    await mkdir(join(data, "existing"));
    await prepareDataDir(data);
    expect(await readdir(data)).toEqual(["existing"]);

    const file = join(temp, "file");
    await writeFile(file, "");
    await expect(prepareDataDir(file)).rejects.toThrow(
      "DATA_DIR is not writable",
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

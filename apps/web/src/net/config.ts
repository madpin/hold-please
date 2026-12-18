// Server capabilities from GET /api/config, with a rain-only fallback.
import { z } from "zod";

export type Capabilities = {
  fire: boolean;
  layers: string[];
  sceneVersions: number[];
};

export const FALLBACK_CAPABILITIES: Readonly<Capabilities> = Object.freeze({
  fire: false,
  layers: ["rain"],
  sceneVersions: [1],
});

export const CONFIG_TIMEOUT_MS = 5000;

const configBody = z.object({
  fire: z.boolean(),
  layers: z.array(z.string()),
  sceneVersions: z.array(z.number().int()),
});

function fallback(): Capabilities {
  return {
    ...FALLBACK_CAPABILITIES,
    layers: [...FALLBACK_CAPABILITIES.layers],
    sceneVersions: [...FALLBACK_CAPABILITIES.sceneVersions],
  };
}

export async function fetchCapabilities(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = CONFIG_TIMEOUT_MS,
): Promise<Capabilities> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(undefined);
    }, timeoutMs);
  });
  try {
    const body = await Promise.race([
      (async () => {
        const response = await fetchImpl("/api/config", {
          method: "GET",
          mode: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return undefined;
        return (await response.json()) as unknown;
      })(),
      timeout,
    ]);
    const parsed = configBody.safeParse(body);
    return parsed.success ? parsed.data : fallback();
  } catch {
    return fallback();
  } finally {
    clearTimeout(timer);
  }
}

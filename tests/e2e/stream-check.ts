// Stream reading for the fire e2e: a deadline that covers the wait for headers, and the verdict on how a stream ended.
export type StreamInfo = {
  status: number;
  contentType: string;
  bytes: number;
  steadyPerSec: number;
  // The server closed the stream before the read window elapsed.
  endedEarly: boolean;
  // The read failed for a reason other than the window ending.
  error?: string;
};

export const HEADERS_TIMEOUT_MS = 15_000;

// Throws when a stream that answered 200 did not stay open for the whole window.
export function assertStreamStayedOpen(info: StreamInfo, windowMs: number) {
  if (info.error) throw new Error(`stream read failed: ${info.error}`);
  if (info.endedEarly)
    throw new Error(
      `stream ended early after ${info.bytes} bytes, before ${windowMs / 1000} s`,
    );
}

export async function readStream(
  url: string,
  ms: number,
  headersTimeoutMs = HEADERS_TIMEOUT_MS,
): Promise<StreamInfo> {
  const controller = new AbortController();
  const headersTimer = setTimeout(() => controller.abort(), headersTimeoutMs);
  let response: Response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } catch (error) {
    throw new Error(
      controller.signal.aborted
        ? `no response headers within ${headersTimeoutMs / 1000} s`
        : `request failed: ${error instanceof Error ? error.message : error}`,
    );
  } finally {
    clearTimeout(headersTimer);
  }
  const info: StreamInfo = {
    status: response.status,
    contentType: response.headers.get("content-type") ?? "",
    bytes: 0,
    steadyPerSec: 0,
    endedEarly: false,
  };
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return info;
  }
  const start = performance.now();
  let windowElapsed = false;
  const timer = setTimeout(() => {
    windowElapsed = true;
    controller.abort();
  }, ms);
  let steady = 0;
  try {
    const reader = response.body.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        info.endedEarly = !windowElapsed;
        break;
      }
      info.bytes += chunk.value.byteLength;
      if (performance.now() - start >= 2000) steady += chunk.value.byteLength;
    }
  } catch (error) {
    if (!windowElapsed)
      info.error = error instanceof Error ? error.message : String(error);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  info.steadyPerSec = steady / Math.max(0.5, (ms - 2000) / 1000);
  return info;
}

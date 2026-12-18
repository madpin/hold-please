// Bounded UTF-8 reads for prompt and completion bodies.
export async function boundedBytes(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
) {
  const reader = body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > limit) {
        void reader.cancel().catch(() => {});
        throw new RangeError("Body too large");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  } finally {
    reader.releaseLock();
  }
}

export async function boundedText(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
) {
  return (await boundedBytes(body, limit)).toString("utf8");
}

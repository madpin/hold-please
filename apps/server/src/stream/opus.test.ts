// Opus backend and PCM framing checks.
import { expect, test } from "bun:test";
import { Decoder } from "@evan/opus";
import { createOpusEncoder, OpusFramer } from "./opus";

function unavailable(): never {
  throw new Error("Primary load failed");
}

test.each([
  ["@evan/opus", undefined],
  ["opusscript fallback", unavailable],
] as const)(
  "%s encodes 20 ms stereo packets and releases its encoder",
  (_, load) => {
    const encoder = createOpusEncoder(load);
    expect(encoder.lookahead).toBe(312);
    const decoder = new Decoder({ channels: 2, sample_rate: 48000 });
    const quiet = new Int16Array(1920);
    const tone = Int16Array.from(
      quiet,
      (_, i) =>
        Math.sin(Math.floor(i / 2) * ((2 * Math.PI * 1000) / 48000)) *
        (i % 2 ? 7500 : 14000),
    );
    expect(() => encoder.encode(tone.subarray(1))).toThrow(RangeError);
    const silent = encoder.encode(quiet);
    decoder.decode(silent);
    const packet = encoder.encode(tone);
    expect(packet.length).toBeGreaterThan(silent.length);
    expect(packet[0] & 0x04).toBe(0x04);
    const decoded = Buffer.from(decoder.decode(packet));
    expect(decoded.length).toBe(3840);
    expect(decoded.some((sample) => sample !== 0)).toBe(true);
    encoder.free();
    encoder.free();
    expect(() => encoder.encode(quiet)).toThrow("closed");
  },
);

test("PCM is rounded, clipped, interleaved and carried into the next write", () => {
  const encoded: Int16Array[] = [];
  const framer = new OpusFramer({
    lookahead: 312,
    encode: (pcm) => {
      encoded.push(pcm.slice());
      return new Uint8Array();
    },
    free() {},
  });
  const left = new Float32Array(959).fill(2);
  const right = new Float32Array(959).fill(-2);
  framer.write(left, right, () => true);
  expect(encoded).toHaveLength(0);
  framer.write(
    Float32Array.of(1.6 / 32768, 0),
    Float32Array.of(-1.6 / 32768, 0),
    () => true,
  );
  expect(encoded).toHaveLength(1);
  expect([...encoded[0].subarray(0, 2)]).toEqual([32767, -32768]);
  expect([...encoded[0].subarray(-2)]).toEqual([2, -2]);
});

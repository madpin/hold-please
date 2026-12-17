// Stereo Opus encoders and 20 ms PCM framing.
import type { Encoder } from "@evan/opus";
import type OpusScript from "opusscript";
import { SAMPLE_RATE } from "./mp3";

export const STREAM_OPUS_KBPS = 80;
export const OPUS_FRAME_SAMPLES = 960;
const COMPLEXITY = 9;

export interface OpusEncoder {
  readonly backend?: "@evan/opus" | "opusscript";
  readonly lookahead: number;
  encode(pcm: Int16Array): Uint8Array;
  free(): void;
}

export function createOpusEncoder(
  loadEvan: () => typeof import("@evan/opus") = () => require("@evan/opus"),
): OpusEncoder {
  try {
    let encoder: (Encoder & { drop?(): void }) | undefined =
      new (loadEvan().Encoder)({
        channels: 2,
        sample_rate: SAMPLE_RATE,
        application: "audio",
      });
    try {
      encoder.bitrate = STREAM_OPUS_KBPS * 1000;
      encoder.vbr = true;
      encoder.signal = "music";
      encoder.bandwidth = "fullband";
      encoder.complexity = COMPLEXITY;
      return {
        backend: "@evan/opus",
        lookahead: encoder.ctl(4027),
        encode(pcm) {
          if (!encoder) throw new Error("Encoder is closed");
          return encoder.encode(frameBytes(pcm));
        },
        free() {
          encoder?.drop?.();
          // The native binding releases its encoder when collected.
          encoder = undefined;
        },
      };
    } catch (error) {
      encoder.drop?.();
      throw error;
    }
  } catch {
    return createOpusScriptEncoder();
  }
}

function frameBytes(pcm: Int16Array) {
  if (pcm.length !== 2 * OPUS_FRAME_SAMPLES)
    throw new RangeError("Expected 960 interleaved stereo frames");
  return Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
}

function createOpusScriptEncoder(): OpusEncoder {
  const Script: typeof OpusScript = require("opusscript");
  let encoder: OpusScript | undefined = new Script(
    SAMPLE_RATE,
    2,
    Script.Application.AUDIO,
  );
  try {
    encoder.setBitrate(STREAM_OPUS_KBPS * 1000);
    encoder.encoderCTL(4006, 1); // VBR
    encoder.encoderCTL(4024, 3002); // Music
    encoder.encoderCTL(4008, 1105); // Fullband
    encoder.encoderCTL(4010, COMPLEXITY);
    return {
      backend: "opusscript",
      // OpusScript exposes set CTLs only. Libopus 1.4 audio mode at 48 kHz delays by 312 samples.
      lookahead: 312,
      encode(pcm) {
        if (!encoder) throw new Error("Encoder is closed");
        return encoder.encode(frameBytes(pcm), OPUS_FRAME_SAMPLES);
      },
      free() {
        encoder?.delete();
        encoder = undefined;
      },
    };
  } catch (error) {
    encoder.delete();
    throw error;
  }
}

function int16(sample: number) {
  return Math.max(-32768, Math.min(32767, Math.round(sample * 32768)));
}

export class OpusFramer {
  private pcm = new Int16Array(2 * OPUS_FRAME_SAMPLES);
  private filled = 0;

  constructor(private encoder: OpusEncoder) {}

  // Float32 codec input is untested. Convert the engine output to interleaved Int16.
  write(
    left: Float32Array,
    right: Float32Array,
    emit: (p: Uint8Array) => boolean,
  ) {
    for (let i = 0; i < left.length; i++) {
      this.pcm[this.filled++] = int16(left[i]);
      this.pcm[this.filled++] = int16(right[i]);
      if (this.filled === this.pcm.length) {
        this.filled = 0;
        if (!emit(this.encoder.encode(this.pcm))) return;
      }
    }
  }

  reset() {
    this.filled = 0;
  }
}

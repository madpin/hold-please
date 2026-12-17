// Stereo CBR MP3 framing and WASM encoder lifetime.
import {
  createMp3Encoder as loadEncoder,
  type WasmMediaEncoder,
} from "wasm-media-encoders";

export const SAMPLE_RATE = 48_000;
export const STREAM_MP3_KBPS = 128;
const FRAME_SAMPLES = 1152;
export const MP3_FRAME_BYTES = (144_000 * STREAM_MP3_KBPS) / SAMPLE_RATE;

export interface Mp3Encoder {
  encode(left: Float32Array, right: Float32Array): Uint8Array;
  flush(): Uint8Array;
}

class FramedEncoder implements Mp3Encoder {
  private readonly pcm = [
    new Float32Array(FRAME_SAMPLES),
    new Float32Array(FRAME_SAMPLES),
  ] as const;
  private filled = 0;
  private remainder: Uint8Array = new Uint8Array(0);

  constructor(private wasm: WasmMediaEncoder<"audio/mpeg"> | null) {}

  encode(left: Float32Array, right: Float32Array): Uint8Array {
    if (!this.wasm) throw new Error("Encoder is closed");
    if (left.length !== right.length)
      throw new RangeError("Channel lengths differ");
    const bytes = [this.remainder];
    for (let offset = 0; offset < left.length; ) {
      const n = Math.min(left.length - offset, FRAME_SAMPLES - this.filled);
      this.pcm[0].set(left.subarray(offset, offset + n), this.filled);
      this.pcm[1].set(right.subarray(offset, offset + n), this.filled);
      offset += n;
      this.filled += n;
      if (this.filled === FRAME_SAMPLES) {
        bytes.push(this.wasm.encode(this.pcm).slice());
        this.filled = 0;
      }
    }
    // LAME's bit reservoir can split a wire frame across calls. Ring entries must start on headers.
    const all = Buffer.concat(bytes);
    const end = all.length - (all.length % MP3_FRAME_BYTES);
    this.remainder = all.subarray(end);
    return all.subarray(0, end);
  }

  flush(): Uint8Array {
    if (!this.wasm) return new Uint8Array(0);
    const wasm = this.wasm;
    this.wasm = null;
    const tail = this.filled
      ? wasm.encode(this.pcm.map((ch) => ch.subarray(0, this.filled))).slice()
      : new Uint8Array(0);
    return Buffer.concat([this.remainder, tail, wasm.finalize()]);
  }
}

export async function createMp3Encoder(): Promise<Mp3Encoder> {
  const wasm = await loadEncoder();
  wasm.configure({
    channels: 2,
    sampleRate: SAMPLE_RATE,
    outputSampleRate: SAMPLE_RATE,
    bitrate: STREAM_MP3_KBPS,
  });
  return new FramedEncoder(wasm);
}

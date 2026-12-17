// Mono and stereo 16-bit PCM RIFF/WAV encoding.
export function writeWav(
  left: Float32Array,
  right: Float32Array | null,
  sampleRate: number,
): Uint8Array {
  const channels = right ? 2 : 1;
  const stride = 2 * channels;
  const size = left.length * stride;
  if ((right && left.length !== right.length) || size > 0xffffffff - 36) {
    throw new RangeError("Invalid WAV channel lengths");
  }
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate <= 0 ||
    sampleRate > 0x3fffffff
  ) {
    throw new RangeError("Invalid WAV sample rate");
  }
  const bytes = new Uint8Array(44 + size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x52494646); // RIFF
  view.setUint32(4, 36 + size, true);
  view.setUint32(8, 0x57415645); // WAVE
  view.setUint32(12, 0x666d7420); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * stride, true);
  view.setUint16(32, stride, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461); // data
  view.setUint32(40, size, true);
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + stride * i, pcm(left[i]), true);
    if (right) view.setInt16(46 + stride * i, pcm(right[i]), true);
  }
  return bytes;
}

function pcm(value: number): number {
  return Math.min(32767, Math.max(-32768, Math.round(value * 32768)));
}

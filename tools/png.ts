// Tiny PNG writer: RGB bitmap, 3x5 bitmap font and a viridis-like colormap.
import { deflateSync } from "node:zlib";

const GLYPHS: Record<string, string> = {
  "0": "111101101101111",
  "1": "010110010010111",
  "2": "111001111100111",
  "3": "111001111001111",
  "4": "101101111001001",
  "5": "111100111001111",
  "6": "111100111101111",
  "7": "111001010010010",
  "8": "111101111101111",
  "9": "111101111001111",
  ".": "000000000000010",
  "-": "000000111000000",
  " ": "000000000000000",
  H: "101101111101101",
  z: "111001010100111",
  d: "001001111101111",
  B: "110101110101110",
  k: "101101110101101",
  s: "011100010001110",
  m: "101111111101101",
  o: "010101101101010",
  f: "011100110100100",
  e: "111101111100111",
  q: "111101111001001",
  u: "101101101101111",
  n: "110101101101101",
  c: "011100100100011",
  y: "101101111001110",
  "/": "001001010100100",
};

export type Rgb = readonly [number, number, number];

const STOPS: Rgb[] = [
  [68, 1, 84],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [253, 231, 37],
];

/** Viridis-like colormap, t in 0..1. */
export function viridis(t: number): Rgb {
  const x = Math.max(0, Math.min(1, t)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x));
  const f = x - i;
  const mix = (c: number) =>
    Math.round(STOPS[i][c] * (1 - f) + STOPS[i + 1][c] * f);
  return [mix(0), mix(1), mix(2)];
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export class Bitmap {
  readonly data: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    background: Rgb = [16, 16, 20],
  ) {
    this.data = new Uint8Array(width * height * 3);
    this.rect(0, 0, width, height, background);
  }

  pixel(x: number, y: number, color: Rgb) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.data.set(color, (y * this.width + x) * 3);
  }

  rect(x: number, y: number, w: number, h: number, color: Rgb) {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.pixel(x + i, y + j, color);
  }

  text(
    x: number,
    y: number,
    label: string,
    scale = 2,
    color: Rgb = [220, 220, 220],
  ) {
    let cx = x;
    for (const ch of label) {
      const glyph = GLYPHS[ch] ?? GLYPHS[" "];
      for (let n = 0; n < 15; n++)
        if (glyph[n] === "1")
          this.rect(
            cx + (n % 3) * scale,
            y + Math.floor(n / 3) * scale,
            scale,
            scale,
            color,
          );
      cx += 4 * scale;
    }
  }

  textWidth(label: string, scale = 2) {
    return label.length * 4 * scale - scale;
  }

  png(): Uint8Array {
    const stride = this.width * 3;
    const raw = new Uint8Array((stride + 1) * this.height);
    for (let y = 0; y < this.height; y++)
      raw.set(
        this.data.subarray(y * stride, (y + 1) * stride),
        y * (stride + 1) + 1,
      );
    const chunk = (type: string, body: Uint8Array) => {
      const out = new Uint8Array(12 + body.length);
      const view = new DataView(out.buffer);
      view.setUint32(0, body.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(body, 8);
      view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
      return out;
    };
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, this.width);
    view.setUint32(4, this.height);
    header[8] = 8;
    header[9] = 2;
    const parts = [
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
      chunk("IHDR", header),
      chunk("IDAT", new Uint8Array(deflateSync(raw))),
      chunk("IEND", new Uint8Array(0)),
    ];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

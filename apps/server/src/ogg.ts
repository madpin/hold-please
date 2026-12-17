// Per-listener Ogg Opus headers, packet paging, and checksums.
import { randomBytes } from "node:crypto";
import { SAMPLE_RATE } from "./stream/mp3";
import { OPUS_FRAME_SAMPLES } from "./stream/opus";

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte << 24;
  for (let bit = 0; bit < 8; bit++)
    crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  return crc;
});

function checksum(bytes: Uint8Array) {
  let crc = 0;
  for (const byte of bytes) crc = (crc << 8) ^ crcTable[(crc >>> 24) ^ byte];
  return crc >>> 0;
}

export class OggOpusMuxer {
  private sequence = 0;
  private granule = 0n;
  private packets: Uint8Array[] = [];
  private ended = false;

  constructor(
    private preSkip: number,
    private serial = randomBytes(4).readUInt32LE(),
  ) {}

  headers() {
    const head = Buffer.alloc(19);
    head.write("OpusHead");
    head[8] = 1;
    head[9] = 2;
    head.writeUInt16LE(this.preSkip, 10);
    head.writeUInt32LE(SAMPLE_RATE, 12);

    const vendor = "hold-please";
    const tags = Buffer.alloc(16 + vendor.length);
    tags.write("OpusTags");
    tags.writeUInt32LE(vendor.length, 8);
    tags.write(vendor, 12);
    return [this.page([head], 2, 0n), this.page([tags], 0, 0n)];
  }

  write(packet: Uint8Array) {
    if (this.ended) throw new Error("Ogg stream is closed");
    // Retain a full page until another packet arrives so EOS can mark the last audio page.
    const page = this.packets.length === 5 ? this.audioPage(0) : undefined;
    this.packets.push(packet);
    return page;
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    return this.audioPage(4);
  }

  private audioPage(flags: number) {
    this.granule += BigInt(this.packets.length * OPUS_FRAME_SAMPLES);
    const page = this.page(
      this.packets,
      flags,
      this.packets.length ? this.granule : -1n,
    );
    this.packets = [];
    return page;
  }

  private page(packets: Uint8Array[], flags: number, granule: bigint) {
    const lacing: number[] = [];
    let payloadSize = 0;
    for (const packet of packets) {
      payloadSize += packet.length;
      for (let remaining = packet.length; remaining >= 255; remaining -= 255)
        lacing.push(255);
      lacing.push(packet.length % 255);
    }
    // Five 20 ms Opus packets fit on one page, so no page starts with a continuation.
    if (lacing.length > 255) throw new RangeError("Too many Ogg segments");
    const page = Buffer.alloc(27 + lacing.length + payloadSize);
    page.write("OggS");
    page[5] = flags;
    page.writeBigInt64LE(granule, 6);
    page.writeUInt32LE(this.serial, 14);
    page.writeUInt32LE(this.sequence++ >>> 0, 18);
    page[26] = lacing.length;
    page.set(lacing, 27);
    let offset = 27 + lacing.length;
    for (const packet of packets) {
      page.set(packet, offset);
      offset += packet.length;
    }
    page.writeUInt32LE(checksum(page), 22);
    return page;
  }
}

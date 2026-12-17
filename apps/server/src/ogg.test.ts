// Ogg page and packet parse-back checks.
import { expect, test } from "bun:test";
import { OggOpusMuxer } from "./ogg";

function parse(bytes: Uint8Array) {
  const page = Buffer.from(bytes);
  expect(page.toString("ascii", 0, 4)).toBe("OggS");
  expect(page[4]).toBe(0);
  const expectedCrc = page.readUInt32LE(22);
  page.writeUInt32LE(0, 22);
  let crc = 0;
  for (const byte of page) {
    crc ^= byte << 24;
    for (let i = 0; i < 8; i++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  }
  expect(crc >>> 0).toBe(expectedCrc);
  const lacing = [...page.subarray(27, 27 + page[26])];
  let start = 27 + lacing.length;
  let end = start;
  const packets: Buffer[] = [];
  for (const size of lacing) {
    end += size;
    if (size === 255) continue;
    packets.push(page.subarray(start, end));
    start = end;
  }
  expect(start).toBe(page.length);
  return {
    granule: page.readBigInt64LE(6),
    flags: page[5],
    serial: page.readUInt32LE(14),
    sequence: page.readUInt32LE(18),
    lacing,
    packets,
  };
}

test("Ogg headers, CRC, lacing, subscriber-relative granules and EOS parse back", () => {
  const muxer = new OggOpusMuxer(312, 0x1234);
  const pages = muxer.headers();
  const sample = [254, 255, 256, 510, 900].map((n, i) =>
    Buffer.alloc(n, i + 1),
  );
  for (const packet of [...sample, ...sample, sample[0]]) {
    const page = muxer.write(packet);
    if (page) pages.push(page);
  }
  const last = muxer.finish();
  if (last) pages.push(last);
  expect(muxer.finish()).toBeUndefined();
  const parsed = pages.map(parse);
  expect(parsed.map((p) => p.sequence)).toEqual([0, 1, 2, 3, 4]);
  expect(parsed.map((p) => p.flags)).toEqual([2, 0, 0, 0, 4]);
  expect(parsed.map((p) => p.granule)).toEqual([0n, 0n, 4800n, 9600n, 10560n]);
  expect(new Set(parsed.map((p) => p.serial))).toEqual(new Set([0x1234]));
  const [head] = parsed[0].packets;
  expect(head.toString("ascii", 0, 8)).toBe("OpusHead");
  expect([...head.subarray(8, 10)]).toEqual([1, 2]);
  expect(head.readUInt16LE(10)).toBe(312);
  expect(head.readUInt32LE(12)).toBe(48_000);
  expect([...head.subarray(16)]).toEqual([0, 0, 0]);
  const [tags] = parsed[1].packets;
  expect(tags.toString("ascii", 0, 8)).toBe("OpusTags");
  const vendorLength = tags.readUInt32LE(8);
  expect(tags.toString("ascii", 12, 12 + vendorLength)).toBe("hold-please");
  expect(tags.readUInt32LE(12 + vendorLength)).toBe(0);
  expect(parsed[2].lacing).toEqual([
    254, 255, 0, 255, 1, 255, 255, 0, 255, 255, 255, 135,
  ]);
  expect(parsed[2].packets).toEqual(sample);
  expect(parsed[3].packets).toEqual(sample);
  expect(parsed[4].packets).toEqual([sample[0]]);
});

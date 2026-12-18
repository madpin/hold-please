import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { Reverb } from "../../packages/engine/src/reverb";

const rate = 48000;
function impulse(space: Parameters<Reverb["setSpace"]>[0], seconds: number) {
  const reverb = new Reverb(rate);
  reverb.setSpace(space);
  const ir = new Float64Array(2 * rate * seconds);
  for (let frame = 0; frame < ir.length / 2; frame++) {
    if (frame % 128 === 0) reverb.block();
    reverb.next(frame === 0 ? 1 : 0);
    ir[2 * frame] = reverb.mid;
    ir[2 * frame + 1] = reverb.side;
  }
  return ir;
}

const hashes = {
  field: "9db3e6e33cee5ce667710f4c62e020b0c4ce5df227beda3a8dee6d1e1ab4d9bb",
  street: "ae6a2a8f90e77556013f7fc1d4714d22a540c8833008bca123635a09884bdfa7",
  forest: "e53c2239ba036371c61e45f1e7e769ed60761ccb764e330dd89ac2273ecaeabb",
  room: "02ae5a3418e4f65d774dafbe00b8372b24aef8fce82cadc7447e73e64ce4a429",
  car: "4e696c6dea3f40e36efebda0a7dc1140f7fda100b293eb81d3cac189708b11b1",
  none: "00464b5925c185a6a934c161fcf824d2771b704b298e178b2c7aeed9f0c607bf",
} as const;

test("legacy space stereo impulse responses match origin/main", () => {
  for (const space of Object.keys(hashes) as (keyof typeof hashes)[]) {
    expect(createHash("sha256").update(impulse(space, 2)).digest("hex")).toBe(
      hashes[space],
    );
  }
});

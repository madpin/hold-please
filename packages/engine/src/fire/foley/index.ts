// Director-triggered bouts and continuous room sounds on the mid/side foley bus.
import { DIRECTOR_KINDS, type FireBuses, type FireDrive } from "../drive";
import { Gate } from "../gate";
import type { FireComponent, FireComponentInit } from "../registry";
import { BLOCK, FIRE_FOLEY_TRIM } from "../trims";
import { Clock } from "./clock";
import { Kettle } from "./kettle";
import { Night } from "./night";
import { Poker } from "./poker";
import { Purr } from "./purr";
import { Steam } from "./steam";

export { FIRE_FOLEY_TRIM };

function mixOutput(
  frame: number,
  from: number,
  to: number,
  mid: Float64Array,
  side: Float64Array,
  out: FireBuses["foley"],
  gain: Float64Array,
  poker: Poker,
  steam: Steam,
  pokerLevel: number,
  impacts: boolean,
) {
  while (from < to) {
    let end = to;
    if (impacts) {
      const n = Math.min(poker.span(frame + from), steam.span(frame + from));
      end = Math.min(to, from + n);
    }
    const strikes = poker.samples,
      hiss = steam.samples;
    const strikeAt = poker.offset - from,
      hissAt = steam.offset - from;
    for (let i = from; i < end; i++) {
      let m = mid[i],
        s = side[i];
      if (impacts) {
        const a = pokerLevel * strikes[strikeAt + i],
          b = hiss[hissAt + i];
        m = m + a + b;
        s = s + a * 0.12 + b * 0.08;
      }
      let level = FIRE_FOLEY_TRIM * gain[i];
      const peak = level * (Math.abs(m) + Math.abs(s));
      if (peak > 0.95) level *= 0.95 / peak;
      out.mid[i] += level * m;
      out.side[i] += level * s;
    }
    from = end;
  }
}

export function createFoley(init: FireComponentInit): FireComponent {
  const { rate, rng, ring } = init;
  const gate = new Gate(rate);
  const kettle = new Kettle(rate, rng(0, 0));
  const clock = new Clock(rate, rng(1, 0));
  const purr = new Purr(rate, rng(2, 0));
  const poker = new Poker(rate, rng(3, 0));
  const night = new Night(rate, rng(4, 0));
  const steam = new Steam(rate, rng(5, 0));
  const kinds = new Uint8Array(256),
    offsets = new Uint8Array(256);
  const a = new Float64Array(256),
    b = a.slice(),
    c = a.slice(),
    cool = a.slice();
  const mid = new Float64Array(BLOCK),
    side = new Float64Array(BLOCK);
  let count = 0;
  let tailEnd = 0;
  function copyEvents(ev: FireDrive["events"]) {
    for (let j = 0; j < ev.count; j++) {
      const kind = DIRECTOR_KINDS[ev.kind[j]];
      if (
        kind !== "kettle" &&
        kind !== "purr" &&
        kind !== "poker" &&
        kind !== "steam"
      )
        continue;
      kinds[count] = ev.kind[j];
      offsets[count] = ev.at[j];
      a[count] = ev.a[j];
      b[count] = ev.b[j];
      c[count] = ev.c[j];
      cool[count++] = ev.cool[j];
    }
  }
  return {
    gate,
    block(d) {
      count = 0;
      const p = d.p.foley;
      if (d.quality === 0) {
        gate.target = p.clock > 0 ? 1 : 0;
        return;
      }
      if (d.events.count) copyEvents(d.events);
      gate.target =
        count ||
        d.frame < tailEnd ||
        p.clock + p.poker + p.kettle + p.purr + p.night > 0
          ? 1
          : 0;
    },
    render(d, bus) {
      const p = d.p.foley;
      mid.fill(0);
      side.fill(0);
      if (p.clock) clock.mix(d.frame, mid, side, 0, BLOCK, p.clock);
      if (p.night && d.quality > 0)
        night.mix(d.frame, mid, side, 0, BLOCK, p.night, d.quality === 2);
      let from = 0;
      for (let j = 0; j <= count; j++) {
        const to = j === count ? BLOCK : offsets[j];
        const frame = d.frame + from;
        if (from < to && d.quality > 0) {
          if (frame < kettle.end)
            kettle.mix(
              d.frame,
              mid,
              side,
              from,
              Math.min(to, kettle.end - d.frame),
              p.kettle,
            );
          if (frame < purr.end)
            purr.mix(
              d.frame,
              mid,
              side,
              from,
              Math.min(to, purr.end - d.frame),
              p.purr,
            );
        }
        mixOutput(
          d.frame,
          from,
          to,
          mid,
          side,
          bus.foley,
          gate.gain,
          poker,
          steam,
          p.poker,
          d.quality > 0 && (frame < poker.end || frame < steam.end),
        );
        if (j === count) break;
        const onset = d.frame + to;
        switch (DIRECTOR_KINDS[kinds[j]]) {
          case "kettle":
            kettle.start(onset, a[j], b[j], c[j], cool[j]);
            break;
          case "purr":
            purr.start(onset, a[j]);
            break;
          case "poker":
            poker.start(onset);
            ring.emit("poker", onset, 0.12, p.poker);
            break;
          case "steam":
            steam.start(onset);
            break;
        }
        from = to;
      }
      if (count) tailEnd = Math.max(kettle.end, purr.end, poker.end, steam.end);
    },
  };
}

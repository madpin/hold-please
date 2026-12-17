// Fixed-sine transmission measurements and the isolated indoor window contribution.
import { DropBus } from "../packages/engine/src/drops/bus";
import type { ModalBank } from "../packages/engine/src/drops/modal";
import { EnvironmentChannel } from "../packages/engine/src/environment";
import { createDefaultScene, type Scene } from "../packages/scene/src/index";

const rate = 48000;
const references = {
  open: [0, 0, 0, 0],
  porch: [-4, 0, -1, 0],
  indoors: [-9, 3200, -6, 1200],
  car: [-10, 2400, -10, 800],
  tent: [-6, 4000, -5, 2000],
} as const;

export function responseErrors(listener: Scene["env"]["listener"]) {
  const [rainDb, rainHz, thunderDb, thunderHz] = references[listener];
  function measure(bus: "rain" | "thunder", gainDb: number, cutoff: number) {
    let worst = 0;
    for (const frequency of [40, cutoff || 1000, cutoff ? cutoff * 2 : 8000]) {
      const channel = new EnvironmentChannel(rate);
      channel.update(listener, 1, 1);
      let inputPower = 0,
        outputPower = 0;
      for (let frame = 0; frame < rate / 2; frame++) {
        const input = Math.sin((2 * Math.PI * frame * frequency) / rate);
        const output = channel[bus](input);
        if (frame >= rate / 4) {
          inputPower += input * input;
          outputPower += output * output;
        }
      }
      const ratio = cutoff
        ? Math.tan((Math.PI * frequency) / rate) /
          Math.tan((Math.PI * cutoff) / rate)
        : 0;
      const expected = gainDb - 10 * Math.log10(1 + ratio ** 4);
      const measured = 10 * Math.log10(outputPower / inputPower);
      worst = Math.max(worst, Math.abs(measured - expected));
    }
    return worst;
  }
  return {
    rain: measure("rain", rainDb, rainHz),
    thunder: measure("thunder", thunderDb, thunderHz),
  };
}

export function indoorWindowLevel() {
  const scene = createDefaultScene(1);
  scene.env.listener = "indoors";
  const bus = new DropBus(rate, scene.seed, 2);
  bus.configure(scene);
  const isolatedL = new Float64Array(128);
  const isolatedR = new Float64Array(128);
  // Tap the window bank after the normal pick and gain stages so competing surfaces remain active.
  const { banks } = bus as unknown as { banks: ModalBank[] };
  const window = banks[0];
  const render = window.render.bind(window);
  window.render = (_left, _right, weight, gain, intensity) => {
    isolatedL.fill(0);
    isolatedR.fill(0);
    render(isolatedL, isolatedR, weight, gain, intensity);
  };
  let power = 0;
  const frames = 20 * rate;
  for (let frame = 0; frame < frames; frame += 128) {
    bus.block(
      frame,
      scene.rain.intensity,
      scene.rain.distance,
      scene.rain.width,
      1,
    );
    for (let i = 0; i < 128; i++)
      power += isolatedL[i] ** 2 + isolatedR[i] ** 2;
  }
  return 10 * Math.log10(power / (2 * frames));
}

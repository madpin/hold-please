import { calm } from "../appearance";
import { program, target } from "../flame";
import { FireStep } from "../governor";
import { flameLight } from "../rooms/living";
import type { CreatePass, Frame, Housing } from "../types";

function composition(frame: Frame) {
  const { fire } = frame.uniforms;
  const { light } = frame.housing;
  const portrait = frame.width < frame.height;
  const reference = fire.housing === "wall" ? 2.5 : 3;
  const zoom = Math.min(
    1.65,
    Math.max(0.52, (reference / fire.distance) ** 0.39),
  );
  const size =
    fire.housing === "camp"
      ? 0.69 + fire.size * 0.7
      : fire.housing === "chiminea"
        ? 0.88
        : 1;
  return {
    x: portrait ? 0.48 : light[0],
    y: portrait ? light[1] + 0.11 : light[1],
    scale: (portrait ? 0.83 : 1) * zoom * size,
  };
}

export function compositionPass(
  source: string,
  layer: "room" | "flame",
): CreatePass {
  return (gl, sources) => {
    const shader = program(
      gl,
      sources.vertex,
      sources[source].replace("/* geometry */", sources["camp-common"]),
    );
    const output = target(gl);
    return {
      draw(frame) {
        frame.textures.delete(layer);
        if (!shader.use()) return;
        const { width, height, uniforms: u, housing } = frame;
        const time = frame.phase;
        const { x, y, scale } = composition(frame);
        const light = flameLight([x, y, 0], time, frame.seed, u.flickerHz);
        const full = frame.tier === 2;
        const resolution =
          layer === "room"
            ? full
              ? 0.65
              : 0.43
            : frame.qualityStep >= FireStep.FlameDetail
              ? 0.25
              : full
                ? 0.54
                : 0.34;
        output.bind(width * resolution, height * resolution);
        gl.disable(gl.BLEND);
        gl.disable(gl.SCISSOR_TEST);
        const loc = shader.loc;
        gl.uniform2f(
          loc("aspect"),
          width / Math.min(width, height),
          height / Math.min(width, height),
        );
        gl.uniform2f(loc("origin"), x, y);
        gl.uniform2f(
          loc("lightOffset"),
          calm(light.x - x, 0, frame.reduction),
          calm(light.y - y, 0, frame.reduction),
        );
        gl.uniform1f(loc("zoom"), scale);
        gl.uniform1f(loc("time"), frame.phase);
        gl.uniform1f(loc("seed"), (frame.seed >>> 0) % 997);
        gl.uniform1f(loc("burn"), u.burn);
        gl.uniform1f(loc("heat"), u.heat);
        if (source === "electric")
          gl.uniform1f(loc("reduced"), frame.reduction);
        gl.uniform1f(loc("flicker"), calm(light.flicker, 1, frame.reduction));
        gl.uniform1f(loc("gust"), u.gust);
        gl.uniform1f(loc("size"), u.fire.size);
        gl.uniform1f(loc("flameScale"), u.flameScale);
        gl.uniform1f(loc("smoke"), u.smoke);
        gl.uniform1f(loc("moisture"), u.fuel.moisture);
        gl.uniform1f(loc("glow"), u.look.glow);
        gl.uniform1f(
          loc("haze"),
          frame.tier === 2 && frame.qualityStep < FireStep.Atmosphere
            ? u.look.haze * (1 - frame.reduction)
            : 0,
        );
        gl.uniform1f(loc("draft"), u.draft);
        gl.uniform1i(loc("full"), Number(full));
        gl.uniform1i(
          loc("style"),
          housing.surround === "camp"
            ? 1
            : housing.surround === "pit"
              ? 2
              : housing.surround === "chiminea"
                ? 3
                : 0,
        );
        const [red, green, blue] = ledColors[u.look.tint];
        gl.uniform3f(loc("led"), red, green, blue);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        frame.textures.set(layer, output.texture);
      },
      destroy() {
        shader.destroy();
        output.destroy();
      },
    };
  };
}

const ledColors = {
  natural: [1, 0.33, 0.066],
  amber: [1, 0.49, 0.105],
  rose: [1, 0.145, 0.31],
  violet: [0.61, 0.18, 1],
  green: [0.27, 1, 0.37],
  blue: [0.16, 0.52, 1],
} as const;

const particles: CreatePass = (gl, sources) => {
  const fragment = sources["embers-camp"];
  const shader = program(
    gl,
    fragment.replace(
      "#version 300 es",
      "#version 300 es\n#define EMBER_VERTEX",
    ),
    fragment,
  );
  const output = target(gl);
  return {
    draw(frame) {
      frame.textures.delete("particles");
      if (!shader.use()) return;
      const { x, y, scale } = composition(frame);
      const { width, height, housing, tier, uniforms, reduction } = frame;
      const { burn, sparks, gust } = uniforms;
      if (sparks <= 0 || burn <= 0) return;
      const style =
        housing.surround === "chiminea"
          ? 3
          : housing.surround === "pit"
            ? 2
            : 1;
      const lift = style === 3 ? 0.648 : style === 2 ? 0.135 : 0.15;
      const localTime = ((frame.phase % 100) + 100) % 100;
      const burst =
        (1 - reduction) *
        frame.events.reduce(
          (sum, event) =>
            event.kind === "relay" ||
            event.kind === "sizzle" ||
            event.kind === "gust"
              ? sum
              : sum + event.amp * Math.exp(-3 * (frame.time - event.at)),
          0,
        );
      const base = style === 3 ? 22 : style === 2 ? 40 : 102;
      const factor = frame.qualityStep >= FireStep.Particles ? 0.5 : 1;
      const normalCount = Math.ceil(base * (tier === 2 ? 1 : 0.63) * factor);
      const count =
        reduction === 1 ? 40 : Math.max(normalCount, reduction ? 40 : 0);

      output.bind(width, height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const loc = shader.loc;
      gl.uniform2f(loc("viewport"), width, height);
      gl.uniform2f(
        loc("source"),
        x,
        y + (lift * scale * Math.min(width, height)) / height,
      );
      gl.uniform1f(loc("zoom"), scale);
      gl.uniform1f(loc("seed"), (frame.seed >>> 0) % 997);
      gl.uniform1f(loc("time"), localTime);
      gl.uniform1f(loc("burn"), burn);
      gl.uniform1f(loc("gust"), gust);
      gl.uniform1f(
        loc("activity"),
        Math.min(1, sparks * Math.sqrt(burn) * 2.45 + burst * 0.22),
      );
      gl.uniform1f(loc("burst"), Math.min(1, burst));
      gl.uniform1i(loc("style"), style);
      gl.uniform1f(loc("reduced"), reduction);
      gl.uniform1f(loc("normalCount"), normalCount);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.disable(gl.BLEND);
      frame.textures.set("particles", output.texture);
    },
    destroy() {
      shader.destroy();
      output.destroy();
    },
  };
};

export const outdoorPasses = [
  "room",
  "flame",
  "particles",
  "fire-composite",
] as const;
export const outdoorFactories = {
  room: compositionPass("outdoors", "room"),
  flame: compositionPass("flame-camp", "flame"),
  particles,
} satisfies Housing["factories"];

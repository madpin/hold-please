import { program, target } from "../flame";
import { passes } from "../particles";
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
        const time = ((frame.time % 1000) + 1000) % 1000;
        const { x, y, scale } = composition(frame);
        const light = flameLight(
          [x, y, 0],
          frame.reducedMotion ? 0 : time,
          frame.seed,
          u.flickerHz,
        );
        const full = frame.tier === 2;
        const resolution =
          layer === "room" ? (full ? 0.65 : 0.43) : full ? 0.54 : 0.34;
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
        gl.uniform2f(loc("lightOffset"), light.x - x, light.y - y);
        gl.uniform1f(loc("zoom"), scale);
        gl.uniform1f(loc("time"), time * (frame.reducedMotion ? 0.32 : 1));
        gl.uniform1f(loc("seed"), (frame.seed >>> 0) % 997);
        gl.uniform1f(loc("burn"), u.burn);
        gl.uniform1f(loc("heat"), u.heat);
        gl.uniform1f(loc("flicker"), light.flicker);
        gl.uniform1f(loc("gust"), u.gust);
        gl.uniform1f(loc("size"), u.fire.size);
        gl.uniform1f(loc("flameScale"), u.flameScale);
        gl.uniform1f(loc("smoke"), u.smoke);
        gl.uniform1f(loc("moisture"), u.fuel.moisture);
        gl.uniform1f(loc("glow"), u.look.glow);
        gl.uniform1f(
          loc("haze"),
          frame.tier === 2 && !frame.reducedMotion ? u.look.haze : 0,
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
  const create = passes.particles;
  if (!create) throw Error("Outdoor spark pass unavailable");
  const pass = create(gl, sources);
  return {
    ...pass,
    draw(frame) {
      const { x, y, scale } = composition(frame);
      const { surround } = frame.housing;
      const chimney = surround === "chiminea";
      const pit = surround === "pit";
      const lift = chimney ? 0.64 : pit ? 0.088 : 0.1;
      const yScale = Math.min(frame.width, frame.height) / frame.height;
      pass.draw({
        ...frame,
        housing: { ...frame.housing, light: [x, y + lift * scale * yScale, 0] },
        uniforms: {
          ...frame.uniforms,
          projection: scale * (chimney ? 0.38 : pit ? 0.67 : 1.28),
          sparks: frame.uniforms.sparks * (chimney ? 0.48 : pit ? 0.65 : 1.3),
        },
      });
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

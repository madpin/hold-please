import { calm } from "../appearance";
import { program, target } from "../flame";
import { FireStep } from "../governor";
import living, { flameLight, wallLuminance } from "../rooms/living";
import type { CreatePass, Housing } from "../types";

type Composition = "candle" | "torch" | "forge" | "sauna" | "hall";

export function fireMotion(time: number, draft: number, gust: number) {
  const phase = Math.max(0, time);
  const gutter = Math.max(0, Math.cos(((phase - 5.2) * Math.PI) / 4)) ** 36;
  const bellows = Math.max(0, Math.cos(((phase - 4.2) * Math.PI) / 2)) ** 8;
  return { phase, gutter, bellows: bellows * (0.25 + 0.75 * draft), gust };
}

export function compositionPass(name: Composition): CreatePass {
  return (gl, sources) => {
    const hearth = name === "hall" ? living.create(gl, sources) : undefined;
    const shader = program(
      gl,
      sources.vertex,
      [sources["candle-common"], sources["hall-landscape"], sources[name]].join(
        "\n",
      ),
    );
    const output = target(gl);
    return {
      draw(frame) {
        if (!shader.use()) return;
        const { uniforms: u, housing } = frame;
        const hasHearth = Boolean(hearth && housing.surround === "hearth");
        if (hasHearth) {
          frame.textures.delete("room");
          hearth?.draw(frame);
          if (!frame.textures.has("room")) return;
          shader.use();
        }
        const aspect = frame.width / frame.height;
        const scale =
          frame.qualityStep >= FireStep.FlameDetail
            ? 0.375
            : frame.tier === 2
              ? 0.75
              : 0.5;
        output.bind(frame.width * scale, frame.height * scale);
        gl.disable(gl.BLEND);
        const t = frame.phase;
        const motion = fireMotion(t, u.draft, u.gust);
        const lamp = flameLight(housing.light, t, frame.seed, u.flickerHz);
        const power =
          wallLuminance(u.burn, u.heat, u.look.glow) *
          calm(lamp.flicker, 1, frame.reduction);
        const zoom = Math.min(
          1.35,
          Math.max(0.52, (housing.camera[2] / u.fire.distance) ** 0.36),
        );
        const layout = Math.min(1, aspect / 0.76);
        const x = 0.49 + (housing.light[0] - 0.49) * Math.min(aspect, 1);
        gl.uniform4f(
          shader.loc("view"),
          aspect / layout,
          1 / layout,
          x,
          housing.light[1],
        );
        gl.uniform4f(shader.loc("fire"), u.burn, power, u.fire.size, zoom);
        gl.uniform4f(
          shader.loc("motion"),
          motion.phase,
          motion.gutter * (1 - frame.reduction),
          motion.bellows * (1 - frame.reduction),
          motion.gust,
        );
        gl.uniform4f(
          shader.loc("fuel"),
          u.fuel.moisture,
          u.fuel.gas,
          u.fuel.coal,
          u.fuel.electric,
        );
        gl.uniform4f(
          shader.loc("detail"),
          frame.tier,
          u.look.smoke,
          frame.qualityStep >= FireStep.Particles
            ? u.look.sparks * 0.5
            : u.look.sparks,
          u.enclosure,
        );
        gl.uniform1f(shader.loc("seed"), (frame.seed >>> 0) % 8191);
        gl.uniform1f(shader.loc("reduced"), frame.reduction);
        if (hearth) {
          gl.uniform3f(shader.loc("hearthOrigin"), ...housing.light);
          gl.uniform1f(shader.loc("hearthZoom"), u.projection);
          gl.uniform2f(
            shader.loc("hearthWobble"),
            (lamp.x - housing.light[0]) * (1 - frame.reduction),
            (lamp.y - housing.light[1]) * (1 - frame.reduction),
          );
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(
            gl.TEXTURE_2D,
            hasHearth ? (frame.textures.get("room") ?? null) : null,
          );
          gl.uniform1i(shader.loc("hearthRoom"), 0);
          gl.uniform1i(shader.loc("hasHearth"), Number(hasHearth));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        frame.textures.set("room", output.texture);
      },
      destroy() {
        hearth?.destroy();
        output.destroy();
        shader.destroy();
      },
    };
  };
}

export function compositionHousing(
  name: Exclude<Composition, "hall">,
  camera: Housing["camera"],
  light: Housing["light"],
  flame: string,
  bed: string,
): Housing {
  return {
    camera,
    light,
    flame,
    bed,
    surround: name,
    passes: ["room", "fire-composite"],
    factories: { room: compositionPass(name) },
  };
}

// Rain glass shading on the living-room pane.

import { Flashes } from "../flash";
import { clamp, normalize, palette } from "../params";
import type { RainGlass } from "../renderer";
import glassSource from "../shaders/glass.glsl?raw";
import { program, target } from "./flame";
import living, { livingPane } from "./rooms/living";
import type { Frame } from "./types";

function windowRegion(
  width: number,
  height: number,
  frame: Pick<Frame, "width" | "height" | "housing" | "uniforms">,
) {
  const { center, half, skew } = livingPane;
  const aspect = frame.width / frame.height;
  const zoom = frame.housing.camera[2] / frame.uniforms.projection / 2.5;
  const sx = (Math.max(aspect, 1) * zoom) / width;
  const sy = zoom / Math.min(aspect, 1) / height;
  const cx = frame.housing.camera[0] * width + center[0] / sx;
  const cy = frame.housing.light[1] * height + center[1] / sy;
  const dx = half[0] / sx;
  const dy = (half[1] + skew * half[0]) / sy;
  const x = Math.floor(cx - dx);
  const y = Math.floor(cy - dy);
  return {
    x,
    y,
    w: Math.ceil(cx + dx) - x,
    h: Math.ceil(cy + dy) - y,
    cx,
    cy,
    sx,
    sy,
  };
}

export function windowWeather(clock: () => number) {
  const flashes = new Flashes();
  const hits: { x: number; y: number; size: number; at: number }[] = [];
  let seed = 1489;
  return {
    hits,
    light(time: number, reduced: boolean) {
      const onset = Math.max(...flashes.onsets.filter((at) => at <= time));
      if (!Number.isFinite(onset)) return 0;
      const rise = clamp((time - onset) / 0.1);
      const envelope = flashes.value(time, reduced);
      return Math.min(
        envelope,
        rise * rise * (3 - 2 * rise) * (reduced ? 0.3 : 1),
      );
    },
    flash(strength, at = clock()) {
      // Distant thunder lights the cloud bank without a visible channel.
      flashes.add(at, strength, clock());
    },
    glassHit(x, size = 0.5) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      if (hits.length === 24) hits.shift();
      hits.push({
        x: clamp(x),
        y: 0.07 + (0.86 * seed) / 4294967296,
        size: 0.008 + 0.014 * clamp(size),
        at: clock(),
      });
    },
  } satisfies Pick<RainGlass, "flash" | "glassHit"> & {
    light(time: number, reduced: boolean): number;
    hits: typeof hits;
  };
}

export function createRainWindow(
  gl: WebGL2RenderingContext,
  sources: Readonly<Record<string, string>>,
  weather: ReturnType<typeof windowWeather>,
) {
  const sky = program(gl, sources.vertex, sources["window-backdrop"]);
  const finish = program(
    gl,
    sources.vertex,
    sources["window-finish"].replace("// DIM", sources.dim),
  );
  const backdrop = target(gl);
  const pane = target(gl);
  const hits = new Float32Array(24 * 4);
  let rain: Frame["window"];
  let p = normalize({});
  let colors = palette(p.timeOfDay);
  const glassPrograms = new Map<number, ReturnType<typeof program>>();
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);

  return {
    draw(frame) {
      const room = frame.textures.get("room");
      const flame = frame.textures.get("flame");
      const interior = frame.textures.get("fire-composite");
      if (
        !interior ||
        !flame ||
        !room ||
        !frame.window ||
        frame.room !== living
      )
        return;
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      const { x, y, w, h, cx, cy, sx, sy } = windowRegion(width, height, frame);
      if (x >= width || y >= height || x + w <= 0 || y + h <= 0) return;
      if (rain !== frame.window) {
        rain = frame.window;
        p = normalize(rain);
        colors = palette(p.timeOfDay);
      }
      const time = frame.phase;
      const flash =
        p.flash * weather.light(frame.time, false) * (1 - frame.reduction);
      let glass = glassPrograms.get(frame.tier);
      if (!glass) {
        // Reuse the rain shader's cap and trail field up to its material evaluation.
        const end = glassSource.indexOf("  float coarse=");
        if (end < 0) throw Error("Missing rain glass material boundary");
        const model = glassSource
          .slice(0, end)
          .replace(
            "void main() {",
            "uniform sampler2D interiorMap;\nuniform vec2 hearthOrigin, hearthSpan;\nvec2 paneCoordinates() { return uv; }\nvoid shadeWater(vec2 uv) {",
          );
        const source = model + sources["window-lens"];
        glass = program(
          gl,
          sources.vertex,
          frame.tier === 1
            ? source.replace("#version 300 es", "#version 300 es\n#define LITE")
            : source,
        );
        glassPrograms.set(frame.tier, glass);
      }
      if (!glass.use() || !finish.use() || !sky.use()) return;
      const scale = frame.tier === 1 ? 0.65 : 1;
      gl.activeTexture(gl.TEXTURE0);
      gl.disable(gl.BLEND);
      backdrop.bind((w * scale) / 2, (h * scale) / 2);
      gl.bindTexture(gl.TEXTURE_2D, room);
      gl.uniform3f(sky.loc("zenith"), colors[0], colors[1], colors[2]);
      gl.uniform3f(sky.loc("horizon"), colors[3], colors[4], colors[5]);
      const { housing } = frame;
      gl.uniform2f(
        sky.loc("reflectionOrigin"),
        housing.light[0],
        housing.light[1] + 0.1,
      );
      gl.uniform1f(sky.loc("time"), time % 1000);
      gl.uniform1f(sky.loc("strike"), flash);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, flame);
      gl.uniform1i(sky.loc("flameMap"), 1);
      gl.activeTexture(gl.TEXTURE0);
      draw();

      pane.bind(w * scale, h * scale);
      gl.bindTexture(gl.TEXTURE_2D, backdrop.texture);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.generateMipmap(gl.TEXTURE_2D);
      glass.use();
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, interior);
      gl.uniform1i(glass.loc("interiorMap"), 2);
      gl.uniform2f(
        glass.loc("hearthOrigin"),
        housing.light[0],
        housing.light[1] + 0.09 / (sy * height),
      );
      gl.uniform2f(
        glass.loc("hearthSpan"),
        0.95 / (sx * width),
        0.86 / (sy * height),
      );
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(glass.loc("time"), time % 1000);
      gl.uniform1f(glass.loc("aspect"), w / h);
      gl.uniform1f(glass.loc("density"), p.intensity * p.glass);
      gl.uniform1f(glass.loc("glass"), p.glass);
      gl.uniform1f(glass.loc("blur"), p.blur);
      gl.uniform1f(glass.loc("mass"), p.mass);
      gl.uniform1f(glass.loc("wind"), p.windSpeed * p.windDirection);
      gl.uniform1f(glass.loc("strike"), flash);
      gl.uniform1f(glass.loc("unit"), 0.81);
      gl.uniform1f(glass.loc("layoutSeed"), p.variant * 39.7);
      gl.uniform2f(glass.loc("safe"), 1, 1);
      while (weather.hits[0] && frame.time - weather.hits[0].at > 3)
        weather.hits.shift();
      for (const [i, hit] of weather.hits.entries()) {
        hits.set(
          [
            hit.x,
            hit.y,
            hit.size * (1 - frame.reduction),
            clamp(3 - (frame.time - hit.at), 0, 3),
          ],
          i * 4,
        );
      }
      gl.uniform4fv(glass.loc("hits[0]"), hits);
      gl.uniform1i(
        glass.loc("hitCount"),
        frame.reduction === 1 ? 0 : weather.hits.length,
      );
      draw();

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      finish.use();
      gl.bindTexture(gl.TEXTURE_2D, pane.texture);
      gl.uniform4f(finish.loc("rect"), x, y, w, h);
      gl.uniform2f(finish.loc("center"), cx, cy);
      gl.uniform2f(finish.loc("worldPerPixel"), sx, sy);
      gl.uniform2f(finish.loc("halfPane"), ...livingPane.half);
      gl.uniform1f(finish.loc("skew"), livingPane.skew);
      gl.uniform1f(finish.loc("strike"), flash);
      gl.uniform1f(finish.loc("dim"), frame.dim);
      gl.uniform1f(finish.loc("rain"), p.intensity);
      gl.uniform1f(finish.loc("time"), time % 1000);
      if (!flash) {
        gl.enable(gl.SCISSOR_TEST);
        const mx = Math.ceil(0.038 / sx);
        const my = Math.ceil(0.034 / sy);
        gl.scissor(x - mx, y - my, w + 2 * mx, h + 2 * my);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      draw();
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
    },
    destroy() {
      sky.destroy();
      finish.destroy();
      backdrop.destroy();
      pane.destroy();
      for (const glass of glassPrograms.values()) glass.destroy();
    },
  } satisfies { draw(frame: Frame): void; destroy(): void };
}

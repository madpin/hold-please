// React lifecycle and CSS fallback for the visual stage.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { defaults, palette, type VisualParams } from "./params";
import type { Quality } from "./quality";
import { createRainGlass, type RainGlass } from "./renderer";
import "./stage.css";
export const Stage = forwardRef<
  RainGlass,
  {
    params: Partial<VisualParams>;
    quality?: Quality;
    clock?: () => number;
    seconds?: number;
    calm?: boolean;
  }
>(function Stage({ params, quality = "auto", clock, seconds, calm }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<RainGlass | null>(null),
    options = useRef({ quality, params });
  const enabled = quality !== 0;
  useEffect(() => {
    options.current = { quality, params };
  }, [quality, params]);
  useImperativeHandle(
    ref,
    () => ({
      get stats() {
        return (
          engine.current?.stats ?? {
            tier: 0 as const,
            fps: 0,
            frameMsP95: 0,
            resolutionScale: 0,
          }
        );
      },
      setParams: (p, s) => engine.current?.setParams(p, s),
      flash: (s, t) => engine.current?.flash(s, t),
      glassHit: (x, s) => engine.current?.glassHit(x, s),
      setQuality: (q) => engine.current?.setQuality(q),
      pause: () => engine.current?.pause(),
      resume: () => engine.current?.resume(),
      resize: () => engine.current?.resize(),
      destroy: () => engine.current?.destroy(),
    }),
    [],
  );
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    function lost() {
      engine.current?.destroy();
      engine.current = null;
      if (node) node.style.opacity = "0";
    }
    if (!enabled) {
      lost();
      return;
    }
    try {
      engine.current = createRainGlass(node, {
        quality: options.current.quality,
        clock,
        reducedMotion: calm || undefined,
      });
    } catch (err) {
      console.error(err);
    }
    if (!engine.current) lost();
    else engine.current.setParams(options.current.params, 0);
    const visibility = () =>
      document.hidden ? engine.current?.pause() : engine.current?.resume();
    visibility();
    document.addEventListener("visibilitychange", visibility);
    node.addEventListener("webglcontextlost", lost);
    const observer = new ResizeObserver(() => engine.current?.resize());
    observer.observe(node);
    return () => {
      observer.disconnect();
      node.removeEventListener("webglcontextlost", lost);
      document.removeEventListener("visibilitychange", visibility);
      engine.current?.destroy();
      engine.current = null;
    };
  }, [enabled, clock, calm]);
  useEffect(
    () => engine.current?.setParams(params, seconds),
    [params, seconds],
  );
  useEffect(() => engine.current?.setQuality(quality), [quality]);
  const c = palette(params.timeOfDay ?? defaults.timeOfDay).map((v) =>
    Math.round(v * 255),
  );
  return (
    <div
      className="hp-stage"
      aria-hidden="true"
      style={{
        backgroundColor: `rgb(${c.slice(0, 3).join(" ")})`,
        backgroundImage: `radial-gradient(ellipse at 75% 65%,rgb(${c.slice(3).join(" ")} / .85),transparent 65%)`,
      }}
    >
      <div className="hp-shore" />
      <div className="rain" />
      <canvas ref={canvas} />
    </div>
  );
});

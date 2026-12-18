// React lifecycle and CSS fallback for the visual stage.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { debugEnabled } from "../debug";
import type { FireScene } from "./fire";
import { type FireProps, FireStage } from "./fire/FireStage";
import { stageSelection } from "./fire/registry";
import { defaults, palette, type VisualParams } from "./params";
import type { Quality } from "./quality";
import { createRainGlass, type RainGlass } from "./renderer";
import "./stage.css";

const RainStage = forwardRef<
  RainGlass,
  {
    params: Partial<VisualParams>;
    quality?: Quality;
    clock?: () => number;
    seconds?: number;
    calm?: boolean;
    /** CSS frame matching the preset; replaces the generic palette fallback. */
    backdrop?: string;
  }
>(function Stage(
  { params, quality = "auto", clock, seconds, calm, backdrop },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null),
    ghost = useRef<HTMLCanvasElement>(null),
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
      flash: (s, t, e) => engine.current?.flash(s, t, e),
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
    function lost(event?: Event) {
      event?.preventDefault();
      engine.current?.destroy();
      engine.current = null;
      if (node) node.style.opacity = "0";
    }
    if (!enabled) {
      lost();
      return;
    }
    function restore() {
      if (!node) return;
      try {
        engine.current = createRainGlass(node, {
          quality: options.current.quality,
          ghost: ghost.current,
          clock,
          reducedMotion: calm || undefined,
        });
      } catch (err) {
        console.error(err);
      }
      if (!engine.current) lost();
      else engine.current.setParams(options.current.params, 0);
      if (document.hidden) engine.current?.pause();
    }
    restore();
    const visibility = () =>
      document.hidden ? engine.current?.pause() : engine.current?.resume();
    visibility();
    document.addEventListener("visibilitychange", visibility);
    node.addEventListener("webglcontextlost", lost);
    node.addEventListener("webglcontextrestored", restore);
    const debug = debugEnabled;
    const api = window as Window & { __hp?: Record<string, unknown> };
    const hooks = {
      tier: () => engine.current?.stats.tier ?? 0,
      fps: () => engine.current?.stats.fps ?? 0,
      quality: (q: Quality) => engine.current?.setQuality(q),
      flash: (strength = 1) => engine.current?.flash(strength),
      strike: (distKm = 2) =>
        engine.current?.flash(Math.max(0, 1 - distKm / 40), undefined, {
          distM: distKm * 1000,
          bearing: 0.35,
          strokes: 3,
          flashSeed: 731,
        }),
    };
    if (debug) {
      api.__hp ??= {};
      Object.assign(api.__hp, hooks);
    }
    const observer = new ResizeObserver(() => engine.current?.resize());
    observer.observe(node);
    return () => {
      if (debug && api.__hp)
        for (const key of Object.keys(hooks)) delete api.__hp[key];
      observer.disconnect();
      node.removeEventListener("webglcontextrestored", restore);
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
      style={
        backdrop
          ? { background: backdrop }
          : {
              backgroundColor: `rgb(${c.slice(0, 3).join(" ")})`,
              backgroundImage: `radial-gradient(ellipse at 75% 65%,rgb(${c.slice(3).join(" ")} / .85),transparent 65%)`,
            }
      }
    >
      {!backdrop && <div className="hp-shore" />}
      <div className="rain" />
      <canvas ref={canvas} />
      <canvas ref={ghost} className="hp-ghost" />
    </div>
  );
});

const BothStage = forwardRef<RainGlass, FireProps>(
  function BothStage(props, ref) {
    const local = useRef<FireScene>(null);
    const scene = props.fireRef ?? local;
    useImperativeHandle(
      ref,
      () => ({
        get stats() {
          return (
            scene.current?.stats ?? {
              tier: 0,
              fps: 0,
              frameMsP95: 0,
              resolutionScale: 0,
            }
          );
        },
        setParams: (p) => scene.current?.setWindow(p),
        flash: (s, t) => scene.current?.windowEvents.flash(s, t),
        glassHit: (x, s) => scene.current?.windowEvents.glassHit(x, s),
        setQuality: (q) => scene.current?.setQuality(q),
        pause: () => scene.current?.pause(),
        resume: () => scene.current?.resume(),
        resize: () => scene.current?.resize(),
        destroy: () => scene.current?.destroy(),
      }),
      [scene],
    );
    return <FireStage {...props} fireRef={scene} />;
  },
);

type RainProps = React.ComponentPropsWithoutRef<typeof RainStage>;
export const Stage = forwardRef<RainGlass, RainProps | FireProps>(
  function Stage(props, ref) {
    const layer = stageSelection<RainProps, FireProps>(props);
    if (layer.kind === "rain") return <RainStage {...layer.props} ref={ref} />;
    if (layer.kind === "both") return <BothStage {...layer.props} ref={ref} />;
    return <FireStage {...layer.props} />;
  },
);

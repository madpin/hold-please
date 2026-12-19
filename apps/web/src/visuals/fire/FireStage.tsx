// React lifecycle for the fire canvas.
import { useEffect, useRef } from "react";
import type { VisualParams } from "../params";
import { createFireScene, type FireOptions, type FireScene } from "./index";
export type FireProps = {
  fire: FireOptions;
  // Null keeps the both-stage but hides the window rain (muted rain layer).
  rain?: Partial<VisualParams> | null;
  // Accessible description; without it the picture is hidden from assistive technology.
  label?: string;
  fireRef?: React.RefObject<FireScene | null>;
};
export function FireStage({ fire, rain, label, fireRef }: FireProps) {
  const node = useRef<HTMLCanvasElement>(null);
  const scene = useRef<FireScene | null>(null);
  const initial = useRef(fire);
  useEffect(() => {
    initial.current = fire;
  }, [fire]);
  const windowRain = useRef(rain ?? null);
  useEffect(() => {
    windowRain.current = rain ?? null;
  }, [rain]);
  const { seed, clock } = fire;
  useEffect(() => {
    if (!node.current) return;
    const api = createFireScene(node.current, {
      ...initial.current,
      seed,
      clock,
    });
    api.setWindow(windowRain.current);
    scene.current = api;
    if (fireRef) fireRef.current = api;
    const observer = new ResizeObserver(api.resize);
    observer.observe(node.current.parentElement ?? node.current);
    let inView = true;
    const visibility = () =>
      document.hidden || !inView ? api.pause() : api.resume();
    const intersection = new IntersectionObserver((entries) => {
      const latest = entries.at(-1);
      if (!latest) return;
      inView = latest.isIntersecting;
      visibility();
    });
    intersection.observe(node.current);
    document.addEventListener("visibilitychange", visibility);
    visibility();
    return () => {
      observer.disconnect();
      intersection.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      api.destroy();
      scene.current = null;
      if (fireRef) fireRef.current = null;
    };
  }, [seed, clock, fireRef]);
  useEffect(
    () => scene.current?.setParams(fire.params, fire.curves),
    [fire.params, fire.curves],
  );
  useEffect(
    () => scene.current?.setQuality(fire.quality ?? "auto"),
    [fire.quality],
  );
  useEffect(
    () => scene.current?.setReducedMotion(fire.reducedMotion),
    [fire.reducedMotion],
  );
  useEffect(() => scene.current?.setDim(fire.dim ?? 0), [fire.dim]);
  useEffect(() => scene.current?.setWindow(rain ?? null), [rain]);
  return (
    <div
      className="hp-stage"
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
      style={{ background: "#15100f", pointerEvents: "none" }}
    >
      <canvas ref={node} />
    </div>
  );
}

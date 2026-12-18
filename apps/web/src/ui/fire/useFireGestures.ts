// Pointer, wheel and keyboard input over the fire picture.
import { type RefObject, useEffect, useState } from "react";
import { doubleTap, type Tap, toggleChrome } from "../../state/chrome";
import { player, prefer, setParam } from "../../state/store";
import {
  adjustmentText,
  dragDistance,
  type FireAdjustment,
  keyAdjustment,
  pinchSize,
  wheelSize,
} from "./gestureValues";

type Point = { x: number; y: number };
type Pill = Point & { text: string };
const span = ([a, b]: Point[]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

export function useFireGestures(region: RefObject<HTMLElement | null>) {
  const [pill, setPill] = useState<Pill | null>(null);
  useEffect(() => {
    const el = region.current;
    const background = el?.closest("main")?.firstElementChild;
    if (!el || !(background instanceof HTMLElement)) return;
    const previousTouchAction = background.style.touchAction;
    background.style.touchAction = "pan-y";
    const points = new Map<number, Point>();
    let start: Point = { x: 0, y: 0 };
    let anchor = { distance: 2.5, size: 0.4 };
    let baseline = 1;
    let dragging = false;
    let inside = false;
    let pinching = false;
    let previous: Tap | null = null;
    let tapTimer = 0;
    let feedbackTimer = 0;
    let frame = 0;
    const pending = new Map<FireAdjustment["path"], number>();
    function flush() {
      frame = 0;
      const next = pending.entries().next().value;
      if (!next) return;
      pending.delete(next[0]);
      setParam(...next);
      if (pending.size) frame = requestAnimationFrame(flush);
    }
    function view() {
      const current = player.getState().layers.fire?.params.fire;
      return {
        distance: pending.get("fire.distance") ?? current?.distance ?? 2.5,
        size: pending.get("fire.size") ?? current?.size ?? 0.4,
      };
    }
    function hideSoon() {
      clearTimeout(feedbackTimer);
      feedbackTimer = window.setTimeout(() => setPill(null), 600);
    }
    function update(adjustment: FireAdjustment, point: Point) {
      pending.set(adjustment.path, adjustment.value);
      if (!frame) frame = requestAnimationFrame(flush);
      if (!player.getState().prefs.hintsSeen) prefer({ hintsSeen: true });
      clearTimeout(feedbackTimer);
      setPill({ ...point, text: adjustmentText(adjustment) });
    }
    function down(e: PointerEvent) {
      if (e.button !== 0 || !(e.target instanceof Node)) return;
      const inRegion = el?.contains(e.target) ?? false;
      if (!inRegion && !background?.contains(e.target)) return;
      const point = { x: e.clientX, y: e.clientY };
      points.set(e.pointerId, point);
      if (points.size === 1) {
        inside = inRegion;
        start = point;
        anchor = view();
        dragging = false;
        pinching = false;
      } else if (points.size === 2) {
        baseline = span([...points.values()]);
        anchor = view();
        pinching = true;
        previous = null;
        clearTimeout(tapTimer);
      }
    }
    function move(e: PointerEvent) {
      if (!points.has(e.pointerId) || !el) return;
      const point = { x: e.clientX, y: e.clientY };
      points.set(e.pointerId, point);
      if (pinching) {
        if (points.size === 2)
          update(
            pinchSize(anchor.size, span([...points.values()]) / baseline),
            point,
          );
      } else if (inside) {
        const dy = point.y - start.y;
        if (!dragging && Math.abs(dy) < 6) return;
        dragging = true;
        previous = null;
        clearTimeout(tapTimer);
        el.setPointerCapture(e.pointerId);
        update(dragDistance(anchor.distance, dy, el.clientHeight), point);
      }
    }
    function reset(point: Point) {
      update({ path: "fire.distance", value: 2.5 }, point);
      update({ path: "fire.size", value: 0.4 }, point);
      player.setState({
        notice: "Fire distance reset to 2.5 metres and size to 40 percent.",
      });
      hideSoon();
    }
    function finish(e: PointerEvent) {
      if (!points.delete(e.pointerId)) return;
      if (dragging || pinching) {
        e.stopPropagation();
        hideSoon();
      } else if (inside && e.type === "pointerup") {
        const tap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
        clearTimeout(tapTimer);
        if (doubleTap(previous, tap)) {
          previous = null;
          reset(tap);
        } else {
          previous = tap;
          tapTimer = window.setTimeout(() => {
            previous = null;
            toggleChrome();
          }, 320);
        }
      }
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      update(wheelSize(view().size, e.deltaY * unit), {
        x: e.clientX,
        y: e.clientY,
      });
      hideSoon();
    }
    function key(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || !el) return;
      const adjustment = keyAdjustment(e.key, e.shiftKey, view());
      if (!adjustment && e.key !== "0") return;
      e.stopPropagation();
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const center = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
      if (adjustment) {
        update(adjustment, center);
        hideSoon();
      } else reset(center);
    }
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("keydown", key);
      background.style.touchAction = previousTouchAction;
      cancelAnimationFrame(frame);
      clearTimeout(tapTimer);
      clearTimeout(feedbackTimer);
    };
  }, [region]);
  return pill;
}

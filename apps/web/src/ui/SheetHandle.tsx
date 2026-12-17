// Pointer and keyboard controls for the visual-viewport sized sheet.
import { type RefObject, useEffect, useRef } from "react";
import s from "./Player.module.css";
import { clamp, heights, resolveSnap } from "./sheet";

export function SheetHandle({
  panel,
  snap,
  setSnap,
}: {
  panel: RefObject<HTMLElement | null>;
  snap: number;
  setSnap: (value: number) => void;
}) {
  const available = useRef(0);
  const gesture = useRef({
    start: 0,
    height: 0,
    last: 0,
    time: 0,
    speed: 0,
    moved: false,
  });
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const vv = window.visualViewport;
    function resize() {
      if (!el) return;
      const style = getComputedStyle(el);
      const h = vv?.height ?? innerHeight;
      available.current = Math.max(
        0,
        h -
          parseFloat(style.scrollMarginTop || "0") -
          parseFloat(style.scrollMarginBottom || "0"),
      );
      el.style.setProperty(
        "--sheet-height",
        `${heights(available.current)[snap]}px`,
      );
      el.style.setProperty(
        "--keyboard",
        `${Math.max(0, innerHeight - h - (vv?.offsetTop ?? 0))}px`,
      );
    }
    resize();
    vv?.addEventListener("resize", resize);
    vv?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    return () => {
      vv?.removeEventListener("resize", resize);
      vv?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
    };
  }, [panel, snap]);
  function finish() {
    panel.current?.style.removeProperty("--drag-height");
    panel.current?.removeAttribute("data-dragging");
  }
  return (
    <button
      type="button"
      className={s.handle}
      aria-label={`Sheet height: ${["peek", "half", "full"][snap]}`}
      onPointerDown={(e) => {
        gesture.current = {
          start: e.clientY,
          last: e.clientY,
          time: e.timeStamp,
          height: panel.current?.offsetHeight ?? 0,
          speed: 0,
          moved: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const g = gesture.current;
        const delta = g.start - e.clientY;
        if (Math.abs(delta) > 4) g.moved = true;
        if (!g.moved) return;
        g.speed = (g.last - e.clientY) / Math.max(1, e.timeStamp - g.time);
        g.last = e.clientY;
        g.time = e.timeStamp;
        panel.current?.setAttribute("data-dragging", "");
        panel.current?.style.setProperty(
          "--drag-height",
          `${clamp(
            g.height + delta,
            heights(available.current)[0],
            available.current,
          )}px`,
        );
      }}
      onPointerUp={(e) => {
        const g = gesture.current;
        if (g.moved)
          setSnap(
            resolveSnap(
              g.height + g.start - e.clientY,
              e.timeStamp - g.time < 90 ? g.speed : 0,
              available.current,
            ),
          );
        finish();
      }}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onClick={(e) => {
        if (!e.detail || !gesture.current.moved) setSnap((snap + 1) % 3);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          setSnap(clamp(snap + (e.key === "ArrowUp" ? 1 : -1), 0, 2));
        }
      }}
    >
      <span />
    </button>
  );
}

// Scroll and resize tracking for horizontal masks.
import { useLayoutEffect, useRef } from "react";
import { edgeFade } from "./edgeFade";
export function useEdgeFade() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const update = () => {
      const { left, right } = edgeFade(
        strip.scrollLeft,
        strip.clientWidth,
        strip.scrollWidth,
      );
      strip.style.setProperty("--fl", `${left}px`);
      strip.style.setProperty("--fr", `${right}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(strip);
    for (const child of strip.children) observer.observe(child);
    strip.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      strip.removeEventListener("scroll", update);
    };
  }, []);
  return ref;
}

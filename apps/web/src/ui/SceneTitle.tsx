// Fitted scene heading.
import { useLayoutEffect, useRef, useState } from "react";
import { fitSize } from "./fitSize";
import s from "./Player.module.css";

export function SceneTitle({ name }: { name: string }) {
  const [names, setNames] = useState({ current: name, previous: "" });
  if (names.current !== name)
    setNames({ current: name, previous: names.current });
  const title = useRef<HTMLHeadingElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const heading = title.current;
    const sample = probe.current;
    if (!heading || !sample) return;
    function fit() {
      if (!heading || !sample) return;
      const max = Number.parseFloat(getComputedStyle(sample).fontSize);
      heading.style.fontSize = `${fitSize(sample.offsetWidth, heading.clientWidth, 16, max)}px`;
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(heading);
    observer.observe(sample);
    return () => observer.disconnect();
  }, []);
  return (
    <h1 ref={title}>
      <span ref={probe} aria-hidden="true" className={s.titleProbe}>
        {name}
      </span>
      {names.previous && (
        <span key={names.previous} className={s.outTitle} aria-hidden="true">
          {names.previous}
        </span>
      )}
      <span className={s.inTitle} key={name}>
        {name}
      </span>
    </h1>
  );
}

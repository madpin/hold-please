// Labelled Radix fader with reset and unit-aware value text.
import * as R from "@radix-ui/react-slider";
import s from "./Player.module.css";
export function Slider({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  initial,
  text,
  vertical = false,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  initial: number;
  text: string;
  vertical?: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <div className={s.fader}>
      <div className={s.caption}>
        <span>{label}</span>
        <output>{text}</output>
      </div>
      <R.Root
        className={s.slider}
        orientation={vertical ? "vertical" : "horizontal"}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([v]) => onChange(v)}
        onDoubleClick={() => onChange(initial)}
      >
        <R.Track className={s.track}>
          <R.Range className={s.range} />
        </R.Track>
        <R.Thumb className={s.thumb} aria-label={label} aria-valuetext={text} />
      </R.Root>
    </div>
  );
}

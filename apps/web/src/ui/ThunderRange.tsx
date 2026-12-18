// Two-handle log-scale range for how far thunder strikes land.

import { PARAMS } from "@hold-please/scene";
import * as R from "@radix-ui/react-slider";
import {
  clampRangeKey,
  formatKm,
  positionToKm,
  RANGE_MIN_GAP,
  RANGE_STEPS,
  thunderFromPositions,
  thunderRangePositions,
  thunderRangeText,
} from "../units";
import s from "./Player.module.css";

const initial = (n: number | (() => number)) =>
  typeof n === "function" ? n() : n;

export function ThunderRange({
  distance,
  spread,
  onChange,
}: {
  distance: number;
  spread: number;
  onChange: (distance: number, spread: number) => void;
}) {
  const text = thunderRangeText(distance, spread);
  const positions = thunderRangePositions(distance, spread);
  const labels = ["Nearest strikes", "Farthest strikes"];
  return (
    <div className={s.fader}>
      <div className={s.caption}>
        <span>Strike distance</span>
      </div>
      <R.Root
        className={s.slider}
        min={0}
        max={RANGE_STEPS}
        step={1}
        minStepsBetweenThumbs={RANGE_MIN_GAP}
        value={positions}
        onValueChange={([near, far]) => {
          const next = thunderFromPositions(near, far, {
            distance,
            spread,
          });
          onChange(next.distance, next.spread);
        }}
        onKeyDown={(event) => {
          const label = (event.target as HTMLElement).getAttribute(
            "aria-label",
          );
          const thumb = labels.indexOf(label ?? "");
          if (thumb !== 0 && thumb !== 1) return;
          const nextPositions = clampRangeKey(
            positions,
            thumb,
            event.key,
            event.shiftKey,
          );
          if (!nextPositions) return;
          event.preventDefault();
          const next = thunderFromPositions(
            nextPositions[0],
            nextPositions[1],
            {
              distance,
              spread,
            },
          );
          onChange(next.distance, next.spread);
        }}
        onDoubleClick={() =>
          onChange(
            initial(PARAMS.thunder.distance.default),
            initial(PARAMS.thunder.spread.default),
          )
        }
      >
        <R.Track className={s.track}>
          <R.Range className={s.range} />
        </R.Track>
        {positions.map((position, i) => (
          <R.Thumb
            key={labels[i]}
            className={s.thumb}
            aria-label={labels[i]}
            aria-valuetext={`${formatKm(positionToKm(position))} km`}
          />
        ))}
      </R.Root>
      <small className={s.effective}>{text}</small>
    </div>
  );
}

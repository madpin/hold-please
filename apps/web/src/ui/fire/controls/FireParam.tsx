// Metadata-driven numeric, choice and boolean parameter rows.
import { type CSSProperties, useId } from "react";
import { keyAdjustment } from "../gestureValues";
import { paramMetadata, useFireParam } from "../useFireParam";
import { ChipGroup } from "./ChipGroup";
import s from "./Controls.module.css";
import { Section } from "./Section";
import { Switch } from "./Switch";
import { fromPosition, toPosition, valueText } from "./scale";

/** A group.key path, optionally relabelled or shown as a hatched derived value. */
export type FireParamProps = {
  path: string;
  label?: string;
  hint?: string;
  readOnly?: boolean;
  badge?: string;
};
export function FireParam({
  path,
  label,
  hint,
  readOnly = false,
  badge,
}: FireParamProps) {
  const [value, set] = useFireParam(path);
  const param = paramMetadata(path);
  const id = useId();
  const name = label ?? param.label;
  if (param.kind === "choice")
    return (
      <div data-param={path}>
        <Section label={name}>
          <ChipGroup
            label={name}
            value={String(value)}
            options={param.values.map((v) => ({
              value: v,
              label: v.charAt(0).toUpperCase() + v.slice(1),
            }))}
            onChange={set}
          />
        </Section>
      </div>
    );
  if (param.kind === "boolean")
    return (
      <div data-param={path}>
        <Switch label={name} checked={Boolean(value)} onChange={set} />
      </div>
    );
  const pos = toPosition(path, Number(value), param);
  const text = valueText(path, Number(value), param);
  const log = path === "fire.distance";
  const step =
    param.integer || param.unit === "min" || param.unit === "cm" ? 1 : 0.01;
  const locked = readOnly || path === "fuel.wood";
  return (
    <div className={s.param} data-param={path} data-readonly={locked}>
      <div className={s.caption}>
        <label htmlFor={id}>{name}</label>
        <span>{text}</span>
        {badge && <small>{badge}</small>}
      </div>
      <input
        id={id}
        type="range"
        min={log ? 0 : param.min}
        max={log ? 1 : param.max}
        step={step}
        value={log ? pos : Number(value)}
        style={{ "--fill": `${100 * pos}%` } as CSSProperties}
        aria-label={name}
        aria-valuetext={text}
        aria-describedby={hint ? `${id}-hint` : undefined}
        disabled={locked}
        onChange={(e) =>
          set(
            log
              ? fromPosition(path, e.currentTarget.valueAsNumber, param)
              : e.currentTarget.valueAsNumber,
          )
        }
        onKeyDown={(e) => {
          if (
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            (path !== "fire.distance" && path !== "fire.size")
          )
            return;
          const adjustment = keyAdjustment(e.key, e.shiftKey, {
            distance: Number(value),
            size: Number(value),
          });
          if (adjustment?.path !== path) return;
          e.preventDefault();
          e.stopPropagation();
          set(adjustment.value);
        }}
        title={hint ?? "Double-click to reset"}
        onDoubleClick={() => {
          if (!locked) set(Number(param.default));
        }}
      />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

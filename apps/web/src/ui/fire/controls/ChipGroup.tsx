// Scrollable single- and multiple-choice chip groups.
import { useState } from "react";
import { useEdgeFade } from "../../useEdgeFade";
import s from "./Controls.module.css";

export type ChipOption = { value: string; label: string; still?: string };
/** Single choice uses radios. Multiple choice uses independently pressed buttons. */
export type ChipGroupProps = {
  label: string;
  options: readonly ChipOption[];
  size?: "md" | "sm";
  description?: string;
} & (
  | { multiple?: false; value: string; onChange: (value: string) => void }
  | {
      multiple: true;
      value: readonly string[];
      onChange: (value: string[]) => void;
    }
);

export function ChipGroup(props: ChipGroupProps) {
  const ref = useEdgeFade();
  const [focus, setFocus] = useState(0);
  const selected = (value: string) =>
    props.multiple ? props.value.includes(value) : props.value === value;
  const current = props.multiple
    ? focus
    : Math.max(
        0,
        props.options.findIndex((o) => selected(o.value)),
      );
  function choose(value: string) {
    if (props.multiple)
      props.onChange(
        selected(value)
          ? props.value.filter((v) => v !== value)
          : [...props.value, value],
      );
    else props.onChange(value);
  }
  return (
    <div
      ref={ref}
      className={s.chips}
      {...{
        role: props.multiple ? "group" : "radiogroup",
        "aria-label": props.label,
      }}
      aria-description={props.description}
      data-size={props.size ?? "md"}
    >
      {props.options.map((o, i) => (
        <button
          type="button"
          className={s.chip}
          key={o.value}
          {...(props.multiple
            ? { "aria-pressed": selected(o.value) }
            : { role: "radio", "aria-checked": selected(o.value) })}
          data-selected={selected(o.value)}
          data-still={!!o.still}
          tabIndex={i === current ? 0 : -1}
          onClick={() => {
            setFocus(i);
            choose(o.value);
          }}
          onKeyDown={(e) => {
            const count = props.options.length;
            const next = (
              {
                ArrowLeft: (i + count - 1) % count,
                ArrowRight: (i + 1) % count,
                ...(props.multiple
                  ? {}
                  : {
                      ArrowUp: (i + count - 1) % count,
                      ArrowDown: (i + 1) % count,
                    }),
                Home: 0,
                End: count - 1,
              } as Record<string, number>
            )[e.key];
            if (next === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            setFocus(next);
            (ref.current?.children[next] as HTMLButtonElement)?.focus();
            if (!props.multiple) choose(props.options[next].value);
          }}
        >
          {o.still && <img src={o.still} alt="" width="72" height="48" />}
          <span>
            {selected(o.value) && (
              <i aria-hidden="true" className={s.check}>
                ✓{" "}
              </i>
            )}
            {o.label}
          </span>
        </button>
      ))}
    </div>
  );
}

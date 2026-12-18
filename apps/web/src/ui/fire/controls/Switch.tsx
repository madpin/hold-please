// Labelled binary switch.
import s from "./Controls.module.css";
export type SwitchProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};
export function Switch({ label, checked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      className={s.switch}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span aria-hidden="true" />
      {label}
    </button>
  );
}

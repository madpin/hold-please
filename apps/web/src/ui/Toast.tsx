// Inline toast for async actions in a sheet.
import s from "./Sheet.module.css";

export function Toast({
  message,
  error = false,
}: {
  message: string;
  error?: boolean;
}) {
  return (
    <div role="status" className={s.toast} data-error={error}>
      {message}
    </div>
  );
}

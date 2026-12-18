// Inline toast for async actions in a sheet.
import s from "./Sheet.module.css";

export function Toast({
  message,
  error = false,
  children,
}: {
  message: string;
  error?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div role="status" className={s.toast} data-error={error}>
      {message}
      {children}
    </div>
  );
}

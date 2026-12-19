// Shown while /api/config has given no answer: rain only, with a retry.
import { useState } from "react";
import { player, retryCapabilities } from "../state/store";
import { CONFIG_NOTICE } from "./notices";
import n from "./notices.module.css";

export function ConfigNotice() {
  const unreachable = player((s) => s.capabilities.unreachable === true);
  const [busy, setBusy] = useState(false);
  if (!unreachable) return null;
  return (
    <div role="status" className={`${n.row} ${n.config}`}>
      <span>{CONFIG_NOTICE}</span>
      <button
        type="button"
        className={n.action}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void retryCapabilities().finally(() => setBusy(false));
        }}
      >
        {busy ? "Checking…" : "Retry"}
      </button>
    </div>
  );
}

// Provider connection card and custom endpoint sheet.
import { type FormEvent, useState } from "react";
import { connectEndpoint } from "../net/api";
import { authorization, connectionError } from "../net/oauth";
import { llm } from "../state/llm";
import { save } from "../state/persist";
import { player } from "../state/store";
import { Sheet } from "./DialogSheet";
import { Icon } from "./Icon";
import s from "./Llm.module.css";
import sheet from "./Sheet.module.css";
import { Toast } from "./Toast";

export function LlmConnect() {
  const { status, loading, error, refresh, disconnect } = llm();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function redirect() {
    setBusy(true);
    setMessage("");
    try {
      const url = await authorization(
        location.origin,
        location.pathname + location.search + location.hash,
        sessionStorage,
      );
      const { scene, preset } = player.getState();
      save("scene", { scene, preset });
      location.assign(url);
    } catch (e) {
      setMessage(connectionError(e));
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const key = form.elements.namedItem("key") as HTMLInputElement;
    setBusy(true);
    setMessage("");
    try {
      const pending = connectEndpoint({
        baseUrl: String(data.get("baseUrl")),
        key: key.value,
        model: String(data.get("model")),
      });
      key.value = "";
      data.delete("key");
      await pending;
      await refresh();
      setOpen(false);
    } catch (e) {
      setMessage(connectionError(e));
    } finally {
      setBusy(false);
    }
  }
  const label = status?.connected
    ? `Connected to ${status.provider === "custom" ? status.host : "OpenRouter"}`
    : status?.source === "server"
      ? "Using the shared server key"
      : status
        ? "Not connected"
        : loading
          ? "Checking connection…"
          : "Status unavailable";
  return (
    <section className={s.card} aria-label="LLM connection">
      <div className={s.ripples} aria-hidden="true">
        <Icon name="water" />
      </div>
      <h2>LLM connection</h2>
      <div
        role="status"
        className={s.status}
        data-active={!!status && status.source !== "none"}
      >
        {label}
        {status?.model && <small>{status.model}</small>}
      </div>
      {status?.connected ? (
        <button
          type="button"
          className={s.secondary}
          disabled={loading}
          onClick={disconnect}
        >
          Disconnect
        </button>
      ) : (
        <button
          type="button"
          className={s.primary}
          disabled={busy || loading}
          onClick={redirect}
        >
          Connect OpenRouter <Icon name="next" />
        </button>
      )}
      {error && (
        <>
          <Toast error message={error} />
          <button type="button" onClick={refresh}>
            Refresh status
          </button>
        </>
      )}
      {!open && message && <Toast error message={message} />}
      <Sheet
        title="Use another endpoint"
        description="Connect an OpenAI-compatible provider to shape your rain scenes."
        open={open}
        onOpenChange={(value) => {
          if (!busy) {
            setMessage("");
            setOpen(value);
          }
        }}
        trigger={
          <button type="button" className={s.link} disabled={busy}>
            Use another endpoint
          </button>
        }
      >
        <form className={s.form} onSubmit={submit}>
          <label>
            Base URL
            <input
              required
              type="url"
              pattern="https://.+"
              maxLength={2048}
              name="baseUrl"
              placeholder="https://api.example.com/v1"
            />
          </label>
          <label>
            API key
            <input
              required
              type="password"
              autoComplete="off"
              maxLength={512}
              name="key"
            />
          </label>
          <label>
            Model
            <input
              required
              name="model"
              maxLength={200}
              placeholder="Provider’s model ID"
            />
          </label>
          <p className={sheet.finePrint}>
            Your key is sealed in a private cookie for this browser.
          </p>
          <button type="submit" className={sheet.primary} disabled={busy}>
            {busy ? "Connecting…" : "Connect endpoint"}
          </button>
        </form>
        <Toast message={message} error />
      </Sheet>
    </section>
  );
}

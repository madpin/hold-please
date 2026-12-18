// Standalone OpenRouter return screen.
import { useEffect, useState } from "react";
import {
  authorization,
  connectedNotice,
  connectionError,
  consume,
  finishCallback,
} from "../net/oauth";
import { Icon } from "./Icon";
import s from "./Llm.module.css";
import player from "./Player.module.css";

export function LlmCallback({ query }: { query: URLSearchParams }) {
  const [error, setError] = useState(""),
    [path, setPath] = useState("/");
  useEffect(() => {
    async function finish() {
      try {
        const session = consume(sessionStorage, location.origin);
        setPath(session.path);
        await finishCallback(query, session);
        sessionStorage.setItem(connectedNotice, "1");
        location.replace(session.path);
      } catch (e) {
        setError(connectionError(e, true));
      }
    }
    void finish();
  }, [query]);
  async function retry() {
    setError("");
    try {
      location.assign(
        await authorization(location.origin, path, sessionStorage),
      );
    } catch (e) {
      setError(connectionError(e));
    }
  }
  return (
    <main className={`${player.app} ${s.callback}`}>
      <div className="rain" />
      <section className={s.card}>
        <div className={s.wordmark}>
          <Icon name="rain" />
          hold-please
        </div>
        <div className={s.ripples} aria-hidden="true">
          <Icon name="water" />
        </div>
        <div role="status">
          <h1>{error ? "Couldn’t connect" : "Connecting…"}</h1>
          <p>{error || "Finishing your OpenRouter connection."}</p>
        </div>
        {error && (
          <div className={s.actions}>
            <button type="button" className={s.primary} onClick={retry}>
              Try again
            </button>
            <a href={path}>Back to player</a>
          </div>
        )}
      </section>
    </main>
  );
}

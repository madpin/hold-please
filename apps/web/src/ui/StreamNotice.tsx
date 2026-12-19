// Server-full actions: a live countdown to the retry time and a way to stay in the browser.
import { useEffect, useState } from "react";
import { toggleBackground } from "../audio/EngineHost";
import { player } from "../state/store";
import { retryLabel, secondsLeft } from "./notices";
import n from "./notices.module.css";

function dismiss() {
  player.setState({ streamNotice: "", streamRetryAt: null });
}

export function StreamNotice({ retryAt }: { retryAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const seconds = secondsLeft(retryAt, now);
  return (
    <>
      <button
        type="button"
        className={n.action}
        disabled={seconds > 0}
        onClick={() => {
          dismiss();
          void toggleBackground();
        }}
      >
        {retryLabel(seconds)}
      </button>
      <button type="button" className={n.action} onClick={dismiss}>
        Play in the browser
      </button>
    </>
  );
}

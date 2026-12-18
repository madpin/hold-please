// Scene prompt composer and generated-scene preview.
import type { AnyScene } from "@hold-please/scene";
import { type FormEvent, useEffect, useReducer, useRef, useState } from "react";
import { loadScene, play } from "../audio/EngineHost";
import { ApiError, type GeneratedScene, nl, saveScene } from "../net/api";
import { llm } from "../state/llm";
import {
  addMix,
  listAllMixes,
  listMixes,
  saveAllMixes,
  saveMixes,
} from "../state/mixes";
import {
  currentMix,
  fireAvailable,
  loadMix,
  player,
  prefer,
} from "../state/store";
import { Icon } from "./Icon";
import s from "./PromptBar.module.css";
import {
  changes,
  needsConnection,
  promptError,
  promptExamples,
  promptReducer,
} from "./prompt";
import { Toast } from "./Toast";

function applyScene(scene: AnyScene, preset = "") {
  if (fireAvailable(player.getState()) || scene.v === 2) {
    loadMix(scene, { preset });
    player.setState({ transitionScene: player.getState().scene });
  } else {
    player.setState({ scene, transitionScene: scene, preset });
  }
  loadScene();
}

function Preview({
  result,
  onApply,
  onDismiss,
}: {
  result: GeneratedScene;
  onApply: () => void;
  onDismiss: () => void;
}) {
  const scene = player((s) => s.scene);
  const layers = player((s) => s.layers);
  const playing = player((s) => s.playing);
  const [save, setSave] = useState<"ready" | "saving" | "saved" | "failed">(
    "ready",
  );
  async function keep() {
    setSave("saving");
    try {
      const { id } = await saveScene(result.scene);
      if (fireAvailable(player.getState()) || result.scene.v === 2)
        saveAllMixes(addMix(listAllMixes(), id, result.scene));
      else saveMixes(addMix(listMixes(), id, result.scene));
      setSave("saved");
    } catch {
      setSave("failed");
    }
  }
  const rows = changes(currentMix({ scene, layers }), result.scene);
  return (
    <section className={s.card} aria-label="Scene preview">
      <small>Scene preview</small>
      <h2>{result.scene.name}</h2>
      {rows.length ? (
        <dl>
          {rows.map((row) => (
            <div key={row.path}>
              <dt>{row.label}</dt>
              <dd>
                {row.before} → <strong>{row.after}</strong>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Same settings as your current scene.</p>
      )}
      {result.notes?.map((note) => (
        <p key={note}>{note}</p>
      ))}
      {!!result.clamped.length && (
        <p>Adjusted to stay in range: {result.clamped.join(", ")}</p>
      )}
      <div className={s.actions}>
        <button type="button" className={s.primary} onClick={onApply}>
          <Icon name="play" />
          {playing ? "Apply" : "Play"}
        </button>
        <button
          type="button"
          disabled={save === "saving" || save === "saved"}
          onClick={keep}
        >
          {save === "saved"
            ? "Kept in My mixes"
            : save === "saving"
              ? "Saving…"
              : "Keep"}
        </button>
        <button type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
      {save === "failed" && (
        <p role="status">Couldn’t save this mix. Try Keep again.</p>
      )}
    </section>
  );
}
export function PromptBar({
  onConnect,
  onExpand,
}: {
  onConnect: () => void;
  onExpand: () => void;
}) {
  const { status, loading, refresh } = llm();
  const fireOn = player(fireAvailable);
  const hasFire = player((s) => !!s.layers.fire);
  const privacy = status?.provider === "custom" ? "custom" : "free";
  const acknowledged = player((s) => s.prefs.promptPrivacy === privacy);
  const [info, setInfo] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [state, dispatch] = useReducer(promptReducer, { kind: "idle" });
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const [rejected, setRejected] = useState<typeof status>(null);
  const pending = state.kind === "pending";
  const error = state.kind === "error" ? state.error : undefined;
  const unavailable = needsConnection(
    status,
    rejected === status ? error : undefined,
  );
  const quota =
    error instanceof ApiError && error.code === "fallback_quota_exhausted";
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (state.kind !== "applied") return;
    const timer = setTimeout(() => dispatch({ type: "reset" }), 7000);
    return () => clearTimeout(timer);
  }, [state]);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (active.current || !prompt.trim() || unavailable) return;
    const controller = new AbortController();
    active.current = controller;
    dispatch({ type: "send" });
    try {
      const current = player.getState();
      const result = await nl(
        prompt.trim(),
        fireAvailable(current) && current.layers.fire
          ? currentMix(current)
          : current.scene,
        controller.signal,
      );
      if (!controller.signal.aborted) dispatch({ type: "received", result });
    } catch (e) {
      if (controller.signal.aborted) return;
      dispatch({ type: "failed", error: e });
      if (e instanceof ApiError && e.status === 401) {
        setRejected(llm.getState().status);
        await refresh();
        if (!controller.signal.aborted) setRejected(llm.getState().status);
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  function apply() {
    if (state.kind !== "preview") return;
    const previous = player.getState();
    const playing = previous.playing;
    dispatch({
      type: "apply",
      previous: { scene: currentMix(previous), preset: previous.preset },
    });
    applyScene(state.result.scene);
    if (!playing) void play();
  }
  function undo() {
    if (state.kind !== "applied") return;
    applyScene(state.previous.scene, state.previous.preset);
    dispatch({ type: "undo" });
  }
  const privacyOpen = !acknowledged || info;
  function acknowledge() {
    prefer({ promptPrivacy: privacy });
    setInfo(false);
  }
  return (
    <div
      className={s.dock}
      data-prompt-bar=""
      data-offline={unavailable}
      data-fire={fireOn || undefined}
    >
      {state.kind === "preview" && (
        <Preview
          result={state.result}
          onApply={apply}
          onDismiss={() => dispatch({ type: "reset" })}
        />
      )}
      {state.kind === "applied" && (
        <Toast message="Scene applied">
          <button type="button" onClick={undo}>
            Undo
          </button>
        </Toast>
      )}
      {!unavailable && !pending && !prompt && (
        <div className={s.chips}>
          {promptExamples(fireOn, hasFire).map((example) => (
            <button
              type="button"
              key={example}
              onClick={() => {
                setPrompt(example);
                input.current?.focus();
              }}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={send} className={s.pill} data-pending={pending}>
        <Icon name="rain" />
        <input
          ref={input}
          aria-label="Describe a scene"
          placeholder="Describe a scene…"
          maxLength={500}
          disabled={pending || unavailable}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onFocus={onExpand}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setPrompt("");
              dispatch({ type: "reset" });
            }
          }}
        />
        {prompt.length >= 450 && <small>{prompt.length}/500</small>}
        {pending ? (
          <button
            type="button"
            onClick={() => {
              active.current?.abort();
              active.current = null;
              dispatch({ type: "reset" });
            }}
          >
            Cancel
          </button>
        ) : (
          !unavailable && (
            <>
              <button
                type="button"
                aria-label="Prompt privacy"
                aria-expanded={privacyOpen}
                onClick={() => (privacyOpen ? acknowledge() : setInfo(true))}
              >
                ⓘ
              </button>
              <button
                type="submit"
                className={s.send}
                aria-label="Send"
                disabled={!prompt.trim()}
              >
                ↑
              </button>
            </>
          )
        )}
      </form>
      <div aria-live="polite">
        {unavailable ? (
          !status && loading ? (
            <div className={s.hint}>Checking connection…</div>
          ) : (
            <button type="button" className={s.connect} onClick={onConnect}>
              <Icon name="spark" />
              <span>Connect an AI model to describe scenes</span>
            </button>
          )
        ) : error && !(error instanceof ApiError && error.status === 401) ? (
          <div className={s.hint}>
            {promptError(error)}
            {quota && (
              <button type="button" className={s.connect} onClick={onConnect}>
                <Icon name="spark" />
                <span>Connect your own model</span>
              </button>
            )}
          </div>
        ) : pending ? (
          <span className={s.sr}>Creating scene preview…</span>
        ) : state.kind === "preview" ? (
          <span className={s.sr}>Preview ready: {state.result.scene.name}</span>
        ) : null}
      </div>
      {!unavailable && privacyOpen && (
        <div className={s.hint}>
          {privacy === "custom"
            ? "Your prompt and current scene go to your own endpoint."
            : "Prompts sent to free models may be logged by the model provider."}{" "}
          <button type="button" onClick={acknowledge}>
            Got it
          </button>
        </div>
      )}
    </div>
  );
}

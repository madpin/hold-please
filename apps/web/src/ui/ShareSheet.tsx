// Save a scene snapshot and share or copy its link.
import { type AnyScene, clampMix, clampScene } from "@hold-please/scene";
import { useRef, useState } from "react";
import { ApiError, type SavedScene, saveScene } from "../net/api";
import { shareLink } from "../net/shareLink";
import { splitAny } from "../state/layers";
import {
  addMix,
  listAllMixes,
  listMixes,
  MIX_LABEL_LIMIT,
  saveAllMixes,
  saveMixes,
} from "../state/mixes";
import { currentMix, fireAvailable, player } from "../state/store";
import { Sheet } from "./DialogSheet";
import { Icon } from "./Icon";
import s from "./Sheet.module.css";
import { shareText } from "./scenes";
import { Toast } from "./Toast";

export const FIRE_REFUSED = "This server can’t save fire scenes yet.";
export const isFireRefused = (error: unknown) =>
  error instanceof ApiError && error.code === "feature_disabled";

function saveError(error: unknown) {
  if (isFireRefused(error)) return FIRE_REFUSED;
  if (error instanceof ApiError) {
    if (error.status === 429)
      return error.retryAfterSec === undefined
        ? "Too many saves. Try again shortly."
        : `Too many saves. Try again in ${error.retryAfterSec} seconds.`;
    return error.message;
  }
  return "Couldn’t save this scene. Try again.";
}

export function ShareSheet() {
  const [open, setOpen] = useState(false);
  const visible = useRef(false);
  const saveAttempt = useRef(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SavedScene>();
  const [snapshot, setSnapshot] = useState<AnyScene>();
  const fireOn = player(fireAvailable);
  const [name, setName] = useState("");
  const [message, setMessage] = useState({ text: "", error: false });
  const [fireRefused, setFireRefused] = useState(false);
  const supportsShare = typeof navigator.share === "function";
  const localLink = result && shareLink(location.origin, result.url);

  async function copy(url: string) {
    const attempt = saveAttempt.current;
    try {
      await navigator.clipboard.writeText(url);
      if (attempt === saveAttempt.current)
        setMessage({ text: "Link copied.", error: false });
    } catch {
      if (attempt !== saveAttempt.current) return;
      setMessage({
        text: "Automatic copy is unavailable. Select the link to copy it manually.",
        error: true,
      });
    }
  }

  async function share(url: string, title: string, text?: string) {
    const attempt = saveAttempt.current;
    try {
      await navigator.share(text ? { title, url, text } : { title, url });
      if (attempt === saveAttempt.current)
        setMessage({ text: "Link shared.", error: false });
    } catch (error) {
      if (attempt !== saveAttempt.current) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage({
        text: "Mix saved. Use Share link or Copy to send it.",
        error: false,
      });
    }
  }

  async function save(scene: AnyScene, shareImmediately: boolean) {
    const attempt = ++saveAttempt.current;
    setBusy(true);
    setFireRefused(false);
    setSnapshot(scene);
    setName(scene.name);
    setMessage({ text: "Saving mix…", error: false });
    try {
      const saved = await saveScene(scene);
      if (scene.v === 1) saveMixes(addMix(listMixes(), saved.id, scene));
      else saveAllMixes(addMix(listAllMixes(), saved.id, scene));
      // A newer opening owns the sheet; this save only stays in My mixes.
      if (attempt !== saveAttempt.current) return;
      setResult(saved);
      setMessage({ text: "Saved to My mixes.", error: false });
      if (visible.current && shareImmediately) {
        const url = shareLink(location.origin, saved.url);
        if (supportsShare)
          void share(url, scene.name, fireOn ? shareText(scene) : undefined);
        else void copy(url);
      }
    } catch (error) {
      if (attempt === saveAttempt.current) {
        setFireRefused(isFireRefused(error));
        setMessage({ text: saveError(error), error: true });
      }
    } finally {
      if (attempt === saveAttempt.current) setBusy(false);
    }
  }

  return (
    <Sheet
      title="Save and share"
      description="Save a copy of this scene with a link anyone can open."
      open={open}
      onOpenChange={(next) => {
        visible.current = next;
        setOpen(next);
        if (next) {
          setResult(undefined);
          const state = player.getState();
          void save(fireOn ? currentMix(state) : state.scene, true);
        }
      }}
      trigger={
        <button type="button" className={s.action} title="Save & share">
          <Icon name="share" />
          <span>Save &amp; share</span>
        </button>
      }
    >
      {result && localLink && snapshot ? (
        <div className={s.shareDetails}>
          {fireOn && <p className={s.publicLink}>{shareText(snapshot)}</p>}
          <div className={s.linkCard}>
            <label>
              <span>Share link</span>
              <input
                aria-label="Share link"
                readOnly
                value={localLink}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <button
              type="button"
              className={s.primary}
              onClick={() => void copy(localLink)}
            >
              <Icon name="copy" />
              Copy
            </button>
          </div>
          {localLink !== result.shareUrl && (
            <p className={s.publicLink}>
              Public link <a href={result.shareUrl}>{result.shareUrl}</a>
            </p>
          )}
          {supportsShare && (
            <button
              type="button"
              className={s.action}
              onClick={() =>
                void share(
                  localLink,
                  snapshot.name,
                  fireOn ? shareText(snapshot) : undefined,
                )
              }
            >
              <Icon name="share" />
              Share link
            </button>
          )}
          <details className={s.newCopy}>
            <summary>Save under a new name</summary>
            <form
              className={s.controls}
              onSubmit={(event) => {
                event.preventDefault();
                const renamed =
                  snapshot.v === 1
                    ? clampScene({ ...snapshot, name })
                    : clampMix({ ...snapshot, name });
                if (busy || renamed.name === snapshot.name) return;
                setResult(undefined);
                void save(renamed, false);
              }}
            >
              <input
                aria-label="Name for the new copy"
                required
                maxLength={MIX_LABEL_LIMIT}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button
                type="submit"
                className={s.action}
                disabled={!name.trim() || name.trim() === snapshot.name || busy}
              >
                Save copy
              </button>
            </form>
          </details>
        </div>
      ) : !busy && snapshot && fireRefused ? (
        <div className={s.controls}>
          <button
            type="button"
            className={s.action}
            onClick={() => void save(splitAny(snapshot).scene, true)}
          >
            Save without fire
          </button>
          <button
            type="button"
            className={s.action}
            onClick={() => setOpen(false)}
          >
            Cancel
          </button>
        </div>
      ) : !busy && snapshot ? (
        <button
          type="button"
          className={s.action}
          onClick={() => void save(snapshot, true)}
        >
          Try again
        </button>
      ) : null}
      <Toast message={message.text} error={message.error} />
    </Sheet>
  );
}

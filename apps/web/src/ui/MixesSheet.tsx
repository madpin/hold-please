// Local library and inline mix management.
import { useRef, useState } from "react";
import { loadScene } from "../audio/EngineHost";
import {
  listAllMixes,
  listMixes,
  MIX_LABEL_LIMIT,
  type MixEntry,
  removeMix,
  renameMix,
  saveAllMixes,
  saveMixes,
} from "../state/mixes";
import { fireAvailable, loadMix, player } from "../state/store";
import { Sheet } from "./DialogSheet";
import { Icon } from "./Icon";
import m from "./MixesSheet.module.css";
import s from "./Sheet.module.css";
import { layerLabel } from "./scenes";

export function MixesSheet() {
  const [open, setOpen] = useState(false);
  const fireOn = player(fireAvailable);
  const [mixes, setMixes] = useState<MixEntry[]>([]);
  // With the fire flag on the sheet lists and writes both v1 and v2 entries.
  const list = (): MixEntry[] => (fireOn ? listAllMixes() : listMixes());
  const [editing, setEditing] = useState<string>();
  const pendingNotice = useRef("");

  function change(mixes: MixEntry[]) {
    if (fireOn) saveAllMixes(mixes);
    else
      saveMixes(
        mixes.flatMap((mix) =>
          mix.scene.v === 1 ? [{ ...mix, scene: mix.scene }] : [],
        ),
      );
    setMixes(mixes);
    setEditing(undefined);
  }

  return (
    <Sheet
      title="My mixes"
      description="Scenes saved or opened in this browser."
      open={open}
      onOpenChange={(next) => {
        if (next) setMixes(list());
        setOpen(next);
        setEditing(undefined);
      }}
      onCloseAutoFocus={() => {
        if (pendingNotice.current) {
          player.setState({ notice: pendingNotice.current });
          pendingNotice.current = "";
        }
      }}
      trigger={
        <button type="button" className={s.action} title="My mixes">
          <Icon name="mixes" />
          <span>My mixes</span>
        </button>
      }
    >
      {mixes.length ? (
        <ul className={s.mixes}>
          {mixes.map((mix) => {
            const layers = fireOn ? layerLabel(mix.scene, true) : "";
            return (
              <li key={mix.id}>
                <div className={s.mixRow}>
                  <button
                    type="button"
                    className={s.mixPlay}
                    aria-label={
                      layers
                        ? `Load ${mix.label}, ${layers}`
                        : `Load ${mix.label}`
                    }
                    onClick={() => {
                      if (fireOn) loadMix(mix.scene, { notice: "" });
                      else if (mix.scene.v === 1)
                        player.setState({
                          scene: mix.scene,
                          preset: "",
                          notice: "",
                        });
                      loadScene();
                      pendingNotice.current = `Scene loaded: ${mix.scene.name}`;
                      setOpen(false);
                      setEditing(undefined);
                    }}
                  >
                    <span className={s.mixIcon}>
                      <Icon name="play" />
                    </span>
                    <span className={s.mixLabel}>
                      {mix.label}
                      {layers ? (
                        <small className={m.layers}>{layers}</small>
                      ) : null}
                    </span>
                  </button>
                  <div className={s.mixActions}>
                    <button
                      type="button"
                      aria-label={`Rename ${mix.label}`}
                      aria-expanded={editing === mix.id}
                      onClick={(event) => {
                        const button = event.currentTarget;
                        setEditing(editing === mix.id ? undefined : mix.id);
                        requestAnimationFrame(() =>
                          button.closest("li")?.querySelector("input")?.focus(),
                        );
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${mix.label}`}
                      onClick={(event) => {
                        const row = event.currentTarget.closest("li");
                        const adjacent =
                          row?.nextElementSibling ??
                          row?.previousElementSibling;
                        const target =
                          adjacent?.querySelector("button") ??
                          row
                            ?.closest('[role="dialog"]')
                            ?.querySelector("button");
                        change(removeMix(list(), mix.id));
                        target?.focus();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {editing === mix.id && (
                  <form
                    className={s.controls}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const name = new FormData(event.currentTarget).get(
                        "label",
                      );
                      if (typeof name !== "string" || !name.trim()) return;
                      event.currentTarget
                        .closest("li")
                        ?.querySelector("button")
                        ?.focus();
                      change(renameMix(list(), mix.id, name));
                    }}
                  >
                    <input
                      aria-label={`Local name for ${mix.label}`}
                      name="label"
                      required
                      maxLength={MIX_LABEL_LIMIT}
                      defaultValue={mix.label}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <button type="submit" className={s.primary}>
                      Confirm
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={s.empty}>
          Your saved mixes will appear here. Save a scene or open a shared link
          to get started.
          {fireOn && " Add a fire layer to start a mix."}
        </p>
      )}
      <p className={s.finePrint}>
        Shared links are permanent copies. Server scenes are immutable and can’t
        be deleted. Removing a mix only removes it from this list. A link keeps
        working until it goes unopened for 365 days.
      </p>
    </Sheet>
  );
}

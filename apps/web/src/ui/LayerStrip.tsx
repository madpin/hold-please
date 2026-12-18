// Layer strip: one lane per layer (gain, mute, solo), add-layer and layer popovers.
import { useEffect, useId, useRef, useState } from "react";
import { loadScene } from "../audio/EngineHost";
import type { LayerKind, MixState } from "../state/layers";
import {
  fireAvailable,
  player,
  removeLayer,
  setLayerGain,
  toggleMute,
  toggleSolo,
} from "../state/store";
import s from "./LayerStrip.module.css";
import {
  canRemove,
  gainText,
  LAYER_NAMES,
  type Lane,
  lanes,
  missingLayer,
  muteNotice,
} from "./layerLanes";
import { Slider } from "./Slider";
import { addFromPresetPatch, presetsFor, surprisePatch } from "./scenes";
import { editing, selectLayer, type TabDef, tabsFor } from "./tabs";

type Popover = { kind: "add" | "layer"; type: LayerKind } | null;
type Undo = {
  layer: NonNullable<MixState["layers"][LayerKind]>;
  type: LayerKind;
  scene: MixState["scene"];
} | null;

const lastUsed: Partial<Record<LayerKind, string>> = {};
let confirmedRemove = false;

export function LayerIcon({ type }: { type: LayerKind }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
      {type === "fire" ? (
        <path
          d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3-1-3 0-6 1-8.5z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M6 3v6a2 2 0 0 1-4 0M13 2v12a2 2 0 0 1-4 0M20 5v10a3 3 0 0 1-6 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function apply(patch: Partial<MixState> | null, sceneChanged = false) {
  if (!patch) return false;
  player.setState(patch);
  if (sceneChanged) loadScene();
  return true;
}

function edit(type: LayerKind) {
  const state = player.getState();
  const tabs = tabsFor({
    fire: fireAvailable(state),
    layers: state.layers,
    editing: type,
    advanced: state.prefs.advanced?.fire ?? false,
  });
  const tab = selectLayer(type, tabs);
  if (tab) player.setState({ tab });
}

export function LayerStrip({ tabs }: { tabs: TabDef[] }) {
  const layers = player((state) => state.layers);
  const editingLayer = editing((state) => state.layer);
  const tabLayer = tabs.find((t) => t.layer !== "shared")?.layer;
  const edited =
    tabLayer === "fire" || tabLayer === "rain" ? tabLayer : editingLayer;
  const [popover, setPopover] = useState<Popover>(null);
  const [undo, setUndo] = useState<Undo>(null);
  const strip = useRef<HTMLFieldSetElement>(null);
  const list = lanes(layers, edited);
  const missing = missingLayer(layers);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(timer);
  }, [undo]);

  function close(focus?: string) {
    setPopover(null);
    if (focus)
      requestAnimationFrame(() =>
        strip.current
          ?.querySelector<HTMLElement>(focus)
          ?.focus({ preventScroll: true }),
      );
  }

  function onLane(lane: Lane) {
    if (lane.editing) {
      setPopover(
        popover?.kind === "layer" && popover.type === lane.type
          ? null
          : { kind: "layer", type: lane.type },
      );
      return;
    }
    setPopover(null);
    edit(lane.type);
  }

  function mute(lane: Lane) {
    if (toggleMute(lane.type))
      player.setState({ notice: muteNotice(lane.type, !lane.muted) });
  }

  function solo(lane: Lane) {
    if (!lane.soloed && lane.muted) toggleMute(lane.type);
    if (toggleSolo(lane.type))
      player.setState({
        notice: `${lane.name} ${lane.soloed ? "solo off" : "soloed"}`,
      });
  }

  function remove(type: LayerKind) {
    const { layers: before, scene } = player.getState();
    const layer = before[type];
    if (!layer || !removeLayer(type)) return;
    confirmedRemove = true;
    setUndo({ layer, type, scene });
    player.setState({ notice: `${LAYER_NAMES[type]} removed. Undo available` });
    close(`[data-add-lane]`);
  }

  // Puts back only the removed layer, and only while the scene is the one it was removed from.
  function restore() {
    if (!undo) return;
    setUndo(null);
    const state = player.getState();
    if (!fireAvailable(state) || state.layers[undo.type]) return;
    if (state.scene !== undo.scene) {
      player.setState({ notice: "Can't undo after the mix changed" });
      return;
    }
    player.setState({
      layers: { ...state.layers, [undo.type]: undo.layer },
      preset: "",
      notice: `${LAYER_NAMES[undo.type]} restored`,
    });
  }

  function add(type: LayerKind, id: string) {
    const state = player.getState();
    const patch =
      id === "surprise"
        ? surprisePatch(state, crypto.getRandomValues(new Uint32Array(1))[0])
        : addFromPresetPatch(state, type, id);
    if (!apply(patch, type === "rain" || id === "surprise")) return;
    if (id !== "surprise") lastUsed[type] = id;
    close(`[data-lane="${type}"]`);
    edit(type);
  }

  return (
    <fieldset ref={strip} className={s.strip}>
      <legend className={s.label}>Layers</legend>
      <div className={s.lanes}>
        {list.map((lane) => (
          <div
            key={lane.type}
            className={s.lane}
            data-type={lane.type}
            data-editing={lane.editing || undefined}
            data-muted={lane.muted || undefined}
            data-silenced={(!lane.muted && lane.silenced) || undefined}
            data-solo={lane.soloed || undefined}
          >
            <button
              type="button"
              className={s.body}
              data-lane={lane.type}
              aria-pressed={lane.editing}
              aria-label={lane.label}
              aria-description={lane.description}
              aria-haspopup={lane.editing ? "dialog" : undefined}
              aria-expanded={
                lane.editing
                  ? popover?.kind === "layer" && popover.type === lane.type
                  : undefined
              }
              onClick={() => onLane(lane)}
            >
              <span className={s.tile}>
                <LayerIcon type={lane.type} />
              </span>
              <span className={s.meta}>
                <span className={s.name}>{lane.name}</span>
                <span
                  className={s.bar}
                  style={{
                    ["--level" as string]: `${Math.round(((lane.gain + 24) / 30) * 100)}%`,
                  }}
                />
              </span>
              <span className={s.gain}>{lane.status}</span>
            </button>
            <button
              type="button"
              className={s.ms}
              aria-pressed={lane.muted}
              aria-label={`Mute ${lane.type}`}
              title={`Mute ${lane.type} (${lane.type === "fire" ? "F" : "R"})`}
              onClick={() => mute(lane)}
            >
              M
            </button>
            <button
              type="button"
              className={s.ms}
              data-kind="solo"
              aria-pressed={lane.soloed}
              aria-label={`Solo ${lane.type}`}
              onClick={() => solo(lane)}
            >
              S
            </button>
          </div>
        ))}
        {missing && (
          <button
            type="button"
            className={s.add}
            data-add-lane
            aria-label={`Add ${missing} layer`}
            aria-haspopup="dialog"
            aria-expanded={popover?.kind === "add"}
            onClick={() =>
              setPopover(
                popover?.kind === "add" ? null : { kind: "add", type: missing },
              )
            }
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
              <path
                d="M12 5v14M5 12h14"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            Add {missing}
          </button>
        )}
      </div>
      {popover?.kind === "add" && (
        <AddLayerPopover
          type={popover.type}
          onAdd={(id) => add(popover.type, id)}
          onClose={() => close("[data-add-lane]")}
        />
      )}
      {popover?.kind === "layer" && layers[popover.type] && (
        <LayerPopover
          type={popover.type}
          gain={layers[popover.type]?.gain ?? 0}
          removable={canRemove(layers)}
          onRemove={() => remove(popover.type)}
          onClose={() => close(`[data-lane="${popover.type}"]`)}
        />
      )}
      {undo && (
        <div role="status" className={s.toast}>
          {LAYER_NAMES[undo.type]} removed.
          <button type="button" onClick={restore}>
            Undo
          </button>
        </div>
      )}
    </fieldset>
  );
}

// Closes on Escape and on a pointer press outside the popover.
function useDismiss(
  ref: React.RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    function down(e: PointerEvent) {
      const el = ref.current;
      const target = e.target as Node;
      if (!el || el.contains(target)) return;
      if ((target as HTMLElement).closest?.("[data-lane],[data-add-lane]"))
        return;
      latest.current();
    }
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [ref]);
  return (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    latest.current();
  };
}

function AddLayerPopover({
  type,
  onAdd,
  onClose,
}: {
  type: LayerKind;
  onAdd: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const presets = presetsFor(type);
  const last = presets.find((p) => p.id === lastUsed[type]);
  const options = [
    ...(last ? [{ id: last.id, name: last.name, last: true }] : []),
    ...presets
      .filter((p) => p.id !== last?.id)
      .map((p) => ({ id: p.id, name: p.name, last: false })),
    ...(type === "fire"
      ? [{ id: "surprise", name: "Surprise me", last: false }]
      : []),
  ];
  const [active, setActive] = useState(0);
  const onKey = useDismiss(ref, onClose);
  useEffect(() => listRef.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    document
      .getElementById(`${base}-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, base]);
  const title = `Add ${type} layer`;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      className={s.popover}
      onKeyDown={onKey}
    >
      <h3 className={s.label}>Add {type}</h3>
      <div
        ref={listRef}
        role="listbox"
        tabIndex={0}
        aria-label={`${LAYER_NAMES[type]} scenes`}
        aria-activedescendant={`${base}-${active}`}
        className={s.options}
        onKeyDown={(e) => {
          const move = (next: number) => {
            e.preventDefault();
            setActive((next + options.length) % options.length);
          };
          if (e.key === "ArrowDown") move(active + 1);
          else if (e.key === "ArrowUp") move(active - 1);
          else if (e.key === "Home") move(0);
          else if (e.key === "End") move(options.length - 1);
          else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onAdd(options[active].id);
          }
        }}
      >
        {options.map((option, i) => (
          <div
            key={option.id}
            id={`${base}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            data-last={option.last || undefined}
            onPointerEnter={() => setActive(i)}
            onClick={() => onAdd(option.id)}
            onKeyDown={() => {}}
          >
            {option.last && <small>Last used</small>}
            {option.name}
          </div>
        ))}
      </div>
    </div>
  );
}

function LayerPopover({
  type,
  gain,
  removable,
  onRemove,
  onClose,
}: {
  type: LayerKind;
  gain: number;
  removable: boolean;
  onRemove: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hint = useId();
  const [confirm, setConfirm] = useState(false);
  const onKey = useDismiss(ref, onClose);
  const name = LAYER_NAMES[type];
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>("[role=slider]")
      ?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${name} layer`}
      className={s.popover}
      data-wide
      onKeyDown={(e) => {
        if (e.key === "Delete") {
          e.preventDefault();
          ref.current?.querySelector<HTMLElement>("[data-remove]")?.focus();
        }
        onKey(e);
      }}
    >
      <h3 className={s.label}>{name} layer</h3>
      <Slider
        label="Gain"
        min={-24}
        max={6}
        step={1}
        initial={0}
        value={gain}
        text={gainText(gain)}
        onChange={(db) => setLayerGain(type, db)}
      />
      {confirm ? (
        <div className={s.confirm}>
          <span>Remove {type}?</span>
          <button type="button" data-remove onClick={onRemove}>
            Remove
          </button>
          <button type="button" onClick={() => setConfirm(false)}>
            Keep
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={s.remove}
          data-remove
          aria-disabled={!removable || undefined}
          aria-describedby={removable ? undefined : hint}
          onClick={() => {
            if (!removable) return;
            if (confirmedRemove) onRemove();
            else setConfirm(true);
          }}
        >
          Remove layer
        </button>
      )}
      {!removable && (
        <p id={hint} className={s.hint}>
          A mix needs at least one layer. Add another first.
        </p>
      )}
    </div>
  );
}

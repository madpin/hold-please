// Pure view model of the layer strip lanes: names, gain text, mute/solo state and aria text.
import type { LayerKind, Layers } from "../state/layers";

export const LAYER_NAMES: Record<LayerKind, string> = {
  rain: "Rain",
  fire: "Fire",
};
export const LAYER_ORDER: LayerKind[] = ["fire", "rain"];

export function gainText(db: number) {
  const rounded = Math.round(db);
  return rounded < 0 ? `−${-rounded} dB` : `${rounded} dB`;
}

export type Lane = {
  type: LayerKind;
  name: string;
  gain: number;
  muted: boolean;
  soloed: boolean;
  // Another layer is soloed, so this one plays as muted.
  silenced: boolean;
  editing: boolean;
  status: string;
  label: string;
  description?: string;
};

export function lanes(layers: Layers, editing: LayerKind): Lane[] {
  const present = LAYER_ORDER.filter((type) => layers[type]);
  const soloed = present.filter((type) => layers[type]?.solo);
  const edited = present.includes(editing) ? editing : present[0];
  return present.map((type) => {
    const meta = layers[type];
    if (!meta) throw new Error("missing layer");
    const name = LAYER_NAMES[type];
    const silenced = soloed.length > 0 && !meta.solo;
    const soloer = soloed.find((other) => other !== type);
    const status = meta.mute
      ? "muted"
      : silenced
        ? "silenced"
        : gainText(meta.gain);
    const isEditing = type === edited;
    const parts = [`${name} layer`, status];
    if (meta.solo) parts.push("solo");
    if (isEditing) parts.push("editing");
    return {
      type,
      name,
      gain: meta.gain,
      muted: meta.mute,
      soloed: meta.solo,
      silenced,
      editing: isEditing,
      status,
      label: parts.join(", "),
      description:
        silenced && soloer
          ? `Silenced because ${LAYER_NAMES[soloer].toLowerCase()} is soloed`
          : undefined,
    };
  });
}

// The layer type a dashed add lane offers (one layer per type).
export function missingLayer(layers: Layers): LayerKind | null {
  return LAYER_ORDER.find((type) => !layers[type]) ?? null;
}

export function canRemove(layers: Layers) {
  return layers.rain !== null && layers.fire !== null;
}

// The audible fire lights the panel: present, unmuted and not silenced by a rain solo.
export function fireLit(layers: Layers) {
  const fire = layers.fire;
  if (!fire || fire.mute) return false;
  return fire.solo || !layers.rain?.solo;
}

export function muteNotice(type: LayerKind, muted: boolean) {
  return `${LAYER_NAMES[type]} ${muted ? "muted" : "on"}`;
}

/** Minimum M/S (mute/solo) tap target in CSS px; LayerStrip.module.css `.ms` must match. */
export const MS_TARGET_PX = 44;

// Independent worklet defaults, parity-checked against the scene schema.
import type { FireParams } from "../../../scene/src";
export const FIRE_DEFAULTS: FireParams = {
  fire: {
    intensity: 0.6,
    size: 0.4,
    distance: 2.5,
    housing: "hearth",
  },
  fuel: {
    species: "mixed",
    logSize: 14,
    moisture: 0.15,
    resin: 0.3,
    gas: 0,
    coal: 0,
    electric: 0,
  },
  burn: {
    crackle: 0.6,
    pop: 0.5,
    roar: 0.6,
    hiss: 0.3,
    flicker: 0.5,
    width: 0.5,
  },
  stove: {
    door: 1,
    iron: 0.5,
    air: 0.5,
  },
  flue: {
    draft: 0.4,
    moan: 0.2,
    length: 5,
  },
  room: {
    kind: "living",
    size: 0.4,
    windowOpen: 0,
  },
  foley: {
    poker: 0,
    kettle: 0,
    clock: 0,
    purr: 0,
    night: 0,
  },
  life: {
    mode: "tended",
    start: "burning",
    arcMin: 25,
    logs: 0.5,
    collapse: 0.5,
    sleepMin: 60,
  },
  look: {
    glow: 0.6,
    smoke: 0.4,
    sparks: 0.5,
    haze: 0.5,
    tint: "natural",
  },
};
export function newFireParams(): FireParams {
  return {
    fire: { ...FIRE_DEFAULTS.fire },
    fuel: { ...FIRE_DEFAULTS.fuel },
    burn: { ...FIRE_DEFAULTS.burn },
    stove: { ...FIRE_DEFAULTS.stove },
    flue: { ...FIRE_DEFAULTS.flue },
    room: { ...FIRE_DEFAULTS.room },
    foley: { ...FIRE_DEFAULTS.foley },
    life: { ...FIRE_DEFAULTS.life },
    look: { ...FIRE_DEFAULTS.look },
  };
}

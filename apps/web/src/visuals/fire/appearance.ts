// Display transitions driven by animation-frame time.
export function calm(from: number, to: number, amount: number) {
  return amount ? from + (to - from) * amount : from;
}
export function unit(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

export function transition(initial: number) {
  let value = initial;
  let from = initial;
  let to = initial;
  let age = 0;
  return (target: number, dt: number) => {
    if (target !== to) {
      from = value;
      to = target;
      age = 0;
    }
    age += dt;
    const t = unit(age / 0.4);
    value = t === 1 ? to : from + (to - from) * t * t * (3 - 2 * t);
    return value;
  };
}

export function motionPhase(initiallyReduced: boolean) {
  let offset = initiallyReduced ? 0 : undefined;
  let previous: number | undefined;
  return (time: number, reduction: number) => {
    if (previous === undefined && initiallyReduced) offset = -0.65 * time;
    const delta = previous === undefined ? 0 : time - previous;
    previous = time;
    if (reduction) offset = (offset ?? 0) - 0.65 * delta * reduction;
    return offset === undefined ? time : time + offset;
  };
}

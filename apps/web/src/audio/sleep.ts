// Sleep deadline, countdown and linear fade envelope in audio seconds.
export function sleep(
  start: number,
  now: number,
  minutes: number,
  fade: number,
) {
  const end =
    minutes === 0 ? Infinity : start + 60 * Math.max(5, Math.min(480, minutes));
  const duration = Math.max(5, Math.min(120, fade));
  const remaining = Math.max(0, end - now);
  return {
    end,
    remaining,
    fadeStart: end - duration,
    factor: Math.min(1, remaining / duration),
  };
}

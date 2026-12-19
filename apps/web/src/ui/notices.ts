// Wording and timing for the inline error notices (server full, config check failed).

export const FULL_NOTICE = "The server is full right now.";
export const CONFIG_NOTICE =
  "Couldn’t check fire support. Showing rain. Fire controls are unavailable.";

// Whole seconds left until `retryAt` (epoch ms), rounded up; 0 once it has passed.
export function secondsLeft(retryAt: number, now: number) {
  return Math.max(0, Math.ceil((retryAt - now) / 1000));
}

export function retryLabel(seconds: number) {
  return seconds > 0 ? `Retry in ${seconds}` : "Retry";
}

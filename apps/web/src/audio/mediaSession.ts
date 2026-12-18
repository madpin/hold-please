// Optional system playback metadata and transport actions.
export function mediaSession(
  title: string,
  playing: boolean,
  play: () => void,
  pause: () => void,
  stop: () => void,
) {
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = "playback";
    if (!nav.mediaSession) return;
    nav.mediaSession.metadata = new MediaMetadata({
      title,
      artist: "hold-please",
    });
    nav.mediaSession.playbackState = playing ? "playing" : "paused";
    for (const [action, handler] of [
      ["play", play],
      ["pause", pause],
      ["stop", stop],
    ] as const) {
      try {
        nav.mediaSession.setActionHandler(action, handler);
      } catch {}
    }
  } catch {}
}

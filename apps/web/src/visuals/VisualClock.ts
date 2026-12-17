// Visual time in seconds, optionally synchronized to an audio source.
export function visualClock(
  source = () => performance.now() / 1000,
  latency = 0,
) {
  return () => source() - latency;
}

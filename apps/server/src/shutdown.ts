// A second signal or an eight-second deadline forces exit 1 during drain.
export const SHUTDOWN_MS = 8000;

export function createShutdown(
  stopAccepting: () => Promise<void>,
  closeStreams: () => void,
  closeDatabase: () => void,
  exit: (code: number) => void = process.exit,
) {
  let stopping = false;
  return async () => {
    if (stopping) return exit(1);
    stopping = true;
    const deadline = setTimeout(() => exit(1), SHUTDOWN_MS);
    console.info(JSON.stringify({ event: "shutdown" }));
    try {
      const drained = stopAccepting();
      closeStreams();
      await drained;
      closeDatabase();
    } catch {
      return exit(1);
    } finally {
      clearTimeout(deadline);
    }
    exit(0);
  };
}

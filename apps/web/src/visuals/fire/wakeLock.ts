// Screen wake lock for a running fire stage.
export function screenWakeLock(
  page: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">,
  device: Partial<Pick<Navigator, "wakeLock">>,
) {
  let running = false;
  let pending = false;
  let lock: WakeLockSentinel | undefined;
  let closed = false;
  let revision = 0;
  const wanted = () => running && !closed && !page.hidden;

  function release() {
    const held = lock;
    lock = undefined;
    void held?.release().catch(() => {});
  }

  async function update() {
    if (!wanted()) {
      release();
      return;
    }
    if (pending || (lock && !lock.released) || !device.wakeLock) return;
    pending = true;
    const requestedAt = revision;
    try {
      lock = await device.wakeLock.request("screen");
      if (!wanted()) release();
    } catch {
      // The browser can deny requests on battery power or in embedded pages.
    } finally {
      pending = false;
      if (requestedAt !== revision && wanted() && (!lock || lock.released))
        void update();
    }
  }

  function visibility() {
    revision++;
    void update();
  }
  page.addEventListener("visibilitychange", visibility);
  return {
    setRunning(value: boolean) {
      if (running === value) return;
      running = value;
      visibility();
    },
    destroy() {
      closed = true;
      page.removeEventListener("visibilitychange", visibility);
      release();
    },
  };
}

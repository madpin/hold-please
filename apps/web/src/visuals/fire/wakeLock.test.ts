import { expect, test } from "bun:test";
import { screenWakeLock } from "./wakeLock";

class Page extends EventTarget {
  hidden = false;
  show(visible: boolean) {
    this.hidden = !visible;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

test("wake lock serializes requests and reacquires on visibility", async () => {
  const page = new Page();
  let requests = 0;
  let releases = 0;
  const device = {
    wakeLock: {
      async request(type?: WakeLockType) {
        expect(type).toBe("screen");
        requests++;
        let released = false;
        return {
          get released() {
            return released;
          },
          async release() {
            released = true;
            releases++;
          },
        } as WakeLockSentinel;
      },
    },
  };
  const wake = screenWakeLock(page, device);
  wake.setRunning(true);
  page.show(true);
  expect(requests).toBe(1);
  await Promise.resolve();
  page.show(false);
  expect(releases).toBe(1);
  page.show(true);
  expect(requests).toBe(2);
  wake.destroy();
  await Promise.resolve();
  expect(releases).toBe(2);
  page.show(true);
  expect(requests).toBe(2);
});

test("wake lock tolerates unsupported and rejected requests", async () => {
  const page = new Page();
  for (const device of [
    {},
    { wakeLock: { request: () => Promise.reject(new Error("denied")) } },
  ]) {
    const wake = screenWakeLock(page, device);
    wake.setRunning(true);
    await Promise.resolve();
    wake.destroy();
  }
});

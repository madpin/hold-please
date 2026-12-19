import { afterEach, beforeEach, expect, test } from "bun:test";
import { mock } from "node:test";
import { streamFormat, streamUrl } from "./streamPlayer";

const nav = (userAgent = "Chrome", maxTouchPoints = 0) => ({
  userAgent,
  maxTouchPoints,
});
test.each([
  ["probably", "Chrome", 0, "disconnected", "opus"],
  ["maybe", "Chrome", 0, "disconnected", "opus"],
  ["", "Chrome", 0, "disconnected", "mp3"],
  ["probably", "iPhone", 0, "disconnected", "mp3"],
  ["probably", "iPad", 0, "disconnected", "mp3"],
  ["probably", "Macintosh", 5, "disconnected", "mp3"],
  ["probably", "Macintosh", 0, "disconnected", "opus"],
  ["probably", "Chrome", 0, "connected", "mp3"],
  ["probably", "Chrome", 0, "connecting", "mp3"],
] as const)(
  "negotiates %s / %s / %d / %s",
  (answer, ua, touches, state, expected) => {
    expect(
      streamFormat(
        {
          canPlayType: (type) => {
            expect(type).toBe("audio/ogg; codecs=opus");
            return answer;
          },
          remote: Object.assign(new EventTarget(), { state }),
        },
        nav(ua, touches),
      ),
    ).toBe(expected);
  },
);
test("encodes rounded position, optional seed and the server sleep range", () => {
  const saved = { id: "saved", seed: 1 };
  expect(streamUrl(saved, "opus", 30.16, 2, 330)).toBe(
    "/stream/saved?f=opus&t=30.2&seed=2&sleepMin=5.5",
  );
  expect(streamUrl(saved, "mp3", -1, 1, Infinity)).toBe(
    "/stream/saved?f=mp3&t=0.0",
  );
  expect(streamUrl(saved, "mp3", NaN, 1, 90)).toEndWith("t=0.0&sleepMin=5");
  expect(streamUrl(saved, "mp3", 0, 1, 500 * 60)).toEndWith("sleepMin=480");
});

class FakeAudio extends EventTarget {
  currentTime = 0;
  volume = 1;
  muted = false;
  paused = true;
  private source = "";
  urls: string[] = [];
  get src() {
    return this.source;
  }
  set src(url: string) {
    this.source = url;
    this.currentTime = 0;
    this.urls.push(url);
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  load() {}
  removeAttribute() {
    this.source = "";
  }
  canPlayType() {
    return "probably" as const;
  }
}

let audio: FakeAudio;
let output: InstanceType<typeof import("./background").BackgroundOutput>;
let player: typeof import("../state/store").player;
let actions: Record<string, () => void>;
let playbackState: string;
let localCalls: unknown[][];
let requests: { url: string; options?: RequestInit }[];
let probeStatus: number;
let saveStatus: number;
let pendingSave: Promise<Response> | undefined;
let elapsedMs: number;
const globals = new Map<string, PropertyDescriptor | undefined>();
function globalValue(name: string, value: unknown) {
  globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, value });
}

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  localCalls = [];
  actions = {};
  requests = [];
  probeStatus = 200;
  saveStatus = 200;
  pendingSave = undefined;
  elapsedMs = 0;
  globalValue("performance", { now: () => elapsedMs });
  playbackState = "";
  globalValue(
    "Audio",
    class extends FakeAudio {
      constructor() {
        super();
        audio = this;
      }
    },
  );
  globalValue("matchMedia", () => ({ matches: false }));
  globalValue(
    "MediaMetadata",
    class {
      constructor(readonly data: MediaMetadataInit) {}
    },
  );
  globalValue("navigator", {
    ...nav(),
    audioSession: {},
    mediaSession: {
      set playbackState(value: string) {
        playbackState = value;
      },
      setActionHandler(action: string, handler: () => void) {
        actions[action] = handler;
      },
    },
  });
  globalValue("fetch", async (url: string, options?: RequestInit) => {
    requests.push({ url, options });
    if (url === "/api/scenes") {
      if (pendingSave) return pendingSave;
      if (!saveStatus) throw new Error("offline");
      return Response.json({ id: "saved" }, { status: saveStatus });
    }
    return new Response(null, { status: probeStatus });
  });
  ({ player } = await import("../state/store"));
  const { BackgroundOutput } = await import("./background");
  player.setState({ playing: true, background: "local", streamNotice: "" });
  output = new BackgroundOutput({
    time: () => 30,
    remaining: () => 150,
    fadeOut: (seconds) => {
      localCalls.push(["fade", seconds]);
    },
    restore: () => {
      localCalls.push(["restore"]);
    },
    suspend: async () => {
      localCalls.push(["suspend"]);
    },
    resume: async (time, _sleep, playing) => {
      localCalls.push(["resume", time, playing]);
    },
  });
});
afterEach(() => {
  if (output.active) void output.returnLocal(false);
  else output.cancel();
  mock.timers.reset();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});
const emit = (event: string) => audio.dispatchEvent(new Event(event));
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

test("hands off on playing and returns at the stream position", async () => {
  await output.toggle();
  expect(requests[0].options?.headers).toHaveProperty("X-HP", "1");
  expect(audio.src).toBe("/stream/saved?f=opus&t=32.7&sleepMin=5");
  expect(localCalls).toEqual([]);
  expect(audio.volume).toBe(0);
  emit("playing");
  mock.timers.tick(650);
  expect(localCalls).toEqual([["fade", 0.65], ["suspend"]]);
  audio.currentTime = 12.5;
  await output.toggle();
  expect(localCalls.at(-1)).toEqual(["resume", 45.2, true]);
  expect(audio.src).toBe("");
});

test("ignores a scene save that completes after cancelling", async () => {
  let complete: (response: Response) => void = () => {};
  pendingSave = new Promise((resolve) => {
    complete = resolve;
  });
  const start = output.toggle();
  expect(player.getState().background).toBe("connecting");
  await output.toggle();
  complete(Response.json({ id: "saved" }));
  await start;
  expect(requests[0].options?.signal?.aborted).toBe(true);
  expect(audio.urls).toEqual([]);
  expect(player.getState().background).toBe("local");
});

test("shows capacity and keeps playing locally", async () => {
  await output.toggle();
  probeStatus = 503;
  emit("error");
  await flush();
  expect(player.getState().streamNotice).toBe("The server is full right now.");
  expect(player.getState().playing).toBe(true);
  expect(localCalls).toEqual([]);
});

test("startup timeout leaves local playback running and ignores late events", async () => {
  await output.toggle();
  mock.timers.tick(8000);
  emit("playing");
  expect(player.getState().background).toBe("local");
  expect(player.getState().playing).toBe(true);
  expect(localCalls).toEqual([]);
});

test.each([200, 406])(
  "retries Opus once on a startup error with probe status %d",
  async (status) => {
    await output.toggle();
    probeStatus = status;
    emit("error");
    await flush();
    expect(audio.src).toContain("?f=mp3&");
    emit("error");
    await flush();
    expect(audio.urls).toHaveLength(2);
    expect(player.getState().background).toBe("local");
  },
);

test("reconnects once, then resumes local playback at the last stream position", async () => {
  await output.toggle();
  emit("playing");
  mock.timers.tick(650);
  audio.currentTime = 4;
  emit("ended");
  expect(audio.src).toContain("&t=36.7");
  emit("playing");
  audio.currentTime = 2;
  emit("waiting");
  mock.timers.tick(8000);
  expect(audio.urls).toHaveLength(2);
  expect(localCalls.at(-1)).toEqual(["resume", 38.7, true]);
});

test("keeps a buffered stream playing when media time advances after a stall", async () => {
  await output.toggle();
  emit("playing");
  mock.timers.tick(650);
  emit("stalled");
  audio.currentTime = 1;
  emit("timeupdate");
  mock.timers.tick(8000);
  expect(audio.urls).toHaveLength(1);
  expect(output.active).toBe(true);
});

test("routes system play, pause and stop through the active output", async () => {
  await output.toggle();
  emit("playing");
  expect(playbackState).toBe("playing");
  expect(
    (navigator as Navigator & { audioSession: { type: string } }).audioSession
      .type,
  ).toBe("playback");
  expect(
    (navigator.mediaSession.metadata as unknown as { data: MediaMetadataInit })
      .data,
  ).toMatchObject({
    title: player.getState().scene.name,
    artist: "hold-please",
  });
  audio.currentTime = 3;
  actions.pause();
  expect(audio.paused).toBe(true);
  expect(playbackState).toBe("paused");
  actions.play();
  expect(audio.src).toContain("&t=35.7");
  emit("playing");
  actions.stop();
  expect(localCalls.at(-1)).toEqual(["resume", 35.7, false]);
  expect(player.getState().background).toBe("local");
});

test.each([
  [429, "Too many saves. Try again later."],
  [413, "This scene is too large to save."],
  [0, "Could not reach the server. Try again."],
] as const)(
  "keeps local audio when saving fails with %d",
  async (status, notice) => {
    saveStatus = status;
    await output.toggle();
    expect(player.getState().streamNotice).toBe(notice);
    expect(player.getState().playing).toBe(true);
    expect(localCalls).toEqual([]);
  },
);

test("fades against the original sleep deadline and pauses without reconnecting", async () => {
  await output.toggle();
  emit("playing");
  mock.timers.tick(650);
  elapsedMs = 135000;
  mock.timers.tick(40);
  expect(audio.volume).toBeCloseTo(0.5 * 10 ** -0.45);
  elapsedMs = 150000;
  mock.timers.tick(40);
  emit("ended");
  expect(audio.paused).toBe(true);
  expect(audio.urls).toHaveLength(1);
  expect(playbackState).toBe("paused");
  actions.play();
  expect(localCalls.at(-1)).toEqual(["resume", 32.7, true]);
});

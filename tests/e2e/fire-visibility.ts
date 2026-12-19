// Browser regression for background tabs and offscreen fire stages.
import assert from "node:assert/strict";

export async function checkFireVisibility(
  call: (method: string, params?: Record<string, unknown>) => Promise<unknown>,
  evaluate: (expression: string) => Promise<unknown>,
) {
  await call("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
    window.counts = { raf: 0, interval: 0, timeout: 0, draws: 0 };
    for (const [name, counter] of [["requestAnimationFrame", "raf"], ["setInterval", "interval"], ["setTimeout", "timeout"]]) {
      const original = window[name].bind(window);
      window[name] = (fn, ...args) => original(typeof fn === "function" ? function(...a) {
        counts[counter]++;
        return fn.apply(this, a);
      } : fn, ...args);
    }
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawArrays;
    proto.drawArrays = function(...args) {
      counts.draws++;
      return draw.apply(this, args);
    };
  })()`,
  });
  await call("Page.reload");
  const deadline = performance.now() + 30000;
  while (!(await evaluate("!!window.__fireShot && !!window.counts"))) {
    if (performance.now() > deadline) throw Error("Fire stage unavailable");
    await Bun.sleep(100);
  }
  const counters = async () =>
    (await evaluate("({...counts})")) as Record<string, number>;
  async function sample(name: string, ms: number, hidden: boolean) {
    assert.equal(await evaluate("document.hidden"), hidden);
    const before = await counters();
    await Bun.sleep(ms);
    const after = await counters();
    assert.equal(await evaluate("document.hidden"), hidden);
    const delta = Object.fromEntries(
      Object.keys(before).map((key) => [key, after[key] - before[key]]),
    );
    console.log(JSON.stringify({ name, ms, hidden, ...delta }));
    return delta;
  }
  const { targetInfo } = (await call("Target.getTargetInfo")) as {
    targetInfo: { targetId: string };
  };
  await Bun.sleep(1000);
  assert((await sample("visible", 1000, false)).draws > 0);
  const cover = (await call("Target.createTarget", { url: "about:blank" })) as {
    targetId: string;
  };
  await call("Target.activateTarget", cover);
  await Bun.sleep(500);
  const idle = { raf: 0, interval: 0, timeout: 0, draws: 0 };
  assert.deepEqual(await sample("background tab", 10000, true), idle);
  await call("Target.activateTarget", { targetId: targetInfo.targetId });
  await Bun.sleep(100);
  assert((await sample("resumed", 1000, false)).draws > 0);
  await evaluate(
    'document.querySelector(".hp-stage").style.transform = "translateX(200vw)"',
  );
  await Bun.sleep(500);
  assert.deepEqual(await sample("offscreen", 2000, false), idle);
  const before = await counters();
  await evaluate("window.__fireShot(3)");
  assert.equal((await counters()).draws, before.draws);
  await evaluate('document.querySelector(".hp-stage").style.transform = ""');
  assert((await sample("onscreen again", 1000, false)).draws > 0);
}

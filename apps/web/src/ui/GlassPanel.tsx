// Responsive player sheet and schema-driven parameter tabs.
import { effectiveThunderRate } from "@hold-please/engine";
import { clampScene, type ParameterPath } from "@hold-please/scene";
import * as Tabs from "@radix-ui/react-tabs";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { measureQuality, params, previewStrike } from "../audio/EngineHost";
import { previewDelayText } from "../audio/previewStrike";
import { chrome, toggleChrome } from "../state/chrome";
import { player, prefer } from "../state/store";
import {
  nextRate,
  positionToRate,
  quantity,
  RATE_STEPS,
  rateToPosition,
  sliderValue,
} from "../units";
import { groups } from "./groups";
import { Icon } from "./Icon";
import { LlmConnect } from "./LlmConnect";
import { MixActions } from "./MixActions";
import s from "./Player.module.css";
import { PresetCarousel } from "./PresetCarousel";
import { PromptBar } from "./PromptBar";
import { SceneTitle } from "./SceneTitle";
import { SheetHandle } from "./SheetHandle";
import { Slider } from "./Slider";
import { SurfaceTile } from "./SurfaceMixer";
import { ThunderRange } from "./ThunderRange";
import { TransportBar } from "./TransportBar";
import { useEdgeFade } from "./useEdgeFade";

const controls = groups();
controls.Advanced ??= [];
const tabNames = Object.keys(controls);

function setValue(path: ParameterPath, value: string | number | boolean) {
  const [group, key] = path.split(".");
  const scene = player.getState().scene;
  const patch = key
    ? { [group]: { ...Reflect.get(scene, group), [key]: value } }
    : { [group]: value };
  player.setState({ scene: clampScene({ ...scene, ...patch }), preset: "" });
  params(patch);
}
function setThunderRange(distance: number, spread: number) {
  const scene = player.getState().scene;
  const patch = { thunder: { ...scene.thunder, distance, spread } };
  player.setState({ scene: clampScene({ ...scene, ...patch }), preset: "" });
  params(patch);
}
// Moves the sliding tab indicator under the active tab and keeps it in view.
function useTabIndicator(list: RefObject<HTMLDivElement | null>, key: string) {
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    function place() {
      const active = el?.querySelector<HTMLElement>('[data-state="active"]');
      if (!el || !active || !key) return;
      el.style.setProperty("--tab-x", `${active.offsetLeft}px`);
      el.style.setProperty("--tab-w", `${active.offsetWidth}px`);
      const start = active.offsetLeft - 16;
      const end = active.offsetLeft + active.offsetWidth + 16 - el.clientWidth;
      if (el.scrollLeft > start || el.scrollLeft < end)
        el.scrollTo({ left: el.scrollLeft > start ? start : end });
    }
    place();
    void document.fonts?.ready.then(place);
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [list, key]);
}
export function GlassPanel() {
  const immersive = chrome((state) => state.immersive);
  const { scene, prefs, tab, playing } = player();
  const [snap, setSnap] = useState(0),
    [idle, setIdle] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const tabList = useEdgeFade();
  useTabIndicator(tabList, tab);
  // Peek can't scroll, so it always shows the top: title, transport, scenes.
  useLayoutEffect(() => {
    if (snap === 0) scroller.current?.scrollTo({ top: 0 });
  }, [snap]);
  useEffect(() => {
    let mounted = true;
    let timer = 0;
    const entrance = panel.current?.getAnimations() ?? [];
    void Promise.allSettled(
      entrance.map((animation) => animation.finished),
    ).then(() => {
      if (mounted) timer = window.setTimeout(measureQuality, 1800);
    });
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    let timer = 0;
    function wake() {
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(
        () =>
          setIdle(
            !panel.current?.matches(":hover") &&
              !matchMedia("(prefers-reduced-motion: reduce)").matches,
          ),
        6000,
      );
    }
    const events = [
      "pointermove",
      "pointerdown",
      "keydown",
      "focusin",
      "pointerout",
      "touchstart",
    ];
    wake();
    for (const e of events) window.addEventListener(e, wake);
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, wake);
    };
  }, []);
  return (
    <section
      inert={immersive}
      ref={panel}
      aria-label="Rain player"
      className={s.panel}
      data-idle={idle}
      data-snap={snap}
      data-collapsed={prefs.collapsed}
    >
      <SheetHandle panel={panel} snap={snap} setSnap={setSnap} />
      <div ref={scroller} className={s.panelScroll}>
        <header className={s.panelTitle}>
          <small>
            <span className={s.eq} data-playing={playing} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {playing ? "Now playing" : "Paused"}
          </small>

          <MixActions />
          <button
            type="button"
            aria-label="Hide interface"
            title="Hide interface (H)"
            onClick={toggleChrome}
          >
            <Icon name="hide" />
          </button>
          <button
            type="button"
            className={s.collapse}
            aria-label={prefs.collapsed ? "Expand panel" : "Collapse panel"}
            aria-expanded={!prefs.collapsed}
            onClick={() => prefer({ collapsed: !prefs.collapsed })}
          >
            <Icon name={prefs.collapsed ? "expand" : "collapse"} />
          </button>
          <SceneTitle name={scene.name} />
        </header>
        <TransportBar />
        <div className={s.details}>
          <PresetCarousel />
          <Tabs.Root
            className={s.sound}
            value={tab}
            onValueChange={(tab) => player.setState({ tab })}
          >
            <Tabs.List
              ref={tabList}
              aria-label="Sound controls"
              className={s.tabs}
            >
              {tabNames.map((name) => (
                <Tabs.Trigger key={name} value={name}>
                  {name}
                </Tabs.Trigger>
              ))}
              <span className={s.indicator} aria-hidden="true" />
            </Tabs.List>
            <div className={s.contentRow}>
              {Object.entries(controls).map(([name, items]) => (
                <Tabs.Content key={name} value={name} className={s.content}>
                  <div className={name === "Surfaces" ? s.tiles : s.fields}>
                    {name === "Advanced" && <LlmConnect />}
                    {items.map(({ path, param }) => {
                      const [group, key] = path.split(".");
                      const value = key
                        ? Reflect.get(Reflect.get(scene, group), key)
                        : scene.seed;
                      if (path === "thunder.spread") return null;
                      if (path === "thunder.distance")
                        return (
                          <ThunderRange
                            key={path}
                            distance={scene.thunder.distance}
                            spread={scene.thunder.spread}
                            onChange={setThunderRange}
                          />
                        );
                      if (path === "seed")
                        return (
                          <div key={path}>
                            Seed {value}{" "}
                            <button
                              type="button"
                              onClick={() =>
                                setValue(
                                  path,
                                  crypto.getRandomValues(new Uint32Array(1))[0],
                                )
                              }
                            >
                              Roll seed
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                navigator.clipboard.writeText(String(value))
                              }
                            >
                              Copy seed
                            </button>
                          </div>
                        );
                      if (param.kind === "choice")
                        return (
                          <label key={path}>
                            {param.label}
                            <select
                              value={value}
                              onChange={(e) => setValue(path, e.target.value)}
                            >
                              {param.values.map((v) => (
                                <option key={v} value={v}>
                                  {path === "thunder.delayMode"
                                    ? v[0].toUpperCase() + v.slice(1)
                                    : v}
                                </option>
                              ))}
                            </select>
                          </label>
                        );
                      if (param.kind === "boolean")
                        return (
                          <label key={path}>
                            {param.label}
                            <input
                              type="checkbox"
                              checked={value}
                              onChange={(e) => setValue(path, e.target.checked)}
                            />
                          </label>
                        );
                      const isRate = path === "thunder.rate";
                      const slider = (
                        <Slider
                          key={path}
                          label={
                            path === "thunder.rate"
                              ? "Rate setting"
                              : param.label
                          }
                          min={isRate ? 0 : param.min}
                          max={isRate ? 1 : param.max}
                          step={
                            isRate ? 1 / RATE_STEPS : param.integer ? 1 : 0.01
                          }
                          initial={
                            isRate
                              ? rateToPosition(Number(param.default))
                              : typeof param.default === "number"
                                ? param.default
                                : 0
                          }
                          value={isRate ? rateToPosition(value) : value}
                          text={sliderValue(path, value, param.unit)}
                          vertical={name === "Surfaces"}
                          onChange={(v) => {
                            if (!isRate) return setValue(path, v);
                            let next = positionToRate(v);
                            const pos = rateToPosition(value);
                            // An arrow key moves one step, which the snap can round back to the
                            // same rate; step to the neighbouring rate so the keyboard never sticks.
                            if (
                              next === value &&
                              v !== pos &&
                              Math.abs(v - pos) <= 1.5 / RATE_STEPS + 1e-9
                            )
                              next = nextRate(value, v - pos);
                            setValue(path, next);
                          }}
                        />
                      );
                      if (path === "thunder.rate")
                        return (
                          <div key={path}>
                            {slider}
                            <small className={s.effective}>
                              Effective now{" "}
                              <strong>
                                {scene.thunder.rate === 0
                                  ? "off"
                                  : quantity(
                                      effectiveThunderRate(scene, 1),
                                      "strikes/min",
                                      1,
                                    )}
                              </strong>
                            </small>
                          </div>
                        );
                      return name === "Surfaces" ? (
                        <SurfaceTile
                          key={path}
                          name={key as keyof typeof scene.surfaces}
                          active={value > 0}
                        >
                          {slider}
                        </SurfaceTile>
                      ) : (
                        slider
                      );
                    })}
                    {name === "Thunder" && (
                      <div>
                        <button
                          type="button"
                          onClick={() => void previewStrike()}
                        >
                          Preview strike
                        </button>{" "}
                        <small>{previewDelayText(scene)}</small>
                      </div>
                    )}
                    {name === "Advanced" && (
                      <>
                        <label>
                          Quality
                          <select
                            value={prefs.quality}
                            onChange={(e) =>
                              prefer({
                                quality: e.target.value as typeof prefs.quality,
                              })
                            }
                          >
                            {["Auto", "High", "Medium", "Low"].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Visuals
                          <select
                            value={prefs.visuals}
                            onChange={(e) =>
                              prefer({
                                visuals: e.target.value as typeof prefs.visuals,
                              })
                            }
                          >
                            {["off", "calm", "full"].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </label>
                        <Slider
                          label="Sleep fade"
                          value={prefs.fadeSec}
                          min={5}
                          max={120}
                          step={1}
                          initial={30}
                          text={quantity(prefs.fadeSec, "s")}
                          onChange={(fadeSec) => prefer({ fadeSec })}
                        />
                      </>
                    )}
                  </div>
                </Tabs.Content>
              ))}
            </div>
          </Tabs.Root>
        </div>
      </div>
      <PromptBar
        onExpand={() => setSnap(2)}
        onConnect={() => {
          prefer({ collapsed: false });
          setSnap(2);
          player.setState({ tab: "Advanced" });
          requestAnimationFrame(() =>
            panel.current
              ?.querySelector<HTMLElement>(
                '[aria-label="LLM connection"] button',
              )
              ?.focus(),
          );
        }}
      />
    </section>
  );
}

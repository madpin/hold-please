// Responsive player sheet and schema-driven parameter tabs.
import { effectiveThunderRate } from "@hold-please/engine";
import { clampScene, type ParameterPath } from "@hold-please/scene";
import * as Tabs from "@radix-ui/react-tabs";
import { useEffect, useRef, useState } from "react";
import { measureQuality, params, previewStrike } from "../audio/EngineHost";
import { previewDelayText } from "../audio/previewStrike";
import { player, prefer } from "../state/store";
import { quantity, sliderValue } from "../units";
import { groups } from "./groups";
import { Icon } from "./Icon";
import { LlmConnect } from "./LlmConnect";
import { MixActions } from "./MixActions";
import s from "./Player.module.css";
import { PresetCarousel } from "./PresetCarousel";
import { PromptBar } from "./PromptBar";
import { SheetHandle } from "./SheetHandle";
import { Slider } from "./Slider";
import { SurfaceTile } from "./SurfaceMixer";
import { TransportBar } from "./TransportBar";

const controls = groups();
controls.Advanced ??= [];
const tabNames = Object.keys(controls);
// Equal-width tab grid: rows of four, the last row stretched to fill.
function tabSpan(index: number) {
  const rows = Math.ceil(tabNames.length / 4);
  if (rows === 1) return 12 / tabNames.length;
  const last = tabNames.length - 4 * (rows - 1);
  return index >= 4 * (rows - 1) ? 12 / last : 3;
}

function setValue(path: ParameterPath, value: string | number | boolean) {
  const [group, key] = path.split(".");
  const scene = player.getState().scene;
  const patch = key
    ? { [group]: { ...Reflect.get(scene, group), [key]: value } }
    : { [group]: value };
  player.setState({ scene: clampScene({ ...scene, ...patch }), preset: "" });
  params(patch);
}
export function GlassPanel() {
  const { scene, prefs, tab, playing } = player();
  const [snap, setSnap] = useState(1),
    [idle, setIdle] = useState(false);
  const panel = useRef<HTMLElement>(null);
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
    wake();
    for (const e of [
      "pointermove",
      "pointerdown",
      "keydown",
      "focusin",
      "pointerout",
    ])
      window.addEventListener(e, wake);
    return () => {
      clearTimeout(timer);
      for (const e of [
        "pointermove",
        "pointerdown",
        "keydown",
        "focusin",
        "pointerout",
      ])
        window.removeEventListener(e, wake);
    };
  }, []);
  return (
    <section
      ref={panel}
      aria-label="Rain player"
      className={s.panel}
      data-idle={idle}
      data-snap={snap}
      data-collapsed={prefs.collapsed}
    >
      <SheetHandle panel={panel} snap={snap} setSnap={setSnap} />
      <div className={s.panelScroll}>
        <div className={s.panelTitle}>
          <div>
            <small>{playing ? "Now playing" : "Paused"}</small>
            <h1>{scene.name}</h1>
          </div>
          <button
            type="button"
            aria-label={prefs.collapsed ? "Expand panel" : "Collapse panel"}
            aria-expanded={!prefs.collapsed}
            onClick={() => prefer({ collapsed: !prefs.collapsed })}
          >
            <Icon name="panel" />
          </button>
        </div>
        <TransportBar />
        <MixActions />
        <div className={s.details}>
          <PresetCarousel />
          <Tabs.Root
            value={tab}
            onValueChange={(tab) => player.setState({ tab })}
          >
            <Tabs.List aria-label="Sound controls" className={s.tabs}>
              {tabNames.map((name, index) => (
                <Tabs.Trigger
                  key={name}
                  value={name}
                  style={{ gridColumn: `span ${tabSpan(index)}` }}
                >
                  {name}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {Object.entries(controls).map(([name, items]) => (
              <Tabs.Content key={name} value={name} className={s.content}>
                <div className={name === "Surfaces" ? s.tiles : s.fields}>
                  {name === "Advanced" && <LlmConnect />}
                  {items.map(({ path, param }) => {
                    const [group, key] = path.split(".");
                    const value = key
                      ? Reflect.get(Reflect.get(scene, group), key)
                      : scene.seed;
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
                    const slider = (
                      <Slider
                        key={path}
                        label={
                          path === "thunder.rate" ? "Rate setting" : param.label
                        }
                        min={param.min}
                        max={param.max}
                        step={param.integer ? 1 : 0.01}
                        initial={
                          typeof param.default === "number" ? param.default : 0
                        }
                        value={value}
                        text={sliderValue(path, value, param.unit)}
                        vertical={name === "Surfaces"}
                        onChange={(v) => setValue(path, v)}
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

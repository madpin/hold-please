// Interactive rain studio and scripted scene controls.

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { debugEnabled } from "../debug";
import {
  type Quality,
  type RainGlass,
  Stage,
  type VisualParams,
} from "../visuals";
import {
  type defaults,
  listeners,
  normalize,
  palette,
} from "../visuals/params";
import "./demo.css";

type Harness = Pick<RainGlass, "stats" | "setParams" | "flash" | "glassHit">;
declare global {
  interface Window {
    __hpVisuals?: Harness;
  }
}
const query = new URLSearchParams(location.search);
const initial = normalize({
  ...Object.fromEntries(
    [
      "intensity",
      "timeOfDay",
      "windSpeed",
      "windDirection",
      "glass",
      "blur",
      "flash",
    ].flatMap((k) => {
      const v = query.get(k) ?? (k === "windSpeed" ? query.get("wind") : null);
      return v === null ? [] : [[k, Number(v)]];
    }),
  ),
  listener: listeners.find((l) => l === query.get("listener")),
});
const tiers = ["CSS", "Lite", "Full"];
function timeName(h: number) {
  return h < 5 || h >= 21
    ? "Night"
    : h < 8
      ? "Dawn"
      : h < 17
        ? "Day"
        : h < 20
          ? "Dusk"
          : "Twilight";
}
function hours(h: number) {
  const m = Math.round(h * 60) % 1440;
  return [Math.floor(m / 60), m % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function Icon({ kind }: { kind: "rain" | "bolt" | "drop" | "sliders" }) {
  const paths = {
    rain: "M3 13 9 3m0 15 8-14m-2 17 6-10",
    bolt: "m14 2-9 12h6l-1 8 9-13h-6z",
    drop: "M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11Z",
    sliders: "M3 7h6m4 0h8M3 17h11m4 0h3M9 4v6m6 4v6",
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[kind]} />
    </svg>
  );
}
export function Demo() {
  const stage = useRef<RainGlass>(null),
    seq = useRef(0.43);
  const [p, setP] = useState(initial),
    [quality, setQuality] = useState<Quality>(() =>
      ["0", "1", "2"].includes(query.get("quality") ?? "")
        ? (Number(query.get("quality")) as Quality)
        : "auto",
    );
  const [panel, setPanel] = useState(() =>
      query.has("panel")
        ? query.get("panel") !== "0"
        : !matchMedia("(max-width:730px)").matches,
    ),
    [auto, setAuto] = useState(false),
    [stats, setStats] = useState({ fps: 0, tier: 0, frameMsP95: 0 });
  const change = useCallback((v: Partial<VisualParams>) => {
    setP((prev) => normalize(v, prev));
  }, []);
  const hit = useCallback(() => {
    seq.current = (seq.current + 0.61803399) % 1;
    stage.current?.glassHit(seq.current, 0.85);
  }, []);
  useEffect(() => {
    const api = stage.current;
    if (!api) return;
    if (debugEnabled)
      window.__hpVisuals = {
        get stats() {
          return api.stats;
        },
        setParams(v, seconds) {
          api.setParams(v, seconds);
        },
        flash: api.flash,
        glassHit: api.glassHit,
      };
    setStats({ ...api.stats });
    const timer = setInterval(() => setStats({ ...api.stats }), 500);
    return () => {
      clearInterval(timer);
      delete window.__hpVisuals;
    };
  }, []);
  useEffect(() => {
    if (auto) {
      const id = setInterval(hit, 750);
      return () => clearInterval(id);
    }
  }, [auto, hit]);
  function slider(
    key: Exclude<keyof typeof defaults, "listener" | "cloud">,
    label: string,
  ) {
    const min = key === "windDirection" ? -1 : 0,
      max = key === "timeOfDay" ? 24 : 1,
      value = p[key];
    const display =
      key === "timeOfDay"
        ? hours(value)
        : key === "windDirection"
          ? value === 0
            ? "Center"
            : `${Math.abs(Math.round(value * 100))}% ${value < 0 ? "L" : "R"}`
          : `${Math.round(value * 100)}%`;
    return (
      <label className="dial">
        <span>
          {label}
          <output>{display}</output>
        </span>
        <input
          type="range"
          min={min}
          max={max}
          step={max === 24 ? 0.25 : 0.01}
          value={value}
          aria-valuetext={display}
          style={
            {
              "--fill": `${((value - min) / (max - min)) * 100}%`,
            } as CSSProperties
          }
          onChange={(e) => change({ [key]: Number(e.target.value) })}
        />
      </label>
    );
  }
  const clean = query.get("panel") === "0" && !panel;
  return (
    <main
      className="studio"
      data-panel={panel}
      style={
        {
          "--amber": `color-mix(in srgb, #f3c59a 74%, rgb(${palette(p.timeOfDay)
            .slice(3)
            .map((v) => Math.round(v * 255))
            .join(" ")}))`,
        } as CSSProperties
      }
    >
      <Stage ref={stage} params={p} quality={quality} />
      {!clean && (
        <>
          <header className="mast">
            <Icon kind="rain" />
            <a href="/">hold-please</a>
            <i />
            Rain studio
          </header>
          <section className="caption">
            <div className="scene-tag">
              <span /> {timeName(p.timeOfDay)} session
            </div>
            <h1>
              Rain on <em>glass.</em>
            </h1>
            <div className="location">
              {hours(p.timeOfDay)} <b>·</b>{" "}
              {p.listener === "open" ? "Open air" : p.listener}
            </div>
          </section>
        </>
      )}
      {panel ? (
        <aside className="console">
          <div className="panel-title">
            <div>
              <Icon kind="sliders" />
              <h2>Scene controls</h2>
            </div>
            <button
              type="button"
              className="minimize"
              onClick={() => setPanel(false)}
              aria-label="Collapse controls"
            >
              −
            </button>
          </div>
          <div className="body-controls">
            <fieldset>
              <legend>Atmosphere</legend>
              {slider("intensity", "Rain intensity")}
              <div className="pair">
                {slider("windSpeed", "Wind speed")}
                {slider("windDirection", "Direction")}
              </div>
              {slider("timeOfDay", `Time of day · ${timeName(p.timeOfDay)}`)}
            </fieldset>
            <fieldset>
              <legend>Window</legend>
              <div className="pair">
                {slider("glass", "Glass")}
                {slider("blur", "Blur")}
              </div>
              <div className="label">Listener</div>
              <div className="segments">
                {listeners.map((l) => (
                  <button
                    type="button"
                    aria-pressed={p.listener === l}
                    key={l}
                    onClick={() => change({ listener: l })}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Events</legend>
              {slider("flash", "Flash strength")}
              <div className="actions">
                <button type="button" onClick={() => stage.current?.flash(1)}>
                  <Icon kind="bolt" />
                  Strike
                </button>
                <button type="button" onClick={hit}>
                  <Icon kind="drop" />
                  Hit
                </button>
                <label>
                  <input
                    type="checkbox"
                    checked={auto}
                    onChange={(e) => setAuto(e.target.checked)}
                  />{" "}
                  Auto hits
                </label>
              </div>
            </fieldset>
          </div>
          <footer>
            <label>
              Quality{" "}
              <select
                value={quality}
                onChange={(e) =>
                  setQuality(
                    e.target.value === "auto"
                      ? "auto"
                      : (Number(e.target.value) as Quality),
                  )
                }
              >
                {["auto", 0, 1, 2].map((q) => (
                  <option key={q} value={q}>
                    {q === "auto" ? "Auto" : `${q} · ${tiers[Number(q)]}`}
                  </option>
                ))}
              </select>
            </label>
            <span>
              {tiers[stats.tier]} · {Math.round(stats.fps)} fps ·{" "}
              {stats.frameMsP95.toFixed(1)} ms
            </span>
          </footer>
        </aside>
      ) : (
        !clean && (
          <button
            type="button"
            className="reopen"
            onClick={() => setPanel(true)}
          >
            <Icon kind="sliders" />
            Scene controls
          </button>
        )
      )}
    </main>
  );
}

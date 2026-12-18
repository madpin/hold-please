import { fireSlice, fireSliceHash } from "@hold-please/scene";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { firePosition, fireSeed, seekFire } from "../../audio/EngineHost";
import type { BurnSample } from "../../audio/fireTimeline";
import { player } from "../../state/store";
import {
  chartBase,
  chartChunks,
  chartX,
  chartY,
  curvePoints,
  duration,
  horizonFor,
  keyPosition,
  phaseAt,
  phaseMarks,
  placeLabels,
  type Source,
  sampleStep,
} from "./burnChart";
import s from "./Life.module.css";

type WindowData = {
  source: Source;
  from: number;
  horizon: number;
  samples: BurnSample[];
};
const anchor = (sec: number) => Math.floor(sec / 300) * 300;

function useWindow(source: Source, from: number) {
  const hash = fireSliceHash(fireSlice(source.seed, source.params));
  const snapshot = useRef({ hash, source });
  if (snapshot.current.hash !== hash) snapshot.current = { hash, source };
  const stableSource = snapshot.current.source;
  const [data, setData] = useState<WindowData | null>();
  useEffect(() => {
    const source = stableSource;
    const horizon = horizonFor(source.params);
    const chunks = chartChunks(source, from, horizon);
    const samples: BurnSample[] = [];
    let cancelIdle = () => {};
    const next = (deadline?: IdleDeadline) => {
      try {
        do {
          const batch = chunks.next();
          if (batch.done) {
            setData(samples.length ? { source, from, horizon, samples } : null);
            return;
          }
          samples.push(...batch.value);
        } while (deadline && deadline.timeRemaining() > 5);
        if (typeof requestIdleCallback === "function") {
          const id = requestIdleCallback(next, { timeout: 100 });
          cancelIdle = () => cancelIdleCallback(id);
        } else {
          const id = window.setTimeout(next, 0);
          cancelIdle = () => clearTimeout(id);
        }
      } catch {
        setData(null);
      }
    };
    const timer = window.setTimeout(next, 250);
    return () => {
      clearTimeout(timer);
      cancelIdle();
    };
  }, [from, stableSource]);
  return data;
}

const eventNames = {
  logAdded: "Log added",
  collapse: "Collapse",
  poker: "Poker",
  ignite: "Ignition",
  kettle: "Kettle",
  purr: "Cat purr",
  flare: "Flare",
  steam: "Steam",
};
function Chart({
  data,
  now,
  preview,
  setPreview,
  jump,
  local,
}: {
  data: WindowData;
  now: number;
  preview: number | null;
  setPreview: (time: number | null) => void;
  jump: (time: number) => void;
  local: boolean;
}) {
  const { source, from, horizon, samples } = data;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setWidth(Math.max(100, el.clientWidth)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const at = Math.max(from, Math.min(from + horizon, preview ?? now));
  const index = Math.min(
    samples.length - 1,
    Math.floor((at - from) / sampleStep(horizon)),
  );
  const current = samples[index];
  const next = samples[index + 1] ?? current;
  const burn =
    current.burn +
    (next.burn - current.burn) *
      (next.t === current.t ? 0 : (at - current.t) / (next.t - current.t));
  const phase = phaseAt(source.params, at, burn);
  const percent = Math.round(burn * 100);
  const delta = at - now;
  const relative =
    Math.abs(delta) < 1 ? "Now" : `${delta < 0 ? "−" : "+"}${duration(delta)}`;
  const valueText = `${relative}, ${phase.toLowerCase()}, burn ${percent} percent`;
  const x = (t: number) => chartX(t, from, horizon, width);
  const phases = useMemo(
    () => phaseMarks(samples, source.params),
    [samples, source.params],
  );
  const events = useMemo(
    () =>
      samples.flatMap((p, i) =>
        p.events
          .filter((e) => e.t <= from + horizon)
          .map((e) => {
            const next = samples[i + 1] ?? p;
            const burn =
              next.t === p.t
                ? p.burn
                : p.burn +
                  ((next.burn - p.burn) * (e.t - p.t)) / (next.t - p.t);
            return { e, y: chartY(burn), label: eventNames[e.kind], t: e.t };
          }),
      ),
    [samples, from, horizon],
  );
  const labels =
    source.params.life.mode === "steady"
      ? []
      : placeLabels(
          events
            .filter((e) => e.e.kind === "logAdded")
            .slice(0, 2)
            .concat(events.filter((e) => e.e.kind === "collapse").slice(0, 1))
            .sort((a, b) => a.t - b.t),
          from,
          horizon,
          width,
        );
  const points = useMemo(
    () => curvePoints(samples, from, horizon, width),
    [samples, from, horizon, width],
  );
  const alternative = [...phases, ...events]
    .filter((m) => m.t >= now)
    .sort((a, b) => a.t - b.t)
    .slice(0, 12);
  return (
    <div className={s.chart} ref={box}>
      <div className={s.readout}>
        <span>{relative}</span>
        <span>
          {phase} · {percent}%
        </span>
      </div>
      <svg viewBox={`0 0 ${width} 122`} aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#ff9a3c" stopOpacity=".56" />
            <stop offset="1" stopColor="#ff9a3c" stopOpacity=".025" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((i) => {
          const sec = from + (horizon * i) / 4;
          const align = i === 0 ? "start" : i === 4 ? "end" : "middle";
          const offset = sec - from;
          return (
            <g key={i}>
              <line
                x1={x(sec)}
                x2={x(sec)}
                y1="32"
                y2={chartBase + 2}
                stroke="#fff4e2"
                opacity=".14"
              />
              {i % 2 === 1 && width < 380 ? null : (
                <text x={x(sec)} y="115" textAnchor={align} className={s.axis}>
                  {i === 0
                    ? now - from < 1
                      ? "Now"
                      : duration(from)
                    : duration(offset + from)}
                </text>
              )}
            </g>
          );
        })}
        <polygon
          fill={`url(#${id})`}
          points={`${x(from)},${chartBase} ${points} ${x(samples[samples.length - 1].t)},${chartBase}`}
        />
        <polyline
          data-burn-curve=""
          points={points}
          fill="none"
          stroke="#ffb15c"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {events.map(({ e, y }, i) => {
          const key = `${e.t}-${e.kind}-${i}`;
          if (e.kind === "logAdded")
            return <circle key={key} cx={x(e.t)} cy={y} r="3" fill="#ffe1ae" />;
          if (e.kind === "purr" || e.kind === "kettle") {
            const length =
              e.kind === "purr" ? e.dur : e.bout.reduce((a, b) => a + b, 0);
            return (
              <line
                key={key}
                x1={x(e.t)}
                x2={x(Math.min(from + horizon, e.t + length))}
                y1={chartBase}
                y2={chartBase}
                stroke="#bd9680"
                strokeWidth="3"
              />
            );
          }
          const top = e.kind === "collapse" ? y : chartBase - 4;
          return (
            <line
              key={key}
              x1={x(e.t)}
              x2={x(e.t)}
              y1={top}
              y2={e.kind === "collapse" ? top + 8 : chartBase}
              stroke="#ddb697"
            />
          );
        })}
        {placeLabels(phases, from, horizon, width).map((m) => (
          <text
            className={s.phase}
            key={m.t}
            x={m.x}
            y="12"
            textAnchor="middle"
          >
            {m.label}
          </text>
        ))}
        {labels.map((m) => (
          <text
            className={s.event}
            key={m.t}
            x={m.x}
            y="28"
            textAnchor="middle"
          >
            {m.label.toLowerCase()}
          </text>
        ))}
        <line
          x1={x(at)}
          x2={x(at)}
          y1="32"
          y2={chartBase + 2}
          stroke="#fff6e6"
          strokeWidth="1.5"
        />
        <circle
          cx={x(at)}
          cy={chartY(burn)}
          r="8"
          fill="#fff3df"
          stroke="#ffb15c"
          strokeWidth="3"
        />
      </svg>
      <input
        className={s.scrub}
        type="range"
        aria-label="Fire timeline"
        aria-valuenow={Math.round(at - from)}
        aria-valuetext={valueText}
        disabled={!local}
        min="0"
        max={horizon}
        step="1"
        value={Math.round(at - from)}
        aria-describedby={`${id}-hint`}
        onChange={(e) => setPreview(from + e.currentTarget.valueAsNumber)}
        onPointerUp={(e) => {
          const time = from + e.currentTarget.valueAsNumber;
          if (Math.abs(x(time) - x(now)) > 3) jump(time);
          setPreview(null);
        }}
        onPointerCancel={() => setPreview(null)}
        onBlur={() => setPreview(null)}
        onKeyDown={(e) => {
          const target = keyPosition(e.key, at, now, from, horizon);
          if (target !== null) {
            e.preventDefault();
            setPreview(target);
          } else if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            if (e.key === "Enter" && preview !== null) jump(preview);
            setPreview(null);
          }
        }}
      />
      <span className={s.sr} id={`${id}-hint`}>
        Use arrows to preview or Page Up and Page Down to move ten minutes.
        Enter seeks. Escape cancels.
      </span>
      <ol className={s.sr} aria-label="Upcoming fire timeline events">
        {alternative.map((m) => (
          <li key={`${m.t}-${m.label}`}>
            {m.label} in {duration(m.t - now)}
          </li>
        ))}
      </ol>
      {!local && <small>Switch to local playback to seek.</small>}
    </div>
  );
}

export default function LifeScrubber({ params }: { params: Source["params"] }) {
  const sceneSeed = player((s) => s.scene.seed);
  const local = player((s) => s.background === "local");
  const [now, setNow] = useState(firePosition);
  const [from, setFrom] = useState(() => anchor(now));
  const [preview, setPreview] = useState<number | null>(null);
  const data = useWindow({ seed: fireSeed(sceneSeed), params }, from);
  useEffect(() => {
    function refresh() {
      const time = firePosition();
      setNow(time);
      if (time < from || time >= from + horizonFor(params))
        setFrom(anchor(time));
    }
    const timer = window.setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [from, params]);
  if (!data)
    return (
      <p className={s.message} role="status">
        {data === null ? "Timeline unavailable" : "Preparing fire timeline…"}
      </p>
    );
  return (
    <Chart
      data={data}
      now={now}
      preview={preview}
      setPreview={setPreview}
      local={local}
      jump={(t) => {
        seekFire(t);
        setNow(t);
      }}
    />
  );
}

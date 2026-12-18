// Procedural SVG miniatures for the preset cards.
import { type ReactNode, useId } from "react";
import { splitAny } from "../state/layers";
import { FireCover, MixCover } from "./FireArt";
import { findPreset } from "./scenes";

type Art = {
  sky: [string, string];
  light: { x: number; y: number; r: number; color: string };
  rain: number;
  body: (id: (name: string) => string) => ReactNode;
};

const streaks = Array.from({ length: 26 }, (_, i) => ({
  x: (i * 41) % 172,
  y: (i * 57) % 104,
  l: 5 + ((i * 7) % 6),
}));

const arts: Record<string, Art> = {
  "drizzle-leaves": {
    sky: ["#a9bcae", "#46604f"],
    light: { x: 128, y: 6, r: 70, color: "#f1f3dc" },
    rain: 0.28,
    body: (id) => (
      <>
        <path
          d="M0 62q14-16 30-8 10-14 26-6 14-12 30-2 16-10 34 0 18-8 40 6v44H0z"
          fill="#5f7d68"
          opacity=".7"
        />
        <path
          d="M0 74q20-10 40-2 22-12 46 0 20-8 38 2 20-6 36 4v26H0z"
          fill="#2f4c3a"
        />
        <g fill={`url(#${id("leaf")})`}>
          <path d="M-8 100Q2 58 46 52 34 88-8 100z" />
          <path d="M18 104q22-30 66-26-24 26-66 26z" opacity=".85" />
          <path d="M170 18q-36 2-48 34 34 0 48-34z" opacity=".9" />
        </g>
        <path
          d="M-4 98Q16 70 42 55M22 102q26-14 58-23M168 20q-22 12-44 30"
          stroke="#a8c79a"
          strokeOpacity=".35"
          strokeWidth=".8"
          fill="none"
        />
        <circle cx="34" cy="70" r="2.2" fill="#e8f4e4" opacity=".75" />
        <circle cx="140" cy="38" r="1.6" fill="#e8f4e4" opacity=".7" />
      </>
    ),
  },
  "tin-roof-night": {
    sky: ["#233656", "#0a1220"],
    light: { x: 34, y: 20, r: 46, color: "#cfdcf2" },
    rain: 0.3,
    body: () => (
      <>
        <circle cx="34" cy="20" r="7" fill="#eef3fb" />
        <path d="M-2 66 40 44l42 22 30-18 50 20v30H-2z" fill="#121c2c" />
        <path d="M40 44 82 66M112 48l50 20" stroke="#9fb6d8" strokeWidth=".9" />
        <path
          d="M-2 74h170M-2 80h170M-2 86h170M-2 92h170"
          stroke="#2a3a55"
          strokeWidth="1.2"
        />
        <path d="M-2 70 40 50l42 20v30H-2z" fill="#0b121e" opacity=".85" />
        <rect x="104" y="64" width="16" height="13" rx="1" fill="#f3b867" />
        <path d="M112 64v13M104 70.5h16" stroke="#3b2a1a" strokeWidth="1.2" />
        <circle cx="112" cy="70" r="20" fill="#f3b867" opacity=".16" />
      </>
    ),
  },
  "window-storm": {
    sky: ["#52606d", "#1b232c"],
    light: { x: 22, y: 92, r: 64, color: "#f0ae62" },
    rain: 0.5,
    body: () => (
      <>
        <path
          d="M8 30q18-18 40-8 16-16 38-4 22-12 44 4 20-2 30 10V0H8z"
          fill="#2b3541"
          opacity=".8"
        />
        <path d="m120 14-6 14h6l-8 16" stroke="#e6ecff" strokeWidth="1" />
        <path d="M0 74q40-8 80-2t80-4v28H0z" fill="#11171d" />
        <path d="M80 0v96M0 50h160" stroke="#0b0e11" strokeWidth="7" />
        <path
          d="M83.5 0v96M0 46.5h160"
          stroke="#d8b27c"
          strokeOpacity=".55"
          strokeWidth="1"
        />
        <rect
          x="2"
          y="2"
          width="156"
          height="92"
          fill="none"
          stroke="#0b0e11"
          strokeWidth="6"
        />
        <ellipse cx="38" cy="78" rx="14" ry="9" fill="#ffd394" opacity=".5" />
      </>
    ),
  },
  "distant-thunderstorm": {
    sky: ["#4b5674", "#1a2032"],
    light: { x: 112, y: 30, r: 36, color: "#f6e6b0" },
    rain: 0.14,
    body: (id) => (
      <>
        <path
          d="M64 70q-4-26 18-30 2-22 28-22 14-12 30-2 24 0 26 16-8 6-26 4 6 22-10 34z"
          fill={`url(#${id("cloud")})`}
        />
        <path
          d="M82 40q2-22 28-22 14-12 30-2 24 0 26 16"
          stroke="#f1dcb4"
          strokeOpacity=".55"
          fill="none"
        />
        <path
          d="M70 70v26M78 70l-3 26M90 70l-2 26M102 70l-4 26"
          stroke="#9aa6c6"
          strokeOpacity=".28"
        />
        <rect y="70" width="160" height="4" fill="#d79a6c" opacity=".55" />
        <path d="M0 72q30-4 60 0t50-2 50 2v24H0z" fill="#0d1018" />
      </>
    ),
  },
  "tent-downpour": {
    sky: ["#5a4636", "#1a1410"],
    light: { x: 80, y: 58, r: 52, color: "#f6b25d" },
    rain: 0,
    body: () => (
      <>
        <path d="M80 0 0 96h160z" fill="#7a5c40" opacity=".55" />
        <path d="M80 0 34 96M80 0l46 96M80 0v96" stroke="#2c2016" />
        <path d="M80 0 58 96M80 0l22 96" stroke="#f4cf9a" strokeOpacity=".22" />
        <path d="M80 50v8" stroke="#3a2a1a" strokeWidth="1.2" />
        <rect x="75" y="58" width="10" height="14" rx="3" fill="#ffd590" />
        <rect x="74" y="56" width="12" height="3" rx="1" fill="#3a2a1a" />
        <path d="M0 84q80-8 160 0v12H0z" fill="#120e0a" />
      </>
    ),
  },
  "car-rain": {
    sky: ["#1f2b40", "#090d16"],
    light: { x: 124, y: 46, r: 30, color: "#fff2d2" },
    rain: 0.34,
    body: () => (
      <>
        <path d="M0 58h160v14H0z" fill="#0b1019" />
        <ellipse cx="124" cy="52" rx="16" ry="2.4" fill="#fff2d2" />
        <ellipse cx="38" cy="56" rx="12" ry="1.8" fill="#ff5a4d" />
        <ellipse cx="58" cy="55" rx="6" ry="1.4" fill="#ff5a4d" opacity=".8" />
        <path
          d="M124 54v14M38 58v12"
          stroke="#ffcf9a"
          strokeOpacity=".3"
          strokeWidth="3"
        />
        <path d="M-10 96q20-26 90-26t90 26z" fill="#05070b" />
        <path
          d="M10 88q20-14 70-14t70 14"
          stroke="#6bd3e6"
          strokeOpacity=".45"
          fill="none"
        />
        <circle cx="62" cy="86" r="3" fill="#6bd3e6" opacity=".7" />
        <circle cx="98" cy="86" r="3" fill="#ffb35c" opacity=".7" />
      </>
    ),
  },
  "forest-after-rain": {
    sky: ["#a8bfae", "#36503f"],
    light: { x: 22, y: 4, r: 80, color: "#fbf4d6" },
    rain: 0.1,
    body: () => (
      <>
        <path d="M14 0h18l70 96H62z" fill="#fff8de" opacity=".13" />
        <path d="M40 0h10l58 96H88z" fill="#fff8de" opacity=".09" />
        <path
          d="M60 62 72 34l12 28m4 0 14-36 14 36m6 0 12-30 12 30m2 0 10-24 10 24z"
          fill="#6c8c78"
        />
        <path
          d="M0 74 14 40l14 34m-2 0 16-42 16 42m4 0 14-34 14 34m-4 0 18-46 18 46m2 0 14-36 14 36m4 0 12-28 12 28z"
          fill="#3c5a47"
        />
        <rect y="70" width="160" height="10" fill="#b8cbbd" opacity=".35" />
        <path
          d="M-6 96 10 50l16 46m-6 0 22-60 22 60m66 0 20-56 20 56z"
          fill="#15281d"
        />
      </>
    ),
  },
  "city-street-night": {
    sky: ["#2a2342", "#0b0b16"],
    light: { x: 126, y: 30, r: 40, color: "#ff6fb6" },
    rain: 0.36,
    body: (id) => (
      <>
        <path
          d="M0 60V30h14V18h16v42h8V8h18v52h10V26h14v34h10V14h20v46h10V32h14v28h28v4H0z"
          fill="#151527"
        />
        <g fill="#ffd79a" opacity=".85">
          <rect x="44" y="16" width="2" height="2" />
          <rect x="50" y="24" width="2" height="2" />
          <rect x="44" y="34" width="2" height="2" />
          <rect x="94" y="22" width="2" height="2" />
          <rect x="102" y="30" width="2" height="2" />
          <rect x="18" y="26" width="2" height="2" />
          <rect x="96" y="44" width="2" height="2" />
        </g>
        <rect x="118" y="36" width="20" height="3" rx="1.5" fill="#ff6fb6" />
        <rect x="70" y="32" width="12" height="2.4" rx="1.2" fill="#5ee0f0" />
        <rect y="62" width="160" height="34" fill={`url(#${id("street")})`} />
        <path
          d="M128 64v30M76 64v22M47 64v16"
          stroke="#ff6fb6"
          strokeOpacity=".45"
          strokeWidth="3"
        />
        <path
          d="M76 66v20"
          stroke="#5ee0f0"
          strokeOpacity=".4"
          strokeWidth="2"
        />
        <circle cx="22" cy="46" r="6" fill="#ffcf8a" opacity=".35" />
        <circle cx="150" cy="54" r="8" fill="#ff6fb6" opacity=".22" />
      </>
    ),
  },
  "porch-summer-storm": {
    sky: ["#4b6466", "#172428"],
    light: { x: 140, y: 8, r: 58, color: "#ffc477" },
    rain: 0.42,
    body: () => (
      <>
        <path
          d="M0 66q12-14 26-6 10-12 24-4 14-10 30 0 16-8 30 2 14-6 50 4v34H0z"
          fill="#0f1b1c"
        />
        <circle cx="140" cy="8" r="4" fill="#ffe2b0" />
        <path
          d="M0 70h160M0 76h160M0 92h160"
          stroke="#090c0d"
          strokeWidth="3"
        />
        <path
          d="M12 70v22M30 70v22M48 70v22M66 70v22M84 70v22M102 70v22M120 70v22M138 70v22M156 70v22"
          stroke="#090c0d"
          strokeWidth="3"
        />
        <path d="M0 69h160" stroke="#ffc477" strokeOpacity=".5" />
      </>
    ),
  },
};

const fallback: Art = {
  sky: ["#5a7480", "#18262e"],
  light: { x: 120, y: 10, r: 60, color: "#dfeee8" },
  rain: 0.3,
  body: () => <path d="M0 70q40-10 80-2t80-4v32H0z" fill="#10191e" />,
};

const warm: Art = {
  ...fallback,
  sky: ["#3b2418", "#100906"],
  light: { x: 80, y: 80, r: 70, color: "#ffb15c" },
};

export function sky(preset: string) {
  const layered = /^(fire|mix)\//.test(preset) && findPreset(preset);
  const {
    sky: [top, bottom],
    light,
  } = layered ? warm : Object.hasOwn(arts, preset) ? arts[preset] : fallback;
  return `radial-gradient(ellipse at ${light.x / 1.6}% ${light.y / 0.96}%, ${light.color}55, transparent 48%), linear-gradient(${top}, ${bottom})`;
}

// Fire and mix presets draw from their params; rain presets keep their hand-drawn art.
function LayeredArt({
  preset,
  id,
}: {
  preset: string;
  id: (n: string) => string;
}) {
  const entry = findPreset(preset);
  if (!entry || entry.kind === "rain") return null;
  const { scene, layers } = splitAny(entry.scene);
  if (!layers.fire) return null;
  return entry.kind === "mix" && layers.rain ? (
    <MixCover fire={layers.fire} rain={scene} id={id} />
  ) : (
    <FireCover fire={layers.fire} id={id} />
  );
}

export function SceneArt({ preset }: { preset: string }) {
  const art = Object.hasOwn(arts, preset) ? arts[preset] : fallback;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (name: string) => `art${uid}${name}`;
  if (/^(fire|mix)\//.test(preset) && findPreset(preset))
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 160 96"
        preserveAspectRatio="xMidYMid slice"
      >
        <LayeredArt preset={preset} id={id} />
      </svg>
    );
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 96"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={id("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={art.sky[0]} />
          <stop offset="1" stopColor={art.sky[1]} />
        </linearGradient>
        <radialGradient id={id("glow")}>
          <stop offset="0" stopColor={art.light.color} stopOpacity=".75" />
          <stop offset=".35" stopColor={art.light.color} stopOpacity=".22" />
          <stop offset="1" stopColor={art.light.color} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("leaf")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3f6a46" />
          <stop offset="1" stopColor="#14261a" />
        </linearGradient>
        <linearGradient id={id("cloud")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6d7590" />
          <stop offset="1" stopColor="#262c3e" />
        </linearGradient>
        <linearGradient id={id("street")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#24203a" />
          <stop offset="1" stopColor="#07070d" />
        </linearGradient>
      </defs>
      <rect width="160" height="96" fill={`url(#${id("sky")})`} />
      <circle
        cx={art.light.x}
        cy={art.light.y}
        r={art.light.r}
        fill={`url(#${id("glow")})`}
      />
      {art.body(id)}
      {art.rain > 0 && (
        <g stroke="#e8f1ff" strokeOpacity={art.rain} strokeWidth=".6">
          {streaks.map((d) => (
            <path
              key={`${d.x}-${d.y}`}
              d={`M${d.x} ${d.y}l-${d.l / 4} ${d.l}`}
            />
          ))}
        </g>
      )}
    </svg>
  );
}

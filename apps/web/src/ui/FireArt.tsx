// Procedural fire and mix covers for the preset cards (160 × 96, drawn from the preset's params).
import type { FireLayer, Scene } from "@hold-please/scene";
import type { ReactNode } from "react";

const ROOM: Record<string, [string, string]> = {
  living: ["#3b2418", "#100906"],
  cabin: ["#4a2c18", "#140b06"],
  hall: ["#34302e", "#0d0b0a"],
  outdoors: ["#1b2640", "#07090f"],
};
const TINT: Record<string, [string, string, string]> = {
  natural: ["#ff6a1a", "#ffb347", "#fff1c4"],
  amber: ["#ff8a1f", "#ffc35c", "#fff3cf"],
  rose: ["#ff4f6d", "#ff9bb0", "#ffe4ea"],
  violet: ["#8a4dff", "#c39bff", "#f0e6ff"],
  green: ["#2fb35a", "#8fe39a", "#e8ffe8"],
  blue: ["#2f6bff", "#7fb0ff", "#e6f0ff"],
};
const SKY: [string, string] = ["#43506a", "#141a26"];

type Id = (name: string) => string;

// Three blurred teardrop tongues; `h` is the flame height in px.
function Flame({
  x,
  base,
  h,
  id,
}: {
  x: number;
  base: number;
  h: number;
  id: Id;
}) {
  const tongue = (dx: number, scale: number, fill: string, opacity = 1) => {
    const t = h * scale;
    const w = t * 0.34;
    return (
      <path
        d={`M${x + dx} ${base - t}C${x + dx + w * 0.4} ${base - t * 0.55} ${x + dx + w} ${base - t * 0.3} ${x + dx + w * 0.8} ${base - t * 0.08}Q${x + dx} ${base + 2} ${x + dx - w * 0.8} ${base - t * 0.08}C${x + dx - w} ${base - t * 0.3} ${x + dx - w * 0.4} ${base - t * 0.55} ${x + dx} ${base - t}Z`}
        fill={fill}
        opacity={opacity}
      />
    );
  };
  return (
    <g filter={`url(#${id("blur")})`}>
      {tongue(-h * 0.22, 0.7, `url(#${id("flame")})`, 0.9)}
      {tongue(h * 0.24, 0.62, `url(#${id("flame")})`, 0.85)}
      {tongue(0, 1, `url(#${id("flame")})`)}
      {tongue(0, 0.5, `url(#${id("core")})`)}
    </g>
  );
}

function Logs({ x, y, w }: { x: number; y: number; w: number }) {
  return (
    <g stroke="#3a1f10" strokeWidth="4" strokeLinecap="round">
      <path d={`M${x - w / 2} ${y}l${w} -3`} />
      <path d={`M${x - w / 2 + 4} ${y - 3}l${w - 8} 3`} stroke="#4c2a15" />
      <path
        d={`M${x - w / 3} ${y + 1}h${(w * 2) / 3}`}
        stroke="#ff7a1f"
        strokeWidth="1"
        opacity=".8"
      />
    </g>
  );
}

// Housing composition: returns the scenery and where the flame sits.
function housing(kind: string): {
  back: ReactNode;
  front?: ReactNode;
  x: number;
  base: number;
  max: number;
} {
  switch (kind) {
    case "stove":
      return {
        back: (
          <>
            <rect x="74" y="2" width="12" height="20" fill="#26262a" />
            <rect x="46" y="20" width="68" height="6" rx="3" fill="#2e2e34" />
            <rect
              x="50"
              y="26"
              width="60"
              height="52"
              fill="#1d1d21"
              stroke="#4a4a52"
            />
            <rect
              x="58"
              y="34"
              width="44"
              height="34"
              rx="3"
              fill="#050302"
              stroke="#7a7a82"
              strokeWidth="1.4"
            />
          </>
        ),
        front: <path d="M60 36h12l-10 30h-2z" fill="#fff" opacity=".07" />,
        x: 80,
        base: 64,
        max: 26,
      };
    case "wall":
      return {
        back: (
          <rect
            x="18"
            y="34"
            width="124"
            height="34"
            rx="3"
            fill="#06060a"
            stroke="#8a6a52"
            strokeWidth="1.4"
          />
        ),
        x: 80,
        base: 62,
        max: 18,
      };
    case "pit":
    case "camp":
      return {
        back: (
          <>
            {[12, 40, 70, 104, 132, 150].map((sx, i) => (
              <circle
                key={sx}
                cx={sx}
                cy={8 + ((i * 7) % 18)}
                r=".9"
                fill="#fff"
                opacity=".8"
              />
            ))}
            <path
              d="M0 64l10-26 10 26 8-30 10 30 8-20 8 20 112 0V96H0z"
              fill="#04070d"
            />
            <rect y="66" width="160" height="30" fill="#14110e" />
          </>
        ),
        front:
          kind === "pit" ? (
            <ellipse
              cx="80"
              cy="78"
              rx="34"
              ry="8"
              fill="none"
              stroke="#5a524c"
              strokeWidth="5"
              strokeDasharray="7 2"
            />
          ) : (
            <Logs x={80} y={78} w={44} />
          ),
        x: 80,
        base: 76,
        max: 40,
      };
    case "chiminea":
      return {
        back: (
          <path
            d="M72 8h16l1 18q2 10 12 20 14 14 6 28-10 12-27 12t-27-12q-8-14 6-28 10-10 12-20z"
            fill="#b25c32"
          />
        ),
        front: (
          <ellipse
            cx="80"
            cy="62"
            rx="13"
            ry="14"
            fill="none"
            stroke="#5a2a18"
            strokeWidth="2.5"
          />
        ),
        x: 80,
        base: 72,
        max: 22,
      };
    case "candle":
      return {
        back: (
          <rect x="74" y="58" width="12" height="30" rx="2" fill="#efe2c8" />
        ),
        x: 80,
        base: 56,
        max: 14,
      };
    case "torch":
      return {
        back: (
          <>
            <rect
              x="0"
              y="0"
              width="160"
              height="96"
              fill="#2a2420"
              opacity=".5"
            />
            <path d="M76 52h8l-2 34h-4z" fill="#3a2a1a" />
            <path d="M70 52h20l-4 6h-12z" fill="#4a4a52" />
          </>
        ),
        x: 80,
        base: 52,
        max: 30,
      };
    case "forge":
      return {
        back: (
          <>
            <rect x="30" y="26" width="100" height="56" fill="#5a2e20" />
            <path
              d="M30 40h100M30 54h100M30 68h100M60 26v14M100 26v14M45 40v14M85 40v14M120 40v14"
              stroke="#2a140c"
              strokeWidth="1.5"
            />
            <rect x="56" y="48" width="48" height="28" rx="12" fill="#050302" />
          </>
        ),
        x: 80,
        base: 74,
        max: 26,
      };
    case "sauna":
      return {
        back: (
          <>
            <path
              d="M0 20h160M0 40h160M0 60h160"
              stroke="#6a4524"
              strokeWidth="2"
              opacity=".6"
            />
            <rect x="56" y="50" width="48" height="34" rx="4" fill="#2a2a2e" />
            <circle cx="70" cy="50" r="6" fill="#5a5a60" />
            <circle cx="84" cy="48" r="7" fill="#6a6a70" />
            <circle cx="96" cy="51" r="5" fill="#55555a" />
          </>
        ),
        x: 80,
        base: 50,
        max: 16,
      };
    default:
      return {
        back: (
          <>
            <path d="M28 96V44q0-36 52-36t52 36v52z" fill="#6e4733" />
            <path d="M38 96V46q0-28 42-28t42 28v50z" fill="#050302" />
          </>
        ),
        front: (
          <>
            <Logs x={80} y={80} w={50} />
            <rect x="20" y="86" width="120" height="10" fill="#2a1a12" />
            <rect
              x="20"
              y="86"
              width="120"
              height="1"
              fill="#e8b88a"
              opacity=".6"
            />
          </>
        ),
        x: 80,
        base: 80,
        max: 46,
      };
  }
}

function Defs({ id, tint }: { id: Id; tint: [string, string, string] }) {
  return (
    <>
      <filter id={id("blur")} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="0.9" />
      </filter>
      <linearGradient id={id("flame")} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor={tint[0]} />
        <stop offset=".6" stopColor={tint[1]} />
        <stop offset="1" stopColor={tint[1]} stopOpacity="0" />
      </linearGradient>
      <linearGradient id={id("core")} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stopColor={tint[2]} />
        <stop offset="1" stopColor={tint[2]} stopOpacity="0" />
      </linearGradient>
      <radialGradient id={id("pool")}>
        <stop offset="0" stopColor={tint[1]} stopOpacity=".55" />
        <stop offset=".45" stopColor={tint[0]} stopOpacity=".18" />
        <stop offset="1" stopColor={tint[0]} stopOpacity="0" />
      </radialGradient>
      <linearGradient id={id("vignette")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity=".6" />
      </linearGradient>
    </>
  );
}

function FireScene({
  fire,
  id,
  offsetY = 0,
  scale = 1,
}: {
  fire: FireLayer;
  id: Id;
  offsetY?: number;
  scale?: number;
}) {
  const p = fire.params;
  const h = housing(p.fire.housing);
  const flame =
    h.max *
    (0.55 + 0.45 * p.fire.size) *
    (0.75 + 0.4 * p.fire.intensity) *
    scale;
  return (
    <g transform={offsetY ? `translate(0 ${offsetY})` : undefined}>
      {h.back}
      <ellipse
        cx={h.x}
        cy={h.base - flame * 0.3}
        rx={30 + flame}
        ry={18 + flame * 0.6}
        fill={`url(#${id("pool")})`}
      />
      <Flame x={h.x} base={h.base} h={flame} id={id} />
      {h.front}
    </g>
  );
}

export function FireCover({ fire, id }: { fire: FireLayer; id: Id }) {
  const room = ROOM[fire.params.room.kind] ?? ROOM.living;
  const tint = TINT[fire.params.look.tint] ?? TINT.natural;
  return (
    <>
      <defs>
        <linearGradient id={id("room")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={room[0]} />
          <stop offset="1" stopColor={room[1]} />
        </linearGradient>
        <Defs id={id} tint={tint} />
      </defs>
      <rect width="160" height="96" fill={`url(#${id("room")})`} />
      {/* The card's caption covers the lower half, so the scene sits high. */}
      <FireScene fire={fire} id={id} offsetY={-24} />
      <rect y="94" width="160" height="2" fill={`url(#${id("vignette")})`} />
    </>
  );
}

const drops = Array.from({ length: 14 }, (_, i) => ({
  x: 8 + ((i * 37) % 64),
  y: 6 + ((i * 23) % 36),
}));

// Rain sky through a window at the back, the fire below, a layer glyph pair top-left.
export function MixCover({
  fire,
  rain,
  id,
}: {
  fire: FireLayer;
  rain: Scene;
  id: Id;
}) {
  const room = ROOM[fire.params.room.kind] ?? ROOM.living;
  const tint = TINT[fire.params.look.tint] ?? TINT.natural;
  const storm = rain.thunder.rate > 0;
  return (
    <>
      <defs>
        <linearGradient id={id("room")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={room[0]} />
          <stop offset="1" stopColor={room[1]} />
        </linearGradient>
        <linearGradient id={id("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={SKY[0]} />
          <stop offset="1" stopColor={SKY[1]} />
        </linearGradient>
        <Defs id={id} tint={tint} />
      </defs>
      <rect width="160" height="96" fill={`url(#${id("room")})`} />
      <g transform="translate(84 6)">
        <rect width="70" height="46" fill={`url(#${id("sky")})`} />
        {storm && (
          <path
            d="m48 4-5 11h5l-7 13"
            stroke="#e6ecff"
            strokeWidth="1"
            fill="none"
          />
        )}
        <g stroke="#dbe8ff" strokeOpacity=".5" strokeWidth=".7">
          {drops.map((d) => (
            <path key={`${d.x}-${d.y}`} d={`M${d.x - 4} ${d.y}l-1.5 5`} />
          ))}
        </g>
        <path d="M35 0v46M0 23h70" stroke="#0b0806" strokeWidth="3" />
        <rect
          width="70"
          height="46"
          fill="none"
          stroke="#0b0806"
          strokeWidth="4"
        />
        <rect
          width="70"
          height="46"
          fill="none"
          stroke={tint[1]}
          strokeOpacity=".25"
          strokeWidth="1"
        />
      </g>
      <g transform="translate(-4 -6) scale(0.62)">
        <FireScene fire={fire} id={id} scale={1.2} />
      </g>
      <g transform="translate(6 6)">
        <rect width="30" height="16" rx="8" fill="#000" opacity=".45" />
        <path
          d="M10 4c.6 2.2 3 3 3 5.6a3 3 0 0 1-6 0c0-1.2.6-2 1.2-2.6 0 1.2.6 1.8 1.2 1.8-.6-1.8 0-3.4.6-4.8z"
          fill="#ffb15c"
        />
        <path
          d="M19 5v4a1.3 1.3 0 0 1-2.6 0M24 4v6a1.6 1.6 0 0 1-3.2 0"
          stroke="#b4d0f0"
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
        />
      </g>
      <rect y="94" width="160" height="2" fill={`url(#${id("vignette")})`} />
    </>
  );
}

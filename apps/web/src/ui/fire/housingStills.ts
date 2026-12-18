// Procedural housing thumbnails.
import type { FireParams } from "@hold-please/scene";

const mk = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const f1 = (n: number) => n.toFixed(1);
// One tongue: irregular teardrop with its tip leaning; control points are randomised per side.
const tongue = (
  r: () => number,
  cx: number,
  w: number,
  h: number,
  lean: number,
) => {
  const x0 = cx - w,
    x1 = cx + w * (0.8 + r() * 0.4),
    tx = cx + lean;
  const a1 = 0.2 + r(),
    a2 = 0.2 + r(),
    b1 = 0.1 + r() * 0.9,
    b2 = 0.1 + r() * 0.9;
  const k1 = 0.25 + r() * 0.25,
    k2 = 0.5 + r() * 0.25;
  return `M${f1(x0)} 0C${f1(x0 - a1 * w)} ${f1(-h * k1)} ${f1(tx - b1 * w - lean * 0.25)} ${f1(-h * k2)} ${f1(tx)} ${f1(-h)}C${f1(tx + b2 * w)} ${f1(-h * (k2 - 0.1))} ${f1(x1 + a2 * w)} ${f1(-h * k1 * 0.8)} ${f1(x1)} 0Z`;
};
// A flame is ~150 wide and ~215 tall (unit coordinates, base at y=0).
const flameCache: Record<number, string> = {};
function flameBody(v: number) {
  if (flameCache[v]) return flameCache[v];
  const r = mk(11 + v * 7);
  const set = (
    n: number,
    span: number,
    hMin: number,
    hMax: number,
    wMin: number,
    wMax: number,
    lean: number,
  ) =>
    Array.from({ length: n }, (_, i) => {
      const u = n === 1 ? 0.5 : i / (n - 1);
      const cx = (u - 0.5) * span + (r() - 0.5) * span * 0.2;
      const prof =
        0.5 + 0.5 * (1 - Math.abs(u - 0.5) * 1.5) + (r() - 0.5) * 0.35;
      return `<path d="${tongue(r, cx, wMin + (wMax - wMin) * r(), (hMin + (hMax - hMin) * r()) * Math.max(0.35, prof), (r() - 0.5) * lean)}"/>`;
    }).join("");
  const outer = set(7, 128, 120, 250, 9, 17, 90);
  const mid = set(5, 80, 85, 175, 7, 14, 60);
  const inner = set(3, 40, 55, 110, 6, 11, 34);
  const licks = Array.from({ length: 4 }, () => {
    const x = (r() - 0.5) * 70,
      y = -(185 + r() * 50),
      s = 4 + r() * 5;
    return `<path d="M${f1(x)} ${f1(y)}q${f1(s * 1.2)} ${f1(-s * 2.6)} ${f1(s * 0.2)} ${f1(-s * 4)}q${f1(-s * 1.6)} ${f1(s * 2.4)} ${f1(-s * 0.2)} ${f1(s * 4)}z"/>`;
  }).join("");
  const body = `<ellipse cx="0" cy="-74" rx="86" ry="108" fill="#ff5a14" opacity=".26" filter="url(#bf2)"/>
<g filter="url(#fd1)"><g fill="url(#fo)" opacity=".92">${outer}</g></g>
<g filter="url(#fd2)" style="mix-blend-mode:screen"><g fill="url(#fm)" opacity=".88">${mid}</g></g>
<g filter="url(#fd3)" style="mix-blend-mode:screen"><g fill="url(#fc)" opacity=".85">${inner}</g></g>
<g fill="#ffb04a" opacity=".7" filter="url(#bf)">${licks}</g>
<ellipse cx="0" cy="-24" rx="10" ry="38" fill="#fffbe8" opacity=".45" filter="url(#bf)"/>
<ellipse cx="0" cy="-8" rx="24" ry="11" fill="#fffbe8" opacity=".75" filter="url(#bf)"/>`;
  flameCache[v] = body;
  return body;
}
const fl = (x: number, y: number, s: number, extra = "", v = 0, sy = s) =>
  `<g transform="translate(${x} ${y}) scale(${s} ${sy})" ${extra}>${flameBody(v)}</g>`;

const defs = `<defs><linearGradient id="fo" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff9a2a"/><stop offset=".42" stop-color="#f4561a"/><stop offset=".74" stop-color="#d82e22"/><stop offset=".92" stop-color="#8a1a48" stop-opacity=".7"/><stop offset="1" stop-color="#5a1a70" stop-opacity="0"/></linearGradient>
<linearGradient id="fm" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd070"/><stop offset=".55" stop-color="#ff9a2a"/><stop offset="1" stop-color="#ff5a1a" stop-opacity="0"/></linearGradient>
<linearGradient id="fc" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fffbe8"/><stop offset=".55" stop-color="#ffe08a"/><stop offset="1" stop-color="#ffb04a" stop-opacity="0"/></linearGradient>
<radialGradient id="pool"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".75"/><stop offset=".45" stop-color="#d9531a" stop-opacity=".28"/><stop offset="1" stop-color="#d9531a" stop-opacity="0"/></radialGradient>
<radialGradient id="bed"><stop offset="0" stop-color="#ff5a14"/><stop offset=".6" stop-color="#b8300a"/><stop offset="1" stop-color="#2a0e06" stop-opacity="0"/></radialGradient>
<linearGradient id="hot" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d9420e"/><stop offset=".6" stop-color="#ff9a2a"/><stop offset="1" stop-color="#fff6d8"/></linearGradient>
<filter id="fd1" x="-30%" y="-25%" width="160%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".012 .02" numOctaves="2" seed="3" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="26" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="1.7"/></filter>
<filter id="fd2" x="-30%" y="-25%" width="160%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".015 .026" numOctaves="2" seed="9" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="22" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="2"/></filter>
<filter id="fd3" x="-30%" y="-25%" width="160%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".02 .035" numOctaves="2" seed="5" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="16" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="1.6"/></filter>
<filter id="bf" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="bf2" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="22"/></filter>
<pattern id="bricks" width="120" height="48" patternUnits="userSpaceOnUse"><rect width="120" height="48" fill="#080403"/>
<rect x="1" y="1" width="58" height="22" rx="2" fill="#5a3526"/><rect x="61" y="1" width="58" height="22" rx="2" fill="#4a2b1e"/>
<rect x="-29" y="25" width="58" height="22" rx="2" fill="#503022"/><rect x="31" y="25" width="58" height="22" rx="2" fill="#63402e"/><rect x="91" y="25" width="58" height="22" rx="2" fill="#4a2b1e"/>
<path d="M1 2h58M61 2h58M31 26h58M-29 26h58M91 26h58" stroke="#ffc58a" stroke-opacity=".22" stroke-width="1.5"/></pattern>
<filter id="b3" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="b8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter></defs>`;
const bricksBg = (fill: string, line: string, op = 0.5) =>
  `<rect width="96" height="64" fill="${fill}"/>` +
  Array.from({ length: 8 }, (_, r) =>
    Array.from(
      { length: 7 },
      (_, c) =>
        `<rect x="${c * 15 + (r % 2) * 7 - 7}" y="${r * 8 + 1}" width="14" height="7" rx="1" fill="${line}" opacity="${op}"/>`,
    ).join(""),
  ).join("");
const stoneRing = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  n: number,
  front: boolean,
) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * Math.PI) / n + 0.2,
      y = Math.sin(a);
    if (front ? y < 0 : y >= 0) return "";
    const sh = 70 + ((i * 53) % 40);
    return `<ellipse cx="${(cx + rx * Math.cos(a)).toFixed(1)}" cy="${(cy + ry * y).toFixed(1)}" rx="${(front ? 6.4 : 5).toFixed(1)}" ry="${(front ? 4.2 : 3.2).toFixed(1)}" fill="rgb(${sh},${sh - 8},${sh - 18})"/><ellipse cx="${(cx + rx * Math.cos(a)).toFixed(1)}" cy="${(cy + ry * y - 1.2).toFixed(1)}" rx="${front ? 4.4 : 3.4}" ry="1.3" fill="#fff" opacity=".14"/>`;
  }).join("");
const STILL = {
  hearth: `<rect width="96" height="64" fill="#1a0e09"/><path d="M6 64V28Q6 3 48 3Q90 3 90 28V64Z" fill="#6e4733"/><path d="M9.8 64V28Q9.8 6.8 48 6.8Q86.2 6.8 86.2 28V64" fill="none" stroke="#2a160c" stroke-width="6.4" stroke-dasharray="6 1.2" opacity=".55"/><path d="M13 64V30Q13 10 48 10Q83 10 83 30V64Z" fill="#050302"/><ellipse cx="48" cy="54" rx="34" ry="22" fill="url(#pool)"/><path d="M13 64V30Q13 10 48 10Q83 10 83 30V64Z" fill="url(#bricks)" opacity=".18" style="mix-blend-mode:screen"/>${fl(48, 55, 0.2)}<rect x="24" y="53" width="48" height="7" rx="3.5" fill="#3a1f10"/><rect x="29" y="56" width="38" height="2" rx="1" fill="#ff7a1f" opacity=".85"/><rect x="2" y="58" width="92" height="6" fill="#2a1a12"/><rect x="2" y="58" width="92" height="1" fill="#e8b88a" opacity=".6"/>`,
  stove: `<rect width="96" height="64" fill="#120a07"/><ellipse cx="48" cy="52" rx="40" ry="16" fill="url(#pool)" opacity=".5"/><rect x="44" y="4" width="8" height="12" fill="#26262a"/><rect x="41" y="4" width="14" height="3" rx="1.5" fill="#4a4a52"/><rect x="15" y="15" width="66" height="5" rx="2.5" fill="#2e2e34"/><path d="M19 20h58v38H19z" fill="#1d1d21" stroke="#4a4a52"/><rect x="26" y="25" width="44" height="28" rx="3" fill="#050302" stroke="#7a7a82" stroke-width="1.2"/><clipPath id="cps"><rect x="27" y="26" width="42" height="26"/></clipPath><ellipse cx="48" cy="48" rx="19" ry="14" fill="url(#pool)"/><g clip-path="url(#cps)">${fl(48, 51, 0.12)}</g><path d="M28 27l14 0-12 24h-2z" fill="#fff" opacity=".07"/><rect x="72" y="34" width="3" height="10" rx="1.5" fill="#9a9aa2"/><rect x="23" y="58" width="6" height="5" fill="#0c0c0e"/><rect x="67" y="58" width="6" height="5" fill="#0c0c0e"/>`,
  wall: `<rect width="96" height="64" fill="#2c211c"/><rect x="0" y="0" width="96" height="64" fill="#4a352a" opacity=".35"/><rect x="10" y="18" width="76" height="30" rx="2.5" fill="#06060a" stroke="#8a6a52" stroke-width="1.4"/><rect x="13" y="38" width="70" height="7" rx="1" fill="#241812"/>${Array.from({ length: 22 }, (_, i) => `<circle cx="${16 + i * 3.1}" cy="${42 + (i % 2) * 1.4}" r="1.3" fill="#ffcf8a" opacity=".7"/>`).join("")}<path d="M16 44q2.4-14 4.8 0q2.4-19 4.8 0q2.4-11 4.8 0q2.4-22 4.8 0q2.4-14 4.8 0q2.4-18 4.8 0q2.4-10 4.8 0q2.4-21 4.8 0q2.4-13 4.8 0q2.4-17 4.8 0q2.4-9 4.8 0q2.4-15 4.8 0z" fill="#ffb347"/><path d="M16 44q2.4-7 4.8 0q2.4-9 4.8 0q2.4-5 4.8 0q2.4-11 4.8 0q2.4-7 4.8 0q2.4-8 4.8 0q2.4-5 4.8 0q2.4-10 4.8 0q2.4-6 4.8 0q2.4-8 4.8 0q2.4-4 4.8 0q2.4-7 4.8 0z" fill="#ffe3a0"/><rect x="10" y="18" width="76" height="30" rx="2.5" fill="#ffb347" opacity=".07"/><ellipse cx="48" cy="56" rx="38" ry="5" fill="#ffb347" opacity=".18" filter="url(#b3)"/>`,
  pit: `<defs><linearGradient id="pitsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#25384f"/><stop offset=".55" stop-color="#7a4a3a"/><stop offset="1" stop-color="#3a2a26"/></linearGradient></defs><rect width="96" height="64" fill="url(#pitsky)"/><rect y="36" width="96" height="28" fill="#1c1714"/><ellipse cx="48" cy="48" rx="46" ry="12" fill="#ff7a2b" opacity=".18" filter="url(#b3)"/><ellipse cx="48" cy="48" rx="34" ry="9" fill="#0c0705"/>${stoneRing(48, 48, 36, 9, 14, false)}<ellipse cx="48" cy="48" rx="26" ry="6" fill="url(#bed)"/>${fl(48, 49, 0.3, "", 0, 0.1)}${fl(48, 50, 0.18, "", 2, 0.07)}${stoneRing(48, 48, 36, 9, 14, true)}<circle cx="38" cy="30" r=".9" fill="#ffd36b"/><circle cx="58" cy="26" r=".8" fill="#ffd36b"/><circle cx="50" cy="22" r=".7" fill="#ff9a3c"/>`,
  camp: `<rect width="96" height="64" fill="#080d1e"/><circle cx="82" cy="12" r="5" fill="#e8ecff" opacity=".9"/><circle cx="84" cy="11" r="4.4" fill="#080d1e"/>${[
    [8, 7],
    [24, 14],
    [46, 5],
    [64, 11],
    [38, 17],
    [90, 26],
    [14, 24],
    [72, 22],
    [56, 4],
  ]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".9" fill="#fff"/>`)
    .join(
      "",
    )}<path d="M0 46l7-20 7 20 6-26 7 26 6-18 7 18 8-22 8 22 7-16 7 16 8-24 6 24V64H0z" fill="#04070d"/><path d="M68 56l11-20 11 20z" fill="#2a3a6a"/><path d="M79 56l-4-9h8z" fill="#ffb347"/><path d="M68 56l11-20" stroke="#6a80c0" stroke-width=".8"/><ellipse cx="44" cy="58" rx="34" ry="6" fill="#ff7a2b" opacity=".28" filter="url(#b3)"/><path d="M30 57l16-30M62 57L46 27M24 52l22-26M68 52L46 26" stroke="#3a2212" stroke-width="3.4" stroke-linecap="round"/>${fl(46, 56, 0.14, "", 0, 0.27)}<path d="M33 57l13-27M58 57L46 30" stroke="#4a2c16" stroke-width="3.2" stroke-linecap="round"/><ellipse cx="46" cy="58" rx="16" ry="3.4" fill="url(#bed)"/>`,
  chiminea: `<defs><linearGradient id="chi" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a3a22"/><stop offset=".4" stop-color="#c8683a"/><stop offset="1" stop-color="#6a3020"/></linearGradient></defs><rect width="96" height="64" fill="#0c1220"/><rect y="52" width="96" height="12" fill="#16140f"/><ellipse cx="48" cy="46" rx="34" ry="18" fill="url(#pool)" opacity=".7"/><path d="M42 6h12l1 13Q56 27 64 35Q74 45 68 55Q60 63 48 63Q36 63 28 55Q22 45 32 35Q40 27 41 19Z" fill="url(#chi)"/><rect x="40" y="4" width="16" height="4" rx="2" fill="#e0805a"/><path d="M36 36Q30 46 34 56" stroke="#e8946a" stroke-opacity=".5" stroke-width="2" fill="none"/><ellipse cx="48" cy="45" rx="10" ry="11" fill="#0e0503" stroke="#5a2a18" stroke-width="2"/><clipPath id="cpc"><ellipse cx="48" cy="45" rx="9" ry="10"/></clipPath><g clip-path="url(#cpc)">${fl(48, 53, 0.1)}</g><rect x="33" y="60" width="6" height="4" fill="#2a1a12"/><rect x="57" y="60" width="6" height="4" fill="#2a1a12"/>`,
  candle: `<rect width="96" height="64" fill="#0a0605"/><circle cx="48" cy="26" r="30" fill="url(#pool)"/><ellipse cx="48" cy="60" rx="28" ry="5" fill="#ffb347" opacity=".25" filter="url(#b3)"/><rect x="42" y="34" width="12" height="25" rx="2" fill="#efe0c0"/><rect x="42" y="34" width="12" height="4" rx="2" fill="#fff6e0"/><path d="M45 38v8M52 38v5" stroke="#d9c4a0" stroke-width="1.6" stroke-linecap="round"/><ellipse cx="48" cy="60" rx="14" ry="3" fill="#3a2a1a"/><path d="M48 34v-3" stroke="#222" stroke-width="1"/>${fl(48, 32, 0.085)}`,
  torch: `<rect width="96" height="64" fill="#0b0f1a"/>${bricksBg("#0b0f1a", "#1a2236", 0.9)}<circle cx="50" cy="20" r="28" fill="url(#pool)"/><path d="M42 63 52 30" stroke="#4a2c18" stroke-width="5.5" stroke-linecap="round"/><path d="M41 62 51 31" stroke="#8a5a30" stroke-width="1" opacity=".5"/><path d="M44 46h12M43 52h12" stroke="#222" stroke-width="2.6" stroke-linecap="round"/><path d="M45 30h13l-2 8H47z" fill="#2a2018"/><path d="M45 31h13" stroke="#8a7a60" stroke-width="1"/>${fl(51, 31, 0.15)}`,
  forge: `${bricksBg("#150b08", "#3a2118", 0.9)}<path d="M4 60V30Q4 20 22 20Q40 20 40 30V60Z" fill="#040201" stroke="#6a4030" stroke-width="2"/><ellipse cx="22" cy="54" rx="16" ry="6" fill="url(#bed)"/><clipPath id="cpf"><path d="M6 60V30Q6 22 22 22Q38 22 38 30V60Z"/></clipPath><g clip-path="url(#cpf)">${fl(22, 56, 0.17)}</g><ellipse cx="50" cy="40" rx="30" ry="18" fill="#ff7a2b" opacity=".22" filter="url(#b3)"/><path d="M42 40Q50 38 57 39H88Q88 46 80 47H74Q73 50 77 53L82 58H54L58 53Q62 50 61 47H57Q48 47 42 40Z" fill="#0e0e12" stroke="#5a5a64" stroke-width=".9"/><path d="M57 39H88" stroke="#9a9aa6" stroke-width="1.2"/><rect x="52" y="33" width="34" height="4.4" rx="2.2" fill="url(#hot)" transform="rotate(-4 69 35)"/><rect x="52" y="33" width="34" height="4.4" rx="2.2" fill="#ff9a2a" opacity=".6" filter="url(#b3)" transform="rotate(-4 69 35)"/><circle cx="87" cy="30" r=".9" fill="#ffd36b"/><circle cx="81" cy="27" r=".7" fill="#ff9a3c"/><circle cx="90" cy="34" r=".7" fill="#ffd36b"/>`,
  sauna: `<rect width="96" height="64" fill="#3a2212"/>${Array.from({ length: 8 }, (_, i) => `<path d="M0 ${i * 8}H96" stroke="#1a0c05" stroke-width="1.2"/><path d="M0 ${i * 8 + 4}H96" stroke="#ffb870" stroke-opacity=".07" stroke-width="3"/>`).join("")}<rect x="0" y="46" width="96" height="6" fill="#4a2c16"/><ellipse cx="48" cy="40" rx="40" ry="24" fill="#ff7a2b" opacity=".2" filter="url(#b8)"/><rect x="26" y="34" width="44" height="26" rx="3" fill="#18181a" stroke="#5a5a60"/><rect x="31" y="42" width="34" height="14" rx="2" fill="#070304"/><ellipse cx="48" cy="52" rx="14" ry="5" fill="url(#pool)"/>${fl(48, 55, 0.07)}<ellipse cx="48" cy="34" rx="22" ry="7" fill="#2e2e32"/>${[
    [36, 31],
    [46, 28],
    [56, 31],
    [41, 34],
    [51, 34],
    [61, 34],
    [32, 34],
  ]
    .map(
      ([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="4.6" fill="#7a7a80"/><circle cx="${x - 1}" cy="${y - 1.4}" r="1.6" fill="#b0b0b8" opacity=".6"/>`,
    )
    .join(
      "",
    )}<ellipse cx="46" cy="14" rx="20" ry="9" fill="#fff" opacity=".28" filter="url(#b3)"/><ellipse cx="54" cy="8" rx="14" ry="6" fill="#fff" opacity=".22" filter="url(#b3)"/><path d="M40 26q-7-6 0-12t0-11M50 24q8-6 0-12t0-10M60 26q-6-5 0-10t1-9" stroke="#fff" stroke-opacity=".85" stroke-width="2.4" stroke-linecap="round" fill="none"/>`,
};

type Housing = FireParams["fire"]["housing"];
const stills = new Map<Housing, string>();

export function housingStill(id: Housing): string {
  const cached = stills.get(id);
  if (cached) return cached;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64" width="72" height="48">${defs}<clipPath id="frame"><rect width="96" height="64" rx="7"/></clipPath><g clip-path="url(#frame)">${STILL[id]}</g></svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  stills.set(id, uri);
  return uri;
}

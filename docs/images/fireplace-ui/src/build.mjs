// Generates the F14 mockup HTML files (self-contained, inline CSS + SVG) and renders them to PNG.
// Run: node build.mjs [outDir]   (needs playwright; see docs/fireplace-ui.md appendix)
// The PNGs are then converted to WebP (cwebp -q 84 -m 6) and deleted; only the .webp files are committed.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const here = path.dirname(new URL(import.meta.url).pathname);
const out = process.argv[2] ?? path.join(here, "..");
const require = createRequire(
  "/Users/tpinto/.nameless/workspace/by-project/hold-please/hold-please-shots/package.json",
);
const { chromium } = require("playwright");

// ---------- flames: organic, asymmetric, turbulence-displaced ----------
const mk = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const f1 = (n) => n.toFixed(1);
// One tongue: irregular teardrop with its tip leaning; control points are randomised per side.
const tongue = (r, cx, w, h, lean) => {
  const x0 = cx - w, x1 = cx + w * (0.8 + r() * 0.4), tx = cx + lean;
  const a1 = 0.2 + r(), a2 = 0.2 + r(), b1 = 0.1 + r() * 0.9, b2 = 0.1 + r() * 0.9;
  const k1 = 0.25 + r() * 0.25, k2 = 0.5 + r() * 0.25;
  return `M${f1(x0)} 0C${f1(x0 - a1 * w)} ${f1(-h * k1)} ${f1(tx - b1 * w - lean * 0.25)} ${f1(-h * k2)} ${f1(tx)} ${f1(-h)}C${f1(tx + b2 * w)} ${f1(-h * (k2 - 0.1))} ${f1(x1 + a2 * w)} ${f1(-h * k1 * 0.8)} ${f1(x1)} 0Z`;
};
// A flame is ~150 wide and ~215 tall (unit coordinates, base at y=0).
const FLAME_CACHE = {};
function flameBody(v) {
  if (FLAME_CACHE[v]) return FLAME_CACHE[v];
  const r = mk(11 + v * 7);
  const set = (n, span, hMin, hMax, wMin, wMax, lean) =>
    Array.from({ length: n }, (_, i) => {
      const u = n === 1 ? 0.5 : i / (n - 1);
      const cx = (u - 0.5) * span + (r() - 0.5) * span * 0.2;
      const prof = 0.5 + 0.5 * (1 - Math.abs(u - 0.5) * 1.5) + (r() - 0.5) * 0.35;
      return `<path d="${tongue(r, cx, wMin + (wMax - wMin) * r(), (hMin + (hMax - hMin) * r()) * Math.max(0.35, prof), (r() - 0.5) * lean)}"/>`;
    }).join("");
  const outer = set(7, 128, 120, 250, 9, 17, 90);
  const mid = set(5, 80, 85, 175, 7, 14, 60);
  const inner = set(3, 40, 55, 110, 6, 11, 34);
  const licks = Array.from({ length: 4 }, () => {
    const x = (r() - 0.5) * 70, y = -(185 + r() * 50), s = 4 + r() * 5;
    return `<path d="M${f1(x)} ${f1(y)}q${f1(s * 1.2)} ${f1(-s * 2.6)} ${f1(s * 0.2)} ${f1(-s * 4)}q${f1(-s * 1.6)} ${f1(s * 2.4)} ${f1(-s * 0.2)} ${f1(s * 4)}z"/>`;
  }).join("");
  const body = `<ellipse cx="0" cy="-74" rx="86" ry="108" fill="#ff5a14" opacity=".26" filter="url(#bf2)"/>
<g filter="url(#fd1)"><g fill="url(#fo)" opacity=".92">${outer}</g></g>
<g filter="url(#fd2)" style="mix-blend-mode:screen"><g fill="url(#fm)" opacity=".88">${mid}</g></g>
<g filter="url(#fd3)" style="mix-blend-mode:screen"><g fill="url(#fc)" opacity=".85">${inner}</g></g>
<g fill="#ffb04a" opacity=".7" filter="url(#bf)">${licks}</g>
<ellipse cx="0" cy="-24" rx="10" ry="38" fill="#fffbe8" opacity=".45" filter="url(#bf)"/>
<ellipse cx="0" cy="-8" rx="24" ry="11" fill="#fffbe8" opacity=".75" filter="url(#bf)"/>`;
  return (FLAME_CACHE[v] = body);
}
const fl = (x, y, s, extra = "", v = 0, sy = s) =>
  `<g transform="translate(${x} ${y}) scale(${s} ${sy})" ${extra}>${flameBody(v)}</g>`;

const defs = `<svg width="0" height="0" style="position:absolute"><defs>
<linearGradient id="fo" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff9a2a"/><stop offset=".42" stop-color="#f4561a"/><stop offset=".74" stop-color="#d82e22"/><stop offset=".92" stop-color="#8a1a48" stop-opacity=".7"/><stop offset="1" stop-color="#5a1a70" stop-opacity="0"/></linearGradient>
<linearGradient id="fm" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd070"/><stop offset=".55" stop-color="#ff9a2a"/><stop offset="1" stop-color="#ff5a1a" stop-opacity="0"/></linearGradient>
<linearGradient id="fc" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fffbe8"/><stop offset=".55" stop-color="#ffe08a"/><stop offset="1" stop-color="#ffb04a" stop-opacity="0"/></linearGradient>
<radialGradient id="pool"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".75"/><stop offset=".45" stop-color="#d9531a" stop-opacity=".28"/><stop offset="1" stop-color="#d9531a" stop-opacity="0"/></radialGradient>
<radialGradient id="bed"><stop offset="0" stop-color="#ff5a14"/><stop offset=".6" stop-color="#b8300a"/><stop offset="1" stop-color="#2a0e06" stop-opacity="0"/></radialGradient>
<linearGradient id="logg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a3520"/><stop offset=".35" stop-color="#34200f"/><stop offset="1" stop-color="#120a05"/></linearGradient>
<linearGradient id="hot" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d9420e"/><stop offset=".6" stop-color="#ff9a2a"/><stop offset="1" stop-color="#fff6d8"/></linearGradient>
<filter id="fd1" x="-30%" y="-25%" width="160%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".012 .02" numOctaves="2" seed="3" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="26" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="1.7"/></filter>
<filter id="fd2" x="-30%" y="-25%" width="160%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".015 .026" numOctaves="2" seed="9" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="22" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="2"/></filter>
<filter id="fd3" x="-30%" y="-25%" width="160%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".02 .035" numOctaves="2" seed="5" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="16" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="1.6"/></filter>
<filter id="bark" x="0" y="-5%" width="100%" height="110%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".018 .55" numOctaves="3" seed="6" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 .04  0 0 0 0 .02  0 0 0 0 .01  0 0 0 1.7 -.62" result="d"/><feComposite in="d" in2="SourceGraphic" operator="in" result="dd"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="dd"/></feMerge></filter>
<filter id="bf" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="bf2" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="22"/></filter>
<filter id="noise" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9 .7" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .32  0 0 0 0 .22  0 0 0 .55 -.2"/></filter>
<pattern id="bricks" width="120" height="48" patternUnits="userSpaceOnUse"><rect width="120" height="48" fill="#080403"/>
<rect x="1" y="1" width="58" height="22" rx="2" fill="#5a3526"/><rect x="61" y="1" width="58" height="22" rx="2" fill="#4a2b1e"/>
<rect x="-29" y="25" width="58" height="22" rx="2" fill="#503022"/><rect x="31" y="25" width="58" height="22" rx="2" fill="#63402e"/><rect x="91" y="25" width="58" height="22" rx="2" fill="#4a2b1e"/>
<path d="M1 2h58M61 2h58M31 26h58M-29 26h58M91 26h58" stroke="#ffc58a" stroke-opacity=".22" stroke-width="1.5"/></pattern>
<filter id="b5" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
<filter id="b3" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="b1" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1"/></filter>
<filter id="b8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter>
<filter id="b24" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="24"/></filter>
</defs></svg>`;
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

// ---------- logs, embers, sparks ----------
function log(x, y, len, rad, rot, k) {
  const r = mk(k);
  let cracks = "";
  for (let i = 0; i < 6; i++) {
    const cx = -len * 0.42 + r() * len * 0.8, cy = (r() - 0.5) * rad * 1.1, l = 10 + r() * 22;
    const d = `M${f1(cx)} ${f1(cy)}q${f1(l * 0.4)} ${f1((r() - 0.5) * 5)} ${f1(l)} ${f1((r() - 0.5) * 4)}`;
    cracks += `<path d="${d}" stroke="#ff6a14" stroke-width="2.6" stroke-linecap="round" fill="none" opacity=".75" filter="url(#b3)"/><path d="${d}" stroke="#ffb04a" stroke-width=".9" stroke-linecap="round" fill="none" opacity=".95"/>`;
  }
  let ridges = "";
  for (let i = 0; i < 6; i++) {
    const yy = -rad * 0.82 + i * rad * 0.33, x0 = -len * 0.46 + r() * 8;
    let d = `M${f1(x0)} ${f1(yy)}`;
    for (let k = 0; k < 7; k++) d += `q${f1(len * 0.07)} ${f1((r() - 0.5) * 3.6)} ${f1(len * 0.13)} ${f1((r() - 0.5) * 1.6)}`;
    ridges += `<path d="${d}" stroke="#070302" stroke-width="2" fill="none" stroke-linecap="round" opacity=".85"/><path d="${d}" transform="translate(0 1.8)" stroke="#a8754a" stroke-width="1" fill="none" stroke-linecap="round" opacity=".42"/>`;
  }
  const ex = len / 2 - rad * 0.3;
  return `<g transform="translate(${x} ${y}) rotate(${rot})">
<rect x="${-len / 2}" y="${-rad}" width="${len}" height="${rad * 2}" rx="${rad * 0.9}" fill="url(#logg)" filter="url(#bark)"/>
${ridges}<ellipse cx="${-len * 0.04}" cy="${-rad * 0.78}" rx="${len * 0.34}" ry="${rad * 0.55}" fill="#ff8a2a" opacity=".6" filter="url(#b3)" style="mix-blend-mode:screen"/><ellipse cx="${-len * 0.04}" cy="${-rad * 0.86}" rx="${len * 0.2}" ry="${rad * 0.22}" fill="#ffd08a" opacity=".55" filter="url(#b3)" style="mix-blend-mode:screen"/>
<path d="M${-len * 0.44} ${-rad * 0.62}H${len * 0.36}" stroke="#ffcb90" stroke-opacity=".2" stroke-width="2.6" stroke-linecap="round"/>
<path d="M${-len * 0.44} ${rad * 0.78}H${len * 0.4}" stroke="#ff6a14" stroke-opacity=".5" stroke-width="2" stroke-linecap="round" filter="url(#b3)"/>
${cracks}
<ellipse cx="${ex}" cy="0" rx="${rad * 0.5}" ry="${rad * 0.96}" fill="#33190b" stroke="#0c0502" stroke-width="1.2"/>
<ellipse cx="${ex}" cy="0" rx="${rad * 0.34}" ry="${rad * 0.66}" fill="none" stroke="#5a3418" stroke-width="1"/><ellipse cx="${ex}" cy="0" rx="${rad * 0.18}" ry="${rad * 0.36}" fill="none" stroke="#5a3418" stroke-width="1"/>
<ellipse cx="${-len / 2 + rad * 0.3}" cy="0" rx="${rad * 0.45}" ry="${rad * 0.95}" fill="#0c0502"/><ellipse cx="${-len / 2 + rad * 0.3}" cy="0" rx="${rad * 0.3}" ry="${rad * 0.7}" fill="none" stroke="#ff7a1f" stroke-opacity=".7" stroke-width="1.4" filter="url(#b1)"/></g>`;
}
const EMBERS = (() => {
  const r = mk(5), cols = ["#ff7a1f", "#ffb04a", "#ff4d0f", "#c8300a", "#ffd36b"];
  let s = "";
  for (let i = 0; i < 52; i++) {
    const x = (r() - 0.5) * 240, y = 16 + r() * 22, rx = 3 + r() * 8, ry = 1.6 + r() * 3.2, c = cols[Math.floor(r() * 5)], o = 0.55 + r() * 0.45;
    if (i % 3 === 0) s += `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx * 1.7)}" ry="${f1(ry * 2.2)}" fill="${c}" opacity=".35" filter="url(#b3)"/>`;
    s += `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${c}" opacity="${o.toFixed(2)}"/>`;
  }
  return s;
})();
function logsBack(cx, cy, s = 1) {
  return `<g transform="translate(${cx} ${cy}) scale(${s})"><ellipse cx="0" cy="14" rx="140" ry="26" fill="url(#bed)" filter="url(#b8)"/>${log(-36, -4, 160, 13, -12, 3)}${log(38, -6, 150, 12, 10, 8)}</g>`;
}
function logsFront(cx, cy, s = 1) {
  return `<g transform="translate(${cx} ${cy}) scale(${s})">${log(-2, 14, 180, 15, -2, 21)}${EMBERS}<ellipse cx="0" cy="28" rx="86" ry="6" fill="#ffd36b" opacity=".42" filter="url(#b3)"/></g>`;
}
function sparks(cx, cy, n, spread, up) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const t = rnd(), x = cx + (rnd() - 0.5) * spread * (0.4 + t), y = cy - t * up, r = 0.7 + rnd() * 1.9;
    const col = rnd() > 0.5 ? "#ffd36b" : "#ff7a1f", op = (0.35 + rnd() * 0.65) * (1 - t * 0.5);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 3).toFixed(1)}" fill="${col}" opacity="${(op * 0.25).toFixed(2)}" filter="url(#b3)"/>`;
    s += i % 3 === 0
      ? `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(r * 0.5).toFixed(1)}" ry="${(r * 2.4).toFixed(1)}" fill="${col}" opacity="${op.toFixed(2)}" transform="rotate(${(rnd() * 40 - 20).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`
      : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}" opacity="${op.toFixed(2)}"/>`;
  }
  return s;
}
// Blurred, rim-lit houseplant in the foreground (out of focus).
function plant(px, py, sc, flip = 1) {
  const leaves = [-64, -42, -22, -4, 16, 36, 58].map((a, i) => {
    const len = 70 + ((i * 37) % 40);
    return `<g transform="rotate(${a * flip})"><ellipse cx="0" cy="${-len}" rx="${8 + (i % 3) * 3}" ry="${len * 0.8}"/></g>`;
  }).join("");
  return `<g transform="translate(${px} ${py}) scale(${sc * flip} ${sc})" filter="url(#b5)">
<g fill="#ff9a3c" opacity=".5" transform="translate(${flip * 5} -3)">${leaves}</g><g fill="#050302">${leaves}<path d="M-30 0h60l-8 70h-44z"/></g></g>`;
}
// Full-screen lit room. o: {w,h,fx,fy,s,windowRain,plantAt}
function room(o) {
  const { w, h, fx, fy, s } = o;
  const archW = 300 * s;
  const lightY = fy - 90 * s;
  const arch = `M${fx - archW / 2} ${fy + 40 * s}V${fy - 190 * s}Q${fx - archW / 2} ${fy - 330 * s} ${fx} ${fy - 330 * s}Q${fx + archW / 2} ${fy - 330 * s} ${fx + archW / 2} ${fy - 190 * s}V${fy + 40 * s}Z`;
  const win = o.windowRain
    ? `<g><rect x="${fx - 440}" y="120" width="190" height="300" rx="4" fill="#101a2c"/>
<rect x="${fx - 440}" y="120" width="190" height="300" rx="4" fill="url(#ext)"/>
<clipPath id="winclip"><rect x="${fx - 440}" y="120" width="190" height="300" rx="4"/></clipPath><g clip-path="url(#winclip)">${Array.from({ length: 46 }, (_, i) => {
  const x = fx - 440 + rnd() * 190, y = 120 + rnd() * 270, run = i % 7 === 0, L = run ? 90 + rnd() * 110 : 14 + rnd() * 56, dx = L * 0.14, hr = run ? 1.9 : 0.9 + rnd() * 1.1;
  const wob = run ? `q${(-3 + rnd() * 6).toFixed(1)} ${(L * 0.35).toFixed(0)} ${(dx * 0.5).toFixed(1)} ${(L * 0.6).toFixed(0)}t${(dx * 0.5).toFixed(1)} ${(L * 0.4).toFixed(0)}` : `l${dx.toFixed(1)} ${L.toFixed(0)}`;
  const tx = x + dx, ty = y + L;
  return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}${wob}" stroke="#d6e8ff" stroke-opacity="${run ? 0.34 : 0.5}" stroke-width="${run ? 1.7 : 1.4}" fill="none" stroke-linecap="round"/><circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="${(hr * 1.8).toFixed(1)}" fill="#bcd6f4" opacity=".22"/><circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="${hr.toFixed(1)}" fill="#f2f8ff" opacity=".85"/><circle cx="${(tx - hr * 0.3).toFixed(1)}" cy="${(ty - hr * 0.35).toFixed(1)}" r="${(hr * 0.35).toFixed(1)}" fill="#fff"/>`;
}).join("")}${Array.from({ length: 16 }, () => `<circle cx="${(fx - 435 + rnd() * 180).toFixed(0)}" cy="${(125 + rnd() * 290).toFixed(0)}" r="${(1 + rnd() * 2).toFixed(1)}" fill="#cfe4ff" opacity=".4"/>`).join("")}</g>
<path d="M${fx - 440} 120h190v300h-190zM${fx - 345} 120v300M${fx - 440} 270h190" stroke="#0b0705" stroke-width="7" fill="none"/>
<rect x="${fx - 440}" y="120" width="190" height="300" fill="#ff9a3c" opacity=".16"/>
<circle cx="${fx - 380}" cy="330" r="30" fill="#ffb25c" opacity=".35" filter="url(#b8)"/></g>`
    : "";
  const bokeh = [[0.12, 0.2, 18], [0.2, 0.28, 11], [0.86, 0.14, 14], [0.7, 0.3, 9]].map(([a, b, r]) => `<circle cx="${(a * w).toFixed(0)}" cy="${(b * h * 0.5).toFixed(0)}" r="${r}" fill="#ffb25c" opacity=".16" filter="url(#b3)"/>`).join("");
  const pl = o.plantAt ? plant(o.plantAt[0], o.plantAt[1], o.plantAt[2], o.plantAt[3] ?? 1) : "";
  return `<svg class="bg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a0605"/><stop offset=".6" stop-color="#1c0f09"/><stop offset="1" stop-color="#0c0605"/></linearGradient>
<linearGradient id="ext" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c4366"/><stop offset="1" stop-color="#0d1524"/></linearGradient>
<linearGradient id="stone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6a4434"/><stop offset="1" stop-color="#241209"/></linearGradient>
<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a170d"/><stop offset=".5" stop-color="#120a06"/><stop offset="1" stop-color="#070403"/></linearGradient>
<radialGradient id="litg" gradientUnits="userSpaceOnUse" cx="${fx}" cy="${lightY}" r="${Math.max(w * 0.62, 420 * s)}"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".35" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></radialGradient>
<mask id="lit"><rect width="${w}" height="${h}" fill="url(#litg)"/></mask>
<radialGradient id="box" cx=".5" cy="1" r=".9"><stop offset="0" stop-color="#ff7a1f" stop-opacity=".62"/><stop offset=".5" stop-color="#7a2a0c" stop-opacity=".35"/><stop offset="1" stop-color="#050302" stop-opacity="0"/></radialGradient>
<pattern id="ledge" width="104" height="24" patternUnits="userSpaceOnUse"><rect width="104" height="24" fill="#2a170f"/><rect x="1" y="1" width="48" height="10" rx="2" fill="#80563f"/><rect x="51" y="1" width="52" height="10" rx="2" fill="#6c4634"/><rect x="-24" y="13" width="48" height="10" rx="2" fill="#6f4a38"/><rect x="26" y="13" width="52" height="10" rx="2" fill="#8c624a"/><rect x="80" y="13" width="40" height="10" rx="2" fill="#74503c"/><path d="M1 2h48M51 2h52M26 14h52M80 14h24" stroke="#ffd9a8" stroke-opacity=".28" stroke-width="1.2"/></pattern>
<radialGradient id="ledgeLit" gradientUnits="userSpaceOnUse" cx="${fx}" cy="${fy + 40 * s}" r="${260 * s}"><stop offset="0" stop-color="#ffb070" stop-opacity=".5"/><stop offset="1" stop-color="#ffb070" stop-opacity="0"/></radialGradient>
<radialGradient id="vig" cx=".5" cy=".42" r=".75"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="url(#wall)"/>
<rect width="${w}" height="${h}" fill="url(#bricks)" mask="url(#lit)" opacity=".62"/>
<rect width="${w}" height="${h}" filter="url(#noise)" mask="url(#lit)" opacity=".9" style="mix-blend-mode:overlay"/>
<ellipse cx="${fx}" cy="${fy - 70 * s}" rx="${w * 0.8}" ry="${h * 0.55}" fill="url(#pool)" opacity="1" style="mix-blend-mode:screen"/>
<ellipse cx="${fx}" cy="${fy - 40 * s}" rx="${260 * s}" ry="${300 * s}" fill="#ff8a2a" opacity=".35" filter="url(#b24)"/>
${win}
<path d="${arch}" fill="#070403" stroke="#c98a5a" stroke-opacity=".45" stroke-width="3"/>
<path d="${arch}" fill="url(#bricks)" opacity=".22" style="mix-blend-mode:screen"/>
<path d="${arch}" fill="url(#box)"/>
<path d="M${fx - archW / 2 - 26 * s} ${fy + 40 * s}V${fy - 190 * s}Q${fx - archW / 2 - 26 * s} ${fy - 358 * s} ${fx} ${fy - 358 * s}Q${fx + archW / 2 + 26 * s} ${fy - 358 * s} ${fx + archW / 2 + 26 * s} ${fy - 190 * s}V${fy + 40 * s}" fill="none" stroke="url(#stone)" stroke-width="${26 * s}" stroke-dasharray="${40 * s} 3"/>
<rect x="0" y="${fy + 52 * s}" width="${w}" height="${h}" fill="url(#floor)"/>
${Array.from({ length: 7 }, (_, i) => `<path d="M0 ${fy + (62 + i * i * 7 + i * 16) * s}H${w}" stroke="#000" stroke-opacity=".35" stroke-width="2"/>`).join("")}
<rect x="${fx - archW / 2 - 60 * s}" y="${fy + 38 * s}" width="${archW + 120 * s}" height="${24 * s}" fill="url(#ledge)"/>
<rect x="${fx - archW / 2 - 60 * s}" y="${fy + 38 * s}" width="${archW + 120 * s}" height="${24 * s}" fill="url(#ledgeLit)" style="mix-blend-mode:screen"/>
<rect x="${fx - archW / 2 - 60 * s}" y="${fy + 38 * s}" width="${archW + 120 * s}" height="2.5" fill="#ffd9a8" opacity=".85"/>
<rect x="${fx - archW / 2 - 60 * s}" y="${fy + 60 * s}" width="${archW + 120 * s}" height="${4 * s}" fill="#000" opacity=".55" filter="url(#b3)"/>
<ellipse cx="${fx}" cy="${fy + 100 * s}" rx="${w * 0.5}" ry="${70 * s}" fill="#ff7a2b" opacity=".34" filter="url(#b24)" style="mix-blend-mode:screen"/>
<ellipse cx="${fx}" cy="${fy + 62 * s}" rx="${150 * s}" ry="${10 * s}" fill="#ffc58a" opacity=".38" filter="url(#b8)"/>
<ellipse cx="${fx}" cy="${fy + 33 * s}" rx="${150 * s}" ry="${11 * s}" fill="#000" opacity=".75" filter="url(#b5)"/>
<g transform="translate(${fx} ${fy})">
${fl(0, 0, 1.5 * s, 'filter="url(#b8)" opacity=".7"', 1)}${logsBack(0, 8 * s, s)}${fl(-52 * s, 2 * s, 0.7 * s, "", 1)}${fl(56 * s, 2 * s, 0.8 * s, "", 2)}${fl(0, -2 * s, 1.2 * s, "", 0)}${logsFront(0, 6 * s, s)}</g>
${sparks(fx, fy - 120 * s, 56, 180 * s, 300 * s)}
${bokeh}${pl}
<rect width="${w}" height="${h}" fill="url(#vig)"/>
</svg>`;
}

const ICON = {
  fire: '<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/>',
  fireoff: '<path d="M12 3c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/><path d="m3 3 18 18"/>',
  rain: '<path d="M6 3v6a2 2 0 0 1-4 0M13 2v12a2 2 0 0 1-4 0M20 5v10a3 3 0 0 1-6 0"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor"/>',
  pause: '<path d="M8 5v14m8-14v14"/>',
  vol: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8q5 4 0 8"/>',
  moonz: '<path d="M17 15A7 7 0 0 1 8.5 6.5 7 7 0 1 0 17 15z"/><path d="M15 3h4l-4 4.5h4"/>',
  hide: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="m4 4 16 16"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4M7 11H4v10h16V11h-3"/>',
  mixes: '<path d="M4 5h16M4 10h16M4 15h10m3 0 4 3-4 3z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="15" r="1" fill="currentColor"/>',
  warn: '<path d="M12 3 2 20h20zM12 10v5M12 17.5v.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  vert: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  pinch: '<path d="m4 4 6 6M20 20l-6-6M4 10V4h6M20 14v6h-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5" stroke-width="2.6"/>',
  ring: '<circle cx="12" cy="12" r="7.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  poker: '<path d="M4 20 16 8M16 8c2-3 5-3 4 0-1 2-3 1-4 0z"/><path d="M13 5l2 2"/>',
  kettle: '<path d="M6 11h11v7a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM17 13h2a2 2 0 0 1 0 4h-2M9 11V9a3 3 0 0 1 6 0v2M12 6V4M3 9l3 2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  paw: '<circle cx="7" cy="10" r="1.7"/><circle cx="11" cy="6.5" r="1.7"/><circle cx="16" cy="7" r="1.7"/><circle cx="19" cy="11.5" r="1.7"/><path d="M8 18c0-3.500 3-6 5-6s5 2.500 4 6c-.5 2-3 2-4.500 1.200-1.500-.8-4.500 1-4.500-1.200z"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 11a3.5 3.5 0 0 1-.5 7z"/>',
};
const ic = (n, c = "") => `<svg class="ic ${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

// ---------- procedural housing stills (viewBox 96x64); reference drawings for ui/fire/housingStills.ts ----------
const bricksBg = (fill, line, op = 0.5) =>
  `<rect width="96" height="64" fill="${fill}"/>` +
  Array.from({ length: 8 }, (_, r) => Array.from({ length: 7 }, (_, c) => `<rect x="${c * 15 + (r % 2) * 7 - 7}" y="${r * 8 + 1}" width="14" height="7" rx="1" fill="${line}" opacity="${op}"/>`).join("")).join("");
const stoneRing = (cx, cy, rx, ry, n, front) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * Math.PI) / n + 0.2, y = Math.sin(a);
    if (front ? y < 0 : y >= 0) return "";
    const sh = 70 + ((i * 53) % 40);
    return `<ellipse cx="${(cx + rx * Math.cos(a)).toFixed(1)}" cy="${(cy + ry * y).toFixed(1)}" rx="${(front ? 6.4 : 5).toFixed(1)}" ry="${(front ? 4.2 : 3.2).toFixed(1)}" fill="rgb(${sh},${sh - 8},${sh - 18})"/><ellipse cx="${(cx + rx * Math.cos(a)).toFixed(1)}" cy="${(cy + ry * y - 1.2).toFixed(1)}" rx="${front ? 4.4 : 3.4}" ry="1.3" fill="#fff" opacity=".14"/>`;
  }).join("");
const STILL = {
  hearth: `<rect width="96" height="64" fill="#1a0e09"/><path d="M6 64V28Q6 3 48 3Q90 3 90 28V64Z" fill="#6e4733"/><path d="M9.8 64V28Q9.8 6.8 48 6.8Q86.2 6.8 86.2 28V64" fill="none" stroke="#2a160c" stroke-width="6.4" stroke-dasharray="6 1.2" opacity=".55"/><path d="M13 64V30Q13 10 48 10Q83 10 83 30V64Z" fill="#050302"/><ellipse cx="48" cy="54" rx="34" ry="22" fill="url(#pool)"/><path d="M13 64V30Q13 10 48 10Q83 10 83 30V64Z" fill="url(#bricks)" opacity=".18" style="mix-blend-mode:screen"/>${fl(48, 55, 0.2)}<rect x="24" y="53" width="48" height="7" rx="3.5" fill="#3a1f10"/><rect x="29" y="56" width="38" height="2" rx="1" fill="#ff7a1f" opacity=".85"/><rect x="2" y="58" width="92" height="6" fill="#2a1a12"/><rect x="2" y="58" width="92" height="1" fill="#e8b88a" opacity=".6"/>`,
  stove: `<rect width="96" height="64" fill="#120a07"/><ellipse cx="48" cy="52" rx="40" ry="16" fill="url(#pool)" opacity=".5"/><rect x="44" y="4" width="8" height="12" fill="#26262a"/><rect x="41" y="4" width="14" height="3" rx="1.5" fill="#4a4a52"/><rect x="15" y="15" width="66" height="5" rx="2.5" fill="#2e2e34"/><path d="M19 20h58v38H19z" fill="#1d1d21" stroke="#4a4a52"/><rect x="26" y="25" width="44" height="28" rx="3" fill="#050302" stroke="#7a7a82" stroke-width="1.2"/><clipPath id="cps"><rect x="27" y="26" width="42" height="26"/></clipPath><ellipse cx="48" cy="48" rx="19" ry="14" fill="url(#pool)"/><g clip-path="url(#cps)">${fl(48, 51, 0.12)}</g><path d="M28 27l14 0-12 24h-2z" fill="#fff" opacity=".07"/><rect x="72" y="34" width="3" height="10" rx="1.5" fill="#9a9aa2"/><rect x="23" y="58" width="6" height="5" fill="#0c0c0e"/><rect x="67" y="58" width="6" height="5" fill="#0c0c0e"/>`,
  wall: `<rect width="96" height="64" fill="#2c211c"/><rect x="0" y="0" width="96" height="64" fill="#4a352a" opacity=".35"/><rect x="10" y="18" width="76" height="30" rx="2.5" fill="#06060a" stroke="#8a6a52" stroke-width="1.4"/><rect x="13" y="38" width="70" height="7" rx="1" fill="#241812"/>${Array.from({ length: 22 }, (_, i) => `<circle cx="${16 + i * 3.1}" cy="${42 + (i % 2) * 1.4}" r="1.3" fill="#ffcf8a" opacity=".7"/>`).join("")}<path d="M16 44q2.4-14 4.8 0q2.4-19 4.8 0q2.4-11 4.8 0q2.4-22 4.8 0q2.4-14 4.8 0q2.4-18 4.8 0q2.4-10 4.8 0q2.4-21 4.8 0q2.4-13 4.8 0q2.4-17 4.8 0q2.4-9 4.8 0q2.4-15 4.8 0z" fill="#ffb347"/><path d="M16 44q2.4-7 4.8 0q2.4-9 4.8 0q2.4-5 4.8 0q2.4-11 4.8 0q2.4-7 4.8 0q2.4-8 4.8 0q2.4-5 4.8 0q2.4-10 4.8 0q2.4-6 4.8 0q2.4-8 4.8 0q2.4-4 4.8 0q2.4-7 4.8 0z" fill="#ffe3a0"/><rect x="10" y="18" width="76" height="30" rx="2.5" fill="#ffb347" opacity=".07"/><ellipse cx="48" cy="56" rx="38" ry="5" fill="#ffb347" opacity=".18" filter="url(#b3)"/>`,
  pit: `<defs><linearGradient id="pitsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#25384f"/><stop offset=".55" stop-color="#7a4a3a"/><stop offset="1" stop-color="#3a2a26"/></linearGradient></defs><rect width="96" height="64" fill="url(#pitsky)"/><rect y="36" width="96" height="28" fill="#1c1714"/><ellipse cx="48" cy="48" rx="46" ry="12" fill="#ff7a2b" opacity=".18" filter="url(#b3)"/><ellipse cx="48" cy="48" rx="34" ry="9" fill="#0c0705"/>${stoneRing(48, 48, 36, 9, 14, false)}<ellipse cx="48" cy="48" rx="26" ry="6" fill="url(#bed)"/>${fl(48, 49, 0.3, "", 0, 0.1)}${fl(48, 50, 0.18, "", 2, 0.07)}${stoneRing(48, 48, 36, 9, 14, true)}<circle cx="38" cy="30" r=".9" fill="#ffd36b"/><circle cx="58" cy="26" r=".8" fill="#ffd36b"/><circle cx="50" cy="22" r=".7" fill="#ff9a3c"/>`,
  camp: `<rect width="96" height="64" fill="#080d1e"/><circle cx="82" cy="12" r="5" fill="#e8ecff" opacity=".9"/><circle cx="84" cy="11" r="4.4" fill="#080d1e"/>${[[8, 7], [24, 14], [46, 5], [64, 11], [38, 17], [90, 26], [14, 24], [72, 22], [56, 4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".9" fill="#fff"/>`).join("")}<path d="M0 46l7-20 7 20 6-26 7 26 6-18 7 18 8-22 8 22 7-16 7 16 8-24 6 24V64H0z" fill="#04070d"/><path d="M68 56l11-20 11 20z" fill="#2a3a6a"/><path d="M79 56l-4-9h8z" fill="#ffb347"/><path d="M68 56l11-20" stroke="#6a80c0" stroke-width=".8"/><ellipse cx="44" cy="58" rx="34" ry="6" fill="#ff7a2b" opacity=".28" filter="url(#b3)"/><path d="M30 57l16-30M62 57L46 27M24 52l22-26M68 52L46 26" stroke="#3a2212" stroke-width="3.4" stroke-linecap="round"/>${fl(46, 56, 0.14, "", 0, 0.27)}<path d="M33 57l13-27M58 57L46 30" stroke="#4a2c16" stroke-width="3.2" stroke-linecap="round"/><ellipse cx="46" cy="58" rx="16" ry="3.4" fill="url(#bed)"/>`,
  chiminea: `<defs><linearGradient id="chi" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a3a22"/><stop offset=".4" stop-color="#c8683a"/><stop offset="1" stop-color="#6a3020"/></linearGradient></defs><rect width="96" height="64" fill="#0c1220"/><rect y="52" width="96" height="12" fill="#16140f"/><ellipse cx="48" cy="46" rx="34" ry="18" fill="url(#pool)" opacity=".7"/><path d="M42 6h12l1 13Q56 27 64 35Q74 45 68 55Q60 63 48 63Q36 63 28 55Q22 45 32 35Q40 27 41 19Z" fill="url(#chi)"/><rect x="40" y="4" width="16" height="4" rx="2" fill="#e0805a"/><path d="M36 36Q30 46 34 56" stroke="#e8946a" stroke-opacity=".5" stroke-width="2" fill="none"/><ellipse cx="48" cy="45" rx="10" ry="11" fill="#0e0503" stroke="#5a2a18" stroke-width="2"/><clipPath id="cpc"><ellipse cx="48" cy="45" rx="9" ry="10"/></clipPath><g clip-path="url(#cpc)">${fl(48, 53, 0.1)}</g><rect x="33" y="60" width="6" height="4" fill="#2a1a12"/><rect x="57" y="60" width="6" height="4" fill="#2a1a12"/>`,
  candle: `<rect width="96" height="64" fill="#0a0605"/><circle cx="48" cy="26" r="30" fill="url(#pool)"/><ellipse cx="48" cy="60" rx="28" ry="5" fill="#ffb347" opacity=".25" filter="url(#b3)"/><rect x="42" y="34" width="12" height="25" rx="2" fill="#efe0c0"/><rect x="42" y="34" width="12" height="4" rx="2" fill="#fff6e0"/><path d="M45 38v8M52 38v5" stroke="#d9c4a0" stroke-width="1.6" stroke-linecap="round"/><ellipse cx="48" cy="60" rx="14" ry="3" fill="#3a2a1a"/><path d="M48 34v-3" stroke="#222" stroke-width="1"/>${fl(48, 32, 0.085)}`,
  torch: `<rect width="96" height="64" fill="#0b0f1a"/>${bricksBg("#0b0f1a", "#1a2236", 0.9)}<circle cx="50" cy="20" r="28" fill="url(#pool)"/><path d="M42 63 52 30" stroke="#4a2c18" stroke-width="5.5" stroke-linecap="round"/><path d="M41 62 51 31" stroke="#8a5a30" stroke-width="1" opacity=".5"/><path d="M44 46h12M43 52h12" stroke="#222" stroke-width="2.6" stroke-linecap="round"/><path d="M45 30h13l-2 8H47z" fill="#2a2018"/><path d="M45 31h13" stroke="#8a7a60" stroke-width="1"/>${fl(51, 31, 0.15)}`,
  forge: `${bricksBg("#150b08", "#3a2118", 0.9)}<path d="M4 60V30Q4 20 22 20Q40 20 40 30V60Z" fill="#040201" stroke="#6a4030" stroke-width="2"/><ellipse cx="22" cy="54" rx="16" ry="6" fill="url(#bed)"/><clipPath id="cpf"><path d="M6 60V30Q6 22 22 22Q38 22 38 30V60Z"/></clipPath><g clip-path="url(#cpf)">${fl(22, 56, 0.17)}</g><ellipse cx="50" cy="40" rx="30" ry="18" fill="#ff7a2b" opacity=".22" filter="url(#b3)"/><path d="M42 40Q50 38 57 39H88Q88 46 80 47H74Q73 50 77 53L82 58H54L58 53Q62 50 61 47H57Q48 47 42 40Z" fill="#0e0e12" stroke="#5a5a64" stroke-width=".9"/><path d="M57 39H88" stroke="#9a9aa6" stroke-width="1.2"/><rect x="52" y="33" width="34" height="4.4" rx="2.2" fill="url(#hot)" transform="rotate(-4 69 35)"/><rect x="52" y="33" width="34" height="4.4" rx="2.2" fill="#ff9a2a" opacity=".6" filter="url(#b3)" transform="rotate(-4 69 35)"/><circle cx="87" cy="30" r=".9" fill="#ffd36b"/><circle cx="81" cy="27" r=".7" fill="#ff9a3c"/><circle cx="90" cy="34" r=".7" fill="#ffd36b"/>`,
  sauna: `<rect width="96" height="64" fill="#3a2212"/>${Array.from({ length: 8 }, (_, i) => `<path d="M0 ${i * 8}H96" stroke="#1a0c05" stroke-width="1.2"/><path d="M0 ${i * 8 + 4}H96" stroke="#ffb870" stroke-opacity=".07" stroke-width="3"/>`).join("")}<rect x="0" y="46" width="96" height="6" fill="#4a2c16"/><ellipse cx="48" cy="40" rx="40" ry="24" fill="#ff7a2b" opacity=".2" filter="url(#b8)"/><rect x="26" y="34" width="44" height="26" rx="3" fill="#18181a" stroke="#5a5a60"/><rect x="31" y="42" width="34" height="14" rx="2" fill="#070304"/><ellipse cx="48" cy="52" rx="14" ry="5" fill="url(#pool)"/>${fl(48, 55, 0.07)}<ellipse cx="48" cy="34" rx="22" ry="7" fill="#2e2e32"/>${[[36, 31], [46, 28], [56, 31], [41, 34], [51, 34], [61, 34], [32, 34]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.6" fill="#7a7a80"/><circle cx="${x - 1}" cy="${y - 1.4}" r="1.6" fill="#b0b0b8" opacity=".6"/>`).join("")}<ellipse cx="46" cy="14" rx="20" ry="9" fill="#fff" opacity=".28" filter="url(#b3)"/><ellipse cx="54" cy="8" rx="14" ry="6" fill="#fff" opacity=".22" filter="url(#b3)"/><path d="M40 26q-7-6 0-12t0-11M50 24q8-6 0-12t0-10M60 26q-6-5 0-10t1-9" stroke="#fff" stroke-opacity=".85" stroke-width="2.4" stroke-linecap="round" fill="none"/>`,
};
const HOUSES = [["hearth", "Hearth"], ["stove", "Stove"], ["wall", "Wall unit"], ["pit", "Fire pit"], ["chiminea", "Chiminea"], ["camp", "Campfire"], ["candle", "Candle"], ["torch", "Torch"], ["forge", "Forge"], ["sauna", "Sauna"]];
const still = (id, w = 72) => `<svg viewBox="0 0 96 64" width="${w}" height="${(w * 64) / 96}" style="border-radius:10px;display:block;overflow:hidden"><clipPath id="rc-${id}"><rect width="96" height="64" rx="7"/></clipPath><g clip-path="url(#rc-${id})">${STILL[id]}</g></svg>`;
const houseChip = (id, label, cls = "", w = 72, hide = false) => `<div class="hc ${cls}">${still(id, w)}<span${hide ? ' style="visibility:hidden"' : ""}>${label}</span></div>`;

// ---------- UI pieces ----------
const chip = (t, on = false, cls = "", style = "") => `<span class="chip ${on ? "on" : ""} ${cls}" ${style ? `style="${style}"` : ""}>${t}</span>`;
const slider = (label, pct, text, cls = "") => `<div class="sl ${pct === 0 ? "z" : ""} ${cls}"><div class="sh"><span>${label}</span><b>${text}</b></div><div class="tr"><i style="width:${pct}%"></i><u style="left:${pct}%"></u></div></div>`;
const roSlider = (label, pct, text) => `<div class="sl ro"><div class="sh"><span>${label}</span><b>${text}<em class="auto">auto</em></b></div><div class="tr"><i style="width:${pct}%"></i></div></div>`;
const therm = (pct, left, top, h = 250) => `<div class="therm" style="left:${left}px;top:${top}px;height:${h}px"><small>Intensity</small><b>${pct}%</b><div class="col"><i style="height:calc(${pct}% + 8px)"></i><u style="bottom:calc(${pct}% - 14px)"></u><span class="bulb"></span></div></div>`;
const foley = (t, on, extra = "") => `<span class="fo ${on ? "on" : ""} ${extra}">${ic(on ? "check" : "ring")}${t}</span>`;
const foleyI = (icn, t, on) => `<span class="fo ico ${on ? "on" : ""}">${ic(icn)}${on ? t : ""}</span>`;
const tabs = (arr, active, cls = "") => `<div class="tabs ${cls}">${arr.map((t) => `<span class="${t === active ? "on" : ""}">${t}</span>`).join("")}</div>`;
const lane = (type, state = "", gain = "0 dB", pct = 70) => (/^-?\d+ dB$/.test(gain) && (pct = Math.round(((parseInt(gain) + 30) / 36) * 100)), `<div class="lane ${type} ${state}"><span class="li">${ic(type)}</span><div class="ln"><b>${type === "fire" ? "Fire" : "Rain"}</b><div class="mini"><i style="width:${pct}%"></i></div></div><em>${gain}</em><span class="ms ${state.includes("muted") ? "lit" : ""}">M</span><span class="ms ${state.includes("solo") ? "lit s" : ""}">S</span></div>`);
const addLane = (t, cls = "") => `<div class="lane add ${cls}">${ic("plus")}<b>${t}</b></div>`;
const handle = '<div class="grab"></div>';
const brand = (style = "") => `<div class="brand" style="${style}"><span class="logo">${ic("fire")}</span><span class="wm">hold-please</span></div>`;
const header = (title, sub = "Now playing") => `<div class="hd"><small><span class="eq"><i></i><i></i><i></i></span>${sub}</small><span class="hb"><span class="ib">${ic("mixes")}</span><span class="ib">${ic("share")}</span><span class="hide">${ic("hide")}Hide UI</span></span><h1>${title}</h1></div>`;
const transport = (pct = 85) => `<div class="tp"><span class="play">${ic("pause")}</span>${ic("vol")}<div class="vol"><div class="sh"><span>Volume</span><b>${pct}%</b></div><div class="tr"><i style="width:${pct}%"></i><u style="left:${pct}%"></u></div></div><span class="slp">${ic("moonz")}Sleep</span></div>`;
const ibar = (pct = 60) => `<div class="ibar">${ic("fire")}<span>Intensity</span><div class="tr"><i style="width:${pct}%"></i><u style="left:${pct}%"></u></div><b>${pct}%</b></div>`;
const gest = (icon, text) => `<span class="gest">${ic(icon)}<span>${text}</span></span>`;

const CSS = `
*{box-sizing:border-box;margin:0}
:root{--fl:#ffb15c;--fire-light:#ff9a3c;--ink:#fff3e4;--muted:rgba(255,236,214,.85);--dim:rgba(255,236,214,.8);--lab:rgba(255,236,214,.85);--glass:radial-gradient(120% 60% at 50% -8%,#ff9a3c33,#ff9a3c00 70%),linear-gradient(180deg,#2a170ed0,#0e0806e8);--serif:"Iowan Old Style",Palatino,Georgia,serif;--sans:system-ui,-apple-system,"Segoe UI",sans-serif}
body{font:14px/1.4 var(--sans);color:var(--ink);background:#050302;-webkit-font-smoothing:antialiased}
.scr{position:relative;overflow:hidden;background:#0a0605}
.bg{position:absolute;inset:0;width:100%;height:100%}
.ic{width:20px;height:20px;flex:none}
.brand{position:absolute;display:flex;gap:9px;align-items:center;height:44px;padding:0 16px 0 7px;border-radius:99px;border:1px solid color-mix(in srgb,var(--fl) 40%,transparent);background:#1a0f0ad8;box-shadow:0 6px 24px #0008,0 0 24px #ff9a3c22}
.brand .logo{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(160deg,#ffe3b8,#ff9a3c 70%);color:#3a1608;box-shadow:0 0 14px #ff9a3c66}.brand .logo .ic{width:17px;height:17px;stroke-width:2.1}
.brand .wm{font:italic 400 20px/1 var(--serif);letter-spacing:-.03em;color:#fff3e4}
.glass{position:absolute;border-radius:26px;background:var(--glass);backdrop-filter:blur(22px) saturate(1.5);border:1px solid color-mix(in srgb,var(--fire-light) 48%,transparent);box-shadow:inset 0 1px 0 color-mix(in srgb,var(--fire-light) 70%,transparent),inset 0 0 0 1px #ffd9a014,inset 0 18px 40px -18px color-mix(in srgb,var(--fire-light) 38%,transparent),0 0 60px color-mix(in srgb,var(--fire-light) 26%,transparent),0 30px 80px #000b;padding:8px 14px 14px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.glass>*{flex:none}
.grab{align-self:center;width:42px;height:5px;border-radius:5px;background:#ffffff55;margin:2px 0 0}
.hd{position:relative;min-height:46px}
.hd small{display:flex;align-items:center;gap:7px;font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--fl);font-weight:700}
.eq{display:inline-flex;gap:2px;align-items:flex-end;height:11px}.eq i{width:3px;background:var(--fl);border-radius:1px}.eq i:nth-child(1){height:5px}.eq i:nth-child(2){height:11px}.eq i:nth-child(3){height:8px}
.hd h1{font:500 25px/1.1 var(--serif);margin-top:4px}
.hb{position:absolute;right:0;top:-6px;display:flex;gap:5px;align-items:center}
.hb .ib{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:#ffffff12;border:1px solid #ffffff2e;color:var(--muted)}.hb .ib .ic{width:19px;height:19px}
.hb .hide{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 12px 0 10px;border-radius:99px;background:#ffffff12;border:1px solid #ffffff2e;color:var(--ink);font-size:12.5px;font-weight:600}.hb .hide .ic{width:18px;height:18px}
.tp{display:flex;align-items:center;gap:10px;height:56px;padding:0 8px 0 8px;border-radius:99px;background:#00000066;border:1px solid #ffffff22}
.play{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(180deg,#ffe0b0,#ffb15c);color:#2a1308;box-shadow:0 0 22px #ff9a3c66;flex:none}
.tp>.ic{color:var(--muted)}.play .ic{color:#2a1308;width:22px;height:22px}.vol{flex:1;min-width:0}
.slp{display:inline-flex;align-items:center;gap:5px;height:38px;padding:0 12px 0 9px;border-radius:99px;border:1px solid #ffffff33;background:#ffffff10;font-size:12.5px;font-weight:600;color:var(--ink);flex:none}.slp .ic{width:18px;height:18px;color:var(--fl)}
.sh{display:flex;justify-content:space-between;font-size:13px;color:rgba(255,236,214,.85)}.sh b{font-weight:650;color:var(--ink)}
.tr{position:relative;height:6px;border-radius:6px;background:#ffffff4d;box-shadow:inset 0 0 0 1px #ffffff1c;margin:12px 0 9px}
.tr i{position:absolute;left:0;top:0;bottom:0;border-radius:6px;background:linear-gradient(90deg,#c4461a,#ff9a3c,#ffd9a0)}
.tr u{position:absolute;top:50%;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:#fff6e6;box-shadow:0 0 0 6px #ffb15c33,0 2px 6px #000a}
.sec{display:flex;flex-direction:column;gap:6px}
.lbl{display:inline-block;flex:none}.sec small,.lbl{font-size:12px;letter-spacing:.15em;text-transform:uppercase;color:var(--lab);font-weight:700}
.row{display:flex;gap:8px;overflow:hidden;padding:5px 6px;margin:-5px -6px}
.fade{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 64px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 64px),transparent)}
.glass:not(.wide) .lane em{display:none}
.chip{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border-radius:99px;background:#ffffff1c;border:1px solid #ffffff44;font-size:14px;font-weight:600;white-space:nowrap;color:#f6e8d8}
.chip.on{color:#2a1308;background:linear-gradient(180deg,#ffe3b8,#ffb15c);border-color:#ffd9a0;box-shadow:0 0 18px #ff9a3c55;font-weight:700}
.chip.fill{flex:1 1 auto;padding:0 12px}
.chip.sm{min-height:38px;padding:0 13px;font-size:13px}.chip.ghost{background:transparent;border-color:var(--fl);color:var(--fl)}
.chip .ic{width:17px;height:17px}
.tog{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 11px 0 8px;border-radius:99px;background:#ffb15c33;border:1px solid #ffd9a0aa;color:#ffe3b8;font-size:12px;font-weight:700;letter-spacing:.02em;position:relative}.tog::before{content:"";position:absolute;inset:-9px -4px}.tog i{width:16px;height:10px;border-radius:99px;background:#ffb15c;position:relative}.tog i::after{content:"";position:absolute;right:1.5px;top:1.5px;width:7px;height:7px;border-radius:50%;background:#2a1308}
.hc{flex:none;display:flex;flex-direction:column;align-items:center;gap:4px;padding:4px;border-radius:14px;border:1.5px solid transparent;font-size:12px;font-weight:550;color:#eedcc8}
.hc.on{border-color:var(--fl);background:#ffb15c24;color:#fff;box-shadow:0 0 18px #ff9a3c50}
.hc.focus{outline:2.5px solid #fff6e6;outline-offset:2px}.hc.press{transform:scale(.95);filter:brightness(.8)}
.hc .skel{border-radius:10px;background:linear-gradient(100deg,#ffffff0d 30%,#ffffff26 50%,#ffffff0d 70%)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:4px 18px}
.sl{min-height:46px}.sl .tr{margin-left:14px;margin-right:14px}
.sl.z .tr u{background:#1a0f0a;border:2.5px solid #ffd9a0;box-shadow:0 0 0 5px #ffb15c1c}
.sl.ro .tr i{background:repeating-linear-gradient(135deg,#ffb15c99 0 5px,#ffb15c33 5px 10px)}.sl.ro .tr{margin:12px 0 9px;background:#ffffff2e}
.sl.ro .sh{color:var(--dim)}.auto{font-style:normal;margin-left:8px;padding:1px 7px;border-radius:99px;border:1px solid #ffffff55;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--fl)}
.tabs{display:flex;gap:4px}.tabs:not(.fit):not(.mid){overflow:hidden;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 64px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 64px),transparent)}
.tabs span{flex:none;display:inline-flex;align-items:center;height:44px;padding:0 15px;border-radius:99px;font-size:14px;font-weight:600;color:#f0dfcc;white-space:nowrap;border:1px solid transparent}
.tabs.mid{-webkit-mask-image:linear-gradient(90deg,transparent,#000 56px,#000 calc(100% - 56px),transparent);mask-image:linear-gradient(90deg,transparent,#000 56px,#000 calc(100% - 56px),transparent)}.tabs.mid span:first-child{margin-left:-118px}.tabs.fit{gap:2px}.tabs.fit span{padding:0 11px;font-size:13.5px}
.tabs .on{background:linear-gradient(180deg,#ffe3b8,#ffb15c);color:#2a1308;font-weight:700;box-shadow:0 0 18px #ff9a3c55}
.fo{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px 0 11px;border-radius:99px;font-size:14px;font-weight:600;white-space:nowrap;border:1.5px solid #ffffff66;color:#f3e4d2;background:transparent}
.fo.on{background:linear-gradient(180deg,#ffe3b8,#ffb15c);color:#2a1308;border-color:#ffd9a0;font-weight:700;box-shadow:0 0 16px #ff9a3c44}.fo .ic{width:17px;height:17px}
.fo.sm{min-height:40px;font-size:13px;padding:0 11px 0 9px;gap:6px}
.therm{position:absolute;width:70px;border-radius:35px;background:#1a0f0adc;border:1px solid color-mix(in srgb,var(--fl) 50%,transparent);box-shadow:0 0 30px #ff9a3c30;display:flex;flex-direction:column;align-items:center;padding:14px 0 14px;gap:4px}
.therm small{font-size:11.5px;font-weight:650;color:var(--lab)}.therm b{font-size:16px}
.therm .col{position:relative;flex:1;width:12px;border-radius:6px;background:#ffffff40;margin:14px 0 30px}
.therm .col i{position:absolute;left:0;right:0;bottom:-8px;border-radius:6px 6px 0 0;background:linear-gradient(0deg,#ff7a1f,#ff9a3c 40%,#ffd36b 85%,#fff1c8);z-index:1}
.therm .col u{position:absolute;left:50%;width:28px;height:28px;margin-left:-14px;border-radius:50%;background:#fff6e6;box-shadow:0 0 0 5px #ffb15c33,0 2px 6px #000a;z-index:3}
.therm .col .bulb{position:absolute;left:50%;bottom:-32px;width:32px;height:32px;margin-left:-16px;border-radius:50%;background:radial-gradient(#ffe9b8,#ff7a1f 62%,#e0541a);box-shadow:0 0 16px #ff7a1f;z-index:2}
.ibar{display:flex;align-items:center;gap:10px;height:46px;padding:0 16px 0 12px;border-radius:99px;background:#00000044;border:1px solid #ffffff22}.ibar .ic{color:var(--fl)}.ibar span{font-size:13px;font-weight:600}.ibar .tr{flex:1;margin:0 8px}.ibar b{font-size:13px;min-width:34px;text-align:right}
.gest{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px 0 9px;opacity:.6;border-radius:99px;background:#1a0f0ae8;border:1px solid color-mix(in srgb,var(--fl) 55%,transparent);box-shadow:0 6px 20px #0009;font-size:12px;font-weight:600;color:var(--ink);white-space:nowrap}.gest .ic{width:16px;height:16px;color:var(--fl)}
.wide .tp{height:50px}.wide .lane{height:48px}.lane{display:flex;align-items:center;gap:8px;height:52px;padding:0 6px 0 8px;border-radius:16px;background:#ffffff12;border:1px solid #ffffff33;flex:1 1 0;min-width:0}
.lane .li{width:32px;height:32px;border-radius:11px;display:grid;place-items:center;background:#ffb15c2e;color:var(--fl);flex:none}
.lane .ln{flex:1;min-width:0}.lane .ln b{font-size:13.5px;font-weight:650}.mini{height:5px;border-radius:5px;background:#ffffff40;margin-top:6px}.mini i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,#c4461a,#ffb15c)}
.lane em{font-style:normal;font-size:13px;font-weight:600;color:rgba(255,236,214,.9);flex:none;min-width:56px;text-align:right;margin-right:4px;font-variant-numeric:tabular-nums}
.ms{width:32px;height:32px;flex:none;border-radius:10px;display:grid;place-items:center;font-size:13px;font-weight:700;border:1px solid #ffffff66;color:rgba(255,236,214,.92)}
.ms.lit{background:#ffb15c;color:#2a1308;border-color:#ffd9a0}.ms.s.lit{background:#fff6e6;box-shadow:0 0 12px #fff6e688}
.lane.sel{border-color:color-mix(in srgb,var(--fl) 70%,transparent);background:#ffb15c14}
.lane.muted{opacity:.7}.lane.muted .li{background:#ffffff1c;color:var(--dim)}.lane.muted .mini i{background:#9a8a7a}
.lane.dim{opacity:.62}.lane.dim .mini{background:repeating-linear-gradient(135deg,#ffffff55 0 4px,transparent 4px 8px)}.lane.dim .mini i{display:none}
.lane.solo{border-color:#fff6e6;box-shadow:0 0 18px #fff6e640}
.lane.rain .li{background:#8fb4e030;color:#bcd6f4}.lane.rain .mini i{background:linear-gradient(90deg,#4a74b0,#a8c8ee)}
.lane.h .ln{display:flex;align-items:center;gap:12px}.lane.h .ln b{width:38px;font-size:14px}.lane.h .mini{flex:1;margin:0 7px 0 0;height:8px;overflow:visible;position:relative}.lane.h .mini i{position:relative;overflow:visible}.lane.h .mini i::after{content:"";position:absolute;right:-7px;top:50%;width:16px;height:16px;margin-top:-8px;border-radius:50%;background:#fff6e6;box-shadow:0 0 0 4px #ffb15c33,0 1px 4px #000a}
.stack{display:flex;flex-direction:column;gap:6px}.stack .lane{flex:none;height:46px}
.fo.ico{min-height:44px;width:44px;padding:0;justify-content:center;gap:0}.fo.ico .ic{width:21px;height:21px}.fo.ico.on{width:auto;padding:0 14px 0 11px;gap:7px}
.qt{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;font-size:14px;font-weight:600;color:rgba(255,236,214,.85);text-decoration:underline;text-decoration-color:#ffffff55;text-underline-offset:4px}
.lane.add{flex:none;width:100%;justify-content:center;border:1.5px dashed #ffffff77;color:#f3e4d2;height:48px;background:transparent}.lane.add.lit{border-color:var(--fl);color:var(--fl);background:#ffb15c14}
.cards{display:flex;gap:10px;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 64px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 64px),transparent)}
.card{position:relative;flex:none;width:140px;height:112px;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:10px 12px;box-shadow:inset 0 0 0 1px #ffffff2e}
.card b{font-size:14.5px;font-weight:700;color:#fff;text-shadow:0 1px 8px #000;position:relative;z-index:2}.card small{font-size:12.5px;color:#ffffffcc;position:relative;text-shadow:0 1px 6px #000;z-index:2}.card.on{box-shadow:inset 0 0 0 2px var(--fl),0 0 22px #ff9a3c55}
.card svg{position:absolute;inset:0;width:100%;height:100%}.card:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,#050302f2,#050302d0 38%,#05030000 72%)}
.cap{font-size:13px;line-height:1.45;color:var(--dim)}
.note{display:flex;gap:10px;padding:12px;border-radius:14px;background:#00000066;border:1px solid #ffffff2e;font-size:13.5px;color:var(--muted)}
.note .ic{color:var(--fl);margin-top:1px}.note b{color:var(--ink)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:99px;font-weight:650;font-size:14px;background:#ffffff1c;border:1px solid #ffffff44;color:var(--ink);white-space:nowrap}
.btn.pri{background:linear-gradient(180deg,#ffe3b8,#ffb15c);color:#2a1308;border-color:#ffd9a0;box-shadow:0 0 22px #ff9a3c55}
.btn.off{opacity:.62;border-style:dashed}
.sheetbg{background:#0c0705;padding:28px;display:grid;gap:22px}
.sheetbg h2{font:500 28px var(--serif);margin-bottom:2px}.sheetbg p.s{color:var(--dim);font-size:14px}
.cell{display:flex;flex-direction:column;gap:12px;padding:18px;border-radius:20px;background:var(--glass);border:1px solid color-mix(in srgb,var(--fl) 42%,transparent);box-shadow:0 0 30px #ff9a3c1a}
.cell h3{font-size:12.5px;letter-spacing:.15em;text-transform:uppercase;color:var(--fl);font-weight:700}
.cell .vis{flex:1;display:flex;flex-direction:column;gap:10px;justify-content:flex-start}
.cell .cap{margin-top:auto}
.grid{display:grid;gap:18px}
.pop{width:280px;border-radius:16px;background:#150c08;border:1px solid color-mix(in srgb,var(--fl) 55%,transparent);box-shadow:0 14px 40px #000c,0 0 24px #ff9a3c25;padding:8px;display:flex;flex-direction:column;gap:2px}
.pop .ph{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--lab);font-weight:700;padding:6px 8px}
.pop .pi{display:flex;align-items:baseline;gap:8px;min-height:44px;align-items:center;padding:0 10px;border-radius:11px;font-size:14px}.pop .pi.on{background:#ffb15c22;box-shadow:inset 0 0 0 1.5px var(--fl)}
.pop .pi b{font-weight:650}.pop .pi em{font-style:normal;color:var(--dim);font-size:12.5px;margin-left:auto}.pop .pi i{font-style:normal;font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--fl);font-weight:700}
.toast{display:flex;flex-direction:column;gap:12px;padding:14px;border-radius:18px;background:#1c110c;border:1px solid color-mix(in srgb,var(--fl) 50%,transparent);box-shadow:0 12px 36px #000c;font-size:14px;color:var(--ink)}
.tile{width:46px;height:46px;border-radius:15px;display:grid;place-items:center;background:#ffffff14;border:1px solid #ffffff33;color:var(--dim);flex:none}.tile .ic{width:24px;height:24px}
`;

const page = (w, h, body) => `<!doctype html><html><head><meta charset="utf-8"><title>hold-please fireplace mockup</title><style>${CSS}</style></head><body>${defs}<div class="scr" style="width:${w}px;${h ? `height:${h}px` : ""}">${body}</div></body></html>`;

// scene-art cover (procedural) for carousel cards
const cover = (kind) => {
  const bg = { fire: ["#3a1a0c", "#0a0504"], rain: ["#3a4e6a", "#0d1524"], mix: ["#2e1c20", "#0b0f1a"] }[kind];
  return `<svg viewBox="0 0 160 96" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="cg${kind}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs><rect width="160" height="96" fill="url(#cg${kind})"/>${kind !== "rain" ? `<ellipse cx="${kind === "mix" ? 100 : 80}" cy="62" rx="60" ry="40" fill="url(#pool)"/>${fl(kind === "mix" ? 100 : 80, 78, 0.22)}` : ""}${kind !== "fire" ? `<path d="M20 0v40M40 0l-4 50M60 0v34M86 0l-4 46M120 0l-3 30" stroke="#b4d0f0" stroke-opacity=".4"/>` : ""}${kind === "mix" ? '<rect x="14" y="12" width="46" height="50" rx="2" fill="#16243c" stroke="#0b0705" stroke-width="3"/><path d="M37 12v50M14 37h46" stroke="#0b0705" stroke-width="2"/>' : ""}</svg>`;
};
const sc = (kind, name, sub, on = false) => `<div class="card ${on ? "on" : ""}">${cover(kind)}<b>${name}</b><small>${sub}</small></div>`;

const pages = {};
// 1. phone simple
pages["phone-1-simple"] = page(390, 844, `${room({ w: 390, h: 844, fx: 195, fy: 226, s: 0.6, plantAt: [18, 300, 0.75, 1] })}
${brand("left:14px;top:18px")}
${therm(60, 310, 70, 200)}
<div style="position:absolute;left:14px;top:74px;display:flex;flex-direction:column;align-items:flex-start;gap:6px">${gest("vert", "Drag fire up/down")}${gest("pinch", "Pinch: size")}</div>
<div class="glass" style="left:10px;right:10px;bottom:10px;top:300px;gap:8px;padding-bottom:24px">${handle}${header("Wood hearth")}${transport()}
<div class="sec"><small>Housing</small><div class="row fade">${HOUSES.map(([i, l], n) => houseChip(i, l, n === 0 ? "on" : "", 60, n >= 4)).join("")}</div></div>
<div class="sec"><small>Fuel</small><div class="row">${chip("Wood", 1, "fill")}${chip("Coal", 0, "fill")}${chip("Gas", 0, "fill")}${chip("Electric", 0, "fill")}</div></div>
<div class="two">${slider("Size", 40, "0.9 m")}${slider("Distance", 28, "2.5 m")}${slider("Crackle", 60, "60%")}${slider("Dampness", 12, "12%")}</div>
<div class="sec"><small>Room</small><div class="row">${chip("Living room", 1, "fill")}${chip("Cabin", 0, "fill")}${chip("Hall", 0, "fill")}${chip("Outdoors", 0, "fill")}</div></div></div>`);

// 2. phone layers + picker
pages["phone-2-layers-picker"] = page(390, 844, `${room({ w: 390, h: 844, fx: 195, fy: 206, s: 0.52, windowRain: false, plantAt: [372, 250, 0.7, -1] })}
${brand("left:14px;top:18px")}
<div class="glass" style="left:10px;right:10px;bottom:10px;top:252px">${handle}${header("Hearth and rain")}${transport()}
<div class="sec"><small>Layers</small><div class="row">${lane("fire", "sel", "0 dB", 78)}${lane("rain", "", "-5 dB", 52)}</div></div>
<div class="sec"><div class="row" style="justify-content:space-between;align-items:center"><small style="font-size:13px">Scenes</small><span class="chip sm ghost">${ic("dice")}Surprise me</span></div>
<div class="row">${chip("All")}${chip("Rain")}${chip("Fire")}${chip("Mixes", 1)}</div></div>
<div class="cards">${sc("mix", "Hearth and rain", "Hearth + rain", 1)}${sc("mix", "Cabin in a storm", "Stove + storm")}${sc("mix", "Stone hall", "Yule log + roof")}</div>
${tabs(["Fire", "Fuel", "Sound", "Room", "Life", "Foley", "Look"], "Fire")}
<div class="two">${slider("Intensity", 60, "60%")}${slider("Size", 40, "0.9 m")}</div></div>`);

// life curve: phase labels on the top row, event tags beside their points, time axis at the bottom
const curve = (w, h, top = 50) => {
  const pts = [[0, 0.2], [0.04, 0.55], [0.1, 0.9], [0.2, 0.76], [0.45, 0.64], [0.62, 0.68], [0.7, 0.64], [0.84, 0.34], [0.92, 0.18], [1, 0.16]];
  const pad = 16, bot = h - 22, X = (x) => pad + x * (w - pad * 2), Y = (y) => top + (1 - y) * (bot - top);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join(" ");
  const ph = (t, x, anchor = "middle") => `<text x="${X(x)}" y="15" fill="#f3dfc9" font-size="11" font-weight="650" letter-spacing=".04em" text-anchor="${anchor}">${t}</text>`;
  const tag = (t, cx, ny) => {
    const tw = t.length * 5.9 + 16, x0 = cx - tw / 2;
    return `<line x1="${cx}" x2="${cx}" y1="42" y2="${ny - 4}" stroke="#fff6e6" stroke-opacity=".6" stroke-dasharray="2 3"/><rect x="${x0}" y="24" width="${tw}" height="18" rx="9" fill="#150c08" fill-opacity=".95" stroke="#ffffff66"/><text x="${cx}" y="36.6" fill="#fff3e4" font-size="11" font-weight="600" text-anchor="middle">${t}</text>`;
  };
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block"><defs><linearGradient id="cf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".6"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></linearGradient></defs>
${[0, 0.25, 0.5, 0.75, 1].map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="44" y2="${bot}" stroke="#fff" stroke-opacity=".12"/>`).join("")}
<path d="${d} L${X(1)} ${bot} L${X(0)} ${bot}Z" fill="url(#cf)"/><path d="${d}" fill="none" stroke="#ffb15c" stroke-width="2.4" stroke-linejoin="round"/>
${tag("log added", X(0.1), Y(0.9))}<circle cx="${X(0.1)}" cy="${Y(0.9)}" r="4" fill="#fff6e6"/>
${tag("collapse", X(0.84), Y(0.34))}<circle cx="${X(0.84)}" cy="${Y(0.34)}" r="4" fill="#fff6e6"/>
<line x1="${X(0.36)}" x2="${X(0.36)}" y1="44" y2="${bot}" stroke="#fff6e6" stroke-width="1.6"/><circle cx="${X(0.36)}" cy="${Y(0.64)}" r="8.5" fill="#fff6e6" stroke="#ffb15c" stroke-width="3"/>
${["now", "+1 h", "+2 h", "+3 h", "+4 h"].map((l, i) => `<text x="${X(i / 4)}" y="${h - 5}" fill="#f0dcc8" font-size="11" font-weight="550" text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}">${l}</text>`).join("")}
${ph("KINDLE", 0.07)}${ph("STEADY", 0.4)}${ph("BURN-DOWN", 0.66)}${ph("EMBERS", 1, "end")}</svg>`;
};

const curveMini = (w, h) => {
  const pts = [[0, 0.2], [0.04, 0.55], [0.1, 0.9], [0.2, 0.76], [0.45, 0.64], [0.62, 0.68], [0.7, 0.64], [0.84, 0.34], [0.92, 0.18], [1, 0.16]];
  const pad = 12, top = 22, bot = h - 5, X = (x) => pad + x * (w - pad * 2), Y = (y) => top + (1 - y) * (bot - top);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join(" ");
  const ph = (t, x, a = "middle") => `<text x="${X(x)}" y="14" fill="rgba(255,236,214,.88)" font-size="11" font-weight="650" letter-spacing=".04em" text-anchor="${a}">${t}</text>`;
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block"><defs><linearGradient id="cfm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a3c" stop-opacity=".55"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></linearGradient></defs>
<path d="${d} L${X(1)} ${bot} L${X(0)} ${bot}Z" fill="url(#cfm)"/><path d="${d}" fill="none" stroke="#ffb15c" stroke-width="2.2" stroke-linejoin="round"/>
<circle cx="${X(0.1)}" cy="${Y(0.9)}" r="3.4" fill="#fff6e6"/><circle cx="${X(0.84)}" cy="${Y(0.34)}" r="3.4" fill="#fff6e6"/>
<line x1="${X(0.36)}" x2="${X(0.36)}" y1="20" y2="${bot}" stroke="#fff6e6" stroke-width="1.6"/><circle cx="${X(0.36)}" cy="${Y(0.64)}" r="7" fill="#fff6e6" stroke="#ffb15c" stroke-width="3"/>
${ph("KINDLE", 0.08)}${ph("STEADY", 0.4)}${ph("BURN-DOWN", 0.68)}${ph("EMBERS", 1, "end")}</svg>`;
};

pages["phone-3-lifecycle"] = page(390, 844, `${room({ w: 390, h: 844, fx: 195, fy: 150, s: 0.37, plantAt: [18, 180, 0.5, 1] })}
${brand("left:14px;top:18px")}
<div class="glass" style="left:10px;right:10px;bottom:10px;top:186px;gap:9px">${handle}${ibar(60)}${tabs(["Fire", "Fuel", "Sound", "Room", "Life", "Foley", "Look"], "Life", "mid")}
<div class="sec"><small>Lifecycle</small><div class="row">${chip("Tended", 1, "fill")}${chip("Steady", 0, "fill")}${chip("Sleep", 0, "fill")}</div>
<div style="border-radius:16px;background:#00000055;border:1px solid #ffffff2a;overflow:hidden">${curve(340, 134)}</div></div>
<div class="sec"><small>Sleep timer</small><div class="row">${chip("Off", 0, "fill")}${chip("30 min", 0, "fill")}${chip("1 h", 1, "fill")}${chip("2 h", 0, "fill")}${chip("Custom", 0, "fill")}</div><div class="cap">Burns down to embers over 60 min, then the mix fades.</div></div>
<div class="sec"><small>Foley</small><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${foley("Poker", 1)}${foley("Kettle", 0)}${foley("Clock", 1)}${foley("Cat purr", 0)}</div></div>
<div class="row"><span class="btn pri" style="flex:1">${ic("dice")}Surprise me</span><span class="btn" style="flex:1">Advanced</span></div></div>`);

pages["phone-4-advanced"] = page(390, 844, `${room({ w: 390, h: 844, fx: 195, fy: 205, s: 0.52 })}
${brand("left:14px;top:18px")}
<div class="glass" style="left:10px;right:10px;bottom:10px;top:216px;gap:11px">${handle}${ibar(60)}${tabs(["Fire", "Fuel", "Sound", "Room", "Life", "Foley", "Look"], "Fuel")}
<div class="sec"><div class="row" style="justify-content:space-between;align-items:baseline"><small>Fuel</small><span class="cap" style="font-weight:650;color:var(--fl)">Blended</span></div><div class="row">${chip("Wood", 0, "fill")}${chip("Coal", 0, "fill")}${chip("Gas", 0, "fill")}${chip("Electric", 0, "fill")}</div></div>
<div class="sec"><div class="row" style="justify-content:space-between;align-items:center"><small>Blend</small><span class="tog"><i></i>Advanced on</span></div>
<div class="two">${slider("Gas", 0, "0%")}${slider("Coal", 25, "25%")}${slider("Electric", 0, "0%")}${roSlider("Wood (rest)", 75, "75%")}</div></div>
<div class="sec"><small>Wood species</small><div class="row fade">${chip("Mixed", 1, "sm")}${chip("Pine", 0, "sm")}${chip("Oak", 0, "sm")}${chip("Birch", 0, "sm")}${chip("Cedar", 0, "sm")}${chip("Fruit", 0, "sm")}</div></div>
<div class="two">${slider("Log size", 30, "14 cm")}${slider("Resin", 30, "30%")}${slider("Dampness", 12, "12%")}${slider("Pop", 0, "0%")}</div>
<div class="note">${ic("info")}<span>No Stove tab: a hearth has no stove door. Draft and Flue moan are on the Sound tab.</span></div></div>`);

// desktop
pages["desktop-1-fire-rain"] = page(1440, 900, `${room({ w: 1440, h: 900, fx: 560, fy: 590, s: 1.15, windowRain: true, plantAt: [70, 930, 1.5, 1] })}
${brand("left:32px;top:28px")}
${therm(60, 850, 190, 380)}
<div style="position:absolute;left:300px;width:520px;top:120px;display:flex;justify-content:center;gap:10px">${gest("vert", "Drag fire up/down")}${gest("pinch", "Pinch or scroll: size")}</div>
<div class="glass wide" style="right:24px;top:24px;bottom:24px;width:480px;gap:13px;padding:12px 18px 20px">
${header("Hearth and rain")}${transport()}
<div class="stack">${lane("fire", "sel h", "0 dB")}${lane("rain", "h", "-5 dB")}</div>
${tabs(["Fire", "Fuel", "Sound", "Room", "Life", "Foley", "Look"], "Fire", "fit")}
<div class="sec"><small>Housing</small><div class="row fade">${HOUSES.map(([i, l], n) => houseChip(i, l, n === 0 ? "on" : "", 62, n >= 5)).join("")}</div></div>
<div class="row" style="gap:6px;align-items:center"><span class="lbl" style="width:52px">Fuel</span>${chip("Wood", 1, "sm fill")}${chip("Coal", 0, "sm fill")}${chip("Gas", 0, "sm fill")}${chip("Electric", 0, "sm fill")}</div>
<div class="two">${slider("Size", 40, "0.9 m")}${slider("Distance", 28, "2.5 m")}${slider("Crackle", 60, "60%")}${slider("Dampness", 12, "12%")}</div>
<div class="row" style="gap:6px;align-items:center"><span class="lbl" style="width:52px">Room</span>${chip("Living", 1, "sm fill")}${chip("Cabin", 0, "sm fill")}${chip("Hall", 0, "sm fill")}${chip("Outdoors", 0, "sm fill")}</div>
<div class="row" style="gap:10px;align-items:stretch"><div style="width:84px;display:flex;flex-direction:column;justify-content:space-between;flex:none"><small class="lbl" style="font-size:11.5px;letter-spacing:.1em">Lifecycle</small>${chip("Tended", 1, "sm")}</div><div style="border-radius:14px;background:#00000055;border:1px solid #ffffff2a;overflow:hidden;flex:none">${curveMini(334, 64)}</div></div>
<div class="row" style="gap:6px;align-items:center;justify-content:space-between"><small class="lbl" style="font-size:11.5px">Foley</small>${foleyI("poker", "Poker", 1)}${foleyI("kettle", "Kettle", 0)}${foleyI("clock", "Clock", 1)}${foleyI("paw", "Cat purr", 0)}</div>
<div class="row" style="align-items:center;gap:10px"><span class="btn pri" style="flex:none">${ic("dice")}Surprise me</span><span class="qt">Advanced</span></div></div>
<div class="glass" style="left:32px;bottom:28px;width:470px;border-radius:99px;flex-direction:row;padding:8px 10px 8px 18px;gap:10px;align-items:center">${ic("fire")}<span style="flex:1;font-size:14px;color:var(--muted);white-space:nowrap">Describe a fire: "slow oak stove, rain on the roof"</span><span class="play" style="width:36px;height:36px">${ic("play")}</span></div>`);

const stateCell = (title, inner, cap) => `<div class="cell"><h3>${title}</h3><div class="vis">${inner}</div><div class="cap">${cap}</div></div>`;
pages["sheet-layer-states"] = page(1240, 0, `<div class="sheetbg"><div><h2>Layer strip: every state</h2><p class="s">Lane 52 high; M and S drawn 32 px, hit area 44. Amber = lit by the fire; white ring = solo; dashed = add lane.</p></div>
<div class="grid" style="grid-template-columns:repeat(2,1fr);align-items:start"><div class="grid">
${stateCell("1 Rain only", `<div class="row">${lane("rain", "sel", "0 dB", 70)}</div>${addLane("Add fire")}`, "Fire flag on, no fire layer: the rain lane plus a dashed Add fire lane.")}
${stateCell("3 Both", `<div class="row">${lane("fire", "sel", "0 dB", 78)}${lane("rain", "", "-5 dB", 52)}</div>`, "Two equal lanes side by side; the lane being edited has the amber border; no add lane.")}
${stateCell("5 Soloed", `<div class="row">${lane("fire", "solo sel", "0 dB", 78)}${lane("rain", "dim", "silenced", 52)}</div>`, "S ringed white; the rain lane is dimmed to 62% with a hatched bar and behaves as muted.")}
${stateCell("6 Add layer", `<div class="row">${lane("fire", "sel", "0 dB", 78)}</div>${addLane("Add rain", "lit")}<div class="pop"><div class="ph">Add rain</div><div class="pi on"><i>Last used</i><b>Rain on a window</b></div><div class="pi"><b>Summer shower</b><em>porch</em></div><div class="pi"><b>Thunderstorm</b><em>cabin</em></div></div>`, "Tapping the dashed lane opens a 280 px popover under it; Enter adds the layer at 0 dB, Esc closes.")}
</div><div class="grid">
${stateCell("2 Fire only", `<div class="row">${lane("fire", "sel", "0 dB", 78)}</div>${addLane("Add rain")}`, "No rain layer: the rain tabs are gone and a dashed Add rain lane is offered.")}
${stateCell("4 Muted", `<div class="row">${lane("fire", "muted", "muted", 78)}${lane("rain", "", "-5 dB", 52)}</div>`, "M lit amber, the fire lane at 70% with a grey bar; the picture dims to an ember glow; costs nothing on the server.")}
${stateCell("7 Flag off", `<div class="note">${ic("rain")}<span>No strip, no scene filters, no fire tab, nothing reserved. The rain player is exactly today's.</span></div>${tabs(["Rain", "Surfaces", "Thunder", "Wind", "Environment"], "Rain", "fit")}`, "capabilities.fire is false, or the config fetch failed: only the rain tabs render.")}
${stateCell("8 Last layer", `<div class="row">${lane("fire", "sel", "0 dB", 78)}</div><div class="pop" style="width:100%"><div class="ph">Fire layer</div><div class="pi" style="display:block;padding-top:8px;min-height:68px"><div class="sh" style="font-size:13.5px"><span>Gain</span><b>0 dB</b></div><div class="tr" style="margin:12px 10px 8px"><i style="width:80%"></i><u style="left:80%"></u></div></div><div class="pi" style="opacity:.55;border:1.5px dashed #ffffff66;margin:4px 0 2px">${ic("trash")}<b>Remove layer</b></div><div class="cap" style="padding:2px 10px 6px">A mix needs at least one layer. Add another first.</div></div>`, "In the layer popover Remove is disabled (aria-disabled) and the hint says why.")}
</div>
</div></div>`);

pages["sheet-housing-chips"] = page(1240, 0, `<div class="sheetbg"><div><h2>Housing chips: ten procedural stills</h2><p class="s">Static SVG per housing (viewBox 96 x 64), generated at startup from the same paths and gradients, no images. Shown at 2.5x; on the phone they are 60 to 72 px wide.</p></div>
<div class="grid" style="grid-template-columns:repeat(5,minmax(0,1fr));gap:16px">${HOUSES.map(([i, l], n) => `<div class="cell" style="align-items:center;padding:14px 8px 14px"><div style="display:flex;justify-content:center">${houseChip(i, l, n === 0 ? "on" : "", 176)}</div><div class="cap" style="text-align:center;margin-top:0;font-size:13.5px">${{ hearth: "stone arch, ledge, logs", stove: "iron body, glass door, flue pipe", wall: "warm slate, amber and gold tongues", pit: "low stone ring, wide flat flames", chiminea: "terracotta, mouth, throat", camp: "teepee logs, tent, night sky", candle: "one tiny source, soft pool", torch: "wall bracket, flutter", forge: "bricks, anvil, glowing bar", sauna: "wood, stones, steam" }[i]}</div></div>`).join("")}</div>
<div><h2 style="font-size:22px">Chip states</h2><p class="s">Hearth chip at 2x: default, selected (2 px ring in the fire light plus glow), keyboard focus, pressed, and the skeleton shown until the stills are built.</p></div>
<div class="grid" style="grid-template-columns:repeat(5,minmax(0,1fr));gap:16px">
${[["Default", ""], ["Selected", "on"], ["Keyboard focus", "focus"], ["Pressed", "press"], ["Still not built yet", "skel"]].map(([t, c]) => `<div class="cell" style="align-items:center;padding:16px 8px 14px"><h3 style="color:var(--lab)">${t}</h3><div style="display:flex;justify-content:center;padding:6px">${c === "skel" ? `<div class="hc"><div class="skel" style="width:144px;height:96px"></div><span>Hearth</span></div>` : houseChip("hearth", "Hearth", c, 144)}</div></div>`).join("")}</div></div>`);

pages["sheet-empty-error-states"] = page(1240, 0, `<div class="sheetbg"><div><h2>Empty and error states</h2><p class="s">All inline in the panel, a toast or the picture, never a blocking dialog. Each names the cause and offers at most one primary action. Sound is never blocked by a visual failure.</p></div>
<div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:1fr">
${stateCell("Fire flag off", `<div style="display:flex;gap:14px;align-items:center"><span class="tile">${ic("fireoff")}</span><span style="font-size:14px;color:var(--muted)"><b style="color:var(--ink)">Rain only.</b><br>No strip, no fire tabs, no filters.</span></div><div class="note">${ic("info")}<span>A shared link with fire still plays: "A rain scene shared with you."</span></div>`, "capabilities.fire is false: the panel is today's rain panel, nothing reserved.")}
${stateCell("feature_disabled (400)", `<div class="toast"><span><b>This server can't save fire scenes yet.</b></span><div style="display:flex;gap:8px"><span class="btn pri" style="flex:1">Save without fire</span><span class="btn" style="flex:1">Cancel</span></div></div>`, "POST /api/scenes returns 400: a toast with two actions. Saving drops the fire layer and resets the rain gain.")}
${stateCell("at_capacity (503)", `<div class="note">${ic("warn")}<span><b>The server is full right now.</b><br>Local playback continues.</span></div><div style="display:flex;gap:8px"><span class="btn off" style="flex:1">Retry in 30</span><span class="btn pri" style="flex:1">Play in the browser</span></div>`, "Countdown from the Retry-After header; the button enables at 0.")}
${stateCell("No WebGL2", `<div style="height:84px;border-radius:14px;overflow:hidden;position:relative;border:1px solid #ffffff2a"><div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 100%,#ff9a3c,#8a2a0a 42%,#0a0504 78%)"></div>${[[30, 70], [48, 52], [62, 74], [74, 44], [22, 40]].map(([x, y]) => `<i style="position:absolute;left:${x}%;top:${y}%;width:4px;height:4px;border-radius:50%;background:#ffd36b;box-shadow:0 0 8px #ffb04a"></i>`).join("")}</div><div class="note">${ic("info")}<span>Showing the simple picture. Sound is unaffected.</span></div><div><span class="btn">Dismiss</span></div>`, "CSS fallback scene; it still publishes --fire-light. Dismiss is remembered for the session.")}
${stateCell("Config failure", `<div class="note">${ic("warn")}<span><b>Couldn't check fire support.</b><br>Showing rain. Fire controls are unavailable.</span></div><div><span class="btn pri">Retry</span></div>`, "GET /api/config failed or timed out: treated as flag off. Retry refetches and mounts the strip on success, no reload.")}
${stateCell("Empty: no mixes", `<div class="note">${ic("mixes")}<span><b>No saved mixes yet.</b><br>Add a fire layer to start a mix.</span></div><div><span class="btn pri">${ic("plus")}Add a fire layer</span></div>`, "My mixes empty state when the flag is on; the button opens the Add layer popover.")}
</div></div>`);

// ---------- write + render ----------
const src = path.join(here);
const pngDir = out;
fs.mkdirSync(src, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const result = [];
for (const [name, html] of Object.entries(pages)) {
  fs.writeFileSync(path.join(src, `${name}.html`), html);
  const phone = name.startsWith("phone");
  const m = html.match(/class="scr" style="width:(\d+)px;(?:height:(\d+)px)?"/);
  const ctx = await browser.newContext({ viewport: { width: +m[1], height: +(m[2] ?? 900) }, deviceScaleFactor: phone ? 2 : 1 });
  const p = await ctx.newPage();
  await p.goto(`file://${path.join(src, `${name}.html`)}`);
  await p.waitForTimeout(250);
  const clip = await p.evaluate(() => {
    const r = [];
    for (const e of document.querySelectorAll(".glass,.cell,.lane,.chip,.fo,.hb,.tp,.note,.btn,.gest")) {
      if (e.scrollHeight > e.clientHeight + 1) r.push(`${e.className}|${e.textContent.slice(0, 20)}| h ${e.scrollHeight}>${e.clientHeight}`);
      else if (e.scrollWidth > e.clientWidth + 1 && !e.classList.contains("glass")) r.push(`${e.className}|${e.textContent.slice(0, 20)}| w ${e.scrollWidth}>${e.clientWidth}`);
    }
    for (const e of document.querySelectorAll(".row:not(.fade)")) if (e.scrollWidth > e.clientWidth + 1) r.push(`row-overflow|${e.textContent.slice(0, 30)}| w ${e.scrollWidth}>${e.clientWidth}`);
    const g = document.querySelector(".glass");
    if (g) { const last = g.lastElementChild.getBoundingClientRect(), gb = g.getBoundingClientRect(); r.push(`SLACK bottom ${(gb.bottom - last.bottom).toFixed(0)}px`); }
    return r;
  });
  if (clip.length) console.log("CHECK", name, clip.slice(0, 12));
  await p.locator(".scr").screenshot({ path: path.join(pngDir, `${name}.png`) });
  await ctx.close();
  result.push(name);
}
await browser.close();
console.log(result.join("\n"));

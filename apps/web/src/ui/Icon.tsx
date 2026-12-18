// Line icons for player controls.
const paths = {
  rain: "M6 3v6a2 2 0 0 1-4 0 M13 2v12a2 2 0 0 1-4 0 M20 5v10a3 3 0 0 1-6 0",
  play: "m8 5 11 7-11 7z",
  pause: "M8 5v14m8-14v14",
  volume: "M3 9h4l5-4v14l-5-4H3z M16 8q5 4 0 8",
  mute: "M3 9h4l5-4v14l-5-4H3z M16 9l5 6m0-6-5 6",
  moon: "M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11z",
  hide: "m3 3 18 18M10 6q8-1 12 6l-3 4M6 7l-4 5q6 9 15 5",
  panel: "M3 5h18v14H3z M15 5v14",
  water: "M12 2s-6 8-6 12a6 6 0 0 0 12 0c0-4-6-12-6-12z",
  plants: "M4 20Q2 4 21 3q-1 16-14 14m-3 3L15 9",
  asphalt: "m8 3-5 18m13-18 5 18M12 4v4m0 4v5",
  window: "M4 3h16v18H4z M12 3v18 M4 11h16",
  metal: "m2 17 4-10h3l-4 10z m7 0 4-10h3l-4 10z m7 0 4-10",
  canvas: "m2 19 10-15 10 15H2z m6 0 4-7 4 7",
  umbrella:
    "M2 12a10 10 0 0 1 20 0q-2-2-5 0-2-2-5 0-2-2-5 0-2-2-5 0 M12 12v6a2 2 0 0 1-4 0",
  wood: "M3 5h18v14H3z M3 9q5-2 9 1t9-1 M3 15q4-2 8 0t10-1",
  gutter: "M3 5h18v4h-5v7q0 4-4 4H9v-4h2q1 0 1-1V9H3z",
  share: "M12 15V3m-4 4 4-4 4 4M7 11H4v10h16V11h-3",
  mixes: "M4 5h16M4 10h16M4 15h10m3 0 4 3-4 3z",
  close: "m6 6 12 12M18 6 6 18",
  copy: "M8 8h12v13H8zM16 8V3H4v13h4",
  next: "m9 5 7 7-7 7",
  prev: "m15 5-7 7 7 7",
  collapse: "m6 15 6-6 6 6",
  expand: "m6 9 6 6 6-6",
  spark: "M12 3v4m0 10v4M3 12h4m10 0h4m-3.5-5.5-2 2m-7 7-2 2m0-11 2 2m7 7 2 2",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

// Scene descriptions and share-page HTML metadata.

import { type AnyScene, PARAMS, type Scene } from "@hold-please/scene";

export function describeScene(scene: Scene) {
  const intensity = scene.rain.intensity;
  const rain =
    intensity === 0
      ? "No rain"
      : intensity < 0.3
        ? "Light rain"
        : intensity < 0.6
          ? "Steady rain"
          : "Heavy rain";
  let surface: keyof Scene["surfaces"] | undefined;
  for (const key of Object.keys(
    scene.surfaces,
  ) as (keyof Scene["surfaces"])[]) {
    if (scene.surfaces[key] > (surface ? scene.surfaces[surface] : 0))
      surface = key;
  }
  const parts = [rain];
  if (intensity > 0 && surface) {
    parts.push(
      surface === "metal"
        ? "tin roof"
        : PARAMS.surfaces[surface].label.toLowerCase(),
    );
  }
  if (scene.thunder.rate > 0)
    parts.push(`thunder ${scene.thunder.distance} km away`);
  return `${parts.join(", ")}.`;
}

type Loose = Record<string, Record<string, unknown> | undefined>;

const HOUSING: Record<string, string> = {
  hearth: "Hearth",
  stove: "Stove",
  wall: "Wall fire",
  pit: "Fire pit",
  chiminea: "Chiminea",
  camp: "Campfire",
  candle: "Candle",
  torch: "Torch",
  forge: "Forge",
  sauna: "Sauna stove",
};

// Describes any stored scene; v1 text is unchanged, v2 names its layers ("Hearth and rain").
export function describeAnyScene(scene: AnyScene) {
  if (scene.v === 1) return describeScene(scene);
  const layers = scene.layers.filter((layer) => !layer.mute);
  const fire = layers.find((layer) => layer.type === "fire");
  const rain = layers.find((layer) => layer.type === "rain");
  const names: string[] = [];
  const details: string[] = [];
  if (fire) {
    const params = fire.params as unknown as Loose;
    const housing = String(params.fire?.housing ?? "hearth");
    names.push(HOUSING[housing] ?? "Fire");
    const fuels = ["gas", "coal", "electric"].filter(
      (key) => Number(params.fuel?.[key] ?? 0) >= 0.5,
    );
    details.push(`${fuels[0] ?? "wood"} fire`);
    const distance = Number(params.fire?.distance);
    if (Number.isFinite(distance)) details.push(`${distance} m away`);
  }
  if (rain) {
    names.push("rain");
    const intensity = Number(
      (rain.params as unknown as Loose).rain?.intensity ?? 0.5,
    );
    details.push(
      intensity < 0.3
        ? "light rain"
        : intensity < 0.6
          ? "steady rain"
          : "heavy rain",
    );
  }
  if (names.length === 0) return "Silence.";
  const head = names.join(" and ");
  return `${head.charAt(0).toUpperCase()}${head.slice(1)}: ${details.join(", ")}.`;
}

export function sharePage(html: Response, scene: AnyScene, url: string) {
  const escapeHtml = Bun.escapeHTML;
  return new HTMLRewriter()
    .on(
      'head title, head meta[property="og:title"], head meta[property="og:description"], head meta[property="og:url"]',
      {
        element(element) {
          element.remove();
        },
      },
    )
    .on("head", {
      element(element) {
        element.append(
          `<title>${escapeHtml(scene.name)}</title>` +
            `<meta property="og:title" content="${escapeHtml(scene.name)}">` +
            `<meta property="og:description" content="${escapeHtml(describeAnyScene(scene))}">` +
            `<meta property="og:url" content="${escapeHtml(url)}">`,
          { html: true },
        );
      },
    })
    .transform(html);
}

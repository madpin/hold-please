// Scene descriptions and share-page HTML metadata.

import { PARAMS, type Scene } from "@hold-please/scene";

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

export function sharePage(html: Response, scene: Scene, url: string) {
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
            `<meta property="og:description" content="${escapeHtml(describeScene(scene))}">` +
            `<meta property="og:url" content="${escapeHtml(url)}">`,
          { html: true },
        );
      },
    })
    .transform(html);
}

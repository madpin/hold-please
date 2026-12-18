// GET /api/config: the capabilities the client adapts to.

import type { Context } from "hono";

export function capabilities(fire: boolean) {
  return {
    fire,
    layers: fire ? ["rain", "fire"] : ["rain"],
    sceneVersions: fire ? [1, 2] : [1],
  };
}

export function configRoute(fire: boolean) {
  const body = capabilities(fire);
  return (context: Context) => {
    context.header("Cache-Control", "no-store");
    return context.json(body);
  };
}

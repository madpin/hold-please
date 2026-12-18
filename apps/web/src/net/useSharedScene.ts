// Initial shared-scene lookup for the player route.
import { useEffect, useState } from "react";
import { ApiError, getScene } from "./api";

type SharedRoute =
  | { kind: "home" | "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; mix: Awaited<ReturnType<typeof getScene>> };

export function useSharedScene() {
  const id = /^\/s\/([^/]*)\/?$/.exec(location.pathname)?.[1];
  const [route, setRoute] = useState<SharedRoute>({
    kind: id === undefined ? "home" : "loading",
  });

  useEffect(() => {
    if (id === undefined) return;
    const controller = new AbortController();
    void getScene(id, controller.signal).then(
      (mix) => {
        if (!controller.signal.aborted) setRoute({ kind: "ready", mix });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof ApiError && error.status === 404
            ? "This shared scene is unavailable. You can still play your own rain."
            : "The shared scene couldn’t be loaded. You can still play your own rain.";
        setRoute({ kind: "failed", message });
      },
    );
    return () => controller.abort();
  }, [id]);

  return route;
}

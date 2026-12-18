// Rain player, synchronized backdrop and global keyboard transport.
import { lazy, Suspense, useEffect, useMemo } from "react";
import { clock, previewStrike, toggle, visual } from "./audio/EngineHost";
import { player, prefer } from "./state/store";
import { GlassPanel } from "./ui/GlassPanel";
import { Icon } from "./ui/Icon";
import { Onboarding } from "./ui/Onboarding";
import s from "./ui/Player.module.css";
import { cycle } from "./ui/PresetCarousel";
import { fromScene } from "./visuals/params";

const Stage = lazy(() =>
  import("./visuals/Stage").then((m) => ({ default: m.Stage })),
);
export function App() {
  const { scene, begun, notice, streamNotice, prefs, preset } = player();
  const params = useMemo(() => fromScene(scene), [scene]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.repeat ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        !player.getState().begun
      )
        return;
      const el = e.target as HTMLElement;
      if (
        el.closest(
          "[role=dialog],input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider]",
        )
      )
        return;
      if (e.code === "Space" && !el.closest("button,a,[role=tab]")) {
        e.preventDefault();
        void toggle();
      }
      if (e.key.toLowerCase() === "t") void previewStrike();
      if (e.key.toLowerCase() === "m")
        prefer({ muted: !player.getState().prefs.muted });
      if (e.key === "[" || e.key === "]") cycle(e.key === "[" ? -1 : 1);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <main id="rain-player" className={s.app} data-begun={begun}>
      <Suspense fallback={null}>
        <Stage
          ref={visual}
          params={params}
          seconds={preset ? 1.5 : 0.12}
          clock={clock}
          calm={prefs.visuals === "calm"}
          quality={
            prefs.visuals === "off"
              ? 0
              : ({ Auto: "auto", High: 2, Medium: 1, Low: 0 } as const)[
                  prefs.quality
                ]
          }
        />
      </Suspense>
      <div className={s.shade} />
      <Onboarding begun={begun} />
      {begun && (
        <>
          <div className={s.brand}>
            <Icon name="rain" />
            hold-please
          </div>
          <GlassPanel />
        </>
      )}
      <div
        aria-live="polite"
        className={
          streamNotice || notice.startsWith("Audio could") ? s.error : s.sr
        }
      >
        {notice.startsWith("Audio could") ? notice : streamNotice || notice}
      </div>
    </main>
  );
}

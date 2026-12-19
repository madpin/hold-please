// Rain player, synchronized backdrop and global keyboard transport.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { clock, previewStrike, toggle, visual } from "./audio/EngineHost";
import { connectedNotice } from "./net/oauth";
import { chrome, doubleTap, type Tap, toggleChrome } from "./state/chrome";
import { crossfadeSeconds } from "./state/crossfade";
import type { LayerKind } from "./state/layers";
import { llm } from "./state/llm";
import { fireAvailable, player, prefer, toggleMute } from "./state/store";
import { GlassPanel } from "./ui/GlassPanel";
import { Icon } from "./ui/Icon";
import { ImmersiveChip } from "./ui/ImmersiveChip";
import connection from "./ui/Llm.module.css";
import { fireLit, muteNotice } from "./ui/layerLanes";
import n from "./ui/notices.module.css";
import { Onboarding } from "./ui/Onboarding";
import s from "./ui/Player.module.css";
import { cycle } from "./ui/PresetCarousel";
import { sky } from "./ui/SceneArt";
import { StreamNotice } from "./ui/StreamNotice";
import { Toast } from "./ui/Toast";
import { backdropCss } from "./visuals/backdrop";
import { playerFire, playerQuality } from "./visuals/fire/playerStage";
import { fromScene, safeArea } from "./visuals/params";

const FireOverlay = lazy(() => import("./ui/fire/FireOverlay"));
// `f` and `r` mute a layer; unbound while the fire flag is off.
function muteKey(type: LayerKind) {
  const state = player.getState();
  const layer = state.layers[type];
  if (!fireAvailable(state) || !layer) return;
  if (toggleMute(type))
    player.setState({ notice: muteNotice(type, !layer.mute) });
}
const Stage = lazy(() =>
  import("./visuals/Stage").then((m) => ({ default: m.Stage })),
);
export function App() {
  const streamRetryAt = player((state) => state.streamRetryAt);
  const {
    scene,
    layers,
    begun,
    notice,
    streamNotice,
    prefs,
    preset,
    transitionScene,
  } = player();
  const fireOn = player(fireAvailable);
  const lit = player((state) => fireAvailable(state) && fireLit(state.layers));
  const immersive = chrome((state) => state.immersive);
  const previous = useRef<Tap | null>(null);
  const [mountStage, setMountStage] = useState(false);
  useEffect(() => {
    // Give the entry card a paint before WebGL initialization takes the main thread.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setMountStage(true));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    void llm.getState().refresh();
    try {
      if (sessionStorage.getItem(connectedNotice)) {
        sessionStorage.removeItem(connectedNotice);
        player.setState({ begun: true, tab: "Advanced" });
        setConnected(true);
        const timer = window.setTimeout(() => setConnected(false), 5500);
        return () => clearTimeout(timer);
      }
    } catch {}
  }, []);
  const [viewport, setViewport] = useState(() => [
    window.innerWidth,
    window.innerHeight,
  ]);
  useEffect(() => {
    const resize = () => setViewport([window.innerWidth, window.innerHeight]);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const panel = begun && !immersive;
  const backdrop = backdropCss(preset) ?? sky(preset);
  const params = useMemo(
    () => ({
      ...fromScene(scene),
      ...safeArea(viewport[0], viewport[1], panel),
    }),
    [scene, viewport, panel],
  );
  const fire = useMemo(
    () =>
      playerFire({
        fireAvailable: fireOn,
        layers,
        prefs,
        seed: scene.seed,
        clock,
        rain: params,
      }),
    [fireOn, layers, prefs, scene.seed, params],
  );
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
          "[data-prompt-bar],[role=dialog],input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider]",
        )
      )
        return;
      if (e.code === "Space" && !el.closest("button,a,[role=tab]")) {
        e.preventDefault();
        void toggle();
      }
      if (e.key.toLowerCase() === "h") toggleChrome();
      if (e.key === "Escape") chrome.setState({ immersive: false });
      if (e.key.toLowerCase() === "t") void previewStrike();
      if (e.key.toLowerCase() === "m")
        prefer({ muted: !player.getState().prefs.muted });
      if (e.key === "[" || e.key === "]") cycle(e.key === "[" ? -1 : 1);
      if (e.key.toLowerCase() === "f") muteKey("fire");
      if (e.key.toLowerCase() === "r") muteKey("rain");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <main
      id="rain-player"
      className={s.app}
      data-begun={begun}
      data-lit={lit ? "fire" : undefined}
      data-dim={fire && prefs.dim ? "true" : undefined}
    >
      <div
        className={s.background}
        style={{ background: backdrop }}
        onPointerUp={(e) => {
          if (!begun || !e.isPrimary || e.button !== 0) return;
          const tap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
          if (doubleTap(previous.current, tap)) {
            previous.current = null;
            toggleChrome();
          } else previous.current = tap;
        }}
      >
        {mountStage && (
          <Suspense fallback={null}>
            {fire ? (
              <Stage
                ref={visual}
                fire={fire.fire}
                rain={fire.rain}
                label={fire.label}
              />
            ) : (
              <Stage
                ref={visual}
                backdrop={backdropCss(preset)}
                params={params}
                seconds={crossfadeSeconds({ preset, scene, transitionScene })}
                clock={clock}
                calm={prefs.visuals === "calm"}
                quality={playerQuality(prefs)}
              />
            )}
          </Suspense>
        )}
      </div>
      <div className={s.shade} />
      {fireOn && begun && (
        <Suspense fallback={null}>
          <FireOverlay />
        </Suspense>
      )}
      {connected && (
        <div className={connection.notice}>
          <Toast message="OpenRouter connected" />
        </div>
      )}
      <Onboarding begun={begun} />
      {begun && (
        <>
          <div className={s.brand} inert={immersive}>
            <Icon name="rain" />
            hold-please
          </div>
          <GlassPanel />
          {immersive && <ImmersiveChip />}
        </>
      )}
      <div
        aria-live="polite"
        className={
          streamNotice || notice.startsWith("Audio could")
            ? `${s.error} ${n.row}`
            : s.sr
        }
      >
        <span>
          {notice.startsWith("Audio could") ? notice : streamNotice || notice}
        </span>
        {streamNotice && streamRetryAt !== null && (
          <StreamNotice key={streamRetryAt} retryAt={streamRetryAt} />
        )}
      </div>
    </main>
  );
}

// Playback, mute, master volume and sleep controls.

import * as Tooltip from "@radix-ui/react-tooltip";
import { toggle, toggleBackground } from "../audio/EngineHost";
import { player, prefer } from "../state/store";
import { quantity } from "../units";
import { Icon } from "./Icon";
import s from "./Player.module.css";
import { SleepChip } from "./SleepChip";
import { Slider } from "./Slider";
export function TransportBar() {
  const { prefs, playing, background } = player();
  const backgroundLabel =
    background === "stream"
      ? "Resume here"
      : background === "connecting"
        ? "Cancel background playback"
        : "Play in background";
  return (
    <div className={s.transport}>
      <button
        type="button"
        className={s.play}
        data-playing={playing}
        aria-label={playing ? "Pause" : "Play"}
        onClick={toggle}
      >
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              aria-pressed={prefs.muted}
              aria-label="Mute"
              onClick={() => prefer({ muted: !prefs.muted })}
            >
              <Icon name={prefs.muted ? "mute" : "volume"} />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content className={s.tip}>Mute · M</Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
      <Slider
        label="Volume"
        value={prefs.volume}
        initial={0.85}
        text={quantity(prefs.volume, "%")}
        onChange={(volume) => prefer({ volume })}
      />
      <SleepChip />
      <Tooltip.Provider>
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              aria-label={backgroundLabel}
              aria-pressed={background === "stream"}
              disabled={!playing && background === "local"}
              onClick={() => void toggleBackground()}
            >
              <Icon name="panel" />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content className={s.tip}>
              {backgroundLabel}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
    </div>
  );
}

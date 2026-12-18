// Fire picture controls and responsive intensity placement.
import { FIRE_PARAMS } from "@hold-please/scene";
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { chrome } from "../../state/chrome";
import { player, prefer } from "../../state/store";
import { valueText } from "./controls/scale";
import s from "./FireOverlay.module.css";
import { SurpriseToast } from "./SurpriseMe";
import { Thermometer } from "./Thermometer";
import { useFireGestures } from "./useFireGestures";

function FirePicture() {
  const immersive = chrome((s) => s.immersive);
  const hintsSeen = player((s) => s.prefs.hintsSeen);
  const distance = player((s) => s.layers.fire?.params.fire.distance ?? 2.5);
  const region = useRef<HTMLDivElement>(null);
  const pill = useFireGestures(region);
  const [picture, setPicture] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
    slot: null as Element | null,
  });
  useLayoutEffect(() => {
    const panel = document.querySelector<HTMLElement>("section[data-snap]");
    if (!panel) return;
    function measure() {
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      const sheet = window.innerWidth <= 720;
      const width = Math.round(
        sheet || immersive ? window.innerWidth : rect.left,
      );
      const height = Math.round(
        sheet && !immersive ? rect.top : window.innerHeight,
      );
      const slot =
        height < 280
          ? (document.getElementById("fire-inline-intensity") ??
            document.getElementById("fire-tab-intensity"))
          : null;
      setPicture((old) =>
        old.width === width && old.height === height && old.slot === slot
          ? old
          : { width, height, slot },
      );
    }
    const resize = new ResizeObserver(measure);
    resize.observe(panel);
    const tabs = new MutationObserver(measure);
    tabs.observe(panel, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-snap"],
    });
    measure();
    window.addEventListener("resize", measure);
    panel.addEventListener("animationend", measure);
    return () => {
      resize.disconnect();
      tabs.disconnect();
      window.removeEventListener("resize", measure);
      panel.removeEventListener("animationend", measure);
    };
  }, [immersive]);
  const hints = !hintsSeen && picture.height >= 280 && !immersive;
  useEffect(() => {
    if (!hints) return;
    const timeout = window.setTimeout(() => prefer({ hintsSeen: true }), 8000);
    return () => clearTimeout(timeout);
  }, [hints]);
  return (
    <div
      className={s.picture}
      style={
        {
          width: picture.width,
          height: Math.max(0, picture.height),
        } as CSSProperties
      }
    >
      <div
        ref={region}
        className={s.region}
        role="slider"
        tabIndex={0}
        hidden={picture.height < 44}
        aria-label="Fire distance"
        aria-orientation="vertical"
        aria-valuemin={0.3}
        aria-valuemax={30}
        aria-valuenow={distance}
        aria-valuetext={`${valueText("fire.distance", distance, FIRE_PARAMS.fire.distance).replace(/ m$/, "")} metres. Plus and minus change size. Zero resets both.`}
        aria-keyshortcuts="ArrowUp ArrowDown PageUp PageDown Home End + - 0"
      />
      {hints && (
        <div className={s.hints} aria-hidden="true">
          <span>↕　Drag fire up/down</span>
          <span>
            <i className={s.touch}>⤢　Pinch to resize</i>
            <i className={s.mouse}>⤢　Scroll to resize</i>
          </span>
        </div>
      )}
      {pill && (
        <span
          className={s.pill}
          aria-hidden="true"
          style={{
            left: Math.min(Math.max(pill.x, 75), picture.width - 75),
            top: Math.max(40, pill.y - 24),
          }}
        >
          {pill.text}
        </span>
      )}
      {!immersive &&
        (picture.slot ? (
          createPortal(<Thermometer inline />, picture.slot)
        ) : (
          <Thermometer />
        ))}
    </div>
  );
}

export default function FireOverlay() {
  const exists = player((s) => !!s.layers.fire);
  return (
    <>
      {exists && <FirePicture />}
      <SurpriseToast />
    </>
  );
}

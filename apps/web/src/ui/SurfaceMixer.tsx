// Vertical surface weight controls with rain activity indicators.
import type { Scene } from "@hold-please/scene";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import s from "./Player.module.css";
export function SurfaceTile({
  name,
  active,
  children,
}: {
  name: keyof Scene["surfaces"];
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div className={s.tile} data-active={active}>
      <Icon name={name} />
      {children}
    </div>
  );
}

// Vertical surface weight controls with rain activity indicators.
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import s from "./Player.module.css";
export function SurfaceTile({
  name,
  active,
  children,
}: {
  name: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div className={s.tile} data-active={active}>
      <Icon name={name === "plants" || name === "asphalt" ? name : "water"} />
      {children}
    </div>
  );
}

// Section heading and content.
import type { ReactNode } from "react";
import s from "./Controls.module.css";
export type SectionProps = { label: string; children: ReactNode };
export function Section({ label, children }: SectionProps) {
  return (
    <section className={s.section}>
      <h3>{label}</h3>
      {children}
    </section>
  );
}

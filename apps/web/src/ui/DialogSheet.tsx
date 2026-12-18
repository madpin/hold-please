// Glass dialog with a shared title, backdrop and close control.
import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import s from "./Sheet.module.css";

export function Sheet({
  title,
  description,
  trigger,
  open,
  onOpenChange,
  onCloseAutoFocus,
  children,
}: {
  title: string;
  description: string;
  trigger: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal container={document.getElementById("rain-player")}>
        <Dialog.Overlay className={s.overlay} />
        <Dialog.Content className={s.sheet} onCloseAutoFocus={onCloseAutoFocus}>
          <div className={s.header}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className={s.close} aria-label="Close">
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className={s.description}>
            {description}
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import { type MouseEvent, type ReactNode, useId, useLayoutEffect, useRef } from "react";
import styles from "./dialog.module.css";

interface DialogProps {
  readonly title: string;
  readonly details?: ReactNode;
  readonly closeText?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function Dialog({ title, details, closeText = "Cancel", onClose, children }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const opened = dialog.current;
    const focused = document.activeElement;
    opened?.showModal();
    return () => {
      opened?.close();
      if (focused instanceof HTMLElement) {
        focused.focus();
      }
    };
  }, []);
  const closeOutside = (event: MouseEvent): void => {
    if (event.target === dialog.current) {
      onClose();
    }
  };
  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={onClose} onClick={closeOutside}>
      <div className={styles.dialogHead}>
        <h2 id={titleId}>{title}</h2>
        {details}
        <button type="button" className="button boxed" onClick={onClose}>
          {closeText}
        </button>
      </div>
      {children}
    </dialog>
  );
}

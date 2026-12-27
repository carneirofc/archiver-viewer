import { useLayoutEffect, useRef } from "react";

interface LiveTextProps {
  readonly className?: string;
  readonly text: () => string;
  readonly subscribe: (listener: () => void) => () => void;
}

export function LiveText({ className, text, subscribe }: LiveTextProps) {
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const write = (): void => {
      const next = text();
      if (element.current !== null && element.current.textContent !== next) {
        element.current.textContent = next;
      }
    };
    write();
    return subscribe(write);
  }, [text, subscribe]);
  return <span ref={element} className={className} />;
}

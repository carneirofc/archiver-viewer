import { type ReactNode, useId, useRef } from "react";

const DISTANCE = 4;

interface CheckProps {
  readonly explanation: string;
  readonly isChecked: boolean;
  readonly onChange: (isChecked: boolean) => void;
  readonly children: ReactNode;
}

export function Check({ explanation, isChecked, onChange, children }: CheckProps) {
  const id = useId();
  const field = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);

  const placeExplanation = (): void => {
    if (field.current === null || bubble.current === null) {
      return;
    }
    const { left, top } = field.current.getBoundingClientRect();
    const { offsetWidth, offsetHeight, style } = bubble.current;
    const lastLeft = document.documentElement.clientWidth - offsetWidth - DISTANCE;
    style.left = `${Math.max(DISTANCE, Math.min(left, lastLeft))}px`;
    style.top = `${top - offsetHeight - DISTANCE}px`;
  };

  return (
    <span ref={field} className="check" onPointerEnter={placeExplanation} onFocus={placeExplanation}>
      <input
        id={id}
        type="checkbox"
        aria-describedby={`${id}-explanation`}
        checked={isChecked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id}>{children}</label>
      <span ref={bubble} id={`${id}-explanation`} role="tooltip" className="explanation">
        {explanation}
      </span>
    </span>
  );
}

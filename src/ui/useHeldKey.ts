import { type RefObject, useEffect, useRef } from "react";

export function useHeldKey(): RefObject<string> {
  const held = useRef("");
  useEffect(() => {
    const press = ({ key }: KeyboardEvent): void => {
      if (key.length === 1) {
        held.current = key.toLowerCase();
      }
    };
    const release = ({ key }: KeyboardEvent): void => {
      if (key === "Shift" || key.toLowerCase() === held.current) {
        held.current = "";
      }
    };
    const forget = (): void => {
      held.current = "";
    };
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", forget);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", forget);
    };
  }, []);
  return held;
}

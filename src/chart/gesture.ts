const DRAG_THRESHOLD = 3;

export type Gesture =
  | { readonly kind: "idle" }
  | { readonly kind: "pressed"; readonly from: number }
  | { readonly kind: "panning"; readonly from: number; readonly to: number }
  | { readonly kind: "selecting"; readonly from: number; readonly to: number };

export type GestureMode = "pan" | "select";

export const IDLE: Gesture = { kind: "idle" };

export const press = (x: number): Gesture => ({ kind: "pressed", from: x });

export function drag(gesture: Gesture, x: number, mode: GestureMode): Gesture {
  if (gesture.kind === "panning" || gesture.kind === "selecting") {
    return { ...gesture, to: x };
  }
  if (gesture.kind === "idle" || Math.abs(x - gesture.from) <= DRAG_THRESHOLD) {
    return gesture;
  }
  return { kind: mode === "pan" ? "panning" : "selecting", from: gesture.from, to: x };
}

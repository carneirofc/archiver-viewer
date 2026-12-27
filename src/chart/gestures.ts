import { drag, type Gesture, type GestureMode, IDLE, press } from "./gesture";

export interface Position {
  readonly x: number;
  readonly y: number;
}

export interface GestureEvents {
  readonly isReady: () => boolean;
  readonly onMoved: (position: Position) => void;
  readonly onLeft: () => void;
  readonly onNudged: () => void;
  readonly onPanned: (pixels: number) => void;
  readonly onPanCancelled: () => void;
  readonly onSelected: (from: number, to: number) => void;
  readonly onSelectionCancelled: () => void;
  readonly onClicked: (position: Position, event: PointerEvent) => void;
}

export interface Gestures {
  current(): Gesture;
  setMode(mode: GestureMode): void;
  nudge(pixels: number): void;
  finishNudge(): void;
  forget(): void;
}

export const pannedPixels = (gesture: Gesture): number => (gesture.kind === "panning" ? gesture.from - gesture.to : 0);

export function createGestures(host: HTMLElement, surface: HTMLElement, events: GestureEvents): Gestures {
  let mode: GestureMode = "pan";
  let gesture: Gesture = IDLE;
  let activePointer: number | null = null;

  const positionOf = (event: PointerEvent): Position => {
    const box = host.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const end = (): Gesture => {
    const ended = gesture;
    gesture = IDLE;
    return ended;
  };

  const cancel = (): void => {
    if (end().kind === "panning") {
      events.onPanCancelled();
    } else {
      events.onSelectionCancelled();
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !events.isReady() || gesture.kind !== "idle") {
      return;
    }
    activePointer = event.pointerId;
    surface.setPointerCapture(event.pointerId);
    gesture = press(positionOf(event).x);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (gesture.kind !== "idle" && event.pointerId !== activePointer) {
      return;
    }
    const position = positionOf(event);
    gesture = drag(gesture, position.x, mode);
    events.onMoved(position);
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== activePointer) {
      return;
    }
    activePointer = null;
    const ended = end();
    if (ended.kind === "panning") {
      events.onPanned(pannedPixels(ended));
    } else if (ended.kind === "selecting") {
      events.onSelected(Math.min(ended.from, ended.to), Math.max(ended.from, ended.to));
    } else if (ended.kind === "pressed") {
      events.onClicked(positionOf(event), event);
    }
  };

  const onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === activePointer) {
      activePointer = null;
      cancel();
    }
  };

  const onPointerLeave = (): void => {
    if (gesture.kind === "idle") {
      events.onLeft();
    }
  };

  surface.addEventListener("pointerdown", onPointerDown);
  surface.addEventListener("pointermove", onPointerMove);
  surface.addEventListener("pointerup", onPointerUp);
  surface.addEventListener("pointercancel", onPointerCancel);
  surface.addEventListener("pointerleave", onPointerLeave);

  return {
    current: () => gesture,
    setMode(next) {
      mode = next;
      if (mode === "pan" && gesture.kind === "selecting") {
        cancel();
      }
    },
    nudge(pixels) {
      if (gesture.kind === "idle" && events.isReady()) {
        gesture = { kind: "panning", from: 0, to: 0 };
      }
      if (gesture.kind === "panning" && activePointer === null) {
        gesture = { ...gesture, to: gesture.to - pixels };
        events.onNudged();
      }
    },
    finishNudge() {
      if (gesture.kind === "panning" && activePointer === null) {
        events.onPanned(pannedPixels(end()));
      }
    },
    forget() {
      activePointer = null;
      gesture = IDLE;
    },
  };
}

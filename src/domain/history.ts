import type { View } from "./view";

const LONGEST_HISTORY = 100;

export interface History {
  readonly past: readonly View[];
  readonly present: View;
  readonly future: readonly View[];
}

export const startHistory = (present: View): History => ({ past: [], present, future: [] });

export const record = ({ past, present }: History, next: View): History => ({
  past: [...past, present].slice(-LONGEST_HISTORY),
  present: next,
  future: [],
});

export const amend = (history: History, present: View): History => ({ ...history, present });

export function undo(history: History): History {
  const { past, present, future } = history;
  const previous = past.at(-1);
  return previous === undefined
    ? history
    : { past: past.slice(0, -1), present: previous, future: [present, ...future] };
}

export function redo(history: History): History {
  const { past, present, future } = history;
  return future.length === 0 ? history : { past: [...past, present], present: future[0], future: future.slice(1) };
}

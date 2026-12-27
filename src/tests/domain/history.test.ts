import { expect, test } from "vitest";
import { amend, record, redo, startHistory, undo } from "../../domain/history";
import { openingView, setReference } from "../../domain/view";

const view = (reference: number) => setReference(openingView(1000), reference);

const FIRST = view(1);
const SECOND = view(2);
const THIRD = view(3);

test("undo and redo walk over the recorded views", () => {
  const history = record(record(startHistory(FIRST), SECOND), THIRD);
  const undone = undo(undo(history));
  expect(undone.present).toBe(FIRST);
  expect(redo(undone).present).toBe(SECOND);
  expect(redo(redo(undone))).toEqual(history);
});

test("there is nothing to undo or redo at the ends", () => {
  const history = startHistory(FIRST);
  expect(undo(history)).toBe(history);
  expect(redo(history)).toBe(history);
});

test("a new action forgets the undone ones", () => {
  expect(record(undo(record(startHistory(FIRST), SECOND)), THIRD)).toEqual({
    past: [FIRST],
    present: THIRD,
    future: [],
  });
});

test("a change that is not an action adds nothing to undo", () => {
  const history = record(startHistory(FIRST), SECOND);
  expect(undo(amend(history, THIRD)).present).toBe(FIRST);
});

test("only the last hundred actions can be undone", () => {
  let history = startHistory(view(0));
  for (let step = 1; step <= 150; step++) {
    history = record(history, view(step));
  }
  expect(history.past).toHaveLength(100);
  expect(history.past[0].reference).toBe(50);
});

import { describe, expect, test } from "vitest";
import { UNIT_MILLISECONDS } from "../../domain/periods";
import {
  addVariables,
  AUTOMATIC_AXIS,
  changeAxis,
  changeVariable,
  chooseInterval,
  goToPresent,
  linkedView,
  moveTo,
  type NewVariable,
  openingView,
  optimizeVariables,
  panBy,
  removeVariable,
  setAnchor,
  setReference,
  stepTime,
  type View,
  zoomTo,
} from "../../domain/view";

const { hour: HOUR, minute: MINUTE } = UNIT_MILLISECONDS;
const NOW = Date.UTC(2024, 2, 10, 15);
const NAVY = "rgba(0, 0, 128, 1.0)";
const GREEN = "rgba(60, 180, 75, 1.0)";

const newVariable = (name: string, options: Partial<NewVariable> = {}): NewVariable => ({
  name,
  optimized: false,
  bins: -1,
  difference: false,
  color: null,
  ...options,
});

const past = (view: View): View => ({ ...view, window: { start: NOW - 2 * HOUR, end: NOW - HOUR }, interval: HOUR });

test("a viewer without a link opens on the last ten minutes", () => {
  expect(openingView(NOW)).toMatchObject({
    window: { start: NOW - 10 * MINUTE, end: NOW },
    interval: 10 * MINUTE,
    anchor: "end",
    reference: NOW,
    variables: [],
  });
});

test("a link of an odd length keeps it when the window moves", () => {
  const window = { start: NOW - 3 * HOUR, end: NOW - 90 * MINUTE };
  const view = linkedView(window, NOW, NOW);
  expect(view).toMatchObject({ window, interval: 90 * MINUTE });
  expect(stepTime(view, -1, NOW).window).toEqual({ start: NOW - 4.5 * HOUR, end: NOW - 3 * HOUR });
  expect(goToPresent(view, NOW).window).toEqual({ start: NOW - 90 * MINUTE, end: NOW });
});

test("a link shorter than a second moves by a second", () => {
  expect(linkedView({ start: NOW - 5, end: NOW }, NOW, NOW).interval).toBe(1000);
});

describe("variables", () => {
  test("each new one takes the next free colour", () => {
    const view = addVariables(openingView(NOW), [newVariable("A"), newVariable("B")]);
    expect(view.variables.map(({ name, color }) => [name, color])).toEqual([
      ["A", NAVY],
      ["B", GREEN],
    ]);
  });

  test("a colour given by a link is not repeated by a variable before it", () => {
    const view = addVariables(openingView(NOW), [newVariable("A"), newVariable("B", { color: NAVY })]);
    expect(view.variables.map(({ color }) => color)).toEqual([GREEN, NAVY]);
  });

  test("a palette colour chosen by hand is not repeated", () => {
    const chosen = changeVariable(addVariables(openingView(NOW), [newVariable("A")]), "A", { color: "#3cb44b" });
    const view = addVariables(chosen, [newVariable("B"), newVariable("C")]);
    expect(view.variables.map(({ color }) => color)).toEqual(["#3cb44b", NAVY, "rgba(230, 25, 75, 1.0)"]);
  });

  test("a repeated name is added once", () => {
    const once = addVariables(openingView(NOW), [newVariable("A"), newVariable("A")]);
    expect(once.variables).toHaveLength(1);
    expect(addVariables(once, [newVariable("A")])).toBe(once);
  });

  test("a number of points that is not positive becomes 800", () => {
    const { variables } = addVariables(openingView(NOW), [
      newVariable("A", { bins: NaN }),
      newVariable("B", { bins: 0 }),
      newVariable("C", { bins: 12.5 }),
    ]);
    expect(variables.map(({ bins }) => bins)).toEqual([800, 800, 12.5]);
  });

  test("changing or removing one leaves the others as they are", () => {
    const view = addVariables(openingView(NOW), [newVariable("A"), newVariable("B")]);
    const changed = changeVariable(view, "A", { visible: false });
    expect(changed.variables.map(({ visible }) => visible)).toEqual([false, true]);
    expect(changed.variables[1]).toBe(view.variables[1]);
    expect(removeVariable(view, "A").variables).toEqual([view.variables[1]]);
  });

  test("only the ones that expect many samples are optimised", () => {
    const view = addVariables(openingView(NOW), [newVariable("SLOW"), newVariable("FAST")]);
    const optimized = optimizeVariables(view, (name) => name === "FAST");
    expect(optimized.variables.map((variable) => variable.optimized)).toEqual([false, true]);
  });
});

describe("moving in time", () => {
  test("a preset keeps the end", () => {
    expect(chooseInterval(past(openingView(NOW)), 5 * MINUTE, NOW).window).toEqual({
      start: NOW - HOUR - 5 * MINUTE,
      end: NOW - HOUR,
    });
  });

  test("a preset keeps the start when the start is fixed, up to the present", () => {
    const view = setAnchor(past(openingView(NOW)), "start");
    expect(chooseInterval(view, 90 * MINUTE, NOW).window).toEqual({ start: NOW - 2 * HOUR, end: NOW - 30 * MINUTE });
    expect(chooseInterval(view, 12 * HOUR, NOW)).toMatchObject({
      window: { start: NOW - 2 * HOUR, end: NOW },
      interval: 12 * HOUR,
    });
  });

  test("a chosen date becomes the fixed side", () => {
    const view = past(openingView(NOW));
    expect(moveTo(view, NOW - 5 * HOUR, NOW).window).toEqual({ start: NOW - 6 * HOUR, end: NOW - 5 * HOUR });
    expect(moveTo(setAnchor(view, "start"), NOW - 5 * HOUR, NOW).window).toEqual({
      start: NOW - 5 * HOUR,
      end: NOW - 4 * HOUR,
    });
  });

  test("a date in the future stops at the present", () => {
    expect(moveTo(past(openingView(NOW)), NOW + HOUR, NOW).window).toEqual({ start: NOW - HOUR, end: NOW });
  });

  test("stepping moves by the interval and stops at the present", () => {
    const view = past(openingView(NOW));
    expect(stepTime(view, -1, NOW).window).toEqual({ start: NOW - 3 * HOUR, end: NOW - 2 * HOUR });
    expect(stepTime(stepTime(view, 1, NOW), 1, NOW).window).toEqual({ start: NOW - HOUR, end: NOW });
  });

  test("going to the present fixes the end", () => {
    expect(goToPresent(setAnchor(past(openingView(NOW)), "start"), NOW)).toMatchObject({
      anchor: "end",
      window: { start: NOW - HOUR, end: NOW },
    });
  });

  test("dragging keeps the length and stops at the present", () => {
    const view = past(openingView(NOW));
    expect(panBy(view, -7 * MINUTE, NOW).window).toEqual({
      start: NOW - 2 * HOUR - 7 * MINUTE,
      end: NOW - HOUR - 7 * MINUTE,
    });
    expect(panBy(view, 5 * HOUR, NOW).window).toEqual({ start: NOW - HOUR, end: NOW });
  });

  test("a view already past the present is not pulled back by a drag to the future", () => {
    const view = { ...openingView(NOW), window: { start: NOW, end: NOW + HOUR } };
    expect(panBy(view, MINUTE, NOW).window).toEqual(view.window);
  });

  test("a zoom sets the interval to exactly the chosen period", () => {
    const window = { start: NOW - 1234, end: NOW - 34 };
    expect(zoomTo(openingView(NOW), window)).toMatchObject({ window, interval: 1200 });
  });

  test("the reference moves alone", () => {
    const view = openingView(NOW);
    expect(setReference(view, NOW - HOUR)).toEqual({ ...view, reference: NOW - HOUR });
  });
});

test("an axis starts automatic and keeps what was chosen before", () => {
  const logarithmic = changeAxis(openingView(NOW), "mBar", { logarithmic: true });
  expect(logarithmic.axes.mBar).toEqual({ ...AUTOMATIC_AXIS, logarithmic: true });
  expect(changeAxis(logarithmic, "mBar", { manual: true, low: 1 }).axes.mBar).toEqual({
    logarithmic: true,
    manual: true,
    low: 1,
    high: null,
  });
});

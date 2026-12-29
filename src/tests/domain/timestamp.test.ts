import { expect, test } from "vitest";
import {
  formatDayStamp,
  formatPreciseStamp,
  formatRecent,
  formatStamp,
  isSkippedByClocks,
  parseStamp,
} from "../../domain/timestamp";

const TIME = new Date(2024, 2, 5, 9, 7, 3, 45).getTime();

test("a time is written as day, month, year and clock", () => {
  expect(formatStamp(TIME)).toBe("05/03/2024 09:07:03");
  expect(formatPreciseStamp(TIME)).toBe("05/03/2024 09:07:03.045");
  expect(formatDayStamp(TIME)).toBe("05/03 09:07:03");
});

test.each([
  ["09:07:03", new Date(2024, 2, 5, 23, 59)],
  ["05/03/2024 09:07:03", new Date(2024, 2, 6, 0, 1)],
  ["05/03/2024", new Date(2024, 2, 8)],
])("a recent time is written as %s", (text, now) => {
  expect(formatRecent(TIME, now.getTime())).toBe(text);
});

test.each([
  ["05/03/2024 09:07:03", new Date(2024, 2, 5, 9, 7, 3)],
  [" 5/3/24, 9:07 ", new Date(2024, 2, 5, 9, 7)],
])("%s is read", (text, expected) => {
  expect(parseStamp(text)).toBe(expected.getTime());
});

test.each(["", "yesterday", "31/02/2024 10:00", "05/13/2024 10:00", "05/03/2024 24:00", "05/03/2024 10:60"])(
  "%s is not a time",
  (text) => {
    expect(parseStamp(text)).toBeNull();
  }
);

test("a time that the clocks skip is not changed silently to another one", () => {
  expect(parseStamp("04/11/2018 00:30")).toBeNull();
  expect(isSkippedByClocks("04/11/2018 00:30")).toBe(true);
  expect(parseStamp("04/11/2018 01:00")).toBe(Date.UTC(2018, 10, 4, 3));
  expect(isSkippedByClocks("04/11/2018 01:00")).toBe(false);
  expect(isSkippedByClocks("31/02/2024 10:00")).toBe(false);
});

test("a time that the clocks repeat is the first one", () => {
  expect(parseStamp("17/02/2018 23:30")).toBe(Date.UTC(2018, 1, 18, 1, 30));
});

import { expect, test } from "vitest";
import { formatDayStamp, formatPreciseStamp, formatRecent, formatStamp, parseStamp } from "../../domain/timestamp";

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

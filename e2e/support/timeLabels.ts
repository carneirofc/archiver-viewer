import type { DrawnText } from "./canvasRecorder";

export const TIME_LABEL = /^\d\d:\d\d(:\d\d)?$/;

const secondsOfDay = (clock: string): number => {
  const [hours, minutes, seconds = "0"] = clock.split(":");
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
};

export function xOfClock(texts: DrawnText[], clock: string): number {
  const labels = texts.filter(({ text }) => TIME_LABEL.test(text));
  const [first, last] = [labels[0], labels[labels.length - 1]];
  const pixelsPerSecond = (last.x - first.x) / (secondsOfDay(last.text) - secondsOfDay(first.text));
  return first.x + (secondsOfDay(clock) - secondsOfDay(first.text)) * pixelsPerSecond;
}

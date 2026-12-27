import { compressToEncodedURIComponent } from "lz-string";
import type { EpochMs } from "../core/timeWindow";
import type { View } from "../domain/view";
import { formatLinkedVariable } from "./linkedVariable";

const formatDate = (time: EpochMs): string => encodeURIComponent(new Date(time).toJSON());

export function formatLink({ variables, window, reference }: Pick<View, "variables" | "window" | "reference">): string {
  const text = [
    ...variables.map((variable) => `pv=${formatLinkedVariable(variable)}&`),
    `from=${formatDate(window.start)}&`,
    `to=${formatDate(window.end)}&`,
    `ref=${formatDate(reference)}`,
  ].join("");
  return `?pvConfig=${compressToEncodedURIComponent(text)}`;
}

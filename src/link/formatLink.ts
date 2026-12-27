import { compressToEncodedURIComponent } from "lz-string";
import type { EpochMs } from "../core/timeWindow";
import type { Variable } from "../domain/variable";
import type { View } from "../domain/view";

const formatDate = (time: EpochMs): string => encodeURIComponent(new Date(time).toJSON());

function formatVariable({ name, optimized, bins, difference, color }: Variable): string {
  const encodedName = encodeURIComponent(name);
  const source = optimized ? `optimized_${bins}(${encodedName})` : encodedName;
  return `pv=${source}${difference ? "_diff" : ""}__${color}&`;
}

export function formatLink({ variables, window, reference }: Pick<View, "variables" | "window" | "reference">): string {
  const text = [
    ...variables.map(formatVariable),
    `from=${formatDate(window.start)}&`,
    `to=${formatDate(window.end)}&`,
    `ref=${formatDate(reference)}`,
  ].join("");
  return `?pvConfig=${compressToEncodedURIComponent(text)}`;
}

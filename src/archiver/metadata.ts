import type { VariableMetadata } from "../domain/variable";

export type MetadataReply =
  | { readonly kind: "found"; readonly metadata: VariableMetadata }
  | { readonly kind: "empty" }
  | { readonly kind: "missing" };

const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

const numberOf = (value: unknown): number =>
  typeof value === "string" || typeof value === "number" ? parseFloat(String(value)) : NaN;

export function parseMetadata(text: string): MetadataReply {
  if (text.trim() === "") {
    return { kind: "empty" };
  }
  const fields = (JSON.parse(text) ?? {}) as Record<string, unknown>;
  const pvName = textOf(fields.pvName);
  if (pvName === undefined) {
    return { kind: "missing" };
  }
  return {
    kind: "found",
    metadata: {
      pvName,
      DBRType: textOf(fields.DBRType),
      NELM: numberOf(fields.elementCount ?? fields.NELM),
      PREC: numberOf(fields.PREC),
      EGU: textOf(fields.EGU),
      scalar: fields.scalar === "true",
      applianceIdentity: textOf(fields.applianceIdentity),
      computedEventRate: numberOf(fields.computedEventRate),
      hostName: textOf(fields.hostName),
      paused: fields.paused === "true",
      samplingMethod: textOf(fields.samplingMethod),
      samplingPeriod: numberOf(fields.samplingPeriod),
    },
  };
}

import type { VariableMetadata } from "../domain/variable";

export type MetadataReply =
  | { readonly kind: "found"; readonly metadata: VariableMetadata }
  /** The archiver knows the PV, but sends nothing about it, as for a paused one. */
  | { readonly kind: "empty" }
  /** The archiver does not know the PV. */
  | { readonly kind: "missing" }
  /** There was no answer, or one that is not from the archiver. */
  | { readonly kind: "failed" };

const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

const numberOf = (value: unknown): number =>
  typeof value === "string" || typeof value === "number" ? parseFloat(String(value)) : NaN;

export function parseMetadata(text: string): MetadataReply {
  if (text.trim() === "") {
    return { kind: "empty" };
  }
  const fields = JSON.parse(text) as Record<string, unknown> | null;
  if (fields === null) {
    return { kind: "missing" };
  }
  const pvName = textOf(fields.pvName);
  if (pvName === undefined) {
    return { kind: "failed" };
  }
  // Without a connection since its start, the archiver leaves out EGU and sends PREC as zero.
  const hasConnected = fields.EGU !== undefined;
  return {
    kind: "found",
    metadata: {
      pvName,
      DBRType: textOf(fields.DBRType),
      NELM: numberOf(fields.elementCount ?? fields.NELM),
      PREC: numberOf(hasConnected ? fields.PREC : (fields.precision ?? fields.PREC)),
      EGU: textOf(fields.EGU ?? fields.units),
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

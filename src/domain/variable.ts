import type { SampleDescription } from "../core/samples";

export interface VariableMetadata {
  readonly pvName: string | undefined;
  readonly DBRType: string | undefined;
  readonly NELM: number;
  readonly PREC: number;
  readonly EGU: string | undefined;
  readonly scalar: boolean | undefined;
  readonly applianceIdentity: string | undefined;
  readonly computedEventRate: number;
  readonly hostName: string | undefined;
  readonly paused: boolean | undefined;
  readonly samplingMethod: string | undefined;
  readonly samplingPeriod: number;
}

export const UNKNOWN_DETAILS: VariableMetadata = {
  pvName: undefined,
  DBRType: undefined,
  NELM: NaN,
  PREC: NaN,
  EGU: undefined,
  scalar: undefined,
  applianceIdentity: undefined,
  computedEventRate: NaN,
  hostName: undefined,
  paused: undefined,
  samplingMethod: undefined,
  samplingPeriod: NaN,
};

export const hasDetails = ({ pvName }: VariableMetadata): boolean => pvName !== undefined;

/** Fills what the archiver left out of the details, such as all of them while a PV is paused. */
export const completedWith = (
  metadata: VariableMetadata,
  { unit, precision }: SampleDescription = { unit: undefined, precision: NaN }
): VariableMetadata => ({
  ...metadata,
  EGU: metadata.EGU ?? unit,
  PREC: Number.isNaN(metadata.PREC) ? precision : metadata.PREC,
});

export interface Variable {
  readonly name: string;
  readonly color: string;
  readonly optimized: boolean;
  readonly bins: number;
  readonly difference: boolean;
  readonly visible: boolean;
}

export const DEFAULT_BINS = 800;

const ENUM_TYPE = "DBR_SCALAR_ENUM";
const STRUCTURE_TYPE = "DBR_V4_GENERIC_BYTES";

export const holdsStructure = ({ DBRType }: VariableMetadata): boolean => DBRType === STRUCTURE_TYPE;

export const holdsSeveralValues = ({ scalar, NELM }: VariableMetadata): boolean => scalar === false && NELM > 1;

export const expectsManySamples = (
  { DBRType, computedEventRate }: Pick<VariableMetadata, "DBRType" | "computedEventRate">,
  milliseconds: number
): boolean => DBRType !== ENUM_TYPE && (milliseconds / 1000) * computedEventRate > DEFAULT_BINS;

export const positiveBins = (bins: number): number => (bins > 0 ? bins : DEFAULT_BINS);

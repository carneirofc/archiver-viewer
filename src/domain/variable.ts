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

export const expectsManySamples = (
  { DBRType, computedEventRate }: Pick<VariableMetadata, "DBRType" | "computedEventRate">,
  milliseconds: number
): boolean => DBRType !== ENUM_TYPE && (milliseconds / 1000) * computedEventRate > DEFAULT_BINS;

export const positiveBins = (bins: number): number => (bins > 0 ? bins : DEFAULT_BINS);

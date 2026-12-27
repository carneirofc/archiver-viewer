import type { MetadataReply } from "../../archiver/metadata";
import type { VariableMetadata } from "../../domain/variable";

export const metadataOf = (name: string, change: Partial<VariableMetadata> = {}): MetadataReply => ({
  kind: "found",
  metadata: {
    pvName: name,
    DBRType: "DBR_SCALAR_DOUBLE",
    NELM: 1,
    PREC: 3,
    EGU: "mA",
    scalar: true,
    applianceIdentity: "fake-appliance",
    computedEventRate: 0.1,
    hostName: "fake-host-01",
    paused: false,
    samplingMethod: "MONITOR",
    samplingPeriod: 1,
    ...change,
  },
});

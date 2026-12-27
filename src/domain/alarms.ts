const SEVERITIES = ["NO_ALARM", "MINOR", "MAJOR", "INVALID"] as const;

const STATUSES = [
  "NO_ALARM",
  "READ",
  "WRITE",
  "HIHI",
  "HIGH",
  "LOLO",
  "LOW",
  "STATE",
  "COS",
  "COMM",
  "TIMEOUT",
  "HWLIMIT",
  "CALC",
  "SCAN",
  "LINK",
  "SOFT",
  "BAD_SUB",
  "UDF",
  "DISABLE",
  "SIMM",
  "READ_ACCESS",
  "WRITE_ACCESS",
] as const;

const UNKNOWN = "UNKNOWN";

export const severityName = (severity: number): string => SEVERITIES[severity] ?? UNKNOWN;

export const statusName = (status: number): string => STATUSES[status] ?? UNKNOWN;

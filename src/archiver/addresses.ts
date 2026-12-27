import type { TimeWindow } from "../core/timeWindow";
import type { Source } from "../domain/loadPlan";

const ARCHIVER_HOST = "ais-eng-srv-ca.cnpem.br";
const BEAMLINES_PATH = "/archiver-beamlines";
export const MOST_MATCHING_NAMES = 500;

export interface ArchiverLocation {
  readonly address: string;
  readonly secondAppliance: string | null;
}

export interface SampleRequest {
  readonly name: string;
  readonly window: TimeWindow;
  readonly source: Source;
}

export const originalArchiver = (protocol: string): ArchiverLocation => ({
  address: `${protocol}//${ARCHIVER_HOST}`,
  secondAppliance: BEAMLINES_PATH,
});

const formatDate = (time: number): string => new Date(time).toJSON();

export function samplesUrl(archiver: string, { name, window, source }: SampleRequest): string {
  const series = source.optimized ? `optimized_${source.bins}(${name})` : name;
  const period = `from=${formatDate(window.start)}&to=${formatDate(window.end)}`;
  return `${archiver}/retrieval/data/getData.json?pv=${series}&${period}`;
}

export const metadataUrls = ({ address, secondAppliance }: ArchiverLocation, name: string): readonly string[] =>
  [address, ...(secondAppliance === null ? [] : [`${address}${secondAppliance}`])].map(
    (appliance) => `${appliance}/retrieval/bpl/getMetadata?pv=${name}`
  );

export const matchingNamesUrl = (archiver: string, text: string): string =>
  `${archiver}/retrieval/bpl/getMatchingPVs?${new URLSearchParams({ pv: text, limit: String(MOST_MATCHING_NAMES) }).toString()}`;

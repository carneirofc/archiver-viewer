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

// The other characters mean the same in an address with and without encoding, and requests keep their format.
const CHANGED_BY_AN_ADDRESS = /[^\w\-.~!$'()*,;=:@/?]/gu;

const encodeName = (name: string): string => name.replace(CHANGED_BY_AN_ADDRESS, encodeURIComponent);

export function samplesUrl(archiver: string, { name, window, source }: SampleRequest): string {
  const encodedName = encodeName(name);
  const series = source.optimized ? `optimized_${source.bins}(${encodedName})` : encodedName;
  const period = `from=${formatDate(window.start)}&to=${formatDate(window.end)}`;
  return `${archiver}/retrieval/data/getData.json?pv=${series}&${period}`;
}

export const metadataUrls = ({ address, secondAppliance }: ArchiverLocation, name: string): readonly string[] =>
  [address, ...(secondAppliance === null ? [] : [`${address}${secondAppliance}`])].map(
    (appliance) => `${appliance}/retrieval/bpl/getMetadata?pv=${encodeName(name)}`
  );

export const matchingNamesUrl = (archiver: string, text: string): string =>
  `${archiver}/retrieval/bpl/getMatchingPVs?${new URLSearchParams({ pv: text, limit: String(MOST_MATCHING_NAMES) }).toString()}`;

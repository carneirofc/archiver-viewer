import type { TimeWindow } from "../core/timeWindow";
import type { Source } from "../domain/loadPlan";

const ARCHIVER_HOST = "ais-eng-srv-ca.cnpem.br";
const BEAMLINES_PATH = "/archiver-beamlines";
const MATCHING_LIMIT = "500";

export interface SampleRequest {
  readonly name: string;
  readonly window: TimeWindow;
  readonly source: Source;
}

export const archiverAddress = (protocol: string): string => `${protocol}//${ARCHIVER_HOST}`;

const formatDate = (time: number): string => new Date(time).toJSON();

export function samplesUrl(archiver: string, { name, window, source }: SampleRequest): string {
  const series = source.optimized ? `optimized_${source.bins}(${name})` : name;
  const period = `from=${formatDate(window.start)}&to=${formatDate(window.end)}`;
  return `${archiver}/retrieval/data/getData.json?pv=${series}&${period}`;
}

export const metadataUrls = (archiver: string, name: string): readonly string[] =>
  [archiver, `${archiver}${BEAMLINES_PATH}`].map((appliance) => `${appliance}/retrieval/bpl/getMetadata?pv=${name}`);

export const matchingNamesUrl = (archiver: string, text: string): string =>
  `${archiver}/retrieval/bpl/getMatchingPVs?${new URLSearchParams({ pv: text, limit: MATCHING_LIMIT }).toString()}`;

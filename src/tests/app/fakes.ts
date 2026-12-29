import type { Archiver } from "../../archiver/archiver";
import type { MetadataReply } from "../../archiver/metadata";
import type { SampleRequest } from "../../archiver/addresses";
import type { Clock } from "../../app/clock";
import type { AddressBar, Preferences } from "../../app/viewer";
import type { Samples } from "../../core/samples";
import type { EpochMs } from "../../core/timeWindow";
import { metadataOf } from "../archiver/metadata";
import { samplesOf } from "../core/columns";

export const NOW = Date.UTC(2024, 2, 10, 15);
export const MINUTE = 60_000;

type SampleAnswer = (request: SampleRequest) => Samples | null | Promise<Samples | null>;

export function everyMinute({ window }: SampleRequest): Samples {
  const first = Math.ceil(window.start / MINUTE);
  const count = Math.max(0, Math.floor(window.end / MINUTE) - first + 1);
  return samplesOf(...Array.from({ length: count }, (_, index) => [(first + index) * MINUTE, index] as const));
}

export class FakeArchiver implements Archiver {
  readonly requests: string[] = [];
  answerMetadata: (name: string) => MetadataReply | Promise<MetadataReply> = metadataOf;
  answerSamples: SampleAnswer = everyMinute;

  searchNames(): Promise<readonly string[]> {
    return Promise.resolve([]);
  }

  metadata(name: string): Promise<MetadataReply> {
    this.requests.push(`metadata ${name}`);
    return Promise.resolve(this.answerMetadata(name));
  }

  async samples(request: SampleRequest): Promise<Samples | null> {
    const { name, window, source } = request;
    const minutes = [window.start, window.end].map((time) => (time - NOW) / MINUTE);
    this.requests.push(`${source.optimized ? `${source.bins} bins of ` : ""}${name} ${minutes.join("..")}`);
    return this.answerSamples(request);
  }

  takeRequests(): string[] {
    return this.requests.splice(0);
  }
}

export class FakeClock implements Clock {
  private readonly tasks = new Set<{
    readonly at: EpochMs;
    readonly run: () => void;
  }>();

  constructor(private time: EpochMs) {}

  now(): EpochMs {
    return this.time;
  }

  after(milliseconds: number, run: () => void): () => void {
    const task = { at: this.time + milliseconds, run };
    this.tasks.add(task);
    return () => {
      this.tasks.delete(task);
    };
  }

  async pass(milliseconds: number): Promise<void> {
    this.time += milliseconds;
    for (const task of [...this.tasks]) {
      if (task.at <= this.time) {
        this.tasks.delete(task);
        task.run();
      }
    }
    await settled();
  }
}

export class FakeAddress implements AddressBar {
  readonly entries: string[];

  constructor(query = "") {
    this.entries = [query];
  }

  read(): string {
    return this.entries.at(-1) ?? "";
  }

  push(query: string): void {
    this.entries.push(query);
  }

  replace(query: string): void {
    this.entries[this.entries.length - 1] = query;
  }
}

export class FakePreferences implements Preferences {
  isSingle = true;

  isSingleTooltip(): boolean {
    return this.isSingle;
  }

  setSingleTooltip(isSingle: boolean): void {
    this.isSingle = isSingle;
  }
}

export const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

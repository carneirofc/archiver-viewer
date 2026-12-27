import type { LoadCause } from "../domain/loadPlan";
import type { Clock } from "./clock";

const LATE_AFTER = 10_000;

export interface Attempt {
  readonly cause: LoadCause;
  readonly signal: AbortSignal;
  readonly isLate: () => boolean;
}

export interface RunningLoads {
  startOrJoin(name: string, cause: LoadCause, run: (attempt: Attempt) => Promise<void>): Promise<void>;
  requestChanged(name: string): void;
  keepOnly(names: ReadonlySet<string>): void;
  finished(): Promise<void>;
}

interface RunningLoad {
  readonly controller: AbortController;
  readonly done: Promise<void>;
  readonly cause: LoadCause;
  readonly isLate: () => boolean;
  request: string;
}

export function createRunningLoads(
  clock: Clock,
  describeRequest: (name: string) => string,
  onLate: (name: string) => void
): RunningLoads {
  const running = new Map<string, RunningLoad>();

  const answers = (load: RunningLoad, name: string, cause: LoadCause): boolean =>
    cause === "follow" || (load.request === describeRequest(name) && (cause === "move" || cause === load.cause));

  const start = async (name: string, cause: LoadCause, run: (attempt: Attempt) => Promise<void>): Promise<void> => {
    const controller = new AbortController();
    const request = describeRequest(name);
    let hasBecomeLate = false;
    const isLate = (): boolean => hasBecomeLate;
    const stopWatching = clock.after(LATE_AFTER, () => {
      hasBecomeLate = true;
      if (cause === "follow") {
        onLate(name);
      }
    });
    const done = run({ cause, signal: controller.signal, isLate }).finally(() => {
      stopWatching();
      controller.abort();
    });
    const load: RunningLoad = { controller, request, done, cause, isLate };
    running.set(name, load);
    await done;
    if (running.get(name) === load) {
      running.delete(name);
    }
  };

  return {
    async startOrJoin(name, cause, run) {
      const current = running.get(name);
      if (current === undefined || !answers(current, name, cause)) {
        current?.controller.abort();
        return start(name, cause, run);
      }
      if (cause === "follow" && current.isLate()) {
        onLate(name);
      }
      return current.done;
    },
    requestChanged(name) {
      const load = running.get(name);
      if (load !== undefined) {
        load.request = describeRequest(name);
      }
    },
    keepOnly(names) {
      for (const [name, { controller }] of running) {
        if (!names.has(name)) {
          controller.abort();
          running.delete(name);
        }
      }
    },
    async finished() {
      let awaited = [...running.values()];
      while (awaited.length > 0) {
        // biome-ignore lint/performance/noAwaitInLoops: each round waits for the loads that started during the last one
        await Promise.all(awaited.map(({ done }) => done));
        awaited = [...running.values()].filter(({ cause }) => cause !== "follow");
      }
    },
  };
}

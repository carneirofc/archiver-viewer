import type { SampleRequest } from "../archiver/addresses";
import type { Archiver } from "../archiver/archiver";
import type { Samples } from "../core/samples";
import type { EpochMs } from "../core/timeWindow";
import type { Clock } from "./clock";
import { durationSince, type Limits, type Rank, ReplyHistory } from "./replyHistory";

const MOST_OPEN = 6;
const MOST_OPEN_SAMPLES = 5;
const MOST_OPEN_BRIEF_BEFORE_SAMPLES = 3;
const MOST_OPEN_SLOW_BESIDE_QUICK = 4;
const MOST_OPEN_DOUBTFUL_BESIDE_QUICK = 3;
const MOST_OPEN_BEFORE_BETTER = 2;
const MOST_KEPT_WHILE_STALLED = 3;
const WAIT_PER_RANK = 30_000;
const WAIT_PER_RANK_OF_SILENT = 120_000;
const QUICK_EXPECTED_WITHIN = 30_000;
const TIMES_FASTER = 3;
const ORDER: Readonly<Record<Rank, number>> = { quick: 0, unknown: 1, slow: 1, doubtful: 2 };

export interface PatientArchiver extends Pick<Archiver, "searchNames" | "metadata"> {
  samples(
    request: SampleRequest,
    signal: AbortSignal,
    limits: Limits,
    /** Gets the time that the archiver took, without the wait for a turn. */
    onReply?: (replyTime: number) => void
  ): Promise<Samples | null>;
}

export class NoAnswerError extends Error {
  constructor(milliseconds: number) {
    super(`The archiver did not answer in ${milliseconds / 1000} seconds`);
    this.name = "NoAnswerError";
  }
}

interface Waiting {
  readonly send: () => void;
}

interface WaitingSamples extends Waiting {
  readonly name: string;
  readonly since: EpochMs;
  readonly fail: (error: Error) => void;
}

interface SentSamples {
  readonly name: string;
  readonly sentAt: EpochMs;
  readonly postpone: () => void;
  isOverdue: boolean;
  fastestSince: number;
}

function removeFrom<Item>(list: Item[], item: Item): void {
  const index = list.indexOf(item);
  if (index >= 0) {
    list.splice(index, 1);
  }
}

export function queueRequests(archiver: Archiver, clock: Clock): PatientArchiver {
  const history = new ReplyHistory();
  const waitingSearches: Waiting[] = [];
  const waitingDetails: Waiting[] = [];
  const waitingSamples: WaitingSamples[] = [];
  const sentSamples = new Set<SentSamples>();
  let sentBrief = 0;
  let quickAnsweredAt = -Infinity;
  let unansweredSamples = 0;
  let stalledRounds = 0;
  let isUpdatePlanned = false;

  const hasRoom = (): boolean => sentBrief + sentSamples.size < MOST_OPEN;
  const hasRoomForSamples = (): boolean => hasRoom() && sentSamples.size < MOST_OPEN_SAMPLES;
  const hasRoomForBrief = (): boolean =>
    hasRoom() && (sentBrief < MOST_OPEN_BRIEF_BEFORE_SAMPLES || waitingSamples.length === 0);

  const orderOfWaiting = ({ name, since }: WaitingSamples): number => {
    const waitPerRank = history.isSilent(name) ? WAIT_PER_RANK_OF_SILENT : WAIT_PER_RANK;
    const ranksGained = Math.floor(durationSince(since, clock.now()) / waitPerRank);
    return Math.max(ORDER.quick, ORDER[history.rankOf(name)] - ranksGained);
  };
  const rankOfSent = ({ name, isOverdue }: SentSamples): Rank => (isOverdue ? "doubtful" : history.rankOf(name));
  const bestOf = (waiting: readonly WaitingSamples[]): number => Math.min(...waiting.map(orderOfWaiting));

  const ranksWithoutRoom = (sent: readonly Rank[]): readonly Rank[] => {
    if (clock.now() - quickAnsweredAt >= QUICK_EXPECTED_WITHIN) {
      return [];
    }
    const doubtful = sent.filter((rank) => rank === "doubtful").length;
    const slow = sent.filter((rank) => rank === "slow").length + doubtful;
    if (slow >= MOST_OPEN_SLOW_BESIDE_QUICK) {
      return ["slow", "doubtful"];
    }
    return doubtful >= MOST_OPEN_DOUBTFUL_BESIDE_QUICK ? ["doubtful"] : [];
  };

  const nextSamples = (): WaitingSamples | undefined => {
    const sent = [...sentSamples].map(rankOfSent);
    const withoutRoom = ranksWithoutRoom(sent);
    const allowed = waitingSamples.filter(({ name }) => !withoutRoom.includes(history.rankOf(name)));
    const best = bestOf(allowed);
    const worseSent = sent.filter((rank) => ORDER[rank] > best).length;
    return worseSent < MOST_OPEN_BEFORE_BETTER ? allowed[0] : allowed.find((one) => orderOfWaiting(one) === best);
  };

  const sendNext = (): boolean => {
    const [brief] = waitingSearches.length > 0 ? waitingSearches : waitingDetails;
    if (brief !== undefined && hasRoomForBrief()) {
      removeFrom(waitingSearches, brief);
      removeFrom(waitingDetails, brief);
      brief.send();
      return true;
    }
    const samples = nextSamples();
    if (samples !== undefined && hasRoomForSamples()) {
      removeFrom(waitingSamples, samples);
      samples.send();
      return true;
    }
    return false;
  };

  const isOvertaken = ({ isOverdue, sentAt, fastestSince }: SentSamples): boolean =>
    isOverdue && TIMES_FASTER * fastestSince <= durationSince(sentAt, clock.now());

  const findBlocking = (better: number): readonly SentSamples[] => {
    const newestFirst = [...sentSamples].reverse();
    const overtaken = newestFirst.filter(isOvertaken);
    if (overtaken.length > MOST_OPEN_BEFORE_BETTER) {
      return [overtaken.find(({ name }) => history.isSilent(name)) ?? overtaken[0]];
    }
    if (!newestFirst.every(({ isOverdue }) => isOverdue)) {
      return [];
    }
    stalledRounds++;
    return newestFirst.slice(0, Math.min(stalledRounds, better, newestFirst.length - MOST_KEPT_WHILE_STALLED));
  };

  const makeRoom = (): boolean => {
    const better = waitingSamples.filter((one) => orderOfWaiting(one) < ORDER.doubtful).length;
    const blocking = better > 0 && !hasRoomForSamples() ? findBlocking(better) : [];
    for (const { postpone } of blocking) {
      postpone();
    }
    return blocking.length > 0;
  };

  const update = (): void => {
    while (sendNext() || makeRoom()) {
      continue;
    }
  };

  const updateAfterAllAreAsked = (): void => {
    if (!isUpdatePlanned) {
      isUpdatePlanned = true;
      queueMicrotask(() => {
        isUpdatePlanned = false;
        update();
      });
    }
  };

  const noticeAnswer = (name: string, sentAt: EpochMs): void => {
    const duration = durationSince(sentAt, clock.now());
    unansweredSamples = 0;
    stalledRounds = 0;
    history.answered(name, duration);
    if (history.rankOf(name) === "quick") {
      quickAnsweredAt = clock.now();
    }
    for (const sent of sentSamples) {
      if (sent.sentAt <= sentAt) {
        sent.fastestSince = Math.min(sent.fastestSince, duration);
      }
    }
  };

  const noticeNoAnswer = (name: string, error: Error): void => {
    history.gaveNoAnswer(name);
    unansweredSamples++;
    if (unansweredSamples >= MOST_OPEN_SAMPLES) {
      for (const { fail } of waitingSamples.splice(0)) {
        fail(error);
      }
    }
  };

  const requestBriefly = <Result>(
    waiting: Waiting[],
    signal: AbortSignal,
    request: () => Promise<Result>
  ): Promise<Result> =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const giveUp = (): void => {
        removeFrom(waiting, place);
        reject(signal.reason as Error);
      };
      const place: Waiting = {
        send() {
          sentBrief++;
          request()
            .finally(() => {
              signal.removeEventListener("abort", giveUp);
              sentBrief--;
              update();
            })
            .then(resolve, reject);
        },
      };
      signal.addEventListener("abort", giveUp, { once: true });
      waiting.push(place);
      update();
    });

  const requestSamples: PatientArchiver["samples"] = (request, signal, usualLimits, onReply) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const { name } = request;
      let leave: (reason: unknown) => void = () => undefined;

      const finish = (settle: () => void): void => {
        signal.removeEventListener("abort", giveUp);
        settle();
        update();
      };
      const giveUp = (): void => {
        leave(signal.reason);
        finish(() => reject(signal.reason as Error));
      };
      const wait = (): void => {
        const fail = (error: Error): void => finish(() => reject(error));
        const place: WaitingSamples = { name, since: clock.now(), send, fail };
        leave = () => removeFrom(waitingSamples, place);
        waitingSamples.push(place);
      };
      const send = (): void => {
        const { overdueAfter, patience } = history.limitsOf(name, usualLimits);
        const controller = new AbortController();
        const sentAt = clock.now();
        const cancel = (reason: unknown): void => {
          release();
          controller.abort(reason);
        };
        const sent: SentSamples = {
          name,
          sentAt,
          isOverdue: false,
          fastestSince: Infinity,
          postpone() {
            cancel(new Error("Other requests go first"));
            history.postponed(name);
            wait();
          },
        };
        const stopWatching = clock.after(overdueAfter, () => {
          sent.isOverdue = true;
          update();
        });
        const stopPatience = clock.after(patience, () => {
          const error = new NoAnswerError(patience);
          cancel(error);
          noticeNoAnswer(name, error);
          finish(() => reject(error));
        });
        const release = (): boolean => {
          stopWatching();
          stopPatience();
          return sentSamples.delete(sent);
        };
        const answer = (settle: () => void): void => {
          if (release()) {
            noticeAnswer(name, sentAt);
            finish(settle);
          }
        };
        leave = (reason) => {
          cancel(reason);
          history.interrupted(name, durationSince(sentAt, clock.now()));
        };
        sentSamples.add(sent);
        archiver.samples(request, controller.signal).then(
          (samples) =>
            answer(() => {
              onReply?.(durationSince(sentAt, clock.now()));
              resolve(samples);
            }),
          (error: Error) => answer(() => reject(error))
        );
      };
      signal.addEventListener("abort", giveUp, { once: true });
      wait();
      updateAfterAllAreAsked();
    });

  return {
    searchNames: (text, signal) => requestBriefly(waitingSearches, signal, () => archiver.searchNames(text, signal)),
    metadata: (name, signal) => requestBriefly(waitingDetails, signal, () => archiver.metadata(name, signal)),
    samples: requestSamples,
  };
}

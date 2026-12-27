import type { EpochMs } from "../core/timeWindow";

const QUICK_REPLY = 10_000;
const LONGEST_PATIENCE = 120_000;
const USUAL_REPLIES = 3;

export type Rank = "quick" | "unknown" | "slow" | "doubtful";

export interface Limits {
  readonly overdueAfter: number;
  readonly patience: number;
}

interface Past {
  readonly lastReply: number | null;
  readonly isSilent: boolean;
  readonly isUnfinished: boolean;
  readonly postponements: number;
}

const NO_PAST: Past = { lastReply: null, isSilent: false, isUnfinished: false, postponements: 0 };

export class ReplyHistory {
  private readonly pasts = new Map<string, Past>();

  rankOf(name: string): Rank {
    const { lastReply, isSilent, isUnfinished } = this.pastOf(name);
    if (isSilent || isUnfinished) {
      return "doubtful";
    }
    if (lastReply === null) {
      return "unknown";
    }
    return lastReply < QUICK_REPLY ? "quick" : "slow";
  }

  isSilent(name: string): boolean {
    return this.pastOf(name).isSilent;
  }

  limitsOf(name: string, { overdueAfter, patience }: Limits): Limits {
    const { lastReply, postponements } = this.pastOf(name);
    const usual = USUAL_REPLIES * (lastReply ?? 0);
    const isSlow = lastReply !== null && lastReply >= QUICK_REPLY;
    return {
      overdueAfter: Math.max(overdueAfter, usual) * 2 ** postponements,
      patience: isSlow ? Math.max(patience, LONGEST_PATIENCE) : patience,
    };
  }

  answered(name: string, duration: number): void {
    this.pasts.set(name, { ...NO_PAST, lastReply: Math.min(duration, LONGEST_PATIENCE) });
  }

  gaveNoAnswer(name: string): void {
    this.pasts.set(name, { ...this.pastOf(name), isSilent: true, postponements: 0 });
  }

  postponed(name: string): void {
    const past = this.pastOf(name);
    this.pasts.set(name, { ...past, isUnfinished: true, postponements: past.postponements + 1 });
  }

  interrupted(name: string, duration: number): void {
    if (duration >= QUICK_REPLY) {
      this.pasts.set(name, { ...this.pastOf(name), isUnfinished: true });
    }
  }

  private pastOf(name: string): Past {
    return this.pasts.get(name) ?? NO_PAST;
  }
}

export const durationSince = (start: EpochMs, now: EpochMs): number => Math.max(0, now - start);

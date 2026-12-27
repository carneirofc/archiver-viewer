import { expect, test } from "vitest";
import { durationSince, ReplyHistory } from "../../app/replyHistory";

const SECOND = 1000;
const PV = "FAKE:Demo-Beam:Current";
const USUAL = { overdueAfter: 10 * SECOND, patience: 60 * SECOND };

const answeredIn = (reply: number): ReplyHistory => {
  const history = new ReplyHistory();
  history.answered(PV, reply);
  return history;
};

test("the last answer decides the rank", () => {
  expect(new ReplyHistory().rankOf(PV)).toBe("unknown");
  expect(answeredIn(9 * SECOND).rankOf(PV)).toBe("quick");
  expect(answeredIn(10 * SECOND).rankOf(PV)).toBe("slow");
});

test("each time that a variable gave way doubles its time, until it answers", () => {
  const history = answeredIn(12 * SECOND);
  history.postponed(PV);
  expect(history.rankOf(PV)).toBe("doubtful");
  expect(history.limitsOf(PV, USUAL).overdueAfter).toBe(72 * SECOND);
  history.postponed(PV);
  expect(history.limitsOf(PV, USUAL).overdueAfter).toBe(144 * SECOND);
  history.answered(PV, 12 * SECOND);
  expect(history.rankOf(PV)).toBe("slow");
  expect(history.limitsOf(PV, USUAL).overdueAfter).toBe(36 * SECOND);
});

test("so does one without an answer, from the usual time on", () => {
  const history = new ReplyHistory();
  history.postponed(PV);
  history.gaveNoAnswer(PV);
  expect(history.isSilent(PV)).toBe(true);
  expect(history.limitsOf(PV, USUAL)).toEqual(USUAL);
  history.postponed(PV);
  history.postponed(PV);
  expect(history.limitsOf(PV, USUAL)).toEqual({ ...USUAL, overdueAfter: 40 * SECOND });
});

test("an answer that took hours does not give a variable hours", () => {
  expect(answeredIn(3600 * SECOND).limitsOf(PV, USUAL)).toEqual({
    overdueAfter: 360 * SECOND,
    patience: 120 * SECOND,
  });
});

test("only an interruption after ten seconds raises doubts", () => {
  const history = new ReplyHistory();
  history.interrupted(PV, 9 * SECOND);
  expect(history.rankOf(PV)).toBe("unknown");
  history.interrupted(PV, 10 * SECOND);
  expect(history.rankOf(PV)).toBe("doubtful");
  expect(history.limitsOf(PV, USUAL)).toEqual(USUAL);
});

test("a clock that was set back gives no negative duration", () => {
  expect(durationSince(3600 * SECOND, 0)).toBe(0);
});

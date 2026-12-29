import { describe, expect, test } from "vitest";
import { CLOCKS_AGREE, type ClockState, compareClocks, watchClocks } from "../../app/clockCheck";
import { FakeClock, MINUTE, NOW, settled } from "./fakes";

const SECOND = 1000;

interface Answer {
  readonly server: number;
  readonly takes?: number;
  readonly headers?: Record<string, string>;
}

function compare({ server, takes = 0, headers }: Answer) {
  let now = NOW;
  const asked: RequestInit[] = [];
  const request = ((_address: string, init: RequestInit) => {
    asked.push(init);
    now += takes;
    return Promise.resolve(new Response(null, { headers: headers ?? { Date: new Date(server).toUTCString() } }));
  }) as typeof fetch;
  return { asked, result: compareClocks("/viewer/", request, () => now) };
}

describe("the clock of the computer and the one of the server", () => {
  test.each([
    ["the same time", { server: NOW }],
    ["half a minute less", { server: NOW - 30 * SECOND }],
    ["a minute more", { server: NOW + 60 * SECOND }],
    ["a time while a slow request was running", { server: NOW + 100 * SECOND, takes: 200 * SECOND }],
  ])("agree when the server has %s", async (_description, answer) => {
    expect(await compare(answer).result).toEqual(CLOCKS_AGREE);
  });

  test.each([
    ["behind", { server: NOW + 5 * MINUTE }, 5 * MINUTE],
    ["ahead", { server: NOW - 5 * MINUTE }, 5 * MINUTE - SECOND],
    ["years behind", { server: NOW + 1000 * 1440 * MINUTE }, 1000 * 1440 * MINUTE],
  ])("differ when the computer is %s", async (_description, answer, difference) => {
    expect(await compare(answer).result).toEqual({ difference });
  });

  test("a copy from a cache can have the time of the original or of now", async () => {
    const headers = (time: number) => ({ Date: new Date(time).toUTCString(), Age: "3600" });
    expect(await compare({ server: 0, headers: headers(NOW - 60 * MINUTE) }).result).toEqual(CLOCKS_AGREE);
    expect(await compare({ server: 0, headers: headers(NOW) }).result).toEqual(CLOCKS_AGREE);
    expect(await compare({ server: 0, headers: headers(NOW + 5 * MINUTE) }).result).toEqual({ difference: 5 * MINUTE });
  });

  test.each<Record<string, string>>([{}, { Date: "today" }])(
    "are not compared with the headers %j",
    async (headers) => {
      expect(await compare({ server: NOW, headers }).result).toBeNull();
    }
  );

  test("are not compared when the server does not answer", async () => {
    expect(
      await compareClocks(
        "/",
        () => Promise.reject(new TypeError("Failed to fetch")),
        () => NOW
      )
    ).toBeNull();
  });

  test("only the headers are requested, and not from a cache", async () => {
    const { asked, result } = compare({ server: NOW });
    await result;
    expect(asked[0]).toMatchObject({ method: "HEAD", cache: "no-store" });
  });
});

test("the clocks are compared again, and the last comparison holds while the server is away", async () => {
  const clock = new FakeClock(NOW);
  const wrong = { difference: 5 * MINUTE };
  const answers: ClockState[] = [null, wrong, null, CLOCKS_AGREE];
  const state = watchClocks(() => Promise.resolve(answers.shift() ?? null), clock);
  await settled();
  expect(state.get()).toBeNull();
  await clock.pass(MINUTE);
  expect(state.get()).toBe(wrong);
  await clock.pass(5 * MINUTE);
  expect(state.get()).toBe(wrong);
  await clock.pass(MINUTE);
  expect(state.get()).toBe(CLOCKS_AGREE);
});

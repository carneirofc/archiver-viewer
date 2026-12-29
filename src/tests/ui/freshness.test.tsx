import { act, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { buildScene, readingAt } from "../../app/scene";
import { ArchiverError } from "../../archiver/errors";
import type { SampleRequest } from "../../archiver/addresses";
import type { Samples } from "../../core/samples";
import { MINUTE, NOW, settled } from "../app/fakes";
import { themeOf } from "../chart/theme";
import { samplesOf } from "../core/columns";
import { open, rowOf } from "./openApp";

const A = "FAKE:A";
const B = "FAKE:B";
const SOON = { timeout: 3000 };
const DAY = 24 * 60 * MINUTE;

const steady = ({ window }: SampleRequest): Samples => samplesOf([Math.min(window.start, NOW - 9 * MINUTE), 7]);
const offline = () => Promise.reject(new ArchiverError("network", "/data"));
const never = () => new Promise<never>(() => undefined);

const followed = async (query: string, answer: (request: SampleRequest) => Samples | Promise<Samples>) => {
  const app = await open(query, (archiver) => {
    archiver.answerSamples = steady;
  });
  await app.startFollowing();
  app.archiver.answerSamples = answer;
  return app;
};

const lineOf = (app: Awaited<ReturnType<typeof open>>) => {
  const { axes, window } = buildScene(app.viewer.state.get(), themeOf());
  return { series: axes[0].series[0], window };
};

describe("while updates fail", () => {
  test("only the row of that variable is marked, and it says since when", async () => {
    const app = await followed(`?pv=${A}&pv=${B}`, (request) => (request.name === A ? offline() : steady(request)));
    await app.passTicks(60);
    expect(rowOf(A)).toHaveTextContent("Not updated");
    expect(rowOf(A)).toHaveTextContent(/since \d\d:00:00/);
    expect(within(rowOf(A)).getByRole("button", { name: `Retry ${A}` })).toBeVisible();
    expect(rowOf(B)).not.toHaveTextContent("Not updated");
    app.archiver.answerSamples = steady;
    await app.passTicks(1);
    expect(rowOf(A)).not.toHaveTextContent("Not updated");
  });

  test("the line ends where the answers end and has no tag", async () => {
    const app = await followed(`?pv=${A}`, offline);
    await app.passTicks(60);
    const { series, window } = lineOf(app);
    expect(series.answered.end).toBe(NOW);
    expect(series.isCurrent).toBe(false);
    expect(readingAt(series, NOW, window).text).toBe("7.000");
    expect(readingAt(series, window.end, window)).toMatchObject({ text: "not updated", time: null });
  });

  test("averages are kept as well", async () => {
    const app = await followed(`?pv=optimized_800(${A})`, offline);
    await app.passTicks(3);
    expect(rowOf(A)).toHaveTextContent("Not updated");
    expect(rowOf(A)).not.toHaveTextContent("no data");
    expect(lineOf(app).series.samples.length).toBe(1);
  });

  test("an update that does not end is marked before its deadline", async () => {
    const app = await followed(`?pv=${A}`, never);
    await app.passTicks(4);
    expect(rowOf(A)).toHaveTextContent("Not updated");
  });

  test("Retry asks again", async () => {
    const app = await followed(`?pv=${A}`, offline);
    await app.passTicks(1);
    act(() => app.viewer.leavePresent());
    app.archiver.answerSamples = steady;
    await app.user.click(within(rowOf(A)).getByRole("button", { name: `Retry ${A}` }));
    await act(settled);
    expect(rowOf(A)).not.toHaveTextContent("Not updated");
  });
});

describe("another period", () => {
  const YESTERDAY = "from=2024-03-09T13:00:00Z&to=2024-03-09T13:10:00Z";
  const moved = async (answer: () => Promise<Samples>) => {
    const app = await open(`?pv=${A}&${YESTERDAY}`, (archiver) => {
      archiver.answerSamples = ({ window }) => samplesOf([window.start, 7], [window.end, 42]);
    });
    app.archiver.answerSamples = answer;
    await act(async () => {
      void app.viewer.goToPresent();
      await settled();
    });
    return app;
  };

  test("while it loads, the old value is not shown and the row says so", async () => {
    const app = await moved(never);
    expect(rowOf(A)).not.toHaveTextContent("42.000");
    expect(rowOf(A)).toHaveTextContent(/loading/i);
    const { series, window } = lineOf(app);
    expect(series.answered.end).toBeLessThan(window.start);
  });

  test("when it fails, it does not look like a period without samples", async () => {
    await moved(offline);
    expect(rowOf(A)).not.toHaveTextContent("no data");
    expect(rowOf(A)).toHaveTextContent("Not updated");
  });
});

describe("the status line", () => {
  test("it says how old the picture is and how many variables are not updated", async () => {
    const app = await followed(`?pv=${A}&pv=${B}`, (request) => (request.name === A ? offline() : steady(request)));
    await app.passTicks(24);
    const status = within(screen.getByRole("contentinfo"));
    expect(await status.findByText(/^Data until 10\/03\/2024 \d\d:00:00, 2 min ago$/, {}, SOON)).toBeVisible();
    expect(status.getByText("1 of 2 PVs not updated")).toBeVisible();
  });
});

describe("the time of the sample", () => {
  test("it has its date, so that a value from three days ago is seen as old", async () => {
    await open(`?pv=${A}`, (archiver) => {
      archiver.answerSamples = () => samplesOf([NOW - 3 * DAY, 7]);
    });
    expect(rowOf(A)).toHaveTextContent(/07\/03\/2024 \d\d:00:00\.000/);
  });
});

describe("a difference without a number at Diff Time", () => {
  test("no value is shown, and the reason is", async () => {
    const app = await open(`?pv=${A}`, (archiver) => {
      archiver.answerSamples = () => samplesOf([NOW - 9 * MINUTE, 101], [NOW - 5 * MINUTE, "NaN"], [NOW - MINUTE, 101]);
    });
    await act(() => app.viewer.setReference(NOW - 5 * MINUTE));
    await act(() => app.viewer.change(A, { difference: true }));
    expect(rowOf(A)).not.toHaveTextContent("101");
    expect(rowOf(A)).toHaveTextContent("no reference");
    expect(
      app.viewer.state
        .get()
        .alerts.map(({ message }) => message)
        .join()
    ).toContain(`${A} has no number at Diff Time`);
  });
});

test("a difference that is not known yet is not shown as the plain value", async () => {
  const app = await open(`?pv=${A}`, (archiver) => {
    archiver.answerSamples = steady;
  });
  app.archiver.answerSamples = offline;
  await act(() => app.viewer.setReference(NOW - DAY));
  await act(() => app.viewer.change(A, { difference: true }));
  expect(rowOf(A)).not.toHaveTextContent("7.000");
  expect(rowOf(A)).toHaveTextContent("Not updated");
});

describe("a variable that has been silent for unusually long", () => {
  const everySecond = ({ window }: SampleRequest, stop = Infinity): Samples => {
    const [first, last] = [window.start, Math.min(window.end, stop)].map((time) => Math.floor(time / 1000));
    return samplesOf(
      ...Array.from({ length: last - first + 1 }, (_, index) => [(first + index) * 1000, index] as const)
    );
  };

  test("its row says since when, as a note, until the crosshair is on the chart", async () => {
    const app = await open(`?pv=${A}&pv=${B}`, (archiver) => {
      archiver.answerSamples = (request) => everySecond(request);
    });
    await app.startFollowing();
    app.archiver.answerSamples = (request) => everySecond(request, request.name === A ? NOW : Infinity);
    await app.passTicks(60);
    expect(rowOf(A)).toHaveTextContent(/No new sample since \d\d:00:00/);
    expect(within(rowOf(A)).queryByRole("button", { name: `Retry ${A}` })).toBeNull();
    expect(rowOf(B)).not.toHaveTextContent("No new sample");
    expect(screen.getByText("1 of 2 PVs without a new sample")).toBeVisible();
    expect(screen.queryByText(/not updated/i)).toBeNull();
    act(() => app.services.cursor.set(() => ({ time: NOW - MINUTE, x: 0, y: 0, nearest: null })));
    expect(rowOf(A)).not.toHaveTextContent("No new sample");
  });
});

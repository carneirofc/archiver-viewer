import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { everyMinute } from "../app/fakes";
import { open } from "./openApp";

const COUNT = 300;
const names = Array.from({ length: COUNT }, (_, index) => `FAKE:Many-${index}`);
const link = `?${names.map((name) => `pv=${name}`).join("&")}`;

const table = () => screen.getByRole("region", { name: "Plotted PVs" });

describe("hundreds of variables", () => {
  test("only the rows in sight are in the page", async () => {
    await open(link);
    expect(within(table()).getAllByRole("row").length).toBeLessThan(80);
    expect(within(table()).getByRole("table")).toHaveAttribute("aria-rowcount", String(COUNT + 1));
    table().scrollTop = 30 * 250;
    fireEvent.scroll(table());
    const row = within(table()).getByText("FAKE:Many-250").closest("tr") as HTMLElement;
    expect(row).toHaveAttribute("aria-rowindex", "252");
    expect(within(row).getByText("251")).toBeVisible();
  });

  test("the ones that failed are tried again together", async () => {
    const { archiver, user } = await open(link, (prepared) => {
      prepared.answerSamples = (request) => (/-[0-9]$/.test(request.name) ? null : everyMinute(request));
    });
    expect(screen.getByText(/10 of 300 PVs not loaded/)).toBeVisible();
    archiver.answerSamples = everyMinute;
    archiver.takeRequests();
    await user.click(screen.getByRole("button", { name: "Retry all" }));
    expect(await screen.findByText("No requests pending")).toBeVisible();
    expect(archiver.takeRequests().filter((request) => !request.startsWith("metadata"))).toHaveLength(10);
    expect(screen.queryByRole("button", { name: "Retry all" })).toBeNull();
  });

  test("the table lists the ones that match, with the numbers they have in the chart", async () => {
    const { user, view } = await open(link);
    await user.type(screen.getByRole("textbox", { name: "Filter plotted PVs" }), "many-12*5");
    expect(within(table()).getByText("1 of 300")).toBeVisible();
    const row = within(table()).getByText("FAKE:Many-125").closest("tr") as HTMLElement;
    expect(within(row).getByText("126")).toBeVisible();
    await user.click(within(table()).getByRole("button", { name: "Hide listed PVs" }));
    expect(
      view()
        .variables.filter(({ visible }) => !visible)
        .map(({ name }) => name)
    ).toEqual(["FAKE:Many-125"]);
    await user.type(screen.getByRole("textbox", { name: "Filter plotted PVs" }), "x");
    expect(within(table()).getByText("No plotted PV matches many-12*5x")).toBeVisible();
    await user.keyboard("{Escape}");
    expect(within(table()).getByText("300")).toBeVisible();
  });

  test("all are hidden and shown in one step that can be undone", async () => {
    const { user, view } = await open(link);
    const countVisible = () => view().variables.filter(({ visible }) => visible).length;
    await user.click(screen.getByRole("button", { name: "Hide listed PVs" }));
    expect(countVisible()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Show listed PVs" }));
    expect(countVisible()).toBe(COUNT);
    await user.click(screen.getByRole("button", { name: "Undo action" }));
    expect(countVisible()).toBe(0);
  });
});

test("a short table has no filter", async () => {
  await open("?pv=FAKE:A&pv=FAKE:B");
  expect(screen.queryByRole("textbox", { name: "Filter plotted PVs" })).toBeNull();
});

import { execFileSync } from "child_process";
import { resolve } from "path";
import { SECOND } from "../support/time";
import { CURRENT } from "./archivedVariables";
import { expect, linkTo, test } from "./test";

const SCRIPT = resolve(__dirname, "../../scripts/real-archiver.mjs");
const TIME_OF_A_SAMPLE = /:\d\d\.\d{3}$/;

const container = (command: "pause" | "resume"): void => {
  execFileSync(process.execPath, [SCRIPT, command], { stdio: "pipe" });
};

test.describe("an archiver that stops answering", () => {
  let isPaused = false;

  test.afterEach(() => {
    if (isPaused) {
      container("resume");
      isPaused = false;
    }
  });

  test("is noticed, and the viewer goes on when it answers again", async ({ page, viewer, period }) => {
    await viewer.open(linkTo(period, CURRENT));
    await viewer.press("Auto scroll");
    await viewer.settled();
    const channel = viewer.channel(CURRENT);
    await expect(channel.locator(".sample-time")).toHaveText(TIME_OF_A_SAMPLE);

    container("pause");
    isPaused = true;
    await expect(channel).toContainText("Not updated since", { timeout: 30 * SECOND });
    await expect(page.getByText("1 of 1 PVs not updated")).toBeVisible();
    await expect.poll(() => viewer.plottedColors(), "the samples that were loaded stay").toHaveLength(1);
    await viewer.search.fill("FAKE:*");
    await viewer.search.press("Enter");
    await expect(viewer.latestAlert).toContainText("Failed to search PVs using FAKE:*", { timeout: 20 * SECOND });

    container("resume");
    isPaused = false;
    await viewer.button(`Retry ${CURRENT}`).click();
    await expect(channel.locator(".sample-time")).toHaveText(TIME_OF_A_SAMPLE, { timeout: 30 * SECOND });
    await viewer.searchFor("FAKE:*");
    await expect(viewer.results).toBeVisible();
  });
});

import type { Page } from "@playwright/test";
import { inTestWindow, plainLink } from "./support/links";
import { CURRENT } from "./support/processVariables";
import { expect, test } from "./support/test";

const OLDER = "This page is probably older than the installed version. Reload it to go on";
const UNREACHABLE = "The server of the page does not answer. Check the network and try again";

async function removeWorkers(page: Page): Promise<void> {
  await page.route("**/assets/*.worker-*.js", (route) => route.fulfill({ status: 404, body: "" }));
}

async function installNewVersion(page: Page): Promise<void> {
  await removeWorkers(page);
  await page.route(/^[^?]*\/$/, async (route) => {
    const reply = await route.fetch();
    await route.fulfill({ response: reply, body: (await reply.text()).replace(/index-[^"]+\.js/, "index-new.js") });
  });
}

test("a page that is older than the installed version says so when it cannot load samples", async ({
  page,
  viewer,
}) => {
  await viewer.open("/");
  await installNewVersion(page);
  await viewer.plotFromSearch(CURRENT.name);
  await expect(viewer.latestAlert).toContainText(OLDER);
  await expect(viewer.channel(CURRENT.name)).toContainText("Not loaded");
});

test("a page that is older than the installed version says so when it cannot export", async ({ page, viewer }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name)));
  await installNewVersion(page);
  await viewer.press("Export as xlsx");
  await expect(viewer.latestAlert).toContainText("Failed to export export.xlsx");
  await expect(viewer.latestAlert).toContainText(OLDER);
});

test("without a network the version is not blamed", async ({ page, viewer }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name)));
  await page.route(/\/(assets\/.*)?$/, (route) => route.abort("internetdisconnected"));
  await viewer.press("Export as xlsx");
  await expect(viewer.latestAlert).toContainText(UNREACHABLE);
});

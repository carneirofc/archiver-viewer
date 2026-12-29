import { join } from "path";
import type { Page } from "@playwright/test";
import { CURRENT } from "./support/processVariables";
import { expect, test } from "./support/test";

const EXAMPLE = join(__dirname, "../examples/custom");

const useExample = (page: Page) =>
  page.route("**/custom/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    return route.fulfill({ path: join(EXAMPLE, name) });
  });

test("an installation sets the title, icon, logo and archiver", async ({ page, viewer }) => {
  const asked: string[] = [];
  await useExample(page);
  await page.route("http://archiver.example.org/**", (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: [], headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await viewer.open("/");

  await expect(page).toHaveTitle("My Lab Archiver");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My Lab Archiver");
  await expect(page.locator("link[rel=icon]")).toHaveAttribute("href", /\/custom\/icon\.svg$/);
  const logo = page.getByRole("img", { name: "My Lab" });
  await expect(logo).toHaveAttribute("src", /my-lab-dark\.svg$/);
  await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await viewer.press("Light theme");
  await expect(logo).toHaveAttribute("src", /my-lab\.svg$/);

  await viewer.search.fill(CURRENT.name);
  await viewer.search.press("Enter");
  await expect.poll(() => asked).toContain("/retrieval/bpl/getMatchingPVs");
});

test("a mistake in the settings is reported and the viewer starts with its own values", async ({ page, viewer }) => {
  await page.route("**/custom/config.json", (route) => route.fulfill({ json: { title: 5 } }));
  await viewer.open("/");

  await expect(viewer.latestAlert).toContainText('"title" must be a text that is not empty');
  await expect(page).toHaveTitle("Archiver Viewer");
  await expect(page.getByRole("img", { name: "LNLS Sirius" })).toBeVisible();
});

test("an archiver behind the server of the page is used", async ({ page, viewer }) => {
  const asked: string[] = [];
  await page.route("**/custom/config.json", (route) => route.fulfill({ json: { archiver: "/archiver" } }));
  await page.route("**/archiver/retrieval/**", (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: [] });
  });
  await viewer.open(`/?pv=${CURRENT.name}`);
  await viewer.search.fill(CURRENT.name);
  await viewer.search.press("Enter");

  await expect
    .poll(() => asked)
    .toEqual(
      expect.arrayContaining([
        "/archiver/retrieval/bpl/getMatchingPVs",
        "/archiver/retrieval/bpl/getMetadata",
        "/archiver/retrieval/data/getData.json",
      ])
    );
});

test("with a mistake in the archiver address no archiver is asked", async ({ page, viewer, archiver }) => {
  await page.route("**/custom/config.json", (route) => route.fulfill({ json: { archiver: "two words" } }));
  await viewer.open("/");
  await expect(viewer.latestAlert).toContainText("No archiver is used");

  await viewer.search.fill(CURRENT.name);
  await viewer.search.press("Enter");
  await expect(viewer.latestAlert).toContainText("The address of the archiver is not known");
  expect(archiver.requests).toEqual([]);
});

test("a login page instead of the settings keeps every archiver from being asked", async ({
  page,
  viewer,
  archiver,
}) => {
  await page.route("**/custom/config.json", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Log in</title>" })
  );
  await viewer.open(`/?pv=${CURRENT.name}`);
  await viewer.button("Alerts (3)").click();
  await expect(page.getByRole("dialog", { name: "Alerts" })).toContainText("the server answered with another page");
  await page.keyboard.press("Escape");

  await viewer.search.fill(CURRENT.name);
  await viewer.search.press("Enter");
  await expect(viewer.latestAlert).toContainText("The address of the archiver is not known");
  expect(archiver.requests).toEqual([]);
});

test("without settings nothing is reported", async ({ page, viewer }) => {
  await viewer.open("/");
  await expect(viewer.latestAlert).toHaveText("No alerts");
  await expect(page.getByRole("img")).toHaveCount(2);
});

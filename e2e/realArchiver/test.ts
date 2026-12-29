import { expect, test as base } from "@playwright/test";
import { recordCanvasDrawing } from "../support/canvasRecorder";
import { compressedLink } from "../support/links";
import { MINUTE, plus, SECOND } from "../support/time";
import { Viewer } from "../support/viewer";
import { CURRENT } from "./archivedVariables";
import { type Period, RealArchiver } from "./realArchiver";

interface Fixtures {
  archiver: RealArchiver;
  viewer: Viewer;
  period: Period;
  onlyKnownHosts: void;
}

const FEWEST_SAMPLES_IN_A_MINUTE = 58;
/** Until it writes them, for up to twenty seconds, the archiver also sends samples from the whole second of the end. */
const SECONDS_UNTIL_WRITTEN = 25;

export const linkTo = ({ start, end }: Period, ...pvs: string[]): string =>
  compressedLink([
    ...pvs.map((pv) => `pv=${encodeURIComponent(pv)}`),
    `from=${start.toJSON()}`,
    `to=${end.toJSON()}`,
    `ref=${start.toJSON()}`,
  ]);

export const test = base.extend<Fixtures>({
  archiver: async ({ page }, use) => {
    const archiver = new RealArchiver();
    archiver.watch(page);
    await use(archiver);
  },
  onlyKnownHosts: [
    async ({ context, baseURL, archiver }, use) => {
      const knownHosts = new Set([baseURL ?? "", archiver.address].map((address) => new URL(address).host));
      const unexpectedRequests: string[] = [];
      await context.route(
        ({ host }) => !knownHosts.has(host),
        async (route) => {
          unexpectedRequests.push(route.request().url());
          await route.abort("blockedbyclient");
        }
      );
      await use();
      expect(unexpectedRequests, "requests to hosts other than the archiver").toEqual([]);
    },
    { auto: true },
  ],
  viewer: async ({ page, archiver }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(recordCanvasDrawing);
    await page.route("**/custom/config.json", (route) => route.fulfill({ json: { archiver: archiver.address } }));
    await use(new Viewer(page, archiver));
    expect(errors, "uncaught errors in the page").toEqual([]);
  },
  /** The last minute that the archiver has completely, so its reply no longer changes. */
  period: async ({ archiver }, use) => {
    let period: Period = { start: new Date(0), end: new Date(0) };
    await expect
      .poll(
        async () => {
          const end = new Date(Math.floor(Date.now() / SECOND - SECONDS_UNTIL_WRITTEN) * SECOND);
          period = { start: plus(end, -MINUTE), end };
          return (await archiver.samples(CURRENT, period)).length;
        },
        { message: `samples of ${CURRENT} in the last minute, see pnpm run e2e:real:start`, timeout: 90 * SECOND }
      )
      .toBeGreaterThanOrEqual(FEWEST_SAMPLES_IN_A_MINUTE);
    await use(period);
  },
});

export { expect };

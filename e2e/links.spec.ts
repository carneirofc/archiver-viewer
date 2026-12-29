import { inAnyOrder } from "./support/inAnyOrder";
import { compressedLink, inTestWindow, plainLink } from "./support/links";
import { BEAMLINE, CURRENT, INJECTION, PAUSED, PRESSURE, WITHOUT_OPTIMISED_DATA } from "./support/processVariables";
import { expect, test } from "./support/test";
import { HOUR, MINUTE, NOW, plus, utc, WINDOW_END, WINDOW_START } from "./support/time";

const MINUTES = Array.from({ length: 11 }, (_, minute) => `11:${String(minute).padStart(2, "0")}`);

test("a plain link plots its variables over its time range", async ({ page, viewer, archiver }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name, PRESSURE.name)));

  await expect(page).toHaveTitle("Archiver Viewer");
  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  await viewer.expectEntries([
    { name: CURRENT.name, unit: "mA", visible: true, diff: false, optimised: false },
    { name: PRESSURE.name, unit: "mBar", visible: true, diff: false, optimised: false },
  ]);
  expect(inAnyOrder(archiver.metadataRequests())).toEqual(
    inAnyOrder([`main ${CURRENT.name}`, `main ${PRESSURE.name}`])
  );
  expect(inAnyOrder(archiver.dataRequests())).toEqual(
    inAnyOrder([
      { pv: CURRENT.name, from: utc("14:00:00"), to: utc("14:10:00") },
      { pv: PRESSURE.name, from: utc("14:00:00"), to: utc("14:10:00") },
    ])
  );
  await expect.poll(() => viewer.timeLabels()).toEqual(MINUTES);
  await viewer.expectPlottedColors(["#3cb44b", "#5d5eac"]);
  await viewer.capture("plain-link");
});

test("the plotted samples are the ones returned by the archiver", async ({ viewer }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name)));

  const samples = await viewer.samples(CURRENT);

  expect(samples).toHaveLength(61);
  expect(samples.slice(0, 3)).toEqual([
    { time: "10/03/2024, 11:00:00", value: 100, severity: "NO_ALARM", status: "NO_ALARM" },
    { time: "10/03/2024, 11:00:10", value: 101.04, severity: "NO_ALARM", status: "NO_ALARM" },
    { time: "10/03/2024, 11:00:20", value: 102.034, severity: "NO_ALARM", status: "NO_ALARM" },
  ]);
  expect(samples[60]).toEqual({
    time: "10/03/2024, 11:10:00",
    value: 100,
    severity: "NO_ALARM",
    status: "NO_ALARM",
  });
});

test("opening a plain link replaces the address with an equivalent compressed one", async ({ viewer }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name)));

  await viewer.expectConfig({
    pvs: [`${CURRENT.name}__rgba(0, 0, 128, 1.0)`],
    from: WINDOW_START.toJSON(),
    to: WINDOW_END.toJSON(),
    ref: WINDOW_START.toJSON(),
  });
});

test("a plain link with percent-encoded names is accepted", async ({ viewer, archiver }) => {
  await viewer.open(plainLink(inTestWindow(encodeURIComponent(CURRENT.name))));

  await viewer.expectEntries([{ name: CURRENT.name }]);
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, from: utc("14:00:00"), to: utc("14:10:00") }]);
});

for (const name of ["FAKE:Demo-Beam:Hash#1", "FAKE:Demo-Beam:Plus+1"]) {
  test(`${name} loads raw and averaged, and opens again from its own link`, async ({ page, viewer, archiver }) => {
    archiver.variables.set(name, { ...CURRENT, name });
    const encoded = encodeURIComponent(name);

    for (const link of [`optimized_10(${encoded})`, encoded]) {
      archiver.forgetRequests();
      await viewer.open(plainLink(inTestWindow(link)));
      await page.reload();
      await viewer.settled();

      const range = { from: utc("14:00:00"), to: utc("14:10:00") };
      const request = { pv: decodeURIComponent(link), ...range };
      expect(archiver.metadataRequests()).toEqual([`main ${name}`, `main ${name}`]);
      expect(archiver.dataRequests()).toEqual([request, request]);
      await viewer.expectEntries([{ name, unit: "mA", optimised: link !== encoded }]);
      await viewer.expectPlottedColors(["#5d5eac"]);
    }
  });
}

test("a compressed link restores colours, optimisation and difference", async ({ viewer, archiver }) => {
  await viewer.open(
    compressedLink(
      inTestWindow(
        `optimized_200(${CURRENT.name})__rgba(1, 2, 3, 1.0)`,
        `${INJECTION.name}_diff__rgba(200, 100, 50, 1.0)`
      )
    )
  );

  await viewer.expectEntries([
    { name: CURRENT.name, optimised: true, bins: "200", diff: false },
    { name: INJECTION.name, color: "rgb(200, 100, 50)", optimised: false, bins: null, diff: true },
  ]);
  expect(inAnyOrder(archiver.dataRequests())).toEqual(
    inAnyOrder([
      { pv: `optimized_200(${CURRENT.name})`, from: utc("14:00:00"), to: utc("14:10:00") },
      { pv: INJECTION.name, from: utc("14:00:00"), to: utc("14:10:00") },
    ])
  );
  await viewer.expectPlottedColors(["#c86432", "#e9ebee"]);
  await viewer.expectConfig({
    pvs: [`optimized_200(${CURRENT.name})__rgba(1, 2, 3, 1.0)`, `${INJECTION.name}_diff__rgba(200, 100, 50, 1.0)`],
  });
  await viewer.capture("compressed-link");
});

test("a link shared by a released version still opens the same view", async ({ page, viewer, archiver }) => {
  const sharedAddress =
    "/?pvConfig=A4NwvA9sAuCWC2sBeBTAJgfQEwAYcAoAxAQQGkBRAUgGZiARFeCAWgCEUBDeG4gZWggAndMwDCAV0HCAdtACUGDIIDmAIw74AjABoABFj3U9mgHQ45AMlBgSFHgyZtO3WgElpAKxQBjaCIlSKLIYaLAAZmGKKur4uDjGeHoArPG6puYWYYIQ8GC4WAAszDjUzJo4ACqaBTx4tThmeABaFgJ5OIXFpeVVNbTl9Y04LcJh7Z0lZZXVtZqDeMNAA";
  await viewer.open(sharedAddress);

  await viewer.expectEntries([
    { name: "FAKE:Demo-Beam:Stored-Current", optimised: true, bins: "200", diff: false },
    { name: "FAKE:Demo-Beam:Injected-Current", color: "rgb(200, 100, 50)", optimised: false, diff: true },
  ]);
  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  expect(inAnyOrder(archiver.dataRequests().map(({ pv }) => pv))).toEqual(
    inAnyOrder(["optimized_200(FAKE:Demo-Beam:Stored-Current)", "FAKE:Demo-Beam:Injected-Current"])
  );
  await expect(page).toHaveURL(sharedAddress);
});

test("a variable marked as difference shows its distance from the reference value", async ({ viewer }) => {
  const reference = utc("14:01:00");
  const parameters = [
    `pv=${CURRENT.name}_diff`,
    `from=${utc("14:00:00")}`,
    `to=${utc("14:10:00")}`,
    `ref=${reference}`,
  ];
  await viewer.open(compressedLink(parameters));

  const byTime = new Map((await viewer.samples(CURRENT)).map(({ time, value }) => [time, value]));

  expect(byTime.get("10/03/2024, 11:01:00")).toBe(0);
  expect(byTime.get("10/03/2024, 11:00:00")).toBe(-4.755);
  await viewer.expectConfig({ ref: reference });
});

test("reloading the address written by the viewer gives the same view", async ({ page, viewer, archiver }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name, `optimized_800(${PRESSURE.name})`)));
  const before = { config: viewer.config(), entries: await viewer.entries(), requests: archiver.dataRequests() };
  archiver.forgetRequests();

  await page.reload();
  await viewer.settled();

  await viewer.expectEntries(before.entries);
  expect(viewer.config()).toEqual(before.config);
  expect(inAnyOrder(archiver.dataRequests())).toEqual(inAnyOrder(before.requests));
});

test("the address of an empty viewer covers the last ten minutes", async ({ page, viewer, archiver }) => {
  await page.clock.setFixedTime(NOW);
  await viewer.open("/");

  await viewer.expectRange("10/03/2024, 11:50:00", "10/03/2024, 12:00:00");
  await viewer.expectEntries([]);
  expect(archiver.requests).toEqual([]);
  expect(viewer.config()).toBeNull();
});

test("a link without dates plots the last ten minutes", async ({ page, viewer, archiver }) => {
  await page.clock.setFixedTime(NOW);
  await viewer.open(plainLink([`pv=${CURRENT.name}`]));

  await viewer.expectEntries([{ name: CURRENT.name }]);
  const range = { from: plus(NOW, -10 * MINUTE).toJSON(), to: NOW.toJSON() };
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, ...range }]);
  await viewer.expectConfig(range);
});

const incompleteRanges = [
  {
    title: "only a start covers the following hour",
    dates: [`from=${utc("12:00:00")}`],
    from: "12:00:00",
    to: "13:00:00",
  },
  { title: "only an end covers the previous hour", dates: [`to=${utc("12:00:00")}`], from: "11:00:00", to: "12:00:00" },
  {
    title: "a start after its end swaps them",
    dates: [`from=${utc("13:00:00")}`, `to=${utc("12:00:00")}`],
    from: "12:00:00",
    to: "13:00:00",
  },
  {
    title: "a start equal to its end covers half an hour on each side",
    dates: [`from=${utc("12:00:00")}`, `to=${utc("12:00:00")}`],
    from: "11:30:00",
    to: "12:30:00",
  },
];

for (const { title, dates, from, to } of incompleteRanges) {
  test(`a link with ${title}`, async ({ page, viewer, archiver }) => {
    await page.clock.setFixedTime(NOW);
    await viewer.open(plainLink([`pv=${CURRENT.name}`, ...dates, `ref=${utc("12:00:00")}`]));

    expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, from: utc(from), to: utc(to) }]);
    await viewer.expectConfig({ from: utc(from), to: utc(to) });
    expect(new Date(utc(to)).getTime() - new Date(utc(from)).getTime()).toBe(HOUR);
  });
}

test("a damaged link opens an empty viewer and says so", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)).slice(0, -40));

  await expect(viewer.latestAlert).toContainText("The link cannot be read");
  await viewer.expectEntries([]);
});

test("a date that cannot be read is named, and the variables open", async ({ viewer }) => {
  await viewer.open(plainLink([`pv=${CURRENT.name}`, "from=yesterday", `to=${utc("14:10:00")}`]));

  await expect(viewer.latestAlert).toContainText('The date "yesterday" of "from" cannot be read');
  await viewer.expectEntries([{ name: CURRENT.name }]);
  await viewer.expectConfig({ from: utc("13:10:00"), to: utc("14:10:00") });
});

test("a variable without optimised data keeps its difference", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(`optimized_800(${WITHOUT_OPTIMISED_DATA.name})_diff`)));

  await viewer.expectEntries([{ name: WITHOUT_OPTIMISED_DATA.name, optimised: false, diff: true }]);
  await viewer.expectConfig({ pvs: [`${WITHOUT_OPTIMISED_DATA.name}_diff__rgba(0, 0, 128, 1.0)`] });
});

test("metadata missing from the main appliance is looked up in the beamlines one", async ({ viewer, archiver }) => {
  await viewer.open(plainLink(inTestWindow(BEAMLINE.name)));

  await viewer.expectEntries([{ name: BEAMLINE.name, unit: "C" }]);
  expect(archiver.metadataRequests()).toEqual([`main ${BEAMLINE.name}`, `beamlines ${BEAMLINE.name}`]);
  expect(archiver.dataRequests()).toEqual([{ pv: BEAMLINE.name, from: utc("14:00:00"), to: utc("14:10:00") }]);
});

test("the Back and Forward buttons of the browser show the addresses they visit", async ({ page, viewer }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name)));
  await viewer.preset("5m");
  await viewer.expectRange("10/03/2024, 11:05:00", "10/03/2024, 11:10:00");

  await page.goBack();
  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:10:00") });

  await page.goForward();
  await viewer.expectRange("10/03/2024, 11:05:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("14:05:00"), to: utc("14:10:00") });
});

test("a link with a paused variable plots its samples, also when no appliance has its details", async ({
  viewer,
  archiver,
}) => {
  await viewer.open(compressedLink(inTestWindow(PAUSED.name)));

  expect(archiver.metadataRequests()).toEqual([`main ${PAUSED.name}`, `beamlines ${PAUSED.name}`]);
  await expect(viewer.latestAlert).toHaveText("No alerts");
  expect(await viewer.plottedColors()).toHaveLength(1);
  expect(await viewer.samples(PAUSED)).toHaveLength(61);
});

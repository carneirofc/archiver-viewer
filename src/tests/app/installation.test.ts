// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import example from "../../../examples/custom/config.json";
import { type Installation, parseInstallation, readInstallation, reportProblems } from "../../app/installation";
import viewerPage from "../../index.html?raw";

const FOLDER = "https://viewer.example.org/custom/";
const DEFAULTS: Installation = {
  title: "Archiver Viewer",
  icon: "default.png",
  logos: [{ name: "Default", picture: "default-logo.png" }],
  archiver: { address: "https://default.example.org", secondAppliance: "/default-second" },
};

const WITHOUT_ARCHIVER: Installation = { ...DEFAULTS, archiver: null };

const page = (html: string) => () => new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });

const parse = (config: unknown) => parseInstallation(config, DEFAULTS, FOLDER);
const reading = (reply: () => Response) => readInstallation(DEFAULTS, FOLDER, () => Promise.resolve().then(reply));

describe("the settings", () => {
  test("the example of the documentation is read completely", () => {
    expect(parse(example)).toEqual({
      installation: {
        title: "My Lab Archiver",
        icon: `${FOLDER}icon.svg`,
        logos: [{ name: "My Lab", picture: `${FOLDER}my-lab.svg`, darkPicture: `${FOLDER}my-lab-dark.svg` }],
        archiver: { address: "https://archiver.example.org", secondAppliance: null },
      },
      problems: [],
    });
  });

  test("every setting may be left out", () => {
    expect(parse({})).toEqual({ installation: DEFAULTS, problems: [] });
  });

  test("an empty list of logos is kept, and a dark version is optional", () => {
    expect(parse({ logos: [] }).installation.logos).toEqual([]);
    expect(parse({ logos: [{ image: "a.png", name: "A" }] }).installation.logos).toEqual([
      { name: "A", picture: `${FOLDER}a.png` },
    ]);
  });

  test.each([
    ["archiver.example.org:8443", "https://archiver.example.org:8443"],
    ["archiver.example.org/lab/", "https://archiver.example.org/lab"],
    ["http://archiver.example.org/", "http://archiver.example.org"],
    ["/archiver/", "https://viewer.example.org/archiver"],
  ])("the archiver %s becomes %s", (archiver, address) => {
    expect(parse({ archiver })).toMatchObject({
      installation: { archiver: { address, secondAppliance: null } },
      problems: [],
    });
  });

  test.each<readonly [config: unknown, problem: string]>([
    [{ title: 5 }, '"title" must be a text that is not empty'],
    [{ title: "  " }, '"title" must be a text that is not empty'],
    [{ icon: "javascript:alert(1)" }, '"icon" must be the name of a picture in the folder, or its address'],
    [{ logos: "a.png" }, '"logos" must be a list'],
    [{ logos: ["a.png"] }, '"logos[0]" must have an "image" and a "name"'],
    [{ logos: [{ image: "a.png" }] }, '"logos[0].name" must be a text that is not empty'],
    [
      { logos: [{ image: "a.png", name: "A", darkImage: "" }] },
      '"logos[0].darkImage" must be a text that is not empty',
    ],
    [{ logo: [] }, '"logo" is not a setting'],
  ])("with %j the original value stays and the mistake is named", (config, problem) => {
    expect(parse(config)).toEqual({ installation: DEFAULTS, problems: [problem] });
  });

  test.each([
    "ftp://archiver.example.org",
    "two words",
    "user:secret@archiver.example.org",
    "a.example.org?pv=1",
    "//archiver.example.org",
  ])("with the archiver %s no archiver is used", (archiver) => {
    expect(parse({ archiver })).toEqual({
      installation: WITHOUT_ARCHIVER,
      problems: [
        '"archiver" must be a host name such as "archiver.example.org", an address, or a path such as "/archiver"',
      ],
    });
  });

  test("without an object no archiver is used", () => {
    expect(parse([])).toEqual({
      installation: WITHOUT_ARCHIVER,
      problems: ["config.json must contain an object"],
    });
  });

  test("a second appliance is used with the archiver of the settings or the original one", () => {
    expect(parse({ archiver: "a.example.org", secondAppliance: "/second/" }).installation.archiver).toEqual({
      address: "https://a.example.org",
      secondAppliance: "/second",
    });
    expect(parse({ secondAppliance: "/second" }).installation.archiver).toEqual({
      address: "https://default.example.org",
      secondAppliance: "/second",
    });
  });

  test.each(["second", "//second.example.org", "/second?pv=1", "/"])("the second appliance %s is a mistake", (path) => {
    expect(parse({ archiver: "a.example.org", secondAppliance: path })).toMatchObject({
      installation: { archiver: { address: "https://a.example.org", secondAppliance: null } },
      problems: ['"secondAppliance" must be a path of the archiver such as "/second"'],
    });
  });

  test("one mistake does not affect the other settings", () => {
    const { installation, problems } = parse({ title: "My Lab", archiver: 1 });
    expect(installation).toEqual({ ...WITHOUT_ARCHIVER, title: "My Lab" });
    expect(problems).toHaveLength(1);
  });
});

describe("the file", () => {
  test("is asked for again each time and used when it is there", async () => {
    const fetchFile = vi.fn(() => Promise.resolve(Response.json({ title: "My Lab" })));
    const { installation } = await readInstallation(DEFAULTS, FOLDER, fetchFile);
    expect(installation.title).toBe("My Lab");
    expect(fetchFile).toHaveBeenCalledWith(
      new URL(`${FOLDER}config.json`),
      expect.objectContaining({ cache: "no-cache" })
    );
  });

  test.each([
    ["is missing", () => new Response("", { status: 404 })],
    ["is answered with the page of the viewer", page(viewerPage)],
  ])("may be absent: it %s", async (_, reply) => {
    expect(await reading(reply)).toEqual({ installation: DEFAULTS, problems: [] });
  });

  test.each([
    [
      "the server fails",
      () => new Response("", { status: 500 }),
      "config.json could not be read, the server answered with status 500",
    ],
    [
      "a login page answers",
      page("<!doctype html><title>Log in to Archiver Viewer</title>"),
      "config.json could not be read, the server answered with another page",
    ],
    ["it is not JSON", () => new Response("{title: 1}"), "config.json is not valid JSON"],
    [
      "nothing answers",
      () => {
        throw new TypeError("Failed to fetch");
      },
      "config.json could not be read",
    ],
  ])("when %s, the viewer starts without an archiver", async (_, reply, problem) => {
    expect(await reading(reply)).toEqual({ installation: WITHOUT_ARCHIVER, problems: [problem] });
  });
});

test("each mistake becomes a warning", () => {
  const notify = vi.fn();
  reportProblems({ installation: DEFAULTS, problems: ["One", "Two"] }, notify);
  expect(notify.mock.calls).toEqual([
    ["warning", "Settings of this installation", "One"],
    ["warning", "Settings of this installation", "Two"],
  ]);
});

test("a missing archiver is an error", () => {
  const notify = vi.fn();
  reportProblems({ installation: WITHOUT_ARCHIVER, problems: ["One"] }, notify);
  expect(notify).toHaveBeenLastCalledWith(
    "error",
    "Settings of this installation",
    "No archiver is used. Correct config.json and reload the page"
  );
});

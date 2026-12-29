import type { ArchiverLocation } from "../archiver/addresses";
import type { Notify } from "./activity";
import { isViewerPage } from "./viewerPage";

const CONFIG_FILE = "config.json";
const PROBLEMS_TITLE = "Settings of this installation";
const DEADLINE = 5000;
const MISSING = new Set([404, 410]);
const SETTINGS = new Set(["title", "icon", "logos", "archiver", "secondAppliance"]);
const WEB_PROTOCOL = /^https?:$/;
const PATH_START = /^\/(?!\/)/;
const LAST_SLASHES = /\/+$/;
const WHITE_SPACE = /\s/;
const APPLIANCE_PATH = /^\/[^/?#\s][^?#\s]*$/;

export interface Logo {
  readonly name: string;
  readonly picture: string;
  readonly darkPicture?: string;
}

export interface Installation {
  readonly title: string;
  readonly icon: string;
  readonly logos: readonly Logo[];
  readonly archiver: ArchiverLocation | null;
}

export interface ReadInstallation {
  readonly installation: Installation;
  readonly problems: readonly string[];
}

type Fields = Readonly<Record<string, unknown>>;

class Mistake extends Error {}

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function webAddressOf(text: string, base?: string): URL | null {
  try {
    const url = new URL(text, base);
    return WEB_PROTOCOL.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function textOf(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Mistake(`"${name}" must be a text that is not empty`);
  }
  return value.trim();
}

function pictureOf(value: unknown, name: string, folder: string): string {
  const url = webAddressOf(textOf(value, name), folder);
  if (url === null) {
    throw new Mistake(`"${name}" must be the name of a picture in the folder, or its address`);
  }
  return url.href;
}

function logosOf(value: unknown, folder: string): readonly Logo[] {
  if (!Array.isArray(value)) {
    throw new Mistake('"logos" must be a list');
  }
  return value.map((logo: unknown, index) => {
    const place = `logos[${index}]`;
    if (!isFields(logo)) {
      throw new Mistake(`"${place}" must have an "image" and a "name"`);
    }
    return {
      name: textOf(logo.name, `${place}.name`),
      picture: pictureOf(logo.image, `${place}.image`, folder),
      ...(logo.darkImage !== undefined && {
        darkPicture: pictureOf(logo.darkImage, `${place}.darkImage`, folder),
      }),
    };
  });
}

const isPath = (text: string): boolean => PATH_START.test(text);

const withoutLastSlash = (address: string): string => address.replace(LAST_SLASHES, "");

function archiverUrlOf(text: string, folder: string): URL | null {
  if (text.startsWith("/")) {
    return isPath(text) ? webAddressOf(text, folder) : null;
  }
  return webAddressOf(text.includes("://") ? text : `${new URL(folder).protocol}//${text}`);
}

function archiverAddressOf(value: unknown, folder: string): string {
  const text = textOf(value, "archiver");
  const url = WHITE_SPACE.test(text) ? null : archiverUrlOf(text, folder);
  if (url === null || url.username + url.password + url.search + url.hash !== "") {
    throw new Mistake(
      '"archiver" must be a host name such as "archiver.example.org", an address, or a path such as "/archiver"'
    );
  }
  return withoutLastSlash(url.href);
}

function secondApplianceOf(value: unknown): string {
  const text = textOf(value, "secondAppliance");
  if (!APPLIANCE_PATH.test(text)) {
    throw new Mistake('"secondAppliance" must be a path of the archiver such as "/second"');
  }
  return withoutLastSlash(text);
}

const withoutArchiver = (defaults: Installation, problem: string): ReadInstallation => ({
  installation: { ...defaults, archiver: null },
  problems: [problem],
});

export function parseInstallation(config: unknown, defaults: Installation, folder: string): ReadInstallation {
  if (!isFields(config)) {
    return withoutArchiver(defaults, `${CONFIG_FILE} must contain an object`);
  }
  const problems = Object.keys(config)
    .filter((name) => !SETTINGS.has(name))
    .map((name) => `"${name}" is not a setting`);
  const read = <Value>(value: unknown, original: Value, parse: (value: unknown) => Value): Value => {
    if (value === undefined) {
      return original;
    }
    try {
      return parse(value);
    } catch (error) {
      if (!(error instanceof Mistake)) {
        throw error;
      }
      problems.push(error.message);
      return original;
    }
  };
  const readArchiver = (): ArchiverLocation | null => {
    const isOriginal = config.archiver === undefined;
    const address = isOriginal
      ? (defaults.archiver?.address ?? null)
      : read<string | null>(config.archiver, null, (value) => archiverAddressOf(value, folder));
    const secondAppliance = read<string | null>(
      config.secondAppliance,
      isOriginal ? (defaults.archiver?.secondAppliance ?? null) : null,
      secondApplianceOf
    );
    return address === null ? null : { address, secondAppliance };
  };
  const installation = {
    title: read(config.title, defaults.title, (value) => textOf(value, "title")),
    icon: read(config.icon, defaults.icon, (value) => pictureOf(value, "icon", folder)),
    logos: read(config.logos, defaults.logos, (value) => logosOf(value, folder)),
    archiver: readArchiver(),
  };
  return { installation, problems };
}

export async function readInstallation(
  defaults: Installation,
  folder: string,
  fetchFile: typeof fetch
): Promise<ReadInstallation> {
  try {
    const reply = await fetchFile(new URL(CONFIG_FILE, folder), {
      cache: "no-cache",
      signal: AbortSignal.timeout(DEADLINE),
    });
    if (MISSING.has(reply.status)) {
      return { installation: defaults, problems: [] };
    }
    if (!reply.ok) {
      return withoutArchiver(
        defaults,
        `${CONFIG_FILE} could not be read, the server answered with status ${reply.status}`
      );
    }
    if (reply.headers.get("Content-Type")?.includes("text/html")) {
      // Many servers answer a missing file with the page of the viewer. Any other page, such as a login, hides the file.
      return isViewerPage(await reply.text())
        ? { installation: defaults, problems: [] }
        : withoutArchiver(defaults, `${CONFIG_FILE} could not be read, the server answered with another page`);
    }
    return parseInstallation(await reply.json(), defaults, folder);
  } catch (error) {
    return withoutArchiver(
      defaults,
      error instanceof SyntaxError ? `${CONFIG_FILE} is not valid JSON` : `${CONFIG_FILE} could not be read`
    );
  }
}

export function reportProblems({ installation, problems }: ReadInstallation, notify: Notify): void {
  for (const problem of problems) {
    notify("warning", PROBLEMS_TITLE, problem);
  }
  if (installation.archiver === null) {
    notify("error", PROBLEMS_TITLE, `No archiver is used. Correct ${CONFIG_FILE} and reload the page`);
  }
}

import type { Notify } from "./alerts";

const CONFIG_FILE = "config.json";
const DEADLINE = 5000;
const MISSING = [404, 410];
const SETTINGS = ["title", "icon", "logos", "archiver"];

export interface Logo {
  readonly name: string;
  readonly picture: string;
  readonly darkPicture?: string;
}

export interface Installation {
  readonly title: string;
  readonly icon: string;
  readonly logos: readonly Logo[];
  readonly archiver: string;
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
    return /^https?:$/.test(url.protocol) ? url : null;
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

function archiverOf(value: unknown, protocol: string): string {
  const text = textOf(value, "archiver");
  const url = webAddressOf(text.includes("://") ? text : `${protocol}//${text}`);
  if (url === null || url.username + url.password + url.search + url.hash !== "") {
    throw new Mistake('"archiver" must be a host name such as "archiver.example.org", or an address');
  }
  return url.href.replace(/\/+$/, "");
}

export function parseInstallation(config: unknown, defaults: Installation, folder: string): ReadInstallation {
  if (!isFields(config)) {
    return { installation: defaults, problems: [`${CONFIG_FILE} must contain an object`] };
  }
  const problems = Object.keys(config)
    .filter((name) => !SETTINGS.includes(name))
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
  const installation = {
    title: read(config.title, defaults.title, (value) => textOf(value, "title")),
    icon: read(config.icon, defaults.icon, (value) => pictureOf(value, "icon", folder)),
    logos: read(config.logos, defaults.logos, (value) => logosOf(value, folder)),
    archiver: read(config.archiver, defaults.archiver, (value) => archiverOf(value, new URL(folder).protocol)),
  };
  return { installation, problems };
}

export async function readInstallation(
  defaults: Installation,
  folder: string,
  fetchFile: typeof fetch
): Promise<ReadInstallation> {
  const withProblem = (problem: string): ReadInstallation => ({ installation: defaults, problems: [problem] });
  try {
    const reply = await fetchFile(new URL(CONFIG_FILE, folder), {
      cache: "no-cache",
      signal: AbortSignal.timeout(DEADLINE),
    });
    const isPageInstead = reply.headers.get("Content-Type")?.includes("text/html") ?? false;
    if (MISSING.includes(reply.status) || (reply.ok && isPageInstead)) {
      return { installation: defaults, problems: [] };
    }
    if (!reply.ok) {
      return withProblem(`${CONFIG_FILE} could not be read, the server answered with status ${reply.status}`);
    }
    return parseInstallation(await reply.json(), defaults, folder);
  } catch (error) {
    return withProblem(
      error instanceof SyntaxError ? `${CONFIG_FILE} is not valid JSON` : `${CONFIG_FILE} could not be read`
    );
  }
}

export const reportProblems = (problems: readonly string[], notify: Notify): void =>
  problems.forEach((problem) => notify("warning", "Settings of this installation", problem));

import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { parse } from "node-html-parser";

/**
 * @typedef {{ root: string, origin: string, basePath: string, documents?: string[] }} Site
 * @typedef {{ url: URL, anchors: Set<string>, html: import("node-html-parser").HTMLElement }} Page
 */

/** @type {[selector: string, attribute: string][]} */
const LINKS = [
  ["a", "href"],
  ["link", "href"],
  ["img", "src"],
  ["script", "src"],
  ["source", "src"],
  ["video", "src"],
  ["video", "poster"],
  ["audio", "src"],
  ["track", "src"],
  ["iframe", "src"],
  ['meta[property="og:image"]', "content"],
  ['meta[name="twitter:image"]', "content"],
];

/** @type {[selector: string, attribute: string][]} */
const LINK_LISTS = [
  ["img", "srcset"],
  ["source", "srcset"],
  ["link", "imagesrcset"],
];

/** @type {[tag: string, attribute: string][]} */
const DESCRIPTIONS = [
  ["img", "alt"],
  ["video", "aria-label"],
];

/** @param {string} path */
const withoutIndex = (path) => path.replace(/(^|\/)index\.html$/, "$1");

/** @param {string} file */
const encodePath = (file) => file.split("/").map(encodeURIComponent).join("/");

/** @param {string} text */
function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** @param {string} list */
const linksInList = (list) =>
  [...list.matchAll(/(\S*[^\s,])(?:\s+[\d.]+[wxh])*\s*(?:,|$)/g)].map(([, link = ""]) => link);

/** @param {import("node-html-parser").HTMLElement} html */
function linksInPage(html) {
  /** @param {[selector: string, attribute: string][]} places */
  const valuesOf = (places) =>
    places.flatMap(([selector, attribute]) =>
      html
        .querySelectorAll(selector)
        .map((element) => element.getAttribute(attribute))
        .filter((value) => value !== undefined),
    );
  return [...valuesOf(LINKS), ...valuesOf(LINK_LISTS).flatMap(linksInList)];
}

/** @param {string} root */
async function listFiles(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"));
}

/**
 * @param {string} root
 * @param {string} file
 * @param {URL} home
 * @returns {Promise<Page>}
 */
async function readPage(root, file, home) {
  const html = parse(await readFile(join(root, file), "utf8"));
  const anchors = new Set(html.querySelectorAll("[id]").map((element) => element.id));
  return { url: new URL(encodePath(withoutIndex(file)), home), anchors, html };
}

/** @param {string} markdown */
const linksInMarkdown = (markdown) =>
  [...markdown.matchAll(/https?:\/\/[^\s)>"]+/g)].map(([link]) => link);

/**
 * @param {Site} site
 * @returns {Promise<string[]>}
 */
export async function findSiteProblems({ root, origin, basePath, documents = [] }) {
  const home = new URL(`${basePath}/`, origin);
  const files = await listFiles(root);
  const addresses = new Set(files.map((file) => home.pathname + withoutIndex(file)));
  const pages = await Promise.all(
    files.filter((file) => file.endsWith(".html")).map((file) => readPage(root, file, home)),
  );
  const anchorsByAddress = new Map(pages.map((page) => [decode(page.url.pathname), page.anchors]));

  /**
   * @param {string} link
   * @param {URL} base
   */
  const explainBrokenLink = (link, base) => {
    const target = URL.parse(link, base);
    if (target === null) {
      return "is not a valid address";
    }
    if (target.origin !== home.origin) {
      return null;
    }
    if (!target.pathname.startsWith(home.pathname)) {
      return `leaves ${home.pathname}`;
    }
    const address = decode(target.pathname);
    if (address === null) {
      return "is not a valid address";
    }
    if (!addresses.has(address)) {
      return "leads to no file";
    }
    const anchor = decode(target.hash.slice(1)) ?? target.hash.slice(1);
    const anchors = anchorsByAddress.get(address);
    return anchor && anchors && !anchors.has(anchor) ? "leads to no heading" : null;
  };

  const problems = pages.flatMap(({ url, html }) => {
    const brokenLinks = linksInPage(html).flatMap((link) => {
      const reason = explainBrokenLink(link, url);
      return reason ? [`${url.pathname}: ${link} ${reason}`] : [];
    });
    const undescribed = DESCRIPTIONS.flatMap(([tag, attribute]) =>
      html
        .querySelectorAll(tag)
        .filter((element) => !element.getAttribute(attribute)?.trim())
        .map((element) => `${url.pathname}: ${element.toString()} has no ${attribute}`),
    );
    return [...brokenLinks, ...undescribed];
  });

  const documentProblems = await Promise.all(
    documents.map(async (path) =>
      linksInMarkdown(await readFile(path, "utf8")).flatMap((link) => {
        const isSiteLink = URL.parse(link)?.origin === home.origin;
        const reason = isSiteLink ? explainBrokenLink(link, home) : null;
        return reason ? [`${path}: ${link} ${reason}`] : [];
      }),
    ),
  );

  return [...new Set([...problems, ...documentProblems.flat()])];
}

import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { parse } from "node-html-parser";

/**
 * @typedef {{ root: string, origin: string, basePath: string, documents?: string[] }} Site
 * @typedef {{ url: URL, anchors: Set<string>, html: import("node-html-parser").HTMLElement }} Page
 */

/** @type {[tag: string, attribute: string][]} */
const LINKS = [
  ["a", "href"],
  ["link", "href"],
  ["img", "src"],
  ["script", "src"],
  ["source", "src"],
  ["video", "src"],
  ["video", "poster"],
];

/** @type {[tag: string, attribute: string][]} */
const DESCRIPTIONS = [
  ["img", "alt"],
  ["video", "aria-label"],
];

/** @param {string} path */
const withoutIndex = (path) => path.replace(/(^|\/)index\.html$/, "$1");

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
  return { url: new URL(withoutIndex(file), home), anchors, html };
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
  const addresses = new Set(files.map((file) => new URL(withoutIndex(file), home).pathname));
  const pages = await Promise.all(
    files.filter((file) => file.endsWith(".html")).map((file) => readPage(root, file, home)),
  );
  const anchorsByAddress = new Map(pages.map((page) => [page.url.pathname, page.anchors]));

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
    if (!addresses.has(decodeURI(target.pathname))) {
      return "leads to no file";
    }
    const anchor = decodeURIComponent(target.hash.slice(1));
    const anchors = anchorsByAddress.get(target.pathname);
    return anchor && anchors && !anchors.has(anchor) ? "leads to no heading" : null;
  };

  const problems = pages.flatMap(({ url, html }) => {
    const brokenLinks = LINKS.flatMap(([tag, attribute]) =>
      html.querySelectorAll(`${tag}[${attribute}]`).flatMap((element) => {
        const link = element.getAttribute(attribute) ?? "";
        const reason = explainBrokenLink(link, url);
        return reason ? [`${url.pathname}: ${link} ${reason}`] : [];
      }),
    );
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

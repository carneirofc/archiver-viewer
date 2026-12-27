import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { dataReply, matchingNamesReply, metadataReply } from "./archiver.mts";

interface Download {
  files: number;
  bytes: number;
  gzipBytes: number;
}

export interface BenchServer {
  port: number;
  readonly waiting: number;
  readonly dataRequests: number;
  readonly lastDataReplyAt: number;
  download(): Download;
  resetDownload(): void;
  prepare(paths: string[]): void;
  close(): void;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function archiverReply(url: URL): string {
  switch (url.pathname) {
    case "/retrieval/data/getData.json":
      return dataReply(url.searchParams);
    case "/retrieval/bpl/getMetadata":
      return metadataReply(url.searchParams.get("pv") ?? "");
    case "/retrieval/bpl/getMatchingPVs":
      return matchingNamesReply();
    default:
      throw new Error(`The benchmark archiver does not implement ${url.pathname}`);
  }
}

export async function startServer(siteDirectory: string): Promise<BenchServer> {
  const root = resolve(siteDirectory);
  const gzipSizes = new Map<string, number>();
  const prepared = new Map<string, Buffer>();
  let downloaded: Download = { files: 0, bytes: 0, gzipBytes: 0 };
  let waiting = 0;
  let dataRequests = 0;
  let lastDataReplyAt = 0;

  const sendSiteFile = async (pathname: string, response: ServerResponse) => {
    const requested = resolve(join(root, decodeURIComponent(pathname)));
    const path = requested === root || !requested.startsWith(root + sep) ? join(root, "index.html") : requested;
    const content = await readFile(path);
    const gzipBytes = gzipSizes.get(path) ?? gzipSync(content, { level: 9 }).length;
    gzipSizes.set(path, gzipBytes);
    downloaded = {
      files: downloaded.files + 1,
      bytes: downloaded.bytes + content.length,
      gzipBytes: downloaded.gzipBytes + gzipBytes,
    };
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES[extname(path)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    response.end(content);
  };

  const sendArchiverReply = (url: URL, response: ServerResponse) => {
    if (url.pathname.endsWith("getData.json")) {
      dataRequests++;
      response.on("finish", () => {
        lastDataReplyAt = Date.now();
      });
    }
    const body = prepared.get(url.pathname + url.search) ?? Buffer.from(archiverReply(url));
    response.writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Content-Length": body.length,
    });
    response.end(body);
  };

  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
    if (url.hostname === "127.0.0.1") {
      await sendSiteFile(url.pathname, response);
    } else {
      sendArchiverReply(url, response);
    }
  };

  const server = createServer((request, response) => {
    waiting++;
    response.on("close", () => waiting--);
    respond(request, response).catch(() => response.writeHead(404).end());
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));

  return {
    port: (server.address() as AddressInfo).port,
    get waiting() {
      return waiting;
    },
    get dataRequests() {
      return dataRequests;
    },
    get lastDataReplyAt() {
      return lastDataReplyAt;
    },
    download: () => downloaded,
    resetDownload: () => {
      downloaded = { files: 0, bytes: 0, gzipBytes: 0 };
    },
    prepare: (paths) => {
      prepared.clear();
      for (const path of paths) {
        prepared.set(path, Buffer.from(archiverReply(new URL(path, "http://archiver"))));
      }
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

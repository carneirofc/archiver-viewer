import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const root = resolve(process.argv[2] ?? "build");
const port = Number(process.argv[3] ?? 23170);
const fallbackPage = join(root, "index.html");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const isFile = async (path) => {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
};

const resolveRequestedFile = async (requestUrl) => {
  const { pathname } = new URL(requestUrl, "http://localhost");
  const requested = resolve(join(root, decodeURIComponent(pathname)));
  const isInsideRoot = requested === root || requested.startsWith(root + sep);
  return isInsideRoot && (await isFile(requested)) ? requested : fallbackPage;
};

if (!(await isFile(fallbackPage))) {
  console.error(`${fallbackPage} not found, build the application first`);
  process.exit(66);
}

createServer(async (request, response) => {
  try {
    const file = await resolveRequestedFile(request.url);
    response.writeHead(200, {
      "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(400).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`Serving ${root} on http://127.0.0.1:${port}`));

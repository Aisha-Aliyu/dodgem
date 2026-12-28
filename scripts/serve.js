// A small web server for working on Dodgem. It sends the same headers as Vercel does,
// so a mistake in the security policy shows up here first.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../public", import.meta.url));
const { headers } = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));

const TYPES = /** @type {Record<string, string>} */ ({
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
});

/** @param {string} path */
async function find(path) {
  const file = normalize(join(root, path));
  if (!file.startsWith(root)) return undefined;
  for (const name of path.endsWith("/") ? [`${file}index.html`] : [file, `${file}.html`]) {
    const body = await readFile(name).catch(() => undefined);
    if (body !== undefined)
      return { body, type: TYPES[extname(name)] ?? "application/octet-stream" };
  }
  return undefined;
}

export const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  for (const { key, value } of headers[0].headers) response.setHeader(key, value);
  response.setHeader("Cache-Control", "no-cache");
  const found = await find(decodeURIComponent(pathname)).catch(() => undefined);
  const missing = found ?? (await find("/404.html"));
  response.setHeader("Content-Type", missing?.type ?? "text/plain");
  response.writeHead(found === undefined ? 404 : 200);
  response.end(missing?.body);
});

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => console.log(`Dodgem runs on http://localhost:${port}`));
}

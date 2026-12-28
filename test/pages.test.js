import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { server } from "../scripts/serve.js";

const PUBLIC = new URL("../public/", import.meta.url);
const SITE = "https://dodgem-rose.vercel.app";

/** @param {string} name */
const read = (name) => readFile(new URL(name, PUBLIC), "utf8");

/** @param {string} text @param {RegExp} pattern */
const all = (text, pattern) => [...text.matchAll(pattern)].map(([, found]) => found);

test("the browser can fetch all files of the game at the same time", async () => {
  const listed = all(await read("index.html"), /rel="modulepreload" href="([^"]+)"/g);
  const files = ["/src/main.js"];
  for (const file of files) {
    for (const name of all(await read(file.slice(1)), /^(?:import|\}) .*?"(\.[^"]+)";$/gm)) {
      const { pathname } = new URL(name, new URL(file, SITE));
      if (!files.includes(pathname)) files.push(pathname);
    }
  }
  assert.ok(files.length > 30);
  assert.deepEqual(listed.sort(), files.slice(1).sort());
});

test("every page tells search engines what it is", async () => {
  const names = (await readdir(PUBLIC)).filter((name) => name.endsWith(".html"));
  const sitemap = all(await read("sitemap.xml"), /<loc>([^<]+)<\/loc>/g);
  const addresses = [];
  for (const name of names.filter((name) => name !== "404.html")) {
    const page = await read(name);
    const [title] = all(page, /<title>([^<]+)<\/title>/g);
    const [description] = all(page, /name="description" content="([^"]+)"/g);
    const [address] = all(page, /rel="canonical" href="([^"]+)"/g);
    assert.ok(title.length <= 60, `${name}: the title has ${title.length} letters`);
    assert.ok(description.length <= 160, `${name}: the description has ${description.length}`);
    assert.equal(address, SITE + (name === "index.html" ? "/" : `/${name.replace(".html", "")}`));
    addresses.push(address);
  }
  assert.deepEqual(addresses.sort(), sitemap.sort());
});

test("no page has a script or a style that the security policy would block", async () => {
  for (const name of (await readdir(PUBLIC)).filter((name) => name.endsWith(".html"))) {
    const page = await read(name);
    assert.doesNotMatch(page, /<style|\sstyle="|\son\w+="|javascript:/, name);
    const styles = all(page, /<link rel="stylesheet" href="([^"]+)"/g);
    assert.ok(styles.includes("/style.css"), name);
    const scripts = [...page.matchAll(/<script[^>]*>/g)].flatMap(([tag]) => {
      const [source] = all(tag, /\ssrc="([^"]+)"/g);
      if (source === undefined) assert.match(tag, /ld\+json/, name);
      return source ?? [];
    });
    for (const source of [...styles, ...scripts])
      assert.equal(new URL(source, SITE).origin, SITE, `${name}: ${source}`);
  }
});

test("the page server gives away the website, and nothing else", async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  try {
    for (const [path, status] of /** @type {[string, number][]} */ ([
      ["/", 200],
      ["/privacy", 200],
      ["/nowhere", 404],
      ["/..%2fpackage.json", 404],
      ["/%", 400],
      ["/", 200],
    ])) {
      const answer = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(answer.status, status, path);
      assert.match(answer.headers.get("content-security-policy") ?? "", /default-src/, path);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

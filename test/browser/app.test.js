import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { chromium } from "playwright-core";
import { server } from "../../scripts/serve.js";

const PHONE = { width: 360, height: 740 };
const DESKTOP = { width: 1280, height: 800 };
/** Drawing in software is slow, so waiting may take a while. */
const PATIENCE = 60_000;

/** @type {import("playwright-core").Browser} */
let browser;
/** @type {import("playwright-core").Page} */
let page;
let address = "";
/** @type {string[]} */
let problems = [];

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  address = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
  browser = await chromium.launch({
    channel: "chrome",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
});

after(async () => {
  await browser?.close();
  server.close();
});

beforeEach(async () => {
  const context = await browser.newContext({ viewport: PHONE, reducedMotion: "reduce" });
  context.setDefaultTimeout(PATIENCE);
  page = await context.newPage();
  // Vercel's script only exists on Vercel.
  await page.route("**/_vercel/**", (route) => route.fulfill({ contentType: "text/javascript" }));
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
});

afterEach(async (context) => {
  if ("passed" in context && context.passed === false) {
    await mkdir("test/pictures", { recursive: true });
    await page.screenshot({ path: `test/pictures/${context.name.replaceAll(/\W+/g, "-")}.png` });
  }
  await page.context().close();
  assert.deepEqual(problems, []);
});

/** @param {string} [path] */
async function open(path = "/") {
  await page.goto(address + path);
  await page.waitForSelector(".is-ready");
}

/** @param {number} number */
async function untilGeneration(number) {
  await page.waitForFunction((wanted) => {
    const text = document.querySelector("[data-generation]")?.textContent ?? "";
    return Number(text.replace(/\D+/, "")) >= wanted;
  }, number);
}

/** What the page saved in the browser. */
async function memory() {
  const text = await page.evaluate(() => localStorage.getItem("dodgem 1"));
  return JSON.parse(text ?? "{}");
}

test("the cars start to learn as soon as the page is open", async () => {
  await open();
  await untilGeneration(4);
  assert.equal(await page.locator("[data-skills] li").count(), 6);
  assert.equal(await page.locator("[data-skills] .none").count(), 0);
});

test("a road from a finger becomes the town where the cars learn", async () => {
  await open();
  await page.getByRole("button", { name: "Draw roads" }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  assert.equal(await page.getByRole("button", { name: "Let them learn" }).isDisabled(), true);
  const box = await page.locator("#draw").boundingBox();
  const middle = { x: PHONE.width / 2, y: (60 + (box?.y ?? 0)) / 2 };
  await page.waitForTimeout(1500);
  await page.mouse.move(middle.x + 90, middle.y);
  await page.mouse.down();
  for (let k = 1; k <= 24; k++) {
    const angle = (k / 24) * 2 * Math.PI;
    await page.mouse.move(middle.x + 90 * Math.cos(angle), middle.y + 90 * Math.sin(angle));
  }
  await page.mouse.up();
  await page.getByRole("button", { name: "Let them learn" }).click();
  await page.waitForSelector("#learn:not([hidden])");
  // A ring has bends and nothing else.
  assert.equal(await page.locator("[data-skills] .none").count(), 5);
  await untilGeneration(1);
});

test("the driving test marks sixty drives, and shows them", async () => {
  await open();
  await page.getByRole("button", { name: "Driving test" }).click();
  await page.waitForSelector(".marks .bad, .marks .good");
  assert.equal(await page.locator(".marks .bad, .marks .good").count(), 60);
  await page.getByRole("button", { name: "Potholes" }).click();
  await page.waitForFunction(() =>
    document.querySelector("[data-caption]")?.textContent?.startsWith("Potholes, drive"),
  );
});

test("the back button leads out of a car, and back to the town", async () => {
  await open();
  await page.getByRole("button", { name: "Ride along" }).click();
  await page.waitForSelector("#ride:not([hidden])");
  await page.goBack();
  await page.waitForSelector("#learn:not([hidden])");
  await page.getByRole("button", { name: "Ride along" }).click();
  await page.getByRole("button", { name: "Get out" }).click();
  await page.waitForSelector("#learn:not([hidden])");
});

test("a link opens the town that is in it, and a broken link does no harm", async () => {
  await open();
  await untilGeneration(1);
  await page.getByRole("button", { name: "Draw roads" }).click();
  await page.getByRole("button", { name: "Village" }).click();
  await page.getByRole("button", { name: "Let them learn" }).click();
  await page.waitForSelector("#learn:not([hidden])");
  const { town } = await memory();
  await page.evaluate(() => localStorage.clear());
  await open(`/#town=${town}`);
  assert.equal(new URL(page.url()).hash, "", "the address is short again");
  assert.equal(await page.locator("[data-skills] .none").count(), 1, "a village has no danfos");
  await page.goto("about:blank");
  await open("/#town=nonsense");
  await untilGeneration(1);
});

test("no page scrolls sideways, and every link leads somewhere", async () => {
  /** @type {Set<string>} */
  const links = new Set();
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    for (const path of ["/", "/how-it-works", "/privacy"]) {
      await page.goto(address + path);
      const { wide, titles, own } = await page.evaluate(() => ({
        wide: document.documentElement.scrollWidth - innerWidth,
        titles: document.querySelectorAll("h1").length,
        own: [...document.querySelectorAll("a, link, img, script")]
          .map((element) => element.getAttribute("href") ?? element.getAttribute("src") ?? "")
          .filter((link) => link.startsWith("/") && !link.startsWith("/_vercel/")),
      }));
      assert.ok(wide <= 0, `${path} is ${wide} pixels too wide at ${viewport.width}`);
      assert.equal(titles, 1, `${path} needs one title`);
      for (const link of own) links.add(link);
    }
  }
  for (const link of links) {
    const { status } = await fetch(address + link);
    assert.equal(status, 200, link);
  }
  assert.equal((await fetch(`${address}/nowhere`)).status, 404);
});

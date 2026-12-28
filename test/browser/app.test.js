import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { chromium } from "playwright-core";
import { toText } from "../../public/src/town/link.js";
import { sampleDraft } from "../../public/src/town/samples.js";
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

/** What the page saved in the browser, once it has saved something. */
async function memory() {
  const text = await page.waitForFunction(() => localStorage.getItem("dodgem 1"));
  return JSON.parse(String(await text.jsonValue()));
}

/** @param {string} name */
const tap = (name) => page.getByRole("button", { name, exact: true }).click();

/** Fingers on the screen. No spots means that all of them are gone. */
async function hand() {
  const devtools = await page.context().newCDPSession(page);
  /** @param {"touchStart" | "touchMove" | "touchEnd"} type @param {...[number, number]} spots */
  return (type, ...spots) =>
    devtools.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: spots.map(([x, y], id) => ({ x, y, id })),
    });
}

test("the cars start to learn as soon as the page is open", async () => {
  await open();
  await untilGeneration(4);
  assert.equal(await page.locator("[data-skills] li").count(), 6);
  assert.equal(await page.locator("[data-skills] .none").count(), 0);
  /** @type {{ average: number[], generation: number }} Everyone starts with nothing but zeros. */
  const { average, generation } = await memory();
  assert.ok(generation > 0 && average.some((weight) => Math.abs(weight) > 0.01));
});

test("a road from a finger becomes the town where the cars learn", async () => {
  await open();
  await tap("Draw roads");
  await tap("Clear");
  assert.equal(await page.getByRole("button", { name: "Let them learn" }).isDisabled(), true);
  const box = await page.locator("#draw").boundingBox();
  const middle = { x: PHONE.width / 2, y: (60 + (box?.y ?? 0)) / 2 };
  await page.waitForTimeout(1500);
  const touch = await hand();
  await touch("touchStart", [middle.x + 90, middle.y]);
  for (let k = 1; k <= 24; k++) {
    const angle = (k / 24) * 2 * Math.PI;
    await touch("touchMove", [middle.x + 90 * Math.cos(angle), middle.y + 90 * Math.sin(angle)]);
  }
  await touch("touchEnd");
  await tap("Let them learn");
  await page.waitForSelector("#learn:not([hidden])");
  // A ring has bends and nothing else.
  assert.equal(await page.locator("[data-skills] .none").count(), 5);
  await untilGeneration(1);
});

test("two fingers zoom while drawing, and leave no road behind", async () => {
  await open();
  await tap("Draw roads");
  await page.waitForTimeout(1000);
  const touch = await hand();
  await touch("touchStart", [100, 150]);
  for (let k = 1; k <= 5; k++) await touch("touchMove", [100 + 12 * k, 150 + 8 * k]);
  await touch("touchStart", [160, 190], [260, 290]);
  for (let k = 1; k <= 5; k++) await touch("touchMove", [160 - 9 * k, 190 - 9 * k], [260, 290]);
  await touch("touchEnd");
  assert.equal(await page.getByRole("button", { name: "Undo" }).isDisabled(), true);
});

test("the driving test marks sixty drives, and shows them", async () => {
  await open();
  await tap("Driving test");
  await page.waitForSelector(".marks .bad, .marks .good");
  assert.equal(await page.locator(".marks .bad, .marks .good").count(), 60);
  await page.getByRole("button", { name: "Potholes" }).click();
  /** @param {string} pattern @returns {Promise<string>} the number of the drive on the screen */
  const caption = async (pattern) => {
    const found = await page.waitForFunction((wanted) => {
      const text = document.querySelector("[data-caption]")?.textContent ?? "";
      return new RegExp(wanted).exec(text)?.[1];
    }, pattern);
    return String(await found.jsonValue());
  };
  // The first car crashes sooner or later, and then the next one drives.
  const first = await caption("^Potholes, drive (\\d+) of 10: .+");
  const second = await caption("^Potholes, drive (\\d+) of 10$");
  assert.notEqual(second, first);
});

test("the back button leads out of a car, and back to the town", async () => {
  await open();
  await tap("Ride along");
  await page.waitForSelector("#ride:not([hidden])");
  await page.goBack();
  await page.waitForSelector("#learn:not([hidden])");
  await tap("Ride along");
  await tap("Get out");
  await page.waitForSelector("#learn:not([hidden])");
});

test("a link opens the town that is in it, and undo brings the old one back", async () => {
  const [village, ring] = [toText(sampleDraft("village")), toText(sampleDraft("ring"))];
  await open(`/#town=${village}`);
  assert.equal(new URL(page.url()).hash, "", "the address is short again");
  await untilGeneration(1);
  assert.equal((await memory()).town, village);

  await page.goto("about:blank");
  await open(`/#town=${ring}`);
  assert.match(await page.locator("[data-toast]").innerText(), /your own town back/);
  await tap("Draw roads");
  await tap("Let them learn");
  assert.equal((await memory()).town, ring);
  // It still works on the next day.
  await page.goto("about:blank");
  await open();
  await tap("Draw roads");
  await tap("Undo");
  await tap("Let them learn");
  assert.equal((await memory()).town, village);
});

test("a broken link does no harm", async () => {
  await open("/#town=nonsense");
  assert.match(await page.locator("[data-toast]").innerText(), /no town/);
  await untilGeneration(1);
  assert.equal((await memory()).town, toText(sampleDraft("city")));
});

test("a tab that was away shows what happened in another one", async () => {
  await open();
  await tap("Draw roads");
  const old = page;
  page = await old.context().newPage();
  await page.route("**/_vercel/**", (route) => route.fulfill({ contentType: "text/javascript" }));
  await open();
  await tap("Draw roads");
  await tap("Ring road");
  await tap("Let them learn");
  await page.close();
  page = old;
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await page.waitForSelector("#learn:not([hidden]) .none:nth-child(6)");
  assert.equal((await memory()).town, toText(sampleDraft("ring")));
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

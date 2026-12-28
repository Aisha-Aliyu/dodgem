import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { chromium } from "playwright-core";
import { toText } from "../../public/src/town/link.js";
import { toDraft } from "../../public/src/town/plan.js";
import { sampleDraft } from "../../public/src/town/samples.js";
import { server } from "../../scripts/serve.js";
import { draw, line, tile } from "../help.js";

const PHONE = { width: 740, height: 360 };
const UPRIGHT = { width: 360, height: 740 };
const DESKTOP = { width: 1000, height: 600 };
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
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      // Phones only play sound after a tap, and so should this one.
      "--autoplay-policy=document-user-activation-required",
    ],
  });
});

after(async () => {
  await browser?.close();
  server.close();
});

/** @param {{ width: number, height: number }} viewport @param {boolean} [isTouch] */
async function take(viewport, isTouch = true) {
  await page?.context().close();
  const context = await browser.newContext({
    viewport,
    reducedMotion: "reduce",
    hasTouch: isTouch,
    isMobile: isTouch,
  });
  context.setDefaultTimeout(PATIENCE);
  page = await context.newPage();
  // Vercel's script only exists on Vercel.
  await page.route("**/_vercel/**", (route) => route.fulfill({ contentType: "text/javascript" }));
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
}

beforeEach(async () => {
  problems = [];
  await take(PHONE);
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

/** @param {string} selector */
const text = (selector) => page.locator(selector).innerText();

/** The screen that is open right now. @param {string} name */
const see = (name) => page.waitForSelector(`#${name}:not([hidden])`);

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

/** @param {string} selector @returns {Promise<[number, number]>} */
async function middleOf(selector) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box !== null);
  return [box.x + box.width / 2, box.y + box.height / 2];
}

test("the game starts with a menu, and the cars wait for somebody to teach them", async () => {
  await open();
  await see("menu");
  await page.waitForTimeout(1500);
  assert.equal(await page.locator("[data-generation]").textContent(), "Generation 0");
  await tap("Teach your cars");
  await untilGeneration(4);
  assert.equal(await page.locator("[data-skills] li").count(), 6);
  assert.equal(await page.locator("[data-skills] .none").count(), 0);
  /** @type {{ average: number[], generation: number }} Everyone starts with nothing but zeros. */
  const { average, generation } = await memory();
  assert.ok(generation > 0 && average.some((weight) => Math.abs(weight) > 0.01));
});

test("a road from a finger becomes the town where the cars learn", async () => {
  await open();
  await tap("Teach your cars");
  await tap("Draw roads");
  await tap("Clear");
  assert.equal(await page.getByRole("button", { name: "Let them learn" }).isDisabled(), true);
  const box = await page.locator("#draw").boundingBox();
  const middle = { x: (PHONE.width + (box?.width ?? 0)) / 2, y: PHONE.height / 2 };
  await page.waitForTimeout(1500);
  const touch = await hand();
  await touch("touchStart", [middle.x + 90, middle.y]);
  for (let k = 1; k <= 24; k++) {
    const angle = (k / 24) * 2 * Math.PI;
    await touch("touchMove", [middle.x + 90 * Math.cos(angle), middle.y + 90 * Math.sin(angle)]);
  }
  await touch("touchEnd");
  await tap("Let them learn");
  await see("learn");
  // A ring has bends and nothing else.
  assert.equal(await page.locator("[data-skills] .none").count(), 5);
  await untilGeneration(1);
});

test("two fingers zoom while drawing, and leave no road behind", async () => {
  await open();
  await tap("Teach your cars");
  await tap("Draw roads");
  await page.waitForTimeout(1000);
  const touch = await hand();
  await touch("touchStart", [450, 100]);
  for (let k = 1; k <= 5; k++) await touch("touchMove", [450 + 12 * k, 100 + 8 * k]);
  await touch("touchStart", [510, 140], [610, 240]);
  for (let k = 1; k <= 5; k++) await touch("touchMove", [510 - 9 * k, 140 - 9 * k], [610, 240]);
  await touch("touchEnd");
  assert.equal(await page.getByRole("button", { name: "Undo" }).isDisabled(), true);
});

test("the driving test marks sixty drives, and shows them", async () => {
  await open();
  await tap("Teach your cars");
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

test("two thumbs drive the car, also on a phone that is held upright", async () => {
  for (const viewport of [PHONE, UPRIGHT]) {
    await take(viewport);
    await open();
    await tap("Drive");
    await see("drive");
    const [[x, y], gas] = [await middleOf("[data-wheel]"), await middleOf("[data-gas]")];
    const isTurned = viewport === UPRIGHT;
    /** A spot on the rim of the wheel, clockwise from the top, for somebody who looks at the game. */
    const rim = (/** @type {number} */ degrees) => {
      const angle = (degrees * Math.PI) / 180;
      const [right, down] = [50 * Math.sin(angle), -50 * Math.cos(angle)];
      return /** @type {[number, number]} */ (
        isTurned ? [x - down, y + right] : [x + right, y + down]
      );
    };
    const touch = await hand();
    await touch("touchStart", gas);
    await touch("touchStart", gas, rim(-60));
    for (let degrees = -60; degrees <= 0; degrees += 10)
      await touch("touchMove", gas, rim(degrees));
    await page.waitForFunction(() => {
      return Number(document.querySelector("[data-speed]")?.textContent) > 5;
    });
    const turned = await page
      .locator("[data-wheel] svg")
      .first()
      .evaluate((rim) => rim.style.rotate);
    assert.ok(Number.parseFloat(turned) > 0.8, `the wheel turned by ${turned}`);
    await touch("touchEnd");
    await page.waitForFunction(() => document.querySelector("[data-speed]")?.textContent === "0");
  }
});

test("the keyboard drives, changes the camera and takes a break", async () => {
  await take(DESKTOP, false);
  await open();
  await tap("Drive");
  assert.match(await text("[data-toast]"), /arrow keys/);
  await page.keyboard.down("ArrowUp");
  await page.waitForFunction(() => Number(document.querySelector("[data-speed]")?.textContent) > 5);
  await page.keyboard.up("ArrowUp");
  const seats = [];
  for (let k = 0; k < 4; k++) {
    seats.push(await text("[data-seat-name]"));
    await page.keyboard.press("c");
  }
  assert.deepEqual(seats, ["Inside", "Behind", "Above", "Side"]);
  assert.equal(await page.locator("[data-noise]").isVisible(), false);

  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-pause-card]:not([hidden])");
  const clock = await text("[data-clock]");
  await page.getByRole("button", { name: "Sound" }).click();
  await page.waitForTimeout(1500);
  assert.equal(await text("[data-clock]"), clock, "time goes on during the break");
  await tap("Drive on");
  await page.waitForFunction(
    (before) => document.querySelector("[data-clock]")?.textContent !== before,
    clock,
  );
  // An autopilot that never learned anything says so.
  await page.keyboard.press("e");
  assert.match(await text("[data-toast]"), /can't do much/);
  const { seat, isLoud } = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("dodgem player") ?? "{}"),
  );
  assert.deepEqual({ seat, isLoud }, { seat: "inside", isLoud: false });
});

test("keys and pedals only do what somebody still holds down", async () => {
  await open();
  const seen = await page.evaluate(async () => {
    const path = "/src/ui/cockpit.js";
    const { Cockpit } = await import(path);
    let isLoud = false;
    const nothing = () => {};
    const cockpit = new Cockpit({
      horn: (/** @type {boolean} */ isDown) => {
        isLoud = isDown;
      },
      seat: nothing,
      pause: nothing,
      autopilot: nothing,
    });
    const hands = { wheel: 0, isHeld: false, gas: 0, brake: 0 };
    const player = { hands, speed: 9, wheel: 0, isAutopilot: false, isReversing: false };
    cockpit.player = player;
    /** @param {string} key @param {boolean} isDown */
    const press = (key, isDown) => cockpit.type(new KeyboardEvent("keydown", { key }), isDown);
    const feet = () => [player.hands.gas, player.hands.brake];
    const pedals = () =>
      ["gas", "brake"].map((name) =>
        document.querySelector(`[data-${name}]`)?.classList.contains("is-down"),
      );

    press("ArrowUp", true);
    press("ArrowDown", true);
    press("ArrowDown", false);
    const afterBraking = [...feet(), ...pedals()];

    press("e", true);
    press("e", false);
    press("ArrowUp", false);
    const isStillOn = player.isAutopilot;
    const withAutopilot = [...feet(), ...pedals()];
    press("ArrowUp", true);
    const isTakenOver = !player.isAutopilot;
    press("ArrowUp", false);

    press("h", true);
    const honks = isLoud;
    cockpit.release();
    press("h", false);
    return { afterBraking, isStillOn, withAutopilot, isTakenOver, honks, isLoud };
  });
  assert.deepEqual(seen, {
    afterBraking: [1, 0, true, false],
    isStillOn: true,
    withAutopilot: [0, 0, false, false],
    isTakenOver: true,
    honks: true,
    isLoud: false,
  });
});

test("one tap is enough to hear the game", async () => {
  await page.addInitScript(() => {
    const Real = AudioContext;
    Object.assign(globalThis, {
      sounds: [],
      AudioContext: class extends Real {
        constructor() {
          super();
          Object(globalThis).sounds.push(this);
        }
      },
    });
  });
  await open();
  await page.getByRole("button", { name: "Drive", exact: true }).tap();
  await page.waitForFunction(() => Object(globalThis).sounds[0]?.state === "running");
  assert.equal(await page.evaluate(() => Object(globalThis).sounds.length), 1);
});

test("only the town stays when nobody touches anything", async () => {
  await open();
  await tap("Teach your cars");
  await page.waitForSelector(".is-idle");
  const learn = page.locator("#learn");
  await page.waitForFunction(() => {
    const panel = document.querySelector("#learn");
    return panel !== null && getComputedStyle(panel).opacity === "0";
  });
  // The first tap only brings the panel back, even right on a car.
  await page.touchscreen.tap(500, 200);
  await page.waitForSelector("html:not(.is-idle)");
  assert.equal(await learn.isVisible(), true);
});

test("a town can be saved, named, opened again and thrown away", async () => {
  await open();
  await tap("My towns");
  await tap("Open Village");
  await see("menu");
  await tap("Teach your cars");
  await tap("Draw roads");
  await tap("Save");
  assert.match(await text("[data-toast]"), /Town 1/);
  await tap("Menu");
  await tap("My towns");
  const name = page.getByRole("textbox", { name: "Name of this town" });
  await name.fill("Home");
  await name.press("Enter");
  await tap("Open Ring road");
  await see("menu");

  await page.goto("about:blank");
  await open();
  await tap("My towns");
  assert.equal(await page.locator(".is-here").innerText(), "Ring road");
  assert.equal(await name.inputValue(), "Home");
  await tap("Open Home");
  await see("menu");
  await tap("My towns");
  assert.equal(await page.locator(".is-here input").inputValue(), "Home");
  await tap("Delete");
  assert.equal(await name.count(), 1, "one tap is not enough");
  await tap("Tap again to delete");
  assert.equal(await name.count(), 0);
});

test("a real place becomes a town", async () => {
  const headers = { "access-control-allow-origin": "*" };
  /** @type {string[]} */
  const questions = [];
  await page.route("https://photon.komoot.io/**", (route) => {
    questions.push(new URL(route.request().url()).searchParams.get("q") ?? "");
    const properties = { name: "Kano", country: "<b>Nigeria</b>", type: "city" };
    const found = [{ geometry: { coordinates: [8.52, 12] }, properties }];
    return route.fulfill({ json: { features: questions.length > 1 ? found : [] }, headers });
  });
  await page.route("https://tiles.openfreemap.org/**", (route) => {
    const tiles = ["https://tiles.openfreemap.org/planet/now/{z}/{x}/{y}.pbf"];
    if (route.request().url().endsWith("/planet"))
      return route.fulfill({ json: { tiles }, headers });
    /** @type {{ kind: string, line: [number, number][] }[]} A road every 160 meters. */
    const roads = [];
    for (let share = 0.03; share < 1; share += 0.067) {
      roads.push({
        kind: "primary",
        line: [
          [0, share],
          [1, share],
        ],
      });
      roads.push({
        kind: "minor",
        line: [
          [share, 0],
          [share, 1],
        ],
      });
    }
    return route.fulfill({ body: Buffer.from(tile(roads)), headers });
  });
  await open();
  await tap("Build a real place");
  const place = page.getByRole("searchbox");
  await place.fill("Nowhere");
  await tap("Find");
  await page.getByText("Nobody knows Nowhere").waitFor();
  await place.fill("Kano");
  await place.press("Enter");
  const result = page.locator("[data-results] button");
  await result.filter({ hasText: "<b>Nigeria</b>" }).click();
  await page.getByText("420 real meters").waitFor();
  await tap("Wider");
  await page.getByText("600 real meters").waitFor();
  await tap("Use this town");
  await see("menu");
  await tap("My towns");
  assert.equal(await page.locator(".is-here input").inputValue(), "Kano");
  assert.deepEqual(questions, ["Nowhere", "Kano"], "nobody asks while somebody types");
  await tap("Menu");
  await tap("Drive");
  await page.waitForFunction(() => document.querySelector("[data-clock]")?.textContent !== "");
});

test("the back button leads to the menu", async () => {
  await open();
  await tap("Teach your cars");
  await tap("Ride along");
  await see("ride");
  await tap("Get out");
  await see("learn");
  await page.goBack();
  await see("menu");
  await tap("Drive");
  await see("drive");
  await page.goBack();
  await see("menu");
});

test("a link opens the town that is in it, and the old one is not lost", async () => {
  const own = toText(toDraft(draw(line([-50, 0], [0, 20], [50, 0])), [], []));
  const ring = toText(sampleDraft("ring"));
  await open(`/#town=${own}`);
  assert.equal(new URL(page.url()).hash, "", "the address is short again");
  assert.equal(await text("[data-toast]"), "", "nobody needs a ready-made town back");
  await tap("Teach your cars");
  await untilGeneration(1);
  assert.equal((await memory()).town, own);

  await page.goto("about:blank");
  await open(`/#town=${ring}`);
  assert.match(await text("[data-toast]"), /still there.*as Town 1/);
  await tap("My towns");
  assert.equal(await page.locator(".is-here").innerText(), "Ring road");
  await tap("Open Town 1");
  await see("menu");
  await tap("Teach your cars");
  await tap("Draw roads");
  await tap("Let them learn");
  assert.equal((await memory()).town, own);
});

test("a broken link does no harm", async () => {
  await open("/#town=nonsense");
  assert.match(await text("[data-toast]"), /no town/);
  await tap("Teach your cars");
  await untilGeneration(1);
  assert.equal((await memory()).town, toText(sampleDraft("city")));
});

test("a tab that was away shows what happened in another one", async () => {
  await open();
  await tap("Teach your cars");
  const old = page;
  // In this browser, every page thinks that it is in front.
  await old.evaluate(() => {
    document.hasFocus = () => false;
  });
  page = await old.context().newPage();
  await page.route("**/_vercel/**", (route) => route.fulfill({ contentType: "text/javascript" }));
  await open();
  await tap("My towns");
  await tap("Open Ring road");
  await see("menu");
  await page.close();
  page = old;
  await page.evaluate(() => {
    document.hasFocus = () => true;
    dispatchEvent(new Event("focus"));
  });
  await see("menu");
  await tap("My towns");
  assert.equal(await page.locator(".is-here").innerText(), "Ring road");
});

test("a browser without 3D says so, and nothing else", async () => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto(address);
  await see("sorry");
  assert.match(await text("#sorry"), /needs WebGL\s2.*how it works/s);
  assert.equal(await page.getByRole("button").count(), 0);
  assert.equal(problems.length, 1);
  problems = [];
});

test("no page scrolls sideways, and every link leads somewhere", async () => {
  /** @type {Set<string>} */
  const links = new Set();
  for (const viewport of [PHONE, UPRIGHT, DESKTOP]) {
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

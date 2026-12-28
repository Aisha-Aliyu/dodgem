import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { loadRoads, search } from "../public/src/map/atlas.js";
import { readRoads } from "../public/src/map/tile.js";
import { traceTown } from "../public/src/map/trace.js";
import { Random } from "../public/src/random.js";
import { fits, fromText, toText } from "../public/src/town/link.js";
import { buildTown, fromDraft } from "../public/src/town/plan.js";
import { count, tile } from "./help.js";

/** @typedef {import("../public/src/map/atlas.js").Road} Road */

const { fetch } = globalThis;
afterEach(() => {
  globalThis.fetch = fetch;
});

/** Answers instead of the map servers. @param {(address: URL) => Response} answer */
function pretend(answer) {
  /** @type {URL[]} */
  const asked = [];
  globalThis.fetch = async (address) => {
    const url = new URL(String(address));
    asked.push(url);
    return answer(url);
  };
  return asked;
}

test("a map tile gives away its roads, and nothing else", () => {
  const roads = readRoads(
    Uint8Array.from([
      ...tile(
        [
          {
            kind: "river",
            line: [
              [0, 0],
              [1, 1],
            ],
          },
        ],
        "waterway",
      ),
      ...tile([
        {
          kind: "primary",
          line: [
            [0, 0.5],
            [0.5, 0.25],
            [1, 0.5],
          ],
        },
        {
          kind: "minor",
          line: [
            [0.75, 1],
            [0.75, 0],
          ],
        },
      ]),
    ]),
  );
  assert.deepEqual(roads, [
    {
      kind: "primary",
      line: [
        { x: 0, y: 0.5 },
        { x: 0.5, y: 0.25 },
        { x: 1, y: 0.5 },
      ],
    },
    {
      kind: "minor",
      line: [
        { x: 0.75, y: 1 },
        { x: 0.75, y: 0 },
      ],
    },
  ]);
  assert.deepEqual(readRoads(new Uint8Array(0)), []);
});

test("a broken tile is an error, and never an endless loop", () => {
  const whole = tile([
    {
      kind: "minor",
      line: [
        [0, 0],
        [0.5, 0.5],
        [1, 0],
      ],
    },
  ]);
  for (let end = 1; end < whole.length; end++)
    assert.throws(() => readRoads(whole.slice(0, end)), RangeError, `cut after ${end} bytes`);
  const random = new Random(9);
  for (let i = 0; i < 2000; i++) {
    const broken = whole.slice();
    broken[Math.floor(random.next() * broken.length)] = Math.floor(random.next() * 256);
    try {
      for (const { line } of readRoads(broken)) assert.ok(line.every(({ x }) => !Number.isNaN(x)));
    } catch (error) {
      assert.ok(error instanceof RangeError, String(error));
    }
  }
});

test("a search sends one question and believes nothing that makes no sense", async () => {
  /** @param {unknown} properties @param {unknown[]} [coordinates] */
  const feature = (properties, coordinates = [8.5, 12]) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates },
    properties,
  });
  const kano = {
    name: "Kano",
    city: "Kano",
    state: "Kano State",
    country: "Nigeria",
    type: "city",
  };
  const asked = pretend(() =>
    Response.json({
      features: [
        feature(kano),
        feature(kano, [8.6, 12]),
        feature(
          { street: "Zoo Road", housenumber: "7", city: "Kano", type: "house" },
          [8.53, 11.97],
        ),
        feature({ name: "Nigeria", type: "country" }),
        feature({ name: "Nowhere" }, ["north", 12]),
        feature({ name: "North Pole" }, [0, 89.9]),
        feature({ name: 7 }),
        feature(null),
        null,
      ],
    }),
  );
  assert.deepEqual(await search("Kano & more"), [
    { name: "Kano", area: "Kano State, Nigeria", lat: 12, lon: 8.6 },
    { name: "Zoo Road 7", area: "Kano", lat: 11.97, lon: 8.53 },
  ]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].searchParams.get("q"), "Kano & more");
  for (const answer of [{ error: "no" }, null, 3, { features: {} }]) {
    pretend(() => Response.json(answer));
    assert.deepEqual(await search("x"), []);
  }
  pretend(() => new Response("", { status: 429 }));
  await assert.rejects(search("x"), /429/);
});

test("roads from a tile end up where they are on earth", async () => {
  const [lat, lon] = [12, 8.5];
  const asked = pretend((address) =>
    address.pathname === "/planet"
      ? Response.json({ tiles: ["https://tiles.openfreemap.org/planet/now/{z}/{x}/{y}.pbf"] })
      : new Response(
          tile([
            {
              kind: "minor",
              line: [
                [0, 0],
                [1, 0],
              ],
            },
          ]),
        ),
  );
  const roads = await loadRoads({ lat, lon });
  assert.equal(asked.length, 1 + roads.length);
  assert.ok(roads.length >= 1 && roads.length <= 4);
  // A tile of this level is about 2392 meters wide in Kano, and its upper edge runs east.
  const wide = (40_075_017 * Math.cos((lat * Math.PI) / 180)) / 2 ** 14;
  for (const { line } of roads) {
    assert.ok(Math.abs(line[1].x - line[0].x - wide) < 1);
    assert.ok(Math.abs(line[1].y - line[0].y) < 1e-6);
  }
  const [, x, y] = /\/14\/(\d+)\/(\d+)\.pbf$/.exec(asked[1].pathname) ?? [];
  const west = (Number(x) / 2 ** 14) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * Number(y)) / 2 ** 14))) * 180) / Math.PI;
  const degree = 40_075_017 / 360;
  assert.ok(
    Math.abs(roads[0].line[0].x - (west - lon) * degree * Math.cos((lat * Math.PI) / 180)) < 5,
  );
  assert.ok(Math.abs(roads[0].line[0].y - (north - lat) * degree) < 12);
});

test("tiles only come from the server that the security policy knows", async () => {
  const asked = pretend(() => Response.json({ tiles: ["https://example.com/{z}/{x}/{y}.pbf"] }));
  await assert.rejects(loadRoads({ lat: 1, lon: 1 }));
  assert.equal(asked.length, 1);
});

/** @param {string} kind @param {...[number, number]} corners @returns {Road} */
const road = (kind, ...corners) => ({ kind, line: corners.map(([x, y]) => ({ x, y })) });

test("the roads of a real place become one town that fits on the mat and in a link", () => {
  const roads = [
    road("primary", [-900, 0], [900, 20]),
    road("secondary", [0, -900], [20, 900]),
    // A lane for the other direction. There is only room for one of them.
    road("primary", [-900, 12], [900, 32]),
    road("minor", [-110, -900], [-110, 900]),
    // Nothing for cars, and an island that no road leads to.
    road("path", [100, -900], [120, 900]),
    road("minor", [120, 120], [180, 180]),
  ];
  const draft = traceTown(roads, 420, new Random(1));
  assert.ok(draft !== undefined);
  assert.equal(draft.mat, 120);
  // JSON makes a zero of a negative zero.
  assert.deepEqual(fromText(toText(draft)), JSON.parse(JSON.stringify(draft)));
  const { network } = fromDraft(draft);
  const { junctions, deadEnds } = count(network);
  assert.deepEqual({ junctions, deadEnds }, { junctions: 2, deadEnds: 6 });
  const { streets } = buildTown(network, [], []);
  for (const { line } of streets.streets)
    for (const { x, y } of line) assert.ok(Math.max(Math.abs(x), Math.abs(y)) < 110);
  assert.ok(draft.holes.length > 0 && draft.buses.length > 0);
});

test("a road that winds to and fro doesn't cost the town its other roads", () => {
  const cross = [road("primary", [-900, 0], [900, 0]), road("primary", [0, -900], [0, 900])];
  const alone = traceTown(cross, 420, new Random(1));
  /** @type {[number, number][]} Crosses one of the two again and again. */
  const across = Array.from({ length: 26 }, (_, i) => [-198 + 15.85 * i, i % 2 ? 34 : -34]);
  /** @type {[number, number][]} Too long for a link. */
  const endless = Array.from({ length: 40 }, (_, i) => [
    Math.floor((i + 1) / 2) % 2 ? 205 : -205,
    20 * (Math.floor(i / 2) - 10),
  ]);
  for (const line of [across, endless])
    assert.deepEqual(traceTown([...cross, road("minor", ...line)], 420, new Random(1)), alone);
});

test("a road that is on the map twice counts once", () => {
  const grid = [-160, -80, 0, 80, 160].flatMap((at) => [
    road("minor", [-900, at], [900, at]),
    road("minor", [at, -900], [at, 900]),
  ]);
  const draft = traceTown(grid, 420, new Random(1));
  assert.ok(draft !== undefined);
  assert.equal(count(fromDraft(draft).network).junctions, 21);
  const twice = grid.flatMap((one) => [one, one]);
  assert.deepEqual(traceTown(twice, 420, new Random(1)), draft);
});

test("a place without roads is no town, and a city with too many still is one", () => {
  assert.equal(traceTown([], 420, new Random(1)), undefined);
  assert.equal(traceTown([road("primary", [600, 600], [900, 900])], 420, new Random(1)), undefined);
  const random = new Random(3);
  const city = Array.from({ length: 900 }, () => {
    const [x, y] = [random.between(-600, 600), random.between(-600, 600)];
    const angle = random.pick([0.2, 0.2 + Math.PI / 2]);
    const length = random.between(40, 500);
    return road("minor", [x, y], [x + Math.cos(angle) * length, y + Math.sin(angle) * length]);
  });
  const draft = traceTown(city, 1200, new Random(1));
  assert.ok(draft !== undefined && fits(draft));
  assert.ok(count(fromDraft(draft).network).junctions > 5);
});

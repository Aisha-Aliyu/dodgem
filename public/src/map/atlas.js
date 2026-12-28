import { readRoads } from "./tile.js";

/** @typedef {import("../geometry.js").Point} Point */

/**
 * Somewhere on earth.
 *
 * @typedef {object} Place
 * @property {string} name
 * @property {string} area what it is part of
 * @property {number} lat in degrees
 * @property {number} lon
 */

/** A road with its points in meters from the middle: x to the east, y to the north. @typedef {{ kind: string, line: Point[] }} Road */

/** Both are free, need no key, and take their data from OpenStreetMap. */
const SEARCH = "https://photon.komoot.io/api/";
const TILES = "https://tiles.openfreemap.org/planet";
/** The level at which tiles have every small street. */
const ZOOM = 14;
const COUNT = 2 ** ZOOM;
const AROUND_THE_WORLD = 40_075_017;
/** How far from the middle roads are needed, in meters. */
export const REACH = 900;
const PATIENCE = 15_000;

/** @param {string | URL} address */
async function get(address) {
  const answer = await fetch(address, { signal: AbortSignal.timeout(PATIENCE) });
  if (!answer.ok) throw new Error(`${new URL(address).host} answered with ${answer.status}`);
  return answer;
}

/** The middle of a country is somewhere in a forest. */
const TOO_BIG = ["country", "state", "county"];

/**
 * Looks for a place by its name.
 *
 * @param {string} name
 * @returns {Promise<Place[]>}
 */
export async function search(name) {
  const address = new URL(SEARCH);
  address.search = new URLSearchParams({ q: name, lang: "en", limit: "8" }).toString();
  const { features } = Object(await (await get(address)).json());
  if (!Array.isArray(features)) return [];
  /** @type {Map<string, Place>} */
  const places = new Map();
  for (const feature of features) {
    const place = readPlace(feature);
    // The same street can be there several times, once for every piece of it.
    if (place !== undefined) places.set(`${place.name}, ${place.area}`, place);
  }
  return [...places.values()].slice(0, 5);
}

/** @param {any} feature in the format of GeoJSON @returns {Place | undefined} */
function readPlace(feature) {
  const [lon, lat] = [0, 1].map((i) => Number(feature?.geometry?.coordinates?.[i] ?? Number.NaN));
  if (!(Math.abs(lat) < 84 && Math.abs(lon) <= 180)) return undefined;
  const about = Object(feature.properties);
  if (TOO_BIG.includes(about.type)) return undefined;
  /** @param {...string} keys @returns {string[]} */
  const words = (...keys) => keys.map((key) => about[key]).filter((it) => typeof it === "string");
  const [name] = words("name");
  const title = name ?? words("street", "housenumber").join(" ");
  if (title === "") return undefined;
  const around = new Set(words("district", "city", "state", "country"));
  around.delete(title);
  return { name: title.slice(0, 40), area: [...around].join(", ").slice(0, 120), lat, lon };
}

/**
 * Loads all roads around a place.
 *
 * @param {{ lat: number, lon: number }} place
 * @returns {Promise<Road[]>}
 */
export async function loadRoads({ lat, lon }) {
  const slope = (lat * Math.PI) / 180;
  const middle = {
    x: ((lon + 180) / 360) * COUNT,
    y: ((1 - Math.asinh(Math.tan(slope)) / Math.PI) / 2) * COUNT,
  };
  const meters = (AROUND_THE_WORLD * Math.cos(slope)) / COUNT;
  const reach = REACH / meters;
  const plan = await (await get(TILES)).json();
  const template = new URL(String(plan?.tiles?.[0]));
  if (template.origin !== new URL(TILES).origin) throw new Error("The tiles have moved.");

  const wanted = [];
  for (let x = Math.floor(middle.x - reach); x <= middle.x + reach; x++)
    for (let y = Math.floor(middle.y - reach); y <= middle.y + reach; y++) wanted.push({ x, y });
  const tiles = await Promise.all(
    wanted.map(async ({ x, y }) => {
      const address = decodeURI(template.href)
        .replace("{z}", String(ZOOM))
        .replace("{x}", String((x + COUNT) % COUNT))
        .replace("{y}", String(y));
      const bytes = new Uint8Array(await (await get(address)).arrayBuffer());
      return readRoads(bytes).map(({ kind, line }) => ({
        kind,
        line: line.map((point) => ({
          x: (x + point.x - middle.x) * meters,
          y: (middle.y - y - point.y) * meters,
        })),
      }));
    }),
  );
  return tiles.flat();
}

import { MAT } from "../roads/network.js";
import { MOST_BUSES, MOST_HOLES } from "./plan.js";

/** @typedef {import("./plan.js").Draft} Draft */

/** The first number of every link. It changes when the format does. */
const VERSION = 1;
/** The same, but the second number says how large the mat is, in tens of meters. */
const LARGE = 2;
const LARGEST_MAT = 160;
/** A town can't have more than this, so a link with more is broken or made up. */
const MOST_ROADS = 80;
const MOST_POINTS = 1200;
/** All roads together, in quarter meters. More than this would freeze the page for a while. */
const LONGEST = 4 * 4000;

/**
 * Packs a town into a few letters that fit in a link. Points on a road are
 * close to each other, so every point is stored as a small step from the last.
 *
 * @param {Draft} draft
 */
export function toText({ roads, holes, buses, mat }) {
  /** @type {number[]} */
  const bytes = mat === undefined ? [VERSION] : [LARGE, Math.round(mat / 10)];
  /** @param {readonly number[]} points x and y in turn */
  const add = (points) => {
    write(bytes, points.length / 2);
    points.forEach((value, i) => {
      write(bytes, zigzag(value - (points[i - 2] ?? 0)));
    });
  };
  write(bytes, roads.length);
  for (const road of roads) add(road);
  add(holes.flat());
  add(buses.flat());
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/**
 * Reads a town from a link. Anybody can write anything into a link, so nothing
 * in it is taken for granted.
 *
 * @param {string} text
 * @returns {Draft | undefined}
 */
export function fromText(text) {
  if (text.length > 8000 || !/^[\w-]+$/.test(text)) return undefined;
  let letters;
  try {
    letters = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    return undefined;
  }
  const bytes = Array.from(letters, (letter) => letter.charCodeAt(0));
  let at = 0;
  const read = () => {
    let value = 0;
    for (let shift = 0; shift < 21; shift += 7) {
      const byte = bytes[at++];
      if (byte === undefined) throw new RangeError("The link ends too early.");
      value |= (byte & 127) << shift;
      if (byte < 128) return value;
    }
    throw new RangeError("A number in the link is too big.");
  };
  let points = 0;
  /** @type {number | undefined} */
  let mat;
  /** @param {number} most */
  const readPoints = (most) => {
    const count = read();
    points += count;
    if (count > most || points > MOST_POINTS) throw new RangeError("The link has too many points.");
    /** @type {number[]} */
    const values = [];
    for (let i = 0; i < 2 * count; i++) {
      const value = unzigzag(read()) + (values[i - 2] ?? 0);
      if (Math.abs(value) > 4 * (mat ?? MAT))
        throw new RangeError("A point in the link is not on the mat.");
      values.push(value);
    }
    return values;
  };
  try {
    const version = read();
    if (version === LARGE) mat = 10 * read();
    else if (version !== VERSION) return undefined;
    if (mat !== undefined && (mat <= MAT || mat > LARGEST_MAT)) return undefined;
    const count = read();
    if (count > MOST_ROADS) return undefined;
    const roads = Array.from({ length: count }, () => readPoints(MOST_POINTS));
    const holes = pairs(readPoints(MOST_HOLES));
    const buses = pairs(readPoints(MOST_BUSES));
    if (at !== bytes.length || lengthOf(roads) > LONGEST) return undefined;
    return { roads, holes, buses, ...(mat === undefined ? {} : { mat }) };
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** False for a town that is so big that nobody could open a link to it. @param {Draft} draft */
export function fits(draft) {
  return fromText(toText(draft)) !== undefined;
}

/** @param {readonly (readonly number[])[]} roads */
function lengthOf(roads) {
  let sum = 0;
  for (const road of roads) {
    for (let i = 2; i < road.length; i += 2) {
      sum += Math.hypot(road[i] - road[i - 2], road[i + 1] - road[i - 1]);
    }
  }
  return sum;
}

/**
 * Seven bits per byte. The eighth one says that there is more.
 *
 * @param {number[]} bytes
 * @param {number} value
 */
function write(bytes, value) {
  let rest = value;
  while (rest > 127) {
    bytes.push((rest & 127) | 128);
    rest >>= 7;
  }
  bytes.push(rest);
}

/** Makes small numbers of negative ones: 0, -1, 1, -2 become 0, 1, 2, 3. @param {number} value */
function zigzag(value) {
  return value < 0 ? -2 * value - 1 : 2 * value;
}

/** @param {number} value */
function unzigzag(value) {
  return value & 1 ? -(value + 1) / 2 : value / 2;
}

/** @param {readonly number[]} values */
function pairs(values) {
  return Array.from({ length: values.length / 2 }, (_, i) => values.slice(2 * i, 2 * i + 2));
}

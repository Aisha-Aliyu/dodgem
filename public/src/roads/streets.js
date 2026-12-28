import { distance, lengthOf, mix, nearestShare, resample } from "../geometry.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("./network.js").Network} Network */

/**
 * A road between two places where something ends or crosses.
 *
 * @typedef {object} Street
 * @property {number} from id of the place where the line starts
 * @property {number} to
 * @property {Point[]} line the middle of the road, with a point every two meters
 * @property {number} length in meters
 */

/**
 * One street, seen from the junction where it ends.
 *
 * @typedef {object} Arm
 * @property {number} street index of the street
 * @property {boolean} leaving true when the street's line starts here
 * @property {number} angle the direction in which it leaves the junction
 */

/**
 * A dead end has one arm, a junction three or more. The start of a ring
 * without junctions has two.
 *
 * @typedef {object} Place
 * @property {number} id
 * @property {Point} at
 * @property {Arm[]} arms in counterclockwise order
 */

/** @typedef {{ streets: Street[], places: Map<number, Place> }} Streets */

const STEP = 2;

/**
 * Works out the shape of every road from the points that were drawn.
 *
 * @param {Network} network
 * @returns {Streets}
 */
export function survey(network) {
  const streets = network.chains().map((chain) => {
    const line = resample(
      curve(
        chain.map((id) => network.at(id)),
        chain[0] === chain[chain.length - 1] && network.neighbors(chain[0]).length === 2,
      ),
      STEP,
    );
    return { from: chain[0], to: chain[chain.length - 1], line, length: lengthOf(line) };
  });

  /** @type {Map<number, Place>} */
  const places = new Map();
  /** @param {number} id @param {Arm} arm */
  const meet = (id, arm) => {
    const place = places.get(id) ?? { id, at: network.at(id), arms: [] };
    place.arms.push(arm);
    places.set(id, place);
  };
  streets.forEach(({ from, to, line }, street) => {
    // The direction a few meters away says more than the first two points.
    const reach = Math.min(4, line.length - 1);
    meet(from, { street, leaving: true, angle: direction(line[0], line[reach]) });
    const end = line.length - 1;
    meet(to, { street, leaving: false, angle: direction(line[end], line[end - reach]) });
  });
  for (const place of places.values()) place.arms.sort((a, b) => a.angle - b.angle);
  return { streets, places };
}

/** @param {Place} place */
export function isJunction(place) {
  return place.arms.length > 2;
}

/** @param {Place} place */
export function isDeadEnd(place) {
  return place.arms.length === 1;
}

/**
 * Finds the street that a spot is on.
 *
 * @param {Streets} streets
 * @param {Point} spot
 * @returns {{ street: number, meters: number, left: number }} how far along the street
 *   it is, and how far away from the middle. Left is positive, right is negative
 */
export function locate({ streets }, spot) {
  let best = Number.POSITIVE_INFINITY;
  let found = { street: 0, meters: 0, left: 0 };
  streets.forEach(({ line, length }, street) => {
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      const share = nearestShare(spot, a, b);
      const near = mix(a, b, share);
      const gap = distance(spot, near);
      if (gap >= best) continue;
      best = gap;
      const side = (b.x - a.x) * (spot.y - a.y) - (b.y - a.y) * (spot.x - a.x);
      const meters = ((k - 1 + share) / (line.length - 1)) * length;
      found = { street, meters, left: side < 0 ? -gap : gap };
    }
  });
  return found;
}

/** @param {Point} a @param {Point} b */
function direction(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/**
 * A soft curve through the points (Catmull-Rom).
 *
 * @param {readonly Point[]} points
 * @param {boolean} ring
 */
function curve(points, ring) {
  const last = points.length - 1;
  const before = ring ? points[last - 1] : mix(points[0], points[1], -1);
  const after = ring ? points[1] : mix(points[last], points[last - 1], -1);
  const all = [before, ...points, after];
  /** @type {Point[]} */
  const line = [];
  for (let i = 1; i <= last; i++) {
    const [a, b, c, d] = all.slice(i - 1, i + 3);
    const pieces = Math.max(1, Math.round(distance(b, c)));
    for (let k = 0; k < pieces; k++) {
      const t = k / pieces;
      line.push({ x: bend(a.x, b.x, c.x, d.x, t), y: bend(a.y, b.y, c.y, d.y, t) });
    }
  }
  line.push(points[last]);
  return line;
}

/**
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @param {number} d
 * @param {number} t
 */
function bend(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

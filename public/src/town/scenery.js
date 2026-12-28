import { TURN } from "../roads/route.js";
import { isDeadEnd, isJunction } from "../roads/streets.js";
import { LANE, TURNING_CIRCLE } from "../roads/surface.js";

/** @typedef {import("../roads/streets.js").Streets} Streets */
/** @typedef {import("../roads/surface.js").Surface} Surface */

/**
 * @typedef {object} House
 * @property {number} x
 * @property {number} y
 * @property {number} angle
 * @property {number} width along the street
 * @property {number} depth
 * @property {number} height
 * @property {boolean} pointed has a pointed roof
 * @property {number} luck from 0 to 1, decides its colors and windows
 */

/** @typedef {{ x: number, y: number, radius: number, trunk: number, luck: number }} Tree */

/**
 * A line of paint on the road.
 *
 * @typedef {{ x: number, y: number, angle: number, length: number, width: number }} Paint
 */

/**
 * @typedef {object} Signal
 * @property {number} place id of the junction
 * @property {number} street the street whose cars it stops
 * @property {boolean} forward the direction they drive in
 * @property {number} x
 * @property {number} y
 * @property {number} angle the direction that the cars come from
 */

/** @typedef {{ houses: House[], trees: Tree[], paint: Paint[], signals: Signal[] }} Scenery */

/** Meters from the edge of the road that belong to the pavement. */
const PAVEMENT = 2.3;

/**
 * Fills the space between the roads. Every spot decides for itself what stands
 * on it, so a new road only moves the houses that are in its way.
 *
 * @param {Streets} streets
 * @param {Surface} surface
 * @returns {Scenery}
 */
export function furnish(streets, surface) {
  const houses = streets.streets.length === 0 ? [] : build(surface);
  return { houses, trees: plant(surface, houses), ...sign(streets) };
}

/** @param {Surface} surface */
function build(surface) {
  /** @type {House[]} */
  const houses = [];
  const cell = 9.5;
  for (const { x, y, luck, more } of spots(surface.mat, cell, 2.5)) {
    const pointed = luck < 0.56;
    const width = pointed ? 7 + 4 * more : 9 + 5 * more;
    const depth = pointed ? 6 + 2 * more : 8 + 3 * more;
    const height = pointed ? 4 + 2.6 * more : 7 + 10 * more * more;
    // Slide it to the building line, a few steps behind the pavement.
    const wanted = PAVEMENT + 1.3 + depth / 2;
    const slope = uphill(surface, x, y);
    const gap = surface.at(x, y);
    if (Math.abs(wanted - gap) > 5) continue;
    const house = {
      x: x + slope.x * (wanted - gap),
      y: y + slope.y * (wanted - gap),
      angle: Math.atan2(slope.y, slope.x) - Math.PI / 2,
      width,
      depth,
      height,
      pointed,
      luck: (luck * 13.7) % 1,
    };
    if (corners(house, 0).every((corner) => isFree(surface, corner, PAVEMENT + 0.5))) {
      if (houses.every((other) => !overlap(house, other))) houses.push(house);
    }
  }
  return houses;
}

/**
 * @param {Surface} surface
 * @param {readonly House[]} houses
 */
function plant(surface, houses) {
  /** @type {Tree[]} */
  const trees = [];
  for (const { x, y, luck, more } of spots(surface.mat, 5.2, 2.1)) {
    // Trees like company, so there are small woods and open lawns.
    const wood =
      Math.sin(x * 0.055 + 1.3) * Math.cos(y * 0.062 - 0.4) + 0.35 * Math.sin(x * 0.13 - y * 0.11);
    if (luck > 0.3 + 0.36 * wood) continue;
    const radius = 1.25 + 1.1 * more;
    if (!isFree(surface, { x, y }, PAVEMENT + 0.9)) continue;
    if (houses.some((house) => isInside(house, x, y, radius * 0.8 + 0.3))) continue;
    trees.push({ x, y, radius, trunk: 1.1 + 1.2 * ((luck * 57.3) % 1), luck: (luck * 31.1) % 1 });
  }
  return trees;
}

/**
 * Paints the lines on the roads and puts up the traffic lights.
 *
 * @param {Streets} streets
 */
function sign({ streets, places }) {
  /** @type {Paint[]} */
  const paint = [];
  /** @type {Signal[]} */
  const signals = [];
  for (const { line, length, from, to } of streets) {
    const step = length / (line.length - 1);
    /** @param {number} id */
    const margin = (id) => {
      const place = places.get(id);
      if (place === undefined) return 0;
      return isJunction(place) ? TURN + 3 : isDeadEnd(place) ? TURNING_CIRCLE + 1 : 0;
    };
    const last = length - margin(to);
    for (let at = margin(from) + 1; at < last; at += 4.6) {
      const k = Math.min(line.length - 2, Math.round(at / step));
      const [a, b] = [line[k], line[k + 1]];
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      paint.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, angle, length: 2, width: 0.15 });
    }
  }
  for (const place of places.values()) {
    if (!isJunction(place)) continue;
    for (const arm of place.arms) {
      const { line, length } = streets[arm.street];
      const step = length / (line.length - 1);
      /** @param {number} meters from the middle of the junction */
      const at = (meters) => {
        const k = Math.min(line.length - 2, Math.round(meters / step));
        const [a, b] = arm.leaving
          ? [line[k], line[k + 1]]
          : [line[line.length - 1 - k], line[line.length - 2 - k]];
        return { x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x) };
      };
      const stop = at(TURN + 1.6);
      const cos = Math.cos(stop.angle);
      const sin = Math.sin(stop.angle);
      // Seen from the junction, arriving cars are on the left.
      const beside = LANE / 2;
      paint.push({
        x: stop.x - sin * beside,
        y: stop.y + cos * beside,
        angle: stop.angle + Math.PI / 2,
        length: LANE - 0.7,
        width: 0.4,
      });
      const crossing = at(TURN - 0.6);
      for (let k = -3.5; k <= 3.5; k++) {
        paint.push({
          x: crossing.x - Math.sin(crossing.angle) * k,
          y: crossing.y + Math.cos(crossing.angle) * k,
          angle: crossing.angle,
          length: 2.1,
          width: 0.5,
        });
      }
      signals.push({
        place: place.id,
        street: arm.street,
        forward: !arm.leaving,
        x: stop.x - sin * (LANE + 0.75),
        y: stop.y + cos * (LANE + 0.75),
        angle: stop.angle,
      });
    }
  }
  return { paint, signals };
}

/**
 * Goes over the mat in small squares. Each one gets a spot and two numbers that
 * never change.
 *
 * @param {number} mat half its width
 * @param {number} cell
 * @param {number} shake
 */
function* spots(mat, cell, shake) {
  const count = Math.floor((2 * mat) / cell);
  for (let j = 0; j < count; j++) {
    for (let i = 0; i < count; i++) {
      const luck = fixed(i, j, cell);
      const more = fixed(j + 57, i, cell);
      yield {
        x: -mat + (i + 0.5) * cell + shake * (2 * fixed(i, j + 91, cell) - 1),
        y: -mat + (j + 0.5) * cell + shake * (2 * fixed(i + 33, j, cell) - 1),
        luck,
        more,
      };
    }
  }
}

/** @param {number} a @param {number} b @param {number} c */
function fixed(a, b, c) {
  const value = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * The direction away from the road.
 *
 * @param {Surface} surface
 * @param {number} x
 * @param {number} y
 */
function uphill(surface, x, y) {
  const dx = surface.at(x + 1, y) - surface.at(x - 1, y);
  const dy = surface.at(x, y + 1) - surface.at(x, y - 1);
  const length = Math.hypot(dx, dy) || 1;
  return { x: dx / length, y: dy / length };
}

/**
 * @param {Surface} surface
 * @param {{ x: number, y: number }} spot
 * @param {number} gap
 */
function isFree(surface, { x, y }, gap) {
  return Math.max(Math.abs(x), Math.abs(y)) < surface.mat - 2.5 && surface.at(x, y) > gap;
}

/** @param {House} house @param {number} extra */
function corners({ x, y, angle, width, depth }, extra) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const [w, d] = [width / 2 + extra, depth / 2 + extra];
  return [
    [w, d],
    [-w, d],
    [-w, -d],
    [w, -d],
    [0, -d],
    [0, d],
  ].map(([a, b]) => ({ x: x + a * cos - b * sin, y: y + a * sin + b * cos }));
}

/** @param {House} house @param {number} x @param {number} y @param {number} extra */
function isInside(house, x, y, extra) {
  const dx = x - house.x;
  const dy = y - house.y;
  const cos = Math.cos(house.angle);
  const sin = Math.sin(house.angle);
  return (
    Math.abs(dx * cos + dy * sin) < house.width / 2 + extra &&
    Math.abs(dy * cos - dx * sin) < house.depth / 2 + extra
  );
}

/** @param {House} a @param {House} b */
function overlap(a, b) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > 24) return false;
  return (
    corners(a, 0.6).some((spot) => isInside(b, spot.x, spot.y, 0.6)) ||
    corners(b, 0.6).some((spot) => isInside(a, spot.x, spot.y, 0.6)) ||
    isInside(b, a.x, a.y, 1)
  );
}

import { distance, lengthOf, mix, resample, smooth, wrap } from "../geometry.js";
import { isDeadEnd, isJunction } from "./streets.js";
import { LANE } from "./surface.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("./streets.js").Streets} Streets */
/** @typedef {import("../random.js").Random} Random */

/**
 * One street of a route, and the direction to drive it in.
 *
 * @typedef {{ street: number, forward: boolean }} Leg
 */

/**
 * A place where the route crosses a junction. Distances are meters along the route.
 *
 * @typedef {object} Crossing
 * @property {number} place id of the junction
 * @property {number} street the street that the car comes from
 * @property {boolean} forward the direction it drives that street in
 * @property {number} stop where to wait when the light is red
 * @property {number} clear where the junction is behind the car
 */

/** The middle of the lane, meter by meter. A satnav would call it the blue line. */
export class Route {
  /**
   * @param {readonly Leg[]} legs
   * @param {readonly number[]} starts where each leg begins, in meters along the route
   * @param {readonly Point[]} path
   * @param {readonly Crossing[]} crossings
   */
  constructor(legs, starts, path, crossings) {
    this.legs = legs;
    this.starts = starts;
    this.crossings = crossings;
    this.length = path.length - 1;
    this.x = Float64Array.from(path, ({ x }) => x);
    this.y = Float64Array.from(path, ({ y }) => y);
    /** The direction of the lane at every meter, as the two sides of a triangle. */
    this.cos = new Float64Array(path.length);
    this.sin = new Float64Array(path.length);
    directions(path).forEach(({ x, y }, i) => {
      this.cos[i] = x;
      this.sin[i] = y;
    });
  }

  /** @param {number} meters @returns {Point} */
  at(meters) {
    const spot = Math.min(this.length - 0.001, Math.max(0, meters));
    const i = Math.floor(spot);
    const share = spot - i;
    return {
      x: this.x[i] + (this.x[i + 1] - this.x[i]) * share,
      y: this.y[i] + (this.y[i + 1] - this.y[i]) * share,
    };
  }

  /** The direction of the lane in radians. @param {number} meters */
  heading(meters) {
    const i = Math.min(this.length, Math.max(0, Math.round(meters)));
    return Math.atan2(this.sin[i], this.cos[i]);
  }

  /**
   * How many meters a spot is to the left of the lane's middle.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} meters where along the route the spot is
   */
  aside(x, y, meters) {
    const i = Math.min(this.length, Math.max(0, Math.round(meters)));
    return (y - this.y[i]) * this.cos[i] - (x - this.x[i]) * this.sin[i];
  }

  /**
   * Where along the route a car is, if it was near `before` a moment ago.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} before
   */
  find(x, y, before) {
    const first = Math.max(0, Math.floor(before) - 3);
    const last = Math.min(this.length, Math.floor(before) + 6);
    let best = Number.POSITIVE_INFINITY;
    let found = first;
    for (let i = first; i <= last; i++) {
      const gap = (this.x[i] - x) ** 2 + (this.y[i] - y) ** 2;
      if (gap < best) {
        best = gap;
        found = i;
      }
    }
    // Between two of the meter marks, so progress is smooth.
    const along = (x - this.x[found]) * this.cos[found] + (y - this.y[found]) * this.sin[found];
    return Math.min(this.length, Math.max(0, found + Math.min(1, Math.max(-1, along))));
  }
}

/**
 * Which way a line goes at each of its points, as arrows with a length of one.
 *
 * @param {readonly Point[]} line
 * @returns {Point[]}
 */
function directions(line) {
  let last = { x: 1, y: 0 };
  return line.map((_, i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const length = distance(a, b);
    // Where a road folds back onto itself there is no direction, so the last one has to do.
    if (length > 0) last = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    return last;
  });
}

/** How far from the middle of a junction a car leaves its lane to turn. */
export const TURN = 9;
/** Two roads need at least this angle between them, or cars can't turn from one into the other. */
const SHARPEST_TURN = 1.1;
/** Radius of the circle that cars drive at a dead end. */
const CIRCLE = 5.8;

/**
 * Where a car can go at the end of a street: everywhere but back, and nothing
 * that is almost back, unless there is no other way.
 *
 * @param {Streets} streets
 * @param {Leg} leg
 * @returns {Leg[]}
 */
export function exits(streets, { street, forward }) {
  const { from, to } = streets.streets[street];
  const place = streets.places.get(forward ? to : from);
  if (place === undefined) throw new Error("A street ends in the middle of nowhere.");
  const arrival = place.arms.find((arm) => arm.street === street && arm.leaving !== forward);
  const ways = place.arms.filter(
    (arm) => Math.abs(wrap(arm.angle - (arrival?.angle ?? 0))) > SHARPEST_TURN,
  );
  const others = place.arms.filter((arm) => arm !== arrival);
  const arms = ways.length > 0 ? ways : others.length > 0 ? others : place.arms;
  return arms.map((arm) => ({ street: arm.street, forward: arm.leaving }));
}

/**
 * Picks where to go at every junction, until the route is long enough.
 *
 * @param {Streets} streets
 * @param {readonly Leg[]} start
 * @param {number} meters
 * @param {Random} random
 * @returns {Leg[]}
 */
function wander(streets, start, meters, random) {
  const legs = [...start];
  let total = legs.reduce((sum, { street }) => sum + streets.streets[street].length, 0);
  while (total < meters) {
    const leg = random.pick(exits(streets, legs[legs.length - 1]));
    legs.push(leg);
    total += streets.streets[leg.street].length;
  }
  return legs;
}

/**
 * A route that starts with these streets and goes on for at least this many meters.
 *
 * @param {Streets} streets
 * @param {readonly Leg[]} start
 * @param {number} meters
 * @param {Random} random
 * @returns {Route}
 */
export function travel(streets, start, meters, random) {
  let legs = wander(streets, start, meters, random);
  let route = plan(streets, legs);
  // The lane on the inside of a bend is shorter than the street.
  while (route.length < meters) {
    const walked = legs.reduce((sum, { street }) => sum + streets.streets[street].length, 0);
    legs = wander(streets, legs, walked + meters - route.length, random);
    route = plan(streets, legs);
  }
  return route;
}

/**
 * Draws the line that a car follows to drive these streets on the right-hand side.
 *
 * @param {Streets} streets
 * @param {readonly Leg[]} legs
 * @returns {Route}
 */
export function plan(streets, legs) {
  /** @type {Point[]} */
  const path = [];
  /** @type {{ from: number, to: number, place: number, leg: Leg }[]} */
  const turns = [];
  /** @type {number[]} */
  const begins = [];
  legs.forEach((leg, index) => {
    const street = streets.streets[leg.street];
    const start = streets.places.get(leg.forward ? street.from : street.to);
    const end = streets.places.get(leg.forward ? street.to : street.from);
    if (start === undefined || end === undefined) return;
    const middle = leg.forward ? street.line : [...street.line].reverse();
    let lane = beside(middle, LANE / 2);
    if (index > 0 && start.arms.length !== 2) lane = trim(lane, TURN);
    if (index < legs.length - 1 && end.arms.length !== 2) {
      lane = trim(lane.reverse(), TURN).reverse();
    }
    if (index > 0 && isJunction(start)) {
      path.push(...turn(path[path.length - 2], path[path.length - 1], lane[0], lane[1]));
      turns[turns.length - 1].to = path.length;
    }
    begins.push(path.length);
    path.push(...lane);
    if (index === legs.length - 1) return;
    if (isJunction(end)) {
      turns.push({ from: path.length - 1, to: path.length, place: end.id, leg });
    } else if (isDeadEnd(end)) {
      path.push(...circle(end.at, end.arms[0].angle));
    }
  });

  const lane = resample(smooth(resample(path, 1), 3), 1);
  // Smooth corners are shorter, so look for the junctions near where they used to be.
  const walked = [0];
  for (let i = 1; i < path.length; i++) walked.push(walked[i - 1] + distance(path[i - 1], path[i]));
  const shrink = (lane.length - 1) / walked[walked.length - 1];
  /** @param {number} index */
  const measure = (index) => {
    const guess = Math.round(walked[index] * shrink);
    let best = guess;
    for (let i = Math.max(0, guess - 15); i <= Math.min(lane.length - 1, guess + 15); i++) {
      if (distance(lane[i], path[index]) < distance(lane[best], path[index])) best = i;
    }
    return best;
  };
  const crossings = turns.map(({ from, to, place, leg }) => {
    const clear = measure(Math.min(path.length - 1, to));
    return { place, ...leg, stop: measure(from) - 1, clear };
  });
  return new Route(legs, begins.map(measure), lane, crossings);
}

/**
 * The line to the right of another line.
 *
 * @param {readonly Point[]} line
 * @param {number} gap
 */
function beside(line, gap) {
  const along = directions(line);
  return line.map(({ x, y }, i) => ({ x: x + along[i].y * gap, y: y - along[i].x * gap }));
}

/**
 * Cuts the first meters off a line.
 *
 * @param {readonly Point[]} line
 * @param {number} meters
 */
function trim(line, meters) {
  const even = resample(line, 1);
  return even.slice(Math.min(even.length - 2, Math.round((meters / lengthOf(line)) * even.length)));
}

/**
 * The curve from one lane into another. b is where the first lane ends, c is
 * where the second one starts, a and d show their directions.
 *
 * @param {Point} a
 * @param {Point} b
 * @param {Point} c
 * @param {Point} d
 * @returns {Point[]}
 */
function turn(a, b, c, d) {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = d.x - c.x;
  const vy = d.y - c.y;
  const cross = ux * vy - uy * vx;
  // Where both lanes would meet if they went on. Nearly straight ones never do.
  let corner = mix(b, c, 0.5);
  if (Math.abs(cross) > 0.25 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) {
    const share = ((c.x - b.x) * vy - (c.y - b.y) * vx) / cross;
    const meet = { x: b.x + ux * share, y: b.y + uy * share };
    if (share > 0 && distance(meet, corner) < 2 * TURN) corner = meet;
  }
  const points = [];
  for (let k = 1; k < 12; k++) {
    points.push(mix(mix(b, corner, k / 12), mix(corner, c, k / 12), k / 12));
  }
  return points;
}

/**
 * The way around a turning circle, counterclockwise.
 *
 * @param {Point} center
 * @param {number} angle the direction of the road that leads here
 */
function circle(center, angle) {
  const points = [];
  for (let k = 0; k <= 24; k++) {
    const along = angle + 0.75 + ((2 * Math.PI - 1.5) * k) / 24;
    points.push({
      x: center.x + CIRCLE * Math.cos(along),
      y: center.y + CIRCLE * Math.sin(along),
    });
  }
  return points;
}

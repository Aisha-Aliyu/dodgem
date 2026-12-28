import { wrap } from "../geometry.js";
import { DISC, DISC_GAP, LENGTH, TOP_SPEED } from "./car.js";

/** @typedef {import("./car.js").Car} Car */
/** @typedef {import("../roads/surface.js").Surface} Surface */
/** @typedef {import("../roads/route.js").Route} Route */

/** The directions a car looks in, in degrees. Close together in front, where it matters most. */
export const BEAMS = [-80, -42, -20, -8, 0, 8, 20, 42, 80].map(
  (degrees) => (degrees * Math.PI) / 180,
);
/** Meters a beam can see. */
export const SIGHT = 32;

/** Beams, speed, two directions from the satnav, one for what to stop for, two for potholes. */
export const SENSES = BEAMS.length + 6;
/** Meters from which a car can make out a pothole. */
const HOLE_SIGHT = 22;
/** With this many meters between them, a car doesn't need to care about a pothole. */
const CLEAR = 2;

const COS = BEAMS.map(Math.cos);
const SIN = BEAMS.map(Math.sin);

/**
 * Everything a car knows about the world, as numbers from -1 to 1.
 */
export class Eyes {
  constructor() {
    /** Meters that each beam can go before it meets something. */
    this.beams = new Float32Array(BEAMS.length);
    /** Meters to a red light or a car in front. */
    this.stop = SIGHT;
    /** What the network gets to see. */
    this.senses = new Float32Array(SENSES);
  }

  /** How close the next pothole is, from 0 to 1. */
  get pothole() {
    return this.senses[BEAMS.length + 4];
  }

  /**
   * @param {Car} car
   * @param {Surface} surface
   * @param {Route} route
   * @param {number} progress meters along the route
   * @param {number} redLight meters to a red light, or Infinity
   * @param {readonly { x: number, y: number, radius: number }[]} holes
   * @param {readonly { x: number, y: number, heading: number }[]} others
   */
  look(car, surface, route, progress, redLight, holes, others) {
    const { beams, senses } = this;
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    this.#lookForEdges(car, surface, cos, sin);
    for (const hole of holes) {
      const dx = hole.x - car.x;
      const dy = hole.y - car.y;
      this.#lookForDisc(dx * cos + dy * sin, dy * cos - dx * sin, hole.radius + 0.25);
    }
    // A car in front and a red light mean the same thing: be able to stop.
    let stop = Math.min(SIGHT, redLight);
    for (const other of others) {
      const dx = other.x - car.x;
      const dy = other.y - car.y;
      const meters = Math.hypot(dx, dy);
      if (meters > SIGHT + LENGTH) continue;
      if (Math.cos(other.heading - car.heading) > -0.3 && dx * cos + dy * sin > 0) {
        const at = route.find(other.x, other.y, progress + meters);
        const gap = Math.max(0, at - progress - LENGTH);
        if (gap < stop && Math.abs(route.aside(other.x, other.y, at)) < 1.8) stop = gap;
      }
      const along = Math.cos(other.heading) * DISC_GAP;
      const up = Math.sin(other.heading) * DISC_GAP;
      for (let k = -1; k <= 1; k++) {
        const x = dx + along * k;
        const y = dy + up * k;
        this.#lookForDisc(x * cos + y * sin, y * cos - x * sin, DISC + 0.15);
      }
    }
    this.stop = stop;
    const count = beams.length;
    for (let i = 0; i < count; i++) senses[i] = closeness(beams[i]);
    senses[count] = car.speed / TOP_SPEED;
    senses[count + 1] = toward(car, route, progress + 4 + 0.35 * car.speed, 0.6);
    senses[count + 2] = toward(car, route, progress + 10 + 1.2 * car.speed, 1.2);
    senses[count + 3] = closeness(stop);
    this.#lookForHoles(car, route, progress, holes, count + 4);
  }

  /**
   * Walks along each beam. The surface knows the distance to the nearest edge,
   * so a step of that length can't jump over one.
   *
   * This runs millions of times while the cars learn. So it reads the grid
   * directly, and only measures exactly at the end.
   *
   * @param {Car} car
   * @param {Surface} surface
   * @param {number} cos
   * @param {number} sin
   */
  #lookForEdges(car, surface, cos, sin) {
    const { values, size, cell, half } = surface;
    const column = (car.x + half) / cell + 0.5;
    const row = (car.y + half) / cell + 0.5;
    for (let i = 0; i < BEAMS.length; i++) {
      const dx = cos * COS[i] - sin * SIN[i];
      const dy = sin * COS[i] + cos * SIN[i];
      let walked = 0;
      while (walked < SIGHT) {
        const reach = walked / cell;
        const room = -values[((row + dy * reach) | 0) * size + ((column + dx * reach) | 0)];
        if (!(room > 0.4)) break;
        walked += room;
      }
      if (walked < SIGHT) walked -= surface.at(car.x + dx * walked, car.y + dy * walked);
      this.beams[i] = Math.min(SIGHT, Math.max(0, walked));
    }
  }

  /**
   * Finds the next pothole that is in the way: how close it is, and how far the
   * car has to move to pass it. Positive is left.
   *
   * @param {Car} car
   * @param {Route} route
   * @param {number} progress
   * @param {readonly { x: number, y: number, radius: number }[]} holes
   * @param {number} index
   */
  #lookForHoles(car, route, progress, holes, index) {
    const { senses } = this;
    senses[index] = 0;
    senses[index + 1] = 0;
    const here = route.aside(car.x, car.y, progress);
    for (const hole of holes) {
      const meters = Math.hypot(hole.x - car.x, hole.y - car.y);
      if (meters > HOLE_SIGHT) continue;
      const at = route.find(hole.x, hole.y, progress + meters);
      const gap = Math.max(0, at - progress);
      const side = route.aside(hole.x, hole.y, at) - here;
      const close = 1 - gap / HOLE_SIGHT;
      if (at < progress - 1 || Math.abs(side) > CLEAR || close < senses[index]) continue;
      senses[index] = close;
      senses[index + 1] = (side > 0 ? -close : close) * Math.min(1, CLEAR - Math.abs(side));
    }
  }

  /**
   * @param {number} ahead where the disc is, seen from the car
   * @param {number} left
   * @param {number} radius
   */
  #lookForDisc(ahead, left, radius) {
    const far = ahead * ahead + left * left;
    if (far > (SIGHT + radius) ** 2) return;
    for (let i = 0; i < BEAMS.length; i++) {
      const along = ahead * COS[i] + left * SIN[i];
      const miss = far - along * along;
      if (along <= 0 || miss >= radius * radius) continue;
      const meters = Math.max(0, along - Math.sqrt(radius * radius - miss));
      if (meters < this.beams[i]) this.beams[i] = meters;
    }
  }
}

/**
 * 1 is touching, 0 is out of sight. One meter more or less matters a lot when
 * something is close, and hardly at all when it is far away.
 *
 * @param {number} meters
 */
function closeness(meters) {
  return (1 - meters / SIGHT) / (1 + meters / 5);
}

/**
 * How far the car has to turn to face a spot on its route. Positive is left.
 *
 * @param {Car} car
 * @param {Route} route
 * @param {number} meters
 * @param {number} full the angle that counts as 1
 */
function toward(car, route, meters, full) {
  const spot = route.at(meters);
  const angle = wrap(Math.atan2(spot.y - car.y, spot.x - car.x) - car.heading);
  return Math.min(1, Math.max(-1, angle / full));
}

import { wrap } from "../geometry.js";
import { isDeadEnd, isJunction } from "./streets.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("./streets.js").Streets} Streets */

/** Width of one lane in meters. A road has two. */
export const LANE = 4;
/** Radius of the turning circle at a dead end. */
export const TURNING_CIRCLE = 9;

/** Meters between two values in the grid. */
const CELL = 0.5;
/** Nobody needs to know more than "at least this far from a road". */
const FAR = 16;
/** Radius of the rounded corners where roads meet. */
const CORNER = 6;
/** How far from the middle of a junction its corners can reach. */
const CORNER_REACH = 26;
const BEYOND = 10;

/**
 * Knows how far every spot is from the edge of the road: negative on the road,
 * positive beside it. Cars see with it, houses find a place with it, and the 3D
 * road gets its shape from it.
 */
export class Surface {
  /**
   * @param {Streets} streets
   * @param {number} mat half the width of the mat
   */
  constructor(streets, mat) {
    this.mat = mat;
    /** Half the width of the square that the grid covers, a little more than the mat. */
    const half = mat + BEYOND;
    this.half = half;
    this.cell = CELL;
    this.size = Math.round((2 * half) / CELL) + 1;
    // Squares first, because taking a root for every spot and every road would be slow.
    this.values = new Float32Array(this.size * this.size).fill((FAR + LANE) ** 2);
    for (const { line } of streets.streets) {
      for (let k = 1; k < line.length; k++) this.#pave(line[k - 1], line[k]);
    }
    this.values = this.values.map((square) => Math.sqrt(square) - LANE);
    for (const place of streets.places.values()) {
      if (isDeadEnd(place)) this.#addTurningCircle(place.at);
      if (isJunction(place)) this.#roundCorners(streets, place);
    }
  }

  /**
   * Meters to the edge of the road.
   *
   * @param {number} x
   * @param {number} y
   */
  at(x, y) {
    const { size, values, half } = this;
    const column = (x + half) / CELL;
    const row = (y + half) / CELL;
    const i = Math.floor(column);
    const j = Math.floor(row);
    if (i < 0 || j < 0 || i >= size - 1 || j >= size - 1) return FAR;
    const across = column - i;
    const corner = j * size + i;
    const above = corner + size;
    const low = values[corner] + (values[corner + 1] - values[corner]) * across;
    const high = values[above] + (values[above + 1] - values[above]) * across;
    return low + (high - low) * (row - j);
  }

  /** @param {Point} a @param {Point} b */
  #pave(a, b) {
    const { values } = this;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    this.#around(a, b, FAR + LANE, (x, y, index) => {
      const px = x - a.x;
      const py = y - a.y;
      const share = (px * dx + py * dy) / length;
      const near = Math.max(0, Math.min(1, share));
      const gapX = px - dx * near;
      const gapY = py - dy * near;
      const square = gapX * gapX + gapY * gapY;
      if (square < values[index]) values[index] = square;
    });
  }

  /** @param {Point} center */
  #addTurningCircle(center) {
    const { values } = this;
    this.#around(center, center, FAR + TURNING_CIRCLE, (x, y, index) => {
      const gap = Math.hypot(center.x - x, center.y - y) - TURNING_CIRCLE;
      values[index] = blend(values[index], gap, 5);
    });
  }

  /**
   * @param {Streets} streets
   * @param {import("./streets.js").Place} place
   */
  #roundCorners(streets, { at, arms }) {
    const { values } = this;
    const lines = arms.map(({ street, leaving }) => {
      const { line } = streets.streets[street];
      return leaving ? line.slice(0, 15) : line.slice(-15);
    });
    arms.forEach((arm, i) => {
      const next = (i + 1) % arms.length;
      const opening = arms[next].angle - arm.angle + (next === 0 ? 2 * Math.PI : 0);
      if (opening >= Math.PI) return;
      const middle = arm.angle + opening / 2;
      // A sharp corner needs a lot of rounding, a road that goes straight on needs none.
      const amount = Math.min(8, 4 * CORNER * (1 - Math.sin(opening / 2)));
      this.#around(at, at, CORNER_REACH, (x, y, index) => {
        if (values[index] < -1 || values[index] > CORNER) return;
        if (Math.abs(wrap(Math.atan2(y - at.y, x - at.x) - middle)) > opening / 2) return;
        const gap = blend(toLine(x, y, lines[i]) - LANE, toLine(x, y, lines[next]) - LANE, amount);
        if (gap < values[index]) values[index] = gap;
      });
    });
  }

  /**
   * Calls back for every grid point within `reach` of the box around a and b.
   *
   * @param {Point} a
   * @param {Point} b
   * @param {number} reach
   * @param {(x: number, y: number, index: number) => void} visit
   */
  #around(a, b, reach, visit) {
    const { size, half } = this;
    /** @param {number} value */
    const toCell = (value) => Math.min(size - 1, Math.max(0, Math.round((value + half) / CELL)));
    const right = toCell(Math.max(a.x, b.x) + reach);
    const top = toCell(Math.max(a.y, b.y) + reach);
    for (let j = toCell(Math.min(a.y, b.y) - reach); j <= top; j++) {
      for (let i = toCell(Math.min(a.x, b.x) - reach); i <= right; i++) {
        visit(i * CELL - half, j * CELL - half, j * size + i);
      }
    }
  }
}

/**
 * @param {number} x
 * @param {number} y
 * @param {readonly Point[]} line
 */
function toLine(x, y, line) {
  let best = Number.POSITIVE_INFINITY;
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1];
    const dx = line[k].x - a.x;
    const dy = line[k].y - a.y;
    const px = x - a.x;
    const py = y - a.y;
    const share = (px * dx + py * dy) / (dx * dx + dy * dy);
    const near = Math.max(0, Math.min(1, share));
    const gapX = px - dx * near;
    const gapY = py - dy * near;
    best = Math.min(best, gapX * gapX + gapY * gapY);
  }
  return Math.sqrt(best);
}

/**
 * The smaller of two distances, with a soft change from one to the other. It
 * fills the corner between two shapes.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} amount
 */
function blend(a, b, amount) {
  const share = Math.max(amount - Math.abs(a - b), 0) / Math.max(amount, 1e-6);
  return Math.min(a, b) - (share * share * amount) / 4;
}

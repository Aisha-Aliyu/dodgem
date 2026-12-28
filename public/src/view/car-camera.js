import { wrap } from "../geometry.js";
import { invert, lookAt, multiply, perspective } from "./matrix.js";

/** @typedef {import("./matrix.js").Matrix} Matrix */
/** @typedef {[number, number, number]} Spot */
/** @typedef {import("./engine.js").View} View */

/**
 * A place for the camera, seen from the car: meters ahead, to the left and up.
 *
 * @typedef {object} Seat
 * @property {Spot} eye
 * @property {Spot} target
 * @property {number} lens how much it sees from top to bottom, in radians
 * @property {number} lag seconds that it needs to follow when the car turns
 */

/** @typedef {"inside" | "behind" | "above" | "side"} SeatName */

/** @type {Record<SeatName, Seat>} */
const SEATS = {
  inside: { eye: [0.1, 0, 1.2], target: [14, 0, 0.5], lens: 0.96, lag: 0 },
  behind: { eye: [-9.4, 0, 4.3], target: [5, 0, 0.3], lens: 0.86, lag: 0.26 },
  above: { eye: [-16, 0, 52], target: [7, 0, 0], lens: 0.7, lag: 0.5 },
  side: { eye: [5.6, -3.6, 1.15], target: [-0.9, 0.2, 0.75], lens: 0.74, lag: 0.12 },
};
/** In the order in which the camera button goes through them. */
export const SEAT_NAMES = /** @type {SeatName[]} */ (Object.keys(SEATS));

/** How close the camera comes when a house is in its way, as a share of the usual distance. */
const CLOSEST = 0.3;
/** Nobody can drive with a view that is narrower than this. */
const NARROWEST = Math.tan(0.52);

/**
 * What the camera needs to know about a car.
 *
 * @typedef {object} Body
 * @property {number} x
 * @property {number} y
 * @property {number} heading
 * @property {number} [steering] the angle of the front wheels
 * @property {number} [bounce] from 1 to 0 after a pothole
 */

/** A camera that belongs to a car. */
export class CarCamera {
  /** @type {Matrix} */
  matrix = new Float32Array(16);
  /** @type {Matrix} */
  back = new Float32Array(16);
  /** @type {Spot} */
  eye = [0, 0, 0];
  haze = 1;
  /** @type {SeatName} */
  seat = "behind";
  /** What the camera can't look through. @type {readonly import("../town/scenery.js").House[]} */
  houses = [];
  /** How far away from the car the camera can be, from 0 to 1. */
  #room = 1;
  #heading = 0;
  #glance = 0;
  #aspect = 1;
  /** The shares of the picture that something covers, on the left and below. */
  #covered = { left: 0, bottom: 0 };
  /** The same, but it changes slowly. */
  #aside = { left: 0, bottom: 0 };
  /** @type {Spot} */
  #target = [1, 0, 0];
  #lens = 0.8;
  /** Where it was when it started to move to this seat. */
  #start = { eye: this.eye, target: this.#target, lens: 0.8 };
  #time = 1;
  #duration = 1;

  /**
   * @param {number} width of the screen
   * @param {number} height
   * @param {{ left?: number, bottom?: number }} [covered] pixels that something covers
   */
  resize(width, height, { left = 0, bottom = 0 } = {}) {
    this.#aspect = width / height;
    this.#covered = { left: left / width, bottom: bottom / height };
  }

  /**
   * Moves over to another seat, or into another car.
   *
   * @param {SeatName} seat
   * @param {number} [duration] in seconds
   */
  take(seat, duration = 0.7) {
    this.seat = seat;
    this.#start = { eye: this.eye, target: this.#target, lens: this.#lens };
    this.#time = 0;
    this.#duration = duration;
  }

  /** Starts where another camera is right now. @param {View} view @param {number} lens */
  comeFrom({ matrix, eye }, lens) {
    // The last row of the matrix is the direction in which the camera looks.
    const way = [matrix[3], matrix[7], matrix[11]];
    this.eye = [eye[0], eye[1], eye[2]];
    this.#target = [eye[0] + way[0] * 40, eye[1] + way[1] * 40, eye[2] + way[2] * 40];
    this.#lens = lens;
  }

  /** True when the camera sits in the car, so nobody should see the car around it. */
  get isInside() {
    return this.seat === "inside" && this.#time > 0.75 * this.#duration;
  }

  /** @param {number} seconds @param {Body} body */
  move(seconds, { x, y, heading, steering = 0, bounce = 0 }) {
    const { eye, target, lens, lag } = SEATS[this.seat];
    const turn = wrap(heading - this.#heading);
    // After a big jump there is no point in turning slowly.
    this.#heading += turn * (lag === 0 || Math.abs(turn) > 2 ? 1 : 1 - Math.exp(-seconds / lag));
    const glance = this.seat === "inside" ? steering * 0.42 : 0;
    this.#glance += (glance - this.#glance) * (1 - Math.exp(-seconds / 0.2));
    const [cos, sin] = [Math.cos(this.#heading), Math.sin(this.#heading)];
    const shake = Math.sin(bounce * 11) * bounce * (this.seat === "inside" ? 0.09 : 0.05);
    /** @param {Spot} spot @param {number} aside @returns {Spot} */
    const place = ([ahead, left, up], aside) => {
      const [a, b] = [ahead, left + ahead * Math.tan(aside)];
      return [x + a * cos - b * sin, y + a * sin + b * cos, up + shake];
    };

    this.#time += seconds;
    const share = Math.min(1, this.#time / this.#duration);
    const ease = share * share * (3 - 2 * share);
    /** @param {Spot} from @param {Spot} to @returns {Spot} */
    const between = (from, to) => [
      from[0] + (to[0] - from[0]) * ease,
      from[1] + (to[1] - from[1]) * ease,
      from[2] + (to[2] - from[2]) * ease,
    ];
    const room = this.seat === "inside" ? 1 : this.#findRoom({ x, y }, place(eye, 0));
    // Away from a house at once, and back again slowly.
    this.#room =
      room < this.#room ? room : this.#room + (room - this.#room) * (1 - Math.exp(-seconds / 0.6));
    const [ahead, left, up] = eye;
    const reach = this.seat === "inside" ? 1 : this.#room;
    this.eye = between(this.#start.eye, place([ahead * reach, left * reach, up], 0));
    this.#target = between(this.#start.target, place(target, this.#glance));
    this.#lens = this.#start.lens + (lens - this.#start.lens) * ease;

    const [aside, covered] = [this.#aside, this.#covered];
    const step = 1 - Math.exp(-seconds / 0.2);
    aside.left += (covered.left - aside.left) * step;
    aside.bottom += (covered.bottom - aside.bottom) * step;
    // The less of the picture people can see, the more has to be in it.
    const tall = Math.max(
      Math.tan(this.#lens / 2) / (1 - 0.6 * aside.bottom),
      NARROWEST / (this.#aspect * (1 - 0.6 * aside.left)),
    );
    const near = this.seat === "inside" ? 0.25 : 0.5;
    const picture = perspective(2 * Math.atan(tall), this.#aspect, near, 1600);
    picture[8] = -aside.left;
    picture[9] = -aside.bottom;
    this.matrix = multiply(picture, lookAt(this.eye, this.#target, [0, 0, 1]));
    this.back = invert(this.matrix);
  }

  /**
   * How far the camera can go before it ends up in a house, or behind one.
   *
   * @param {{ x: number, y: number }} car
   * @param {Spot} eye
   */
  #findRoom(car, [x, y, up]) {
    const [dx, dy] = [x - car.x, y - car.y];
    const near = this.houses.filter((house) => Math.hypot(house.x - car.x, house.y - car.y) < 32);
    const steps = Math.ceil(Math.hypot(dx, dy));
    for (let k = 2; k <= steps; k++) {
      const [px, py] = [car.x + (dx * k) / steps, car.y + (dy * k) / steps];
      for (const house of near) {
        const [c, s] = [Math.cos(house.angle), Math.sin(house.angle)];
        const [hx, hy] = [px - house.x, py - house.y];
        const isIn =
          Math.abs(hx * c + hy * s) < house.width / 2 + 0.9 &&
          Math.abs(hy * c - hx * s) < house.depth / 2 + 0.9;
        if (isIn && (up * k) / steps < house.height + 3) return Math.max(CLOSEST, (k - 1) / steps);
      }
    }
    return 1;
  }

  /**
   * What the driver sees in the mirror.
   *
   * @param {Body} body
   * @param {number} aspect of the mirror
   * @returns {View}
   */
  mirror({ x, y, heading }, aspect) {
    const [cos, sin] = [Math.cos(heading), Math.sin(heading)];
    /** @type {Spot} */
    const eye = [x - 1.2 * cos, y - 1.2 * sin, 1.35];
    const picture = perspective(0.3, aspect, 0.5, 1600);
    const matrix = multiply(picture, lookAt(eye, [x - 20 * cos, y - 20 * sin, 0.9], [0, 0, 1]));
    for (const k of [0, 4, 8, 12]) matrix[k] *= -1;
    return { matrix, back: invert(matrix), eye, haze: 1 };
  }
}

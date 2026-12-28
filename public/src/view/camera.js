import { MAT } from "../roads/network.js";
import { invert, lookAt, multiply, perspective, transform } from "./matrix.js";

/** @typedef {import("./matrix.js").Vector} Vector */
/** @typedef {import("./matrix.js").Matrix} Matrix */

/**
 * Where the camera is, and what it looks at.
 *
 * @typedef {object} Pose
 * @property {number} x the spot on the ground in the middle of the picture
 * @property {number} y
 * @property {number} yaw in radians
 * @property {number} pitch 0 looks along the ground, a quarter turn looks straight down
 * @property {number} distance in meters
 */

/** A long lens. It makes the town look small, like a photo of a model. */
export const LENS = 0.46;
const LOWEST = 0.22;
/** Straight down. */
export const STEEPEST = Math.PI / 2 - 0.001;
/** Meters that the camera can be away from the town. */
const NEAREST = 16;
const FARTHEST = 620;
/** The whole usual mat fits into a square picture from here. */
const WHOLE_MAT = 385;

/** Moves smoothly from where it is to where it should be. */
export class Camera {
  /** @type {Pose} */
  goal = { x: 0, y: 0, yaw: -Math.PI / 2, pitch: 0.95, distance: 500 };
  /** @type {Pose} */
  pose = { ...this.goal };
  /** @type {Matrix} */
  matrix = new Float32Array(16);
  /** @type {Matrix} */
  back = new Float32Array(16);
  /** From up here the town is a model on a desk. */
  haze = 0;
  /** @type {[number, number, number]} */
  eye = [0, 0, 0];
  /** Bigger is slower. In seconds. */
  ease = 0.16;
  /** Half the width of the mat. */
  mat = MAT;
  #width = 1;
  #height = 1;
  /** Parts of the screen that panels cover, in pixels. */
  #covered = { top: 0, right: 0, bottom: 0, left: 0 };

  /**
   * @param {number} width
   * @param {number} height
   * @param {{ top: number, right: number, bottom: number, left: number }} covered
   */
  resize(width, height, covered) {
    this.#width = width;
    this.#height = height;
    this.#covered = covered;
  }

  /**
   * Goes as close as possible, with all these spots still in the picture.
   *
   * @param {readonly import("../geometry.js").Point[]} spots
   * @param {number} yaw
   * @param {number} pitch
   */
  frame(spots, yaw, pitch) {
    const { top, right, bottom, left } = this.#covered;
    const wide = Math.max(80, this.#width - left - right) / this.#height;
    const tall = Math.max(80, this.#height - top - bottom) / this.#height;
    const view = Math.tan(LENS / 2);
    const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
    const goal = { x: 0, y: 0, yaw, pitch, distance: 300 };
    // Closer spots look bigger, so there is no formula for this. A few guesses are enough.
    for (let guess = 0; guess < 12; guess++) {
      let [low, high, near, far] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const spot of spots) {
        const [dx, dy] = [spot.x - goal.x, spot.y - goal.y];
        const back = dx * cy + dy * sy;
        const depth = (goal.distance - back * cp) * view;
        const across = (dy * cy - dx * sy) / depth;
        const up = (-back * sp) / depth;
        [low, high] = [Math.min(low, across), Math.max(high, across)];
        [near, far] = [Math.min(near, up), Math.max(far, up)];
      }
      const aside = ((low + high) / 2) * goal.distance * view;
      const away = (((near + far) / 2) * goal.distance * view) / sp;
      goal.x -= sy * aside + cy * away;
      goal.y += cy * aside - sy * away;
      goal.distance *= Math.max((high - low) / 2 / wide, (far - near) / 2 / tall);
      goal.distance = this.#limit(goal.distance);
    }
    this.goal = goal;
  }

  /** Narrow screens have to go further away to see the whole mat. @param {number} distance */
  #limit(distance) {
    const farthest =
      Math.max(FARTHEST, (WHOLE_MAT * this.#height) / this.#width) * (this.mat / MAT);
    return Math.min(farthest, Math.max(NEAREST, distance));
  }

  /** Meters on the ground for one pixel in the middle of the picture. */
  get metersPerPixel() {
    return (2 * this.goal.distance * Math.tan(LENS / 2)) / this.#height;
  }

  /**
   * A finger turns the town.
   *
   * @param {number} right in pixels
   * @param {number} down
   */
  turn(right, down) {
    this.goal.yaw -= right * 0.006;
    this.goal.pitch = Math.min(STEEPEST, Math.max(LOWEST, this.goal.pitch + down * 0.005));
  }

  /**
   * Two fingers hold on to the ground.
   *
   * @param {{ from: import("../ui/gestures.js").Spot, to: import("../ui/gestures.js").Spot, zoom: number, twist: number }} change
   */
  pinch({ from, to, zoom, twist }) {
    const { goal } = this;
    // What was under the fingers before has to be under them after.
    const before = this.#reach(from);
    goal.distance = this.#limit(goal.distance / zoom);
    goal.yaw += twist;
    const after = this.#reach(to);
    goal.x = Math.min(this.mat, Math.max(-this.mat, goal.x + before.x - after.x));
    goal.y = Math.min(this.mat, Math.max(-this.mat, goal.y + before.y - after.y));
  }

  /**
   * How far away from the middle of the picture something on the ground is.
   *
   * @param {import("../ui/gestures.js").Spot} spot in pixels
   * @returns {import("../geometry.js").Point} in meters
   */
  #reach({ x, y }) {
    const { yaw, pitch } = this.goal;
    const { top, right, bottom, left } = this.#covered;
    const across = (x - (this.#width + left - right) / 2) * this.metersPerPixel;
    const down = ((y - (this.#height + top - bottom) / 2) * this.metersPerPixel) / Math.sin(pitch);
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    return { x: cos * down - sin * across, y: sin * down + cos * across };
  }

  /** @param {number} seconds */
  move(seconds) {
    const { goal, pose } = this;
    const share = 1 - Math.exp(-seconds / this.ease);
    pose.x += (goal.x - pose.x) * share;
    pose.y += (goal.y - pose.y) * share;
    pose.pitch += (goal.pitch - pose.pitch) * share;
    pose.distance *= (goal.distance / pose.distance) ** share;
    const turn = goal.yaw - pose.yaw;
    pose.yaw += (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * share;

    const { x, y, yaw, pitch, distance } = pose;
    const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
    this.eye = [x + distance * cp * cy, y + distance * cp * sy, distance * sp];
    const view = lookAt(this.eye, [x, y, 0.6], [-sp * cy, -sp * sy, cp]);
    const lens = perspective(
      LENS,
      this.#width / this.#height,
      Math.max(0.5, distance * 0.06),
      distance + 1500,
    );
    // Move the middle of the picture to the middle of the part that nothing covers.
    const { top, right, bottom, left } = this.#covered;
    lens[8] = -(left - right) / this.#width;
    lens[9] = -(bottom - top) / this.#height;
    this.matrix = multiply(lens, view);
    this.back = invert(this.matrix);
  }

  /** Height on the screen of what the camera looks at, from 0 to 1. */
  get focus() {
    const { top, bottom } = this.#covered;
    return 0.5 + (bottom - top) / this.#height / 2;
  }

  /**
   * The spot on the ground under a finger.
   *
   * @param {number} left in pixels
   * @param {number} top
   */
  ground(left, top) {
    const x = (left / this.#width) * 2 - 1;
    const y = 1 - (top / this.#height) * 2;
    const near = transform(this.back, [x, y, -1]);
    const far = transform(this.back, [x, y, 1]);
    const share = near[2] / (near[2] - far[2]);
    return { x: near[0] + (far[0] - near[0]) * share, y: near[1] + (far[1] - near[1]) * share };
  }
}

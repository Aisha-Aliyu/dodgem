import { isJunction } from "../roads/streets.js";

/** @typedef {import("../roads/streets.js").Streets} Streets */
/** @typedef {import("../roads/route.js").Crossing} Crossing */

/** A green light lasts at least this long, in seconds. */
const SHORTEST_GREEN = 2.5;
/** And at most this long, when others are waiting. */
const LONGEST_GREEN = 9;

/**
 * The traffic lights of one junction. Only one road has green at a time, and it
 * goes to a road where somebody is waiting.
 */
class Junction {
  /** The road that has green, or "" while the junction empties. */
  green = "";
  #since = 0;
  #next = 0;
  /** @type {Set<string>} */
  #waiting = new Set();
  #inside = 0;

  /** @param {readonly string[]} roads */
  constructor(roads) {
    this.roads = roads;
  }

  /** @param {string} road */
  request(road) {
    this.#waiting.add(road);
  }

  enter() {
    this.#inside++;
  }

  /** @param {number} seconds */
  move(seconds) {
    this.#since += seconds;
    const others = this.roads.filter((road) => road !== this.green && this.#waiting.has(road));
    if (this.green !== "") {
      const wanted = this.#waiting.has(this.green);
      const limit = wanted ? LONGEST_GREEN : SHORTEST_GREEN;
      if (others.length > 0 && this.#since > limit) {
        this.green = "";
        this.#since = 0;
      }
    } else if (this.#inside === 0 && this.#since > 0.8 && others.length > 0) {
      // Take turns, so nobody waits forever.
      const order = this.roads.map((_, i) => this.roads[(this.#next + i) % this.roads.length]);
      const road = order.find((candidate) => this.#waiting.has(candidate)) ?? others[0];
      this.green = road;
      this.#next = (this.roads.indexOf(road) + 1) % this.roads.length;
      this.#since = 0;
    }
    this.#waiting.clear();
    this.#inside = 0;
  }
}

/** @param {number} street @param {boolean} forward */
const name = (street, forward) => `${street} ${forward ? "forward" : "back"}`;

/** All traffic lights of a town. */
export class Lights {
  /** @type {Map<number, Junction>} */
  #junctions = new Map();

  /** @param {Streets} streets */
  constructor(streets) {
    for (const place of streets.places.values()) {
      if (!isJunction(place)) continue;
      const roads = place.arms.map((arm) => name(arm.street, !arm.leaving));
      this.#junctions.set(place.id, new Junction(roads));
    }
  }

  /**
   * Tells the lights that a car is coming, and whether it may go.
   *
   * @param {Crossing} crossing
   * @param {number} meters to the stop line
   */
  mayGo({ place, street, forward }, meters) {
    const junction = this.#junctions.get(place);
    if (junction === undefined) return true;
    const road = name(street, forward);
    if (meters < 26) junction.request(road);
    return junction.green === road;
  }

  /** @param {number} place a car is on this junction right now */
  enter(place) {
    this.#junctions.get(place)?.enter();
  }

  /** @param {{ place: number, street: number, forward: boolean }} signal */
  isGreen({ place, street, forward }) {
    return this.#junctions.get(place)?.green === name(street, forward);
  }

  /** @param {number} seconds */
  move(seconds) {
    for (const junction of this.#junctions.values()) junction.move(seconds);
  }
}

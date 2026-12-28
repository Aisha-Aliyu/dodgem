import { exits } from "./route.js";

/** @typedef {import("./route.js").Leg} Leg */
/** @typedef {import("./streets.js").Streets} Streets */

/**
 * The shortest way to one of the streets.
 *
 * @typedef {object} Way
 * @property {Leg[]} legs from the street where the car is now to that one
 * @property {number} meters from the start of the first street to the start of the last one
 */

/** @param {Leg} a @param {Leg} b */
const isSame = (a, b) => a.street === b.street && a.forward === b.forward;

/**
 * Finds the shortest way to every street, in both directions (Dijkstra). The way
 * to the street where the car already is leads around the block.
 *
 * @param {Streets} streets
 * @param {Leg} start
 * @returns {Way[]} the nearest one first
 */
export function findWays(streets, start) {
  /** @param {readonly Leg[]} legs @param {number} meters @returns {Way[]} */
  const goOn = (legs, meters) => {
    const last = legs[legs.length - 1];
    const sum = meters + streets.streets[last.street].length;
    return exits(streets, last).map((exit) => ({ legs: [...legs, exit], meters: sum }));
  };
  const waiting = goOn([start], 0);
  /** @type {Way[]} */
  const found = [];
  while (waiting.length > 0) {
    const nearest = waiting.reduce((a, b) => (b.meters < a.meters ? b : a));
    waiting.splice(waiting.indexOf(nearest), 1);
    const leg = nearest.legs[nearest.legs.length - 1];
    if (found.some(({ legs }) => isSame(legs[legs.length - 1], leg))) continue;
    found.push(nearest);
    waiting.push(...goOn(nearest.legs, nearest.meters));
  }
  return found;
}

/**
 * The shortest way to one street.
 *
 * @param {Streets} streets
 * @param {Leg} start
 * @param {Leg} goal
 * @returns {Leg[] | undefined} nothing when no road leads there
 */
export function findWay(streets, start, goal) {
  return findWays(streets, start).find(({ legs }) => isSame(legs[legs.length - 1], goal))?.legs;
}

import { MAT, Network } from "../roads/network.js";
import { TURN } from "../roads/route.js";
import { locate, survey } from "../roads/streets.js";
import { LANE, Surface } from "../roads/surface.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("../learning/lesson.js").Hole} Hole */
/** @typedef {import("../learning/lesson.js").Town} Town */

export const MOST_HOLES = 40;
export const MOST_BUSES = 6;

/**
 * A town the way it is saved and sent around: every road as a list of points.
 *
 * @typedef {object} Draft
 * @property {number[][]} roads x and y in turn, in quarter meters
 * @property {number[][]} holes x and y, in quarter meters
 * @property {number[][]} buses x and y, in quarter meters
 * @property {number} [mat] half the width of the mat in meters, if it isn't the usual one
 */

/**
 * Builds everything the cars need to know about a town.
 *
 * @param {Network} network
 * @param {Hole[]} holes
 * @param {Point[]} buses
 * @returns {Town}
 */
export function buildTown(network, holes, buses) {
  const streets = survey(network);
  return { streets, surface: new Surface(streets, network.mat), holes, buses };
}

/** Radius of a pothole in meters. */
const HOLE = 0.55;

/**
 * A spot beside the middle of a street. It lies on the same grid as the roads,
 * so it is still there after the town was saved.
 *
 * @param {import("../roads/streets.js").Street} street
 * @param {number} meters along the street
 * @param {number} left of the middle, in meters
 * @returns {Point}
 */
function beside({ line, length }, meters, left) {
  const k = Math.min(line.length - 2, Math.round((meters / length) * (line.length - 1)));
  const [a, b] = [line[k], line[k + 1]];
  const gap = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return {
    x: Math.round(4 * (a.x - ((b.y - a.y) / gap) * left)) / 4,
    y: Math.round(4 * (a.y + ((b.x - a.x) / gap) * left)) / 4,
  };
}

/**
 * Puts a pothole where somebody points, but so that a car has a chance to get
 * around it: on one side of the lane, and not in a junction.
 *
 * @param {import("../roads/streets.js").Streets} streets
 * @param {Point} spot
 * @param {readonly Hole[]} others
 * @returns {Hole | undefined} nothing when there is no road, or no room
 */
export function placeHole(streets, spot, others) {
  const found = locate(streets, spot);
  const margin = TURN + 9;
  const street = streets.streets[found.street];
  if (street === undefined || Math.abs(found.left) > LANE + 2 || street.length < 2 * margin + 1)
    return;
  const meters = Math.min(street.length - margin, Math.max(margin, found.meters));
  const middle = LANE / 2;
  const aside = Math.abs(found.left) - middle;
  const push = Math.min(1.15, Math.max(0.65, Math.abs(aside))) * (aside < 0 ? -1 : 1);
  const left = (found.left < 0 ? -1 : 1) * (middle + push);
  const hole = { ...beside(street, meters, left), radius: HOLE };
  // Two holes right after each other leave no way through.
  if (others.some((other) => Math.hypot(other.x - hole.x, other.y - hole.y) < 9)) return;
  return hole;
}

/**
 * Puts a danfo into the lane that somebody points at.
 *
 * @param {import("../roads/streets.js").Streets} streets
 * @param {Point} spot
 * @returns {Point | undefined} nothing when there is no road
 */
export function placeBus(streets, spot) {
  const { street, meters, left } = locate(streets, spot);
  if (streets.streets.length === 0 || Math.abs(left) > LANE + 3) return;
  return beside(streets.streets[street], meters, left < 0 ? -LANE / 2 : LANE / 2);
}

/**
 * @param {Network} network
 * @param {readonly Point[]} holes
 * @param {readonly Point[]} buses
 * @returns {Draft}
 */
export function toDraft(network, holes, buses) {
  /** @param {Point} point */
  const quarters = ({ x, y }) => [Math.round(x * 4), Math.round(y * 4)];
  return {
    roads: network.chains().map((chain) => chain.flatMap((id) => quarters(network.at(id)))),
    holes: holes.map(quarters),
    buses: buses.map(quarters),
    ...(network.mat === MAT ? {} : { mat: network.mat }),
  };
}

/** @param {Draft} draft */
export function fromDraft({ roads, holes, buses, mat }) {
  const network = Network.from(
    roads.map((road) => {
      /** @type {Point[]} */
      const line = [];
      for (let i = 0; i + 1 < road.length; i += 2)
        line.push({ x: road[i] / 4, y: road[i + 1] / 4 });
      return line;
    }),
    mat,
  );
  return {
    network,
    holes: holes.map(([x, y]) => ({ x: x / 4, y: y / 4, radius: HOLE })),
    buses: buses.map(([x, y]) => ({ x: x / 4, y: y / 4 })),
  };
}

import { Network } from "../roads/network.js";
import { toText } from "./link.js";
import { buildTown, placeBus, placeHole, toDraft } from "./plan.js";

/** @typedef {import("../geometry.js").Point} Point */

/**
 * @typedef {object} Sample
 * @property {string} title
 * @property {readonly (readonly number[])[]} roads x and y in turn, in meters
 * @property {readonly (readonly [number, number])[]} holes
 * @property {readonly (readonly [number, number])[]} buses
 */

/** @param {number} x @param {number} y @param {number} width @param {number} height */
function ring(x, y, width, height) {
  const points = [];
  for (let k = 0; k <= 60; k++) {
    const angle = (k / 60) * 2 * Math.PI;
    points.push(x + width * Math.cos(angle), y + height * Math.sin(angle));
  }
  return points;
}

/** Towns for people who don't want to start with an empty mat. */
export const SAMPLES = /** @type {const} */ ({
  ring: { title: "Ring road", roads: [ring(0, 0, 58, 44)], holes: [], buses: [] },
  village: {
    title: "Village",
    roads: [
      [-66, -20, -40, 8, -8, 2, 20, 18, 44, 6, 66, 22],
      [-8, 2, -2, -34, 22, -56, 46, -40, 44, 6],
      [-40, 8, -44, 40, -18, 62, 14, 50, 20, 18],
    ],
    holes: [
      [-24, 6],
      [34, -52],
      [-32, 56],
    ],
    buses: [],
  },
  city: {
    title: "City",
    roads: [
      ring(-4, 6, 53, 47),
      [-70, 0, -56, 2, -20, 11, 18, -8, 50, -4, 70, -4],
      [0, -66, 4, -36, 4, 0, -6, 40, -6, 66],
      [-62, -62, -38, -32],
      [30, 40, 62, 62],
    ],
    holes: [
      [-46, 32],
      [-20, 9],
      [6, -20],
      [-3, 32],
      [40, 34],
      [38, -26],
      [-30, -36],
      [26, -5],
      [-55, 14],
    ],
    buses: [
      [20, -35],
      [-20, 50],
    ],
  },
});

/** @param {keyof typeof SAMPLES} name */
export function sampleDraft(name) {
  const { roads, holes, buses } = SAMPLES[name];
  const network = new Network();
  for (const road of roads) {
    /** @type {Point[]} */
    const line = [];
    for (let i = 0; i < road.length; i += 2) line.push({ x: road[i], y: road[i + 1] });
    network.draw(line);
  }
  const { streets } = buildTown(network, [], []);
  /** @type {import("../learning/lesson.js").Hole[]} */
  const placed = [];
  for (const [x, y] of holes) {
    const hole = placeHole(streets, { x, y }, placed);
    if (hole !== undefined) placed.push(hole);
  }
  const parked = buses
    .map(([x, y]) => placeBus(streets, { x, y }))
    .filter((bus) => bus !== undefined);
  return toDraft(network, placed, parked);
}

/** True for a town that everybody has anyway. @param {import("./plan.js").Draft} draft */
export function isSample(draft) {
  const names = /** @type {(keyof typeof SAMPLES)[]} */ (Object.keys(SAMPLES));
  return names.some((name) => toText(sampleDraft(name)) === toText(draft));
}

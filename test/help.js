import { Network } from "../public/src/roads/network.js";
import { survey } from "../public/src/roads/streets.js";
import { buildTown } from "../public/src/town/plan.js";

/** @typedef {import("../public/src/geometry.js").Point} Point */

/**
 * A line through these corners, the way a finger would draw it.
 *
 * @param {...[number, number]} corners
 * @returns {Point[]}
 */
export function line(...corners) {
  const points = [];
  for (let i = 1; i < corners.length; i++) {
    const [[ax, ay], [bx, by]] = [corners[i - 1], corners[i]];
    for (let k = 0; k <= 30; k++) {
      points.push({ x: ax + ((bx - ax) * k) / 30, y: ay + ((by - ay) * k) / 30 });
    }
  }
  return points;
}

/** @param {number} radius */
export function ring(radius) {
  return Array.from({ length: 121 }, (_, i) => {
    const angle = (i / 120) * 2 * Math.PI;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  });
}

/** @param {...Point[]} strokes */
export function draw(...strokes) {
  const network = new Network();
  for (const stroke of strokes) network.draw(stroke);
  return network;
}

/** @param {...Point[]} strokes */
export function town(...strokes) {
  return buildTown(draw(...strokes), [], []);
}

/** How many junctions, dead ends and streets there are. @param {Network} network */
export function count(network) {
  const { streets, places } = survey(network);
  const arms = [...places.values()].map((place) => place.arms.length);
  return {
    streets: streets.length,
    junctions: arms.filter((number) => number > 2).length,
    deadEnds: arms.filter((number) => number === 1).length,
  };
}

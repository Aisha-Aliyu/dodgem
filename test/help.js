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

/**
 * Writes a map tile the way a map server does.
 *
 * @param {readonly { kind: string, line: readonly (readonly [number, number])[] }[]} roads
 *   with points from 0 to 1 across the tile, and down it
 * @param {string} [layer]
 */
export function tile(roads, layer = "transportation") {
  const SIZE = 4096;
  /** @param {number} value @returns {number[]} */
  const number = (value) => (value < 128 ? [value] : [(value % 128) + 128, ...number(value >> 7)]);
  /** @param {number} field @param {readonly number[]} bytes */
  const part = (field, bytes) => [...number(field * 8 + 2), ...number(bytes.length), ...bytes];
  /** @param {number} field @param {string} text */
  const text = (field, text) => part(field, [...new TextEncoder().encode(text)]);
  /** @param {number} value */
  const signed = (value) => number(value < 0 ? -2 * value - 1 : 2 * value);
  const kinds = [...new Set(roads.map(({ kind }) => kind))];
  const features = roads.map(({ kind, line }) => {
    let [x, y] = [0, 0];
    const steps = line.map((point) => {
      const [nextX, nextY] = point.map((share) => Math.round(share * SIZE));
      const step = [...signed(nextX - x), ...signed(nextY - y)];
      [x, y] = [nextX, nextY];
      return step;
    });
    const pen = [9, ...steps[0], ...number((steps.length - 1) * 8 + 2), ...steps.slice(1).flat()];
    const tags = [0, kinds.indexOf(kind)];
    // The number of the feature comes first. Nobody needs it.
    return [8, 77, ...part(2, tags), 24, 2, ...part(4, pen)];
  });
  return Uint8Array.from(
    part(3, [
      ...[120, 2],
      ...text(1, layer),
      ...features.flatMap((feature) => part(2, feature)),
      ...text(3, "class"),
      ...kinds.flatMap((kind) => part(4, text(1, kind))),
      ...[40, ...number(SIZE)],
    ]),
  );
}

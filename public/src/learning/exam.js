import { Random } from "../random.js";
import { Network } from "../roads/network.js";
import { buildTown, placeHole } from "../town/plan.js";
import { isPassed, prepare, take } from "./lesson.js";

/** @typedef {import("./lesson.js").Topic} Topic */
/** @typedef {import("./lesson.js").Report} Report */

/** The six exercises of the driving test, in the order they are taken. */
export const EXERCISES = /** @type {const} */ ([
  "bends",
  "junction",
  "red light",
  "dead end",
  "pothole",
  "danfo",
]);
/** Every exercise is driven ten times, from different places. */
export const DRIVES = 10;
/** One mistake in ten is forgiven. */
export const PASS_MARK = 9;

/** Drawn once, for the test only. Nobody can learn on these roads. */
const ROADS = [
  [
    -64, -50, -48, -12, -62, 26, -34, 58, 8, 42, 42, 60, 64, 28, 48, -8, 62, -44, 28, -62, -4, -46,
    -34, -64, -64, -50,
  ],
  [-55, 6, -20, -4, 18, 14, 54, 6],
  [18, 14, 10, -22],
  [-20, -4, -26, 34],
];
const HOLES = [
  [-57.6, 14.2],
  [-12, 49.4],
  [54, 46],
  [55.9, -31.2],
  [-17.4, -51.4],
  [36.4, 10.8],
];

/** The town where the test takes place. */
export function examTown() {
  const network = new Network();
  for (const road of ROADS) {
    const line = [];
    for (let i = 0; i < road.length; i += 2) line.push({ x: road[i], y: road[i + 1] });
    network.draw(line);
  }
  const town = buildTown(network, [], []);
  for (const [x, y] of HOLES) {
    const hole = placeHole(town.streets, { x, y }, town.holes);
    if (hole !== undefined) town.holes.push(hole);
  }
  return { network, town };
}

/**
 * One drive of the test. It is the same drive every time.
 *
 * @param {import("./lesson.js").Town} town
 * @param {Topic} topic
 * @param {number} drive from 0 to 9
 */
export function examLesson(town, topic, drive) {
  const random = new Random(EXERCISES.indexOf(topic) * 1000 + drive * 17 + 5);
  // Potholes only count in their own exercise, so every result has one reason.
  return prepare(topic === "pothole" ? town : { ...town, holes: [] }, topic, random);
}

/**
 * @param {Float32Array} weights
 * @returns {{ topic: Topic, reports: Report[], passed: number }[]}
 */
export function examine(weights) {
  const { town } = examTown();
  return EXERCISES.map((topic) => {
    const reports = Array.from({ length: DRIVES }, (_, i) =>
      take(weights, examLesson(town, topic, i)),
    );
    return { topic, reports, passed: reports.filter((report) => isPassed(topic, report)).length };
  });
}

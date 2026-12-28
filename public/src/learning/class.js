import { WEIGHTS } from "../cars/brain.js";
import { Random } from "../random.js";
import { isPassed, points, prepare, take } from "./lesson.js";

/** @typedef {import("./lesson.js").Town} Town */
/** @typedef {import("./lesson.js").Topic} Topic */

/** A lesson as a short note. The same note always gives the same lesson. */
/** @typedef {{ topic: Topic, seed: number }} Note */

/**
 * Lets some brains take some lessons.
 *
 * @param {Town} town
 * @param {readonly Note[]} notes
 * @param {Float32Array} brains the weights of all brains, one after the other
 * @returns {{ scores: Float32Array, passed: Uint8Array }} for every brain, one number per lesson
 */
export function teach(town, notes, brains) {
  const count = brains.length / WEIGHTS;
  const scores = new Float32Array(count * notes.length);
  const passed = new Uint8Array(count * notes.length);
  notes.forEach(({ topic, seed }, n) => {
    const lesson = prepare(town, topic, new Random(seed));
    for (let i = 0; i < count; i++) {
      const report = take(brains.subarray(i * WEIGHTS, (i + 1) * WEIGHTS), lesson);
      scores[i * notes.length + n] = points(report);
      passed[i * notes.length + n] = isPassed(topic, report) ? 1 : 0;
    }
  });
  return { scores, passed };
}

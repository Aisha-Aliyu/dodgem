import { WEIGHTS } from "../cars/brain.js";
import { Evolution, PUPILS } from "./evolution.js";

/** @typedef {import("./lesson.js").Topic} Topic */
/** @typedef {import("./class.js").Note} Note */
/** @typedef {import("../random.js").Random} Random */

/**
 * Somewhere to send brains to, so they can take lessons. In the browser these
 * are workers, in the tests it is a plain function.
 *
 * @typedef {(notes: Note[], brains: Float32Array) => Promise<{ scores: Float32Array, passed: Uint8Array }>} Classroom
 */

/**
 * After the first two lessons only the better half goes on, and after four only
 * the best quarter. Those are worth a closer look: they take eight more.
 */
const ROUNDS = [
  { lessons: 2, stay: PUPILS / 2 },
  { lessons: 2, stay: PUPILS / 4 },
  { lessons: 8, stay: PUPILS / 4 },
];

/** How fast the skills follow the latest lessons. Slower is smoother. */
const NEWS = 0.06;

/** Runs one generation after the other. */
export class School {
  evolution = new Evolution();
  /** How often the average of the class passes, by topic, from 0 to 1. @type {Map<Topic, number>} */
  skills = new Map();
  #random;
  #turn = 0;

  /** @param {Random} random */
  constructor(random) {
    this.#random = random;
  }

  /**
   * @param {readonly Topic[]} topics
   * @param {readonly Classroom[]} classrooms
   */
  async runGeneration(topics, classrooms) {
    const { evolution } = this;
    // The first pupil is the average itself.
    const brains = Array.from({ length: PUPILS }, (_, i) =>
      i === 0 ? evolution.average.slice() : evolution.invent(this.#random),
    );
    const totals = new Float64Array(PUPILS);
    let alive = brains.map((_, i) => i);
    for (const { lessons: count, stay } of ROUNDS) {
      const notes = Array.from({ length: count }, () => ({
        topic: this.#choose(topics),
        seed: Math.floor(this.#random.next() * 2 ** 32),
      }));
      // It takes every lesson, even when others are better, because it shows how far the class is.
      const pupils = alive.includes(0) ? alive : [0, ...alive];
      const { scores, passed } = await share(
        notes,
        pupils.map((i) => brains[i]),
        classrooms,
      );
      pupils.forEach((pupil, k) => {
        for (let n = 0; n < count; n++) {
          totals[pupil] += scores[k * count + n];
          if (pupil === 0) this.#mark(notes[n].topic, passed[k * count + n]);
        }
      });
      alive.sort((a, b) => totals[b] - totals[a]);
      for (const i of alive.slice(stay)) totals[i] = Number.NEGATIVE_INFINITY;
      alive = alive.slice(0, stay);
    }
    evolution.learn(brains, [...totals]);
  }

  /**
   * Every other lesson is the next topic in line. The ones in between are more
   * likely about something that the class is bad at.
   *
   * @param {readonly Topic[]} topics
   */
  #choose(topics) {
    const turn = this.#turn++;
    if (turn % 2 === 0) return topics[(turn / 2) % topics.length];
    const needs = topics.map((topic) => 1.1 - (this.skills.get(topic) ?? 0));
    let luck = this.#random.next() * needs.reduce((sum, need) => sum + need, 0);
    for (let i = 0; i < topics.length; i++) {
      luck -= needs[i];
      if (luck < 0) return topics[i];
    }
    return topics[0];
  }

  /** @param {Topic} topic @param {number} passed 1 or 0 */
  #mark(topic, passed) {
    const before = this.skills.get(topic) ?? 0;
    this.skills.set(topic, before + (passed - before) * NEWS);
  }
}

/**
 * Splits the brains between the classrooms and puts the answers back together.
 *
 * @param {Note[]} notes
 * @param {readonly Float32Array[]} brains
 * @param {readonly Classroom[]} classrooms
 */
async function share(notes, brains, classrooms) {
  const size = Math.ceil(brains.length / classrooms.length);
  const answers = await Promise.all(
    classrooms.map((classroom, i) => {
      const group = brains.slice(i * size, (i + 1) * size);
      const weights = new Float32Array(group.length * WEIGHTS);
      group.forEach((brain, k) => {
        weights.set(brain, k * WEIGHTS);
      });
      return classroom(notes, weights);
    }),
  );
  const scores = new Float32Array(brains.length * notes.length);
  const passed = new Uint8Array(brains.length * notes.length);
  answers.forEach((answer, i) => {
    scores.set(answer.scores, i * size * notes.length);
    passed.set(answer.passed, i * size * notes.length);
  });
  return { scores, passed };
}

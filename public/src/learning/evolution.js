import { WEIGHTS } from "../cars/brain.js";

/** @typedef {import("../random.js").Random} Random */

/** Brains in one generation. */
export const PUPILS = 64;
/** The best ones, who pass on what they know. */
const BEST = 8;
/** How much of the old average stays when the best ones have their say. */
const MEMORY = 0.3;
/** Brains never become completely alike, or nobody would find anything new. */
const CURIOSITY = 0.035;

/**
 * Learning without a teacher. Every generation, 64 different brains take the
 * same lessons. The next generation is spread around the average of the best
 * eight: widely where those eight disagree, narrowly where they agree. This is
 * called the cross-entropy method.
 */
export class Evolution {
  generation = 0;
  /** The average of the best brains so far. */
  average = new Float32Array(WEIGHTS);
  /** How different the next brains will be, for every weight. */
  spread = new Float32Array(WEIGHTS).fill(1);

  /**
   * A new brain, like the good ones but not the same.
   *
   * @param {Random} random
   */
  invent(random) {
    return this.average.map((weight, i) => weight + this.spread[i] * random.normal());
  }

  /**
   * @param {readonly Float32Array[]} brains
   * @param {readonly number[]} scores
   */
  learn(brains, scores) {
    const best = scores
      .map((score, i) => ({ score, brain: brains[i] }))
      .sort((a, b) => b.score - a.score)
      .slice(0, BEST)
      .map(({ brain }) => brain);
    for (let i = 0; i < WEIGHTS; i++) {
      const average = best.reduce((sum, brain) => sum + brain[i], 0) / BEST;
      const variance = best.reduce((sum, brain) => sum + (brain[i] - average) ** 2, 0) / BEST;
      const spread = Math.sqrt(variance) + CURIOSITY;
      this.average[i] = MEMORY * this.average[i] + (1 - MEMORY) * average;
      this.spread[i] = MEMORY * this.spread[i] + (1 - MEMORY) * spread;
    }
    this.generation++;
  }
}

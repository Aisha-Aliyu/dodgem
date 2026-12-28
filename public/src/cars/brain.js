import { SENSES } from "./eyes.js";

/** Neurons between the senses and the hands. */
export const HIDDEN = 8;
/** Every connection has a weight. Every neuron has one more, its bias. */
export const WEIGHTS = (SENSES + 1) * HIDDEN + (HIDDEN + 1) * 2;

/**
 * A small neural network. It gets what the car senses and answers with the
 * steering wheel and the pedal. Everything it knows is in its weights.
 */
export class Brain {
  /** @param {Float32Array} weights */
  constructor(weights) {
    this.weights = weights;
    this.hidden = new Float32Array(HIDDEN);
    /** From -1, right, to 1, left. */
    this.wheel = 0;
    /** From -1, brake, to 1, throttle. */
    this.pedal = 0;
  }

  /** @param {Float32Array} senses */
  think(senses) {
    const { weights, hidden } = this;
    let w = 0;
    for (let h = 0; h < HIDDEN; h++) {
      let sum = weights[w++];
      for (let s = 0; s < SENSES; s++) sum += weights[w++] * senses[s];
      hidden[h] = Math.tanh(sum);
    }
    let wheel = weights[w++];
    for (let h = 0; h < HIDDEN; h++) wheel += weights[w++] * hidden[h];
    let pedal = weights[w++];
    for (let h = 0; h < HIDDEN; h++) pedal += weights[w++] * hidden[h];
    this.wheel = Math.tanh(wheel);
    this.pedal = Math.tanh(pedal);
  }
}

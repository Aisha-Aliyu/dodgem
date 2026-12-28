import { HIDDEN } from "../cars/brain.js";
import { BEAMS, SENSES } from "../cars/eyes.js";

/** @typedef {import("../cars/brain.js").Brain} Brain */

const INK = "#16201c";
const QUIET = "#55615b";
const MORE = "29, 107, 82";
const LESS = "200, 80, 26";

/** What the inputs are, with the number of neurons that each has. */
const INPUTS = /** @type {const} */ ([
  ["9 beams", BEAMS.length],
  ["Speed", 1],
  ["Satnav", 2],
  ["Stop", 1],
  ["Pothole", 2],
]);

/** Draws the neural network of a car while it thinks. */
export class BrainView {
  #canvas;
  #pen;
  #isSmall;

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {boolean} [isSmall] there is only room for the names of what comes out
   */
  constructor(canvas, isSmall = false) {
    this.#canvas = canvas;
    this.#isSmall = isSmall;
    this.#pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  }

  clear() {
    this.#pen.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }

  /**
   * @param {Brain} brain
   * @param {Float32Array} senses
   */
  draw(brain, senses) {
    this.clear();
    const pen = this.#pen;
    const { height } = this.#canvas;
    const [left, middle, right, size] = this.#isSmall ? [16, 180, 318, 46] : [128, 330, 512, 23];
    /** @type {{ x: number, y: number }[]} */
    const inputs = [];
    let y = 14;
    pen.font = `650 ${size}px "Overpass", Arial, sans-serif`;
    pen.textBaseline = "middle";
    pen.textAlign = "right";
    pen.fillStyle = QUIET;
    for (const [name, count] of INPUTS) {
      const top = y;
      for (let i = 0; i < count; i++, y += 17) inputs.push({ x: left, y });
      if (!this.#isSmall) pen.fillText(name, left - 18, (top + y - 17) / 2 + 2);
      y += 8;
    }
    const hidden = Array.from({ length: HIDDEN }, (_, i) => ({
      x: middle,
      y: 22 + (i * (height - 44)) / (HIDDEN - 1),
    }));
    const outputs = [
      { x: right, y: height * 0.32 },
      { x: right, y: height * 0.68 },
    ];

    // The weights lie in the same order as in the brain: a bias first, then one for each connection.
    let w = 0;
    for (const to of hidden) {
      w++;
      inputs.forEach((from, s) => {
        this.#connect(from, to, brain.weights[w + s] * senses[s]);
      });
      w += SENSES;
    }
    for (const to of outputs) {
      w++;
      hidden.forEach((from, h) => {
        this.#connect(from, to, brain.weights[w + h] * brain.hidden[h]);
      });
      w += HIDDEN;
    }
    inputs.forEach((spot, i) => {
      this.#neuron(spot, senses[i], 6.5);
    });
    hidden.forEach((spot, i) => {
      this.#neuron(spot, brain.hidden[i], 10);
    });
    this.#neuron(outputs[0], brain.wheel, 15);
    this.#neuron(outputs[1], brain.pedal, 15);
    pen.textAlign = "left";
    pen.fillStyle = INK;
    const { wheel, pedal } = brain;
    pen.fillText(
      wheel > 0.12 ? "Left" : wheel < -0.12 ? "Right" : "Straight",
      right + 26,
      outputs[0].y + 2,
    );
    pen.fillText(
      pedal > 0.05 ? "Faster" : pedal < -0.05 ? "Brake" : "Roll",
      right + 26,
      outputs[1].y + 2,
    );
  }

  /**
   * @param {{ x: number, y: number }} from
   * @param {{ x: number, y: number }} to
   * @param {number} signal
   */
  #connect(from, to, signal) {
    const strength = Math.min(1, Math.abs(signal));
    if (strength < 0.04) return;
    const pen = this.#pen;
    pen.beginPath();
    pen.moveTo(from.x, from.y);
    pen.lineTo(to.x, to.y);
    pen.lineWidth = 0.6 + 3.4 * strength;
    pen.strokeStyle = `rgba(${signal > 0 ? MORE : LESS}, ${0.12 + 0.6 * strength})`;
    pen.stroke();
  }

  /**
   * @param {{ x: number, y: number }} spot
   * @param {number} value
   * @param {number} radius
   */
  #neuron({ x, y }, value, radius) {
    const pen = this.#pen;
    pen.beginPath();
    pen.arc(x, y, radius, 0, 2 * Math.PI);
    pen.fillStyle = "#fbfbf9";
    pen.fill();
    pen.fillStyle = `rgba(${value > 0 ? MORE : LESS}, ${Math.min(1, Math.abs(value))})`;
    pen.fill();
    pen.lineWidth = 1.5;
    pen.strokeStyle = "#8d9892";
    pen.stroke();
  }
}

/**
 * A car that somebody can drive.
 *
 * @typedef {object} Model
 * @property {string} name
 * @property {string} title for a sentence
 * @property {"car" | "danfo" | "keke"} shape
 * @property {string} color
 * @property {number} stars that it takes to get it
 * @property {readonly [number, number, number]} lamps how far back, to the side and up they are
 */

const CAR_LAMPS = /** @type {const} */ ([2.22, 0.62, 0.92]);

/** @type {readonly Model[]} */
export const MODELS = [
  { name: "Red", title: "the red car", shape: "car", color: "#d23b2e", stars: 0, lamps: CAR_LAMPS },
  {
    name: "White",
    title: "the white car",
    shape: "car",
    color: "#f5f3ee",
    stars: 0,
    lamps: CAR_LAMPS,
  },
  {
    name: "Blue",
    title: "the blue car",
    shape: "car",
    color: "#2c67b0",
    stars: 3,
    lamps: CAR_LAMPS,
  },
  {
    name: "Orange",
    title: "the orange car",
    shape: "car",
    color: "#e8762c",
    stars: 6,
    lamps: CAR_LAMPS,
  },
  {
    name: "Black",
    title: "the black car",
    shape: "car",
    color: "#31343a",
    stars: 10,
    lamps: CAR_LAMPS,
  },
  {
    name: "Keke",
    title: "the keke",
    shape: "keke",
    color: "#f2b600",
    stars: 15,
    lamps: [1.76, 0.62, 0.99],
  },
  {
    name: "Danfo",
    title: "the danfo",
    shape: "danfo",
    color: "#f2b600",
    stars: 24,
    lamps: [2.42, 0.65, 0.91],
  },
  {
    name: "Gold",
    title: "the golden car",
    shape: "car",
    color: "#d9a514",
    stars: 40,
    lamps: CAR_LAMPS,
  },
];

/** The next car to get, or nothing when somebody has them all. @param {number} stars */
export function nextModel(stars) {
  return MODELS.find((model) => model.stars > stars);
}

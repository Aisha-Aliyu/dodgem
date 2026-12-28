import { WEIGHTS } from "./cars/brain.js";
import { fromText, toText } from "./town/link.js";

/** @typedef {import("./town/plan.js").Draft} Draft */

/**
 * What stays when the page is closed. It never leaves the browser.
 *
 * @typedef {object} Memory
 * @property {Draft} draft
 * @property {{ average: Float32Array, spread: Float32Array, generation: number }} brain
 * @property {Record<string, number>} skills
 * @property {boolean} hasLicense
 */

const KEY = "dodgem 1";

/** @param {Memory} memory */
export function save({ draft, brain, skills, hasLicense }) {
  const { average, spread, generation } = brain;
  /** @param {Float32Array} numbers */
  const short = (numbers) => Array.from(numbers, (value) => Math.round(value * 10_000) / 10_000);
  const text = JSON.stringify({
    town: toText(draft),
    average: short(average),
    spread: short(spread),
    generation,
    skills,
    hasLicense,
  });
  try {
    localStorage.setItem(KEY, text);
  } catch {
    // Private windows can refuse. Then the cars just start from zero next time.
  }
}

/** @returns {Memory | undefined} */
export function load() {
  try {
    const { town, average, spread, generation, skills, hasLicense } = JSON.parse(
      localStorage.getItem(KEY) ?? "",
    );
    const draft = fromText(town);
    if (
      draft === undefined ||
      !isBrain(average) ||
      !isBrain(spread) ||
      !Number.isInteger(generation)
    )
      return undefined;
    /** @type {Record<string, number>} */
    const known = {};
    for (const [topic, share] of Object.entries(skills))
      known[topic] = Math.min(1, Math.max(0, Number(share) || 0));
    return {
      draft,
      brain: { average: Float32Array.from(average), spread: Float32Array.from(spread), generation },
      skills: known,
      hasLicense: hasLicense === true,
    };
  } catch {
    return undefined;
  }
}

/** @param {unknown} numbers */
function isBrain(numbers) {
  return Array.isArray(numbers) && numbers.length === WEIGHTS && numbers.every(Number.isFinite);
}

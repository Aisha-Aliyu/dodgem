import { WEIGHTS } from "./cars/brain.js";
import { fromText, toText } from "./town/link.js";

/** @typedef {import("./town/plan.js").Draft} Draft */

/**
 * What the cars have learned.
 *
 * @typedef {object} Knowledge
 * @property {{ average: Float32Array, spread: Float32Array, generation: number }} brain
 * @property {Record<string, number>} skills
 * @property {boolean} hasLicense
 */

const KEY = "dodgem 1";
/** Undo still works tomorrow, but not all the way back to the first road. */
const STEPS_BACK = 5;

/** What this tab read or wrote last. @type {string | null} */
let known = null;

/**
 * Keeps everything for the next visit. It never leaves the browser.
 *
 * @param {{ draft: Draft, history: readonly Draft[] }} town
 * @param {Knowledge} knowledge
 */
export function save({ draft, history }, { brain, skills, hasLicense }) {
  const { average, spread, generation } = brain;
  /** @param {Float32Array} numbers */
  const short = (numbers) => Array.from(numbers, (value) => Math.round(value * 10_000) / 10_000);
  const text = JSON.stringify({
    town: toText(draft),
    before: history.slice(-STEPS_BACK).map(toText),
    average: short(average),
    spread: short(spread),
    generation,
    skills,
    hasLicense,
  });
  try {
    localStorage.setItem(KEY, text);
    known = text;
  } catch {
    // Private windows can refuse. Then the cars just start from zero next time.
  }
}

/** True when another tab has saved something that this one doesn't know about. */
export function isOutdated() {
  try {
    const text = localStorage.getItem(KEY);
    return text !== null && text !== known;
  } catch {
    return false;
  }
}

/**
 * Reads what is left of the last visit. A town that can't be read doesn't make
 * the cars forget anything, and the other way around.
 *
 * @returns {{ draft?: Draft, history: Draft[], knowledge?: Knowledge }}
 */
export function load() {
  /** @type {Record<string, unknown>} */
  let memory = {};
  try {
    known = localStorage.getItem(KEY);
    memory = Object(JSON.parse(known ?? "{}"));
  } catch {
    // Nothing there, or nothing that makes sense.
  }
  const { town, before, average, spread, generation, skills, hasLicense } = memory;
  const history = (Array.isArray(before) ? before : [])
    .map(read)
    .filter((one) => one !== undefined);
  /** @type {Record<string, number>} */
  const shares = {};
  for (const [topic, share] of Object.entries(Object(skills)))
    shares[topic] = Math.min(1, Math.max(0, Number(share) || 0));
  const isUsable = isBrain(average) && isBrain(spread) && Number.isInteger(generation);
  return {
    draft: read(town),
    history,
    knowledge: isUsable
      ? {
          brain: {
            average: Float32Array.from(average),
            spread: Float32Array.from(spread),
            generation: Number(generation),
          },
          skills: shares,
          hasLicense: hasLicense === true,
        }
      : undefined,
  };
}

/** @param {unknown} town */
function read(town) {
  return typeof town === "string" ? fromText(town) : undefined;
}

/** @param {unknown} numbers @returns {numbers is number[]} */
function isBrain(numbers) {
  return Array.isArray(numbers) && numbers.length === WEIGHTS && numbers.every(Number.isFinite);
}

/** A town that somebody wants to keep. @typedef {{ name: string, town: string, isReal?: boolean }} SavedTown */

/**
 * What somebody has reached in the game.
 *
 * @typedef {object} Profile
 * @property {number} stars
 * @property {number} trips
 * @property {number} model index of their car
 * @property {string} seat where the camera is
 * @property {boolean} isLoud
 */

const TOWNS = "dodgem towns";
const PROFILE = "dodgem player";
const MOST_TOWNS = 40;

/** @param {string} key @returns {unknown} */
function fetchJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** @param {string} key @param {unknown} value */
function storeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The same as above: a private window.
  }
}

/** @returns {SavedTown[]} the newest one first */
export function loadTowns() {
  const towns = fetchJson(TOWNS);
  if (!Array.isArray(towns)) return [];
  return towns.flatMap((one) => {
    if (typeof one?.name !== "string" || read(one.town) === undefined) return [];
    return [{ name: one.name.slice(0, 40), town: one.town, isReal: one.isReal === true }];
  });
}

/** @param {readonly SavedTown[]} towns */
export function saveTowns(towns) {
  storeJson(TOWNS, towns.slice(0, MOST_TOWNS));
}

/** @returns {Profile} */
export function loadProfile() {
  const saved = Object(fetchJson(PROFILE));
  /** @param {unknown} value */
  const count = (value) => (Number.isInteger(value) && Number(value) > 0 ? Number(value) : 0);
  return {
    stars: count(saved.stars),
    trips: count(saved.trips),
    model: count(saved.model),
    seat: typeof saved.seat === "string" ? saved.seat : "inside",
    isLoud: saved.isLoud !== false,
  };
}

/** @param {Profile} profile */
export function saveProfile(profile) {
  storeJson(PROFILE, profile);
}

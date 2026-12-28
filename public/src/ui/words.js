import { nextModel } from "../game/garage.js";
import { DRIVES, PASS_MARK } from "../learning/exam.js";

/** @typedef {import("../learning/lesson.js").Topic} Topic */
/** @typedef {import("../town/editor.js").Tool} Tool */
/** @typedef {ReturnType<typeof import("../learning/exam.js").examine>} Results */

/** What the six things to learn are called. */
export const NAMES = /** @type {const} */ ({
  bends: "Bends",
  junction: "Junctions",
  "red light": "Red lights",
  "dead end": "Dead ends",
  pothole: "Potholes",
  danfo: "Danfos",
});

/** Something to add to a town, and the tool for it. @typedef {{ label: string, tool: Tool }} Wish */

const WISHES = /** @type {Record<Topic, Wish>} */ ({
  bends: { label: "Draw some bends", tool: "road" },
  junction: { label: "Draw a crossing road", tool: "road" },
  "red light": { label: "Draw a crossing road", tool: "road" },
  "dead end": { label: "Draw a dead end", tool: "road" },
  pothole: { label: "Add potholes", tool: "hole" },
  danfo: { label: "Add a danfo", tool: "bus" },
});

/** What each tool does. */
export const HINTS = /** @type {Record<Tool, string>} */ ({
  road: "Draw a road. Where it touches another one, you get a junction.",
  hole: "Tap a road to add a pothole. Tap a pothole to fill it in.",
  bus: "Tap a road to add a danfo. It will stop wherever it likes.",
  erase: "Rub out the roads you don't want.",
});

/** What somebody hears when they make a mistake. */
export const SHOUTS = /** @type {const} */ ({
  "red light": "Red light!",
  crash: "Crash!",
  pothole: "Pothole!",
  "wrong side": "Wrong side!",
});

/**
 * How a trip went.
 *
 * @param {{ mistakes: readonly (keyof typeof SHOUTS)[], seconds: number, stars: number }} trip
 */
export function tripReport({ mistakes, seconds, stars }) {
  const names = [...new Set(mistakes)];
  const isLate = seconds < 0;
  const late = Math.ceil(-seconds);
  return {
    title: ["", "You got there", "Good drive", "Perfect drive"][stars],
    lines: [
      mistakes.length === 0
        ? "No mistakes"
        : `${mistakes.length} ${mistakes.length === 1 ? "mistake" : "mistakes"}: ${names.join(", ")}`,
      isLate ? `${late} ${late === 1 ? "second" : "seconds"} too late` : "In time",
    ],
  };
}

/**
 * What a trip changed in the garage, or how far it is to the next car.
 *
 * @param {readonly import("../game/garage.js").Model[]} unlocked
 * @param {number} stars
 */
export function garageNews(unlocked, stars) {
  if (unlocked.length > 0)
    return `New in your garage: ${unlocked.map(({ title }) => title).join(" and ")}`;
  const next = nextModel(stars);
  if (next === undefined) return "You have every car there is";
  const left = next.stars - stars;
  return `${left} more ${left === 1 ? "star" : "stars"} for ${next.title}`;
}

/** @param {Topic} topic */
const lower = (topic) => NAMES[topic].toLowerCase();

/** @param {readonly Topic[]} topics */
function list(topics) {
  const names = topics.map(lower);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * One sentence about how the class is doing.
 *
 * @param {ReadonlyMap<Topic, number>} skills
 * @param {readonly Topic[]} topics
 * @param {number} generation
 */
export function news(skills, topics, generation) {
  if (topics.length === 0) return "There are no roads yet. Draw one, and the cars will come.";
  if (generation < 4) return "These cars know nothing yet. Watch them learn to drive.";
  const known = topics.map((topic) => ({ topic, share: skills.get(topic) ?? 0 }));
  const good = known.filter(({ share }) => share > 0.8).map(({ topic }) => topic);
  if (good.length === topics.length) return "They look ready for the driving test.";
  const worst = known.reduce((a, b) => (b.share < a.share ? b : a));
  if (good.length > 3) return `They can do almost everything. Next: ${lower(worst.topic)}.`;
  if (good.length > 0) return `They can do ${list(good)}. Next: ${lower(worst.topic)}.`;
  return known.some(({ share }) => share > 0.3)
    ? "Some of them stay on the road now."
    : "They still drive off the road all the time.";
}

/**
 * The result of the test in two sentences, and what would help.
 *
 * @param {Results} results
 * @param {ReadonlyMap<Topic, number>} skills how well they do at home, for everything that
 *   their own town can teach
 * @returns {{ text: string, wish?: Wish }}
 */
export function verdict(results, skills) {
  const failed = results.filter(({ passed }) => passed < PASS_MARK).map(({ topic }) => topic);
  if (failed.length === 0) return { text: "They passed! The L signs can come off." };
  const unknown = failed.filter((topic) => !skills.has(topic));
  if (unknown.length > 0) {
    const text = `Failed. Your town has no ${list(unknown)}, so they never learned that.`;
    return { text, wish: WISHES[unknown[0]] };
  }
  if (failed.every((topic) => (skills.get(topic) ?? 0) > 0.75)) {
    const text = `Failed at ${list(failed)}. At home they can do it, but these roads are new to them.`;
    return { text, wish: { label: "Draw more roads", tool: "road" } };
  }
  if (failed.length === results.length) {
    return { text: "They failed everything. They need a lot more practice." };
  }
  return { text: `Failed at ${list(failed)}. They need more practice.` };
}

/** What went wrong in a drive. */
const MISTAKES = /** @type {const} */ ({
  "": "drove too slowly",
  "off the road": "drove off the road",
  "hit a car": "hit another car",
  "ran a red light": "ran a red light",
  lost: "went the wrong way",
  stuck: "got stuck",
});

/**
 * @param {Topic} topic
 * @param {import("../learning/lesson.js").Report} report
 * @param {boolean} isPassed
 */
export function outcome(topic, report, isPassed) {
  if (isPassed) return "passed";
  if (report.mistake === "" && topic === "pothole" && report.holes > 0) return "hit a pothole";
  return MISTAKES[report.mistake];
}

/** @param {Topic} topic @param {number} drive */
export function driveName(topic, drive) {
  return `${NAMES[topic]}, drive ${drive + 1} of ${DRIVES}`;
}

/** What somebody sees who rides along. @param {import("../town/traffic.js").Learner} learner */
export function scenery({ state, mistake, redLight, eyes, car }) {
  if (state === "crashed") return `This car ${MISTAKES[mistake]}.`;
  if (redLight < 30) return "The light in front is red.";
  if (eyes.pothole > 0.2) return "Pothole ahead.";
  if (eyes.stop < 14) return "Somebody is in front.";
  if (Math.abs(car.steering) > 0.12) return `Turning ${car.steering > 0 ? "left" : "right"}.`;
  return "The road is clear.";
}

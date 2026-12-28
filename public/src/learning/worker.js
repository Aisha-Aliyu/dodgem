import { buildTown, fromDraft } from "../town/plan.js";
import { teach } from "./class.js";
import { examine } from "./exam.js";

/** @typedef {import("./lesson.js").Town} Town */

// A few towns, because lessons for the old one can still be on their way when a new one arrives.
/** @type {Map<number, Town>} */
const towns = new Map();

self.addEventListener("message", ({ data }) => {
  const { id, kind, version } = data;
  if (kind === "town") {
    const { network, holes, buses } = fromDraft(data.draft);
    towns.set(version, buildTown(network, holes, buses));
    towns.delete(version - 2);
  } else if (kind === "lessons") {
    const town = towns.get(version);
    if (town === undefined) throw new Error("These lessons are for a town I don't know.");
    self.postMessage({ id, answer: teach(town, data.notes, data.brains) });
  } else if (kind === "exam") {
    self.postMessage({ id, answer: examine(data.weights) });
  }
});

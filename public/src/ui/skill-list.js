import { EXERCISES } from "../learning/exam.js";
import { make, say } from "./dom.js";
import { NAMES } from "./words.js";

/** @typedef {import("../learning/lesson.js").Topic} Topic */

/** One bar for each of the six things that a car has to learn. */
export class SkillList {
  /** @type {Map<Topic, { item: HTMLElement, note: HTMLElement, bar: HTMLElement }>} */
  #rows = new Map();

  /** @param {HTMLElement} list */
  constructor(list) {
    for (const topic of EXERCISES) {
      const item = make("li", "");
      const note = make("span", "note");
      const bar = make("span", "bar");
      item.append(make("span", "name", NAMES[topic]), note, bar);
      list.append(item);
      this.#rows.set(topic, { item, note, bar });
    }
  }

  /**
   * @param {ReadonlyMap<Topic, number>} skills
   * @param {readonly Topic[]} topics what the roads of this town can teach
   */
  show(skills, topics) {
    for (const [topic, { item, note, bar }] of this.#rows) {
      const isHere = topics.includes(topic);
      const share = skills.get(topic) ?? 0;
      item.classList.toggle("none", !isHere);
      say(note, isHere ? `${Math.round(share * 100)}%` : "none here");
      bar.style.setProperty("--share", isHere ? share.toFixed(3) : "0");
    }
  }
}

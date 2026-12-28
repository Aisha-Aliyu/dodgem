import { DRIVES, EXERCISES, PASS_MARK } from "../learning/exam.js";
import { isPassed } from "../learning/lesson.js";
import { make, say } from "./dom.js";
import { NAMES } from "./words.js";

/** @typedef {import("../learning/lesson.js").Topic} Topic */
/** @typedef {ReturnType<typeof import("../learning/exam.js").examine>} Results */

/** The result of a driving test: six exercises with ten marks each. */
export class TestSheet {
  /** @type {Map<Topic, { button: HTMLElement, result: HTMLElement, marks: HTMLElement[] }>} */
  #rows = new Map();

  /**
   * @param {HTMLElement} list
   * @param {(topic: Topic) => void} watch somebody wants to see this exercise
   */
  constructor(list, watch) {
    for (const topic of EXERCISES) {
      const item = make("li", "");
      const button = make("button", "exercise");
      button.setAttribute("type", "button");
      const result = make("span", "note");
      const row = make("span", "marks");
      row.setAttribute("aria-hidden", "true");
      const marks = Array.from({ length: DRIVES }, () => make("i", ""));
      row.append(...marks);
      button.append(make("span", "name", NAMES[topic]), result, row);
      button.addEventListener("click", () => watch(topic));
      item.append(button);
      list.append(item);
      this.#rows.set(topic, { button, result, marks });
    }
    this.clear();
  }

  clear() {
    for (const { button, result, marks } of this.#rows.values()) {
      button.className = "exercise";
      say(result, "");
      for (const mark of marks) mark.className = "";
    }
  }

  /** @param {Results} results */
  show(results) {
    for (const { topic, reports, passed } of results) {
      const row = this.#rows.get(topic);
      if (row === undefined) continue;
      row.button.classList.toggle("passed", passed >= PASS_MARK);
      row.button.classList.toggle("failed", passed < PASS_MARK);
      say(row.result, `${passed} of ${DRIVES}`);
      reports.forEach((report, i) => {
        row.marks[i].className = isPassed(topic, report) ? "good" : "bad";
      });
    }
  }

  /**
   * Marks the drive that is on the screen right now.
   *
   * @param {Topic} topic
   * @param {number} drive
   */
  point(topic, drive) {
    for (const [name, { button, marks }] of this.#rows) {
      button.classList.toggle("is-shown", name === topic);
      marks.forEach((mark, i) => {
        mark.classList.toggle("is-shown", name === topic && i === drive);
      });
    }
  }
}

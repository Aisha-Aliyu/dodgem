import { DRIVES, examLesson, examTown, PASS_MARK } from "../learning/exam.js";
import { isPassed } from "../learning/lesson.js";
import { Replay } from "../town/replay.js";
import { find, findButton, say } from "./dom.js";
import { TestSheet } from "./test-sheet.js";
import { driveName, outcome, verdict } from "./words.js";

/** @typedef {import("../learning/lesson.js").Town} Town */
/** @typedef {import("../learning/lesson.js").Topic} Topic */
/** @typedef {import("../town/editor.js").Tool} Tool */
/** @typedef {ReturnType<typeof import("../learning/exam.js").examine>} Results */

/** Seconds between the end of a drive and the next one. */
const BREAK = 1.8;

/** The driving test: the marks, and every drive to look at. */
export class TestPanel {
  /** The drive that is on the screen. @type {Replay | undefined} */
  replay;
  /** The roads for the test, once they are needed. @type {Town | undefined} */
  #town;
  #sheet = new TestSheet(find("[data-sheet]"), (topic) => this.watch(topic));
  #verdict = find("[data-verdict]");
  #caption = find("[data-caption]");
  #fix = findButton("[data-fix]");
  #show;
  /** @type {Results | undefined} */
  #results;
  #weights = new Float32Array();
  /** @type {{ topic: Topic, drive: number }[]} */
  #queue = [];
  /** @type {Tool} */
  #tool = "road";
  /** How many tests there were. */
  #count = 0;

  /**
   * @param {(town: Town) => void} show puts the roads of the test on the mat
   * @param {(tool: Tool) => void} improve somebody wants to add what is missing in the town
   */
  constructor(show, improve) {
    this.#show = show;
    this.#fix.addEventListener("click", () => improve(this.#tool));
  }

  /**
   * @param {Float32Array} weights
   * @param {Promise<Results>} exam
   * @param {ReadonlyMap<Topic, number>} skills how well they do on their own roads
   * @returns {Promise<boolean>} whether they passed
   */
  async take(weights, exam, skills) {
    const count = ++this.#count;
    this.#weights = weights.slice();
    this.#results = undefined;
    this.#sheet.clear();
    this.#fix.hidden = true;
    say(this.#verdict, "Ten drives for every exercise, on roads these cars have never seen.");
    this.watch("bends");
    const results = await exam;
    // Somebody left, came back and started another test before this one was over.
    if (count !== this.#count) return false;
    this.#results = results;
    this.#sheet.show(results);
    const { text, wish } = verdict(results, skills);
    say(this.#verdict, text);
    this.#fix.hidden = wish === undefined;
    if (wish !== undefined) {
      say(this.#fix, wish.label);
      this.#tool = wish.tool;
    }
    // Failed drives are the interesting ones.
    const worst = results.reduce((a, b) => (b.passed < a.passed ? b : a));
    this.watch(worst.passed < DRIVES ? worst.topic : "danfo");
    return results.every(({ passed }) => passed >= PASS_MARK);
  }

  /**
   * Shows the drives of one exercise, the failed ones first.
   *
   * @param {Topic} topic
   */
  watch(topic) {
    const drives = Array.from({ length: DRIVES }, (_, drive) => ({ topic, drive }));
    /** @param {{ drive: number }} one */
    const rank = ({ drive }) => (this.#didPass(topic, drive) ? 1 : 0);
    this.#queue = drives.sort((a, b) => rank(a) - rank(b));
    this.#start();
  }

  /** Goes on to the next drive when this one is over. */
  move() {
    const { replay } = this;
    if (replay === undefined || !replay.isOver) return;
    const [{ topic, drive }] = this.#queue;
    say(
      this.#caption,
      `${driveName(topic, drive)}: ${outcome(topic, replay.report, isPassed(topic, replay.report))}`,
    );
    if (replay.over < BREAK) return;
    this.#queue.push(
      .../** @type {[{ topic: Topic, drive: number }]} */ (this.#queue.splice(0, 1)),
    );
    this.#start();
  }

  #start() {
    const [{ topic, drive }] = this.#queue;
    this.#town ??= examTown().town;
    const lesson = examLesson(this.#town, topic, drive);
    this.replay = new Replay(lesson, this.#weights);
    this.#sheet.point(topic, drive);
    say(this.#caption, driveName(topic, drive));
    this.#show(topic === "pothole" ? this.#town : { ...this.#town, holes: [] });
  }

  /** @param {Topic} topic @param {number} drive */
  #didPass(topic, drive) {
    const reports = this.#results?.find((result) => result.topic === topic)?.reports;
    return reports === undefined || isPassed(topic, reports[drive]);
  }
}

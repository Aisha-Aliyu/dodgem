import { BrainView } from "./brain-view.js";
import { find, say } from "./dom.js";
import { scenery } from "./words.js";

/** @typedef {import("../town/traffic.js").Traffic} Traffic */
/** @typedef {import("../town/traffic.js").Learner} Learner */

/** Milliseconds that a sentence stays, so there is time to read it. */
const READING_TIME = 900;

/** Rides along in one of the cars and shows what it thinks. */
export class RidePanel {
  /** @type {Learner | undefined} */
  rider;
  #title = find("[data-ride-title]");
  #speed = find("[data-ride-speed]");
  #brain = new BrainView(/** @type {HTMLCanvasElement} */ (find("[data-brain]")));
  #changeAt = 0;

  /**
   * Gets into the car that has driven furthest, or into the one after this.
   *
   * @param {Traffic} traffic
   */
  next(traffic) {
    const cars = traffic.learners
      .filter(({ state }) => state === "driving")
      .sort((a, b) => b.meters - a.meters);
    const seat = this.rider === undefined ? -1 : cars.indexOf(this.rider);
    this.rider = cars[(seat + 1) % cars.length];
    this.#changeAt = 0;
  }

  /**
   * @param {Traffic} traffic
   * @param {number} now in milliseconds
   */
  show(traffic, now) {
    // A crashed car is gone after a while. Then it's time for another one.
    if (this.rider === undefined || !traffic.learners.includes(this.rider)) this.next(traffic);
    const { rider } = this;
    if (rider === undefined) {
      say(this.#title, "There is no car on the road right now.");
      say(this.#speed, "0");
      this.#brain.clear();
      return;
    }
    this.#brain.draw(rider.brain, rider.eyes.senses);
    if (now < this.#changeAt) return;
    this.#changeAt = now + READING_TIME;
    say(this.#title, scenery(rider));
    say(this.#speed, String(Math.round(rider.car.speed * 3.6)));
  }
}

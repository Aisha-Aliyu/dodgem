import { Brain } from "../cars/brain.js";
import { BUS, Drive, STEP } from "../learning/lesson.js";

/** @typedef {import("../learning/lesson.js").Lesson} Lesson */
/** @typedef {import("../view/scene.js").Bus} Bus */
/** @typedef {import("../view/scene.js").Driver} Driver */
/** @typedef {import("../view/scene.js").Pose} Pose */

/** Shows one drive of the driving test. For the picture, it is a town with very little traffic. */
export class Replay {
  step = STEP;
  /** Seconds since the drive ended. */
  over = 0;
  /** The one who takes the test comes first. @type {Driver[]} */
  learners = [];
  /** @type {Bus[]} */
  danfos = [];
  lights = {
    /** @param {import("../town/scenery.js").Signal} signal */
    isGreen: (signal) => this.#isGreen(signal),
  };
  #drive;
  #brain;

  /**
   * @param {Lesson} lesson
   * @param {Float32Array} weights
   */
  constructor(lesson, weights) {
    this.#drive = new Drive(lesson);
    this.#brain = new Brain(weights);
    const { car, eyes, progress } = this.#drive;
    this.driver = {
      car,
      eyes,
      before: pose(car),
      traveler: { route: lesson.route, progress },
      state: /** @type {Driver["state"]} */ ("driving"),
      age: 1,
      luck: 0.05,
      bounce: 0,
      lifted: 0,
    };
    this.#showOthers(new Map());
  }

  get report() {
    return this.#drive.report;
  }

  get isOver() {
    return this.#drive.isOver;
  }

  /** One step of STEP seconds. */
  move() {
    const { driver, report } = this;
    const before = new Map(this.#drive.others.map((other) => [other.id, pose(other)]));
    driver.before = pose(driver.car);
    driver.bounce = Math.max(0, driver.bounce - 3 * STEP);
    driver.age += STEP;
    if (this.isOver) {
      if (this.over === 0 && report.mistake !== "") {
        driver.state = "crashed";
        driver.age = 0;
      }
      this.over += STEP;
    } else {
      const { holes } = report;
      this.#brain.think(this.#drive.senses);
      this.#drive.act(this.#brain.wheel, this.#brain.pedal);
      driver.traveler.progress = this.#drive.progress;
      if (report.holes > holes) driver.bounce = 1;
    }
    this.#showOthers(before);
  }

  /** @param {ReadonlyMap<number, Pose>} before where the others were one step ago */
  #showOthers(before) {
    this.learners = [this.driver];
    this.danfos = [];
    for (const other of this.#drive.others) {
      const last = before.get(other.id) ?? pose(other);
      if (other.id === BUS) {
        const meters = Math.hypot(other.x - last.x, other.y - last.y);
        this.danfos.push({ ...other, before: last, isBraking: meters < 2 * STEP });
      } else {
        const luck = (0.35 + other.id * 0.31) % 1;
        const rest = { state: /** @type {const} */ ("driving"), age: 1, bounce: 0, lifted: 0 };
        this.learners.push({ car: other, before: last, luck, ...rest });
      }
    }
  }

  /** Only the light in front of the car matters. All others are red. @param {import("../town/scenery.js").Signal} signal */
  #isGreen({ place, street, forward }) {
    const next = this.#drive.nextCrossing;
    if (next === undefined || next.place !== place) return false;
    const isOurs = next.street === street && next.forward === forward;
    return isOurs && this.#drive.redLight === Number.POSITIVE_INFINITY;
  }
}

/** @param {Pose} thing @returns {Pose} */
function pose({ x, y, heading }) {
  return { x, y, heading };
}

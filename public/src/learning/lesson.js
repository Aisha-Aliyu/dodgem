import { Brain } from "../cars/brain.js";
import { Car, collide } from "../cars/car.js";
import { Eyes } from "../cars/eyes.js";
import { travel } from "../roads/route.js";
import { isDeadEnd, isJunction, locate } from "../roads/streets.js";
import { LANE } from "../roads/surface.js";

/** @typedef {import("../random.js").Random} Random */
/** @typedef {import("../roads/route.js").Route} Route */
/** @typedef {import("../roads/surface.js").Surface} Surface */
/** @typedef {import("../roads/streets.js").Streets} Streets */
/** @typedef {{ x: number, y: number, radius: number }} Hole */

/**
 * The roads to learn on.
 *
 * @typedef {object} Town
 * @property {Streets} streets
 * @property {Surface} surface
 * @property {Hole[]} holes
 * @property {import("../geometry.js").Point[]} buses where the danfos start
 */

/** @typedef {"bends" | "junction" | "red light" | "pothole" | "danfo" | "dead end"} Topic */

/**
 * One drive that is the same for everyone who takes it.
 *
 * @typedef {object} Lesson
 * @property {Topic} topic
 * @property {Surface} surface
 * @property {Route} route
 * @property {number} start meters along the route
 * @property {Hole[]} holes the ones near the route
 * @property {number[]} waits seconds that each crossing stays red once the car is near
 * @property {Float32Array} bus where the danfo is, in meters along the route, for every step. Empty without one
 * @property {number[]} oncoming where the other cars are at the start, in meters along the route
 */

/** Seconds between two decisions. */
export const STEP = 0.1;
/** Seconds. */
const LESSON_TIME = 20;
const STEPS = Math.round(LESSON_TIME / STEP);
/** A lesson needs this many meters, even for a car that never slows down. */
const LESSON_LENGTH = 440;
const ONCOMING_SPEED = 9;
/** Every other car has a number, so a picture of the drive can tell them apart. */
export const BUS = -1;

/**
 * What these roads can teach. Cars can't learn about potholes in a town without potholes.
 *
 * @param {Town} town
 * @returns {Topic[]}
 */
export function topics({ streets, holes, buses }) {
  if (streets.streets.length === 0) return [];
  const places = [...streets.places.values()];
  /** @type {Topic[]} */
  const found = ["bends"];
  if (places.some(isJunction)) found.push("junction", "red light");
  if (places.some(isDeadEnd)) found.push("dead end");
  if (holes.length > 0) found.push("pothole");
  if (buses.length > 0) found.push("danfo");
  return found;
}

/**
 * @param {Town} town
 * @param {Topic} topic
 * @param {Random} random
 * @returns {Lesson}
 */
export function prepare(town, topic, random) {
  const { streets, surface } = town;
  const { leg, spot } = findStart(town, topic, random);
  const route = travel(streets, [leg], spot + LESSON_LENGTH + 40, random);
  // Not in the middle of a junction, if there is another way.
  const first = streets.streets[leg.street].length;
  const start = Math.min(Math.max(spot, Math.min(12, first / 3)), route.length - LESSON_LENGTH);
  const holes = town.holes.filter((hole) => {
    for (let i = 0; i <= route.length; i += 4) {
      if (Math.hypot(route.x[i] - hole.x, route.y[i] - hole.y) < 8) return true;
    }
    return false;
  });
  const waits = route.crossings.map(() =>
    topic === "red light" || random.next() < 0.3 ? random.between(1.5, 5) : 0,
  );
  const bus = topic === "danfo" ? driveBus(start, random) : new Float32Array();
  const oncoming = [];
  for (let at = start + random.between(40, 120); at < route.length; at += random.between(40, 160)) {
    oncoming.push(at);
  }
  return { topic, surface, route, start, holes, waits, bus, oncoming };
}

/**
 * Puts the car a little before the thing it has to learn.
 *
 * @param {Town} town
 * @param {Topic} topic
 * @param {Random} random
 * @returns {{ leg: import("../roads/route.js").Leg, spot: number }}
 */
function findStart({ streets, holes }, topic, random) {
  const places = [...streets.places.values()];
  if (topic === "junction" || topic === "red light" || topic === "dead end") {
    const place = random.pick(places.filter(topic === "dead end" ? isDeadEnd : isJunction));
    const arm = random.pick(place.arms);
    const spot = streets.streets[arm.street].length - random.between(30, 55);
    return { leg: { street: arm.street, forward: !arm.leaving }, spot: Math.max(0, spot) };
  }
  if (topic === "pothole") {
    const { street, meters, left } = locate(streets, random.pick(holes));
    const forward = left < 0;
    const along = forward ? meters : streets.streets[street].length - meters;
    return { leg: { street, forward }, spot: Math.max(0, along - random.between(25, 45)) };
  }
  const total = streets.streets.reduce((sum, { length }) => sum + length, 0);
  let spot = random.next() * total;
  let street = 0;
  while (spot > streets.streets[street].length) spot -= streets.streets[street++].length;
  return { leg: { street, forward: random.next() < 0.5 }, spot };
}

/**
 * A danfo drives a little, stops for a passenger, and drives on.
 *
 * @param {number} start
 * @param {Random} random
 */
function driveBus(start, random) {
  const spots = new Float32Array(STEPS + 1);
  let at = start + random.between(16, 40);
  let speed = 6;
  let wanted = random.between(5, 9);
  let until = random.between(2, 7);
  for (let step = 0; step <= STEPS; step++) {
    if (step * STEP > until) {
      wanted = wanted > 0 ? 0 : random.between(5, 9);
      until += wanted > 0 ? random.between(4, 10) : random.between(2, 5);
    }
    speed += Math.max(-4 * STEP, Math.min(2.5 * STEP, wanted - speed));
    at += speed * STEP;
    spots[step] = at;
  }
  return spots;
}

/** @typedef {"" | "off the road" | "hit a car" | "ran a red light" | "lost" | "stuck"} Mistake */

/**
 * How a drive went.
 *
 * @typedef {object} Report
 * @property {number} meters driven along the route
 * @property {number} seconds until the drive was over
 * @property {number} holes driven through
 * @property {number} wrongSide seconds in the lane for oncoming cars
 * @property {number} restless how much the steering wheel moved about
 * @property {Mistake} mistake what ended the drive early
 */

/** One drive through a lesson, a tenth of a second at a time. */
export class Drive {
  eyes = new Eyes();
  /** @type {Report} */
  report = { meters: 0, seconds: 0, holes: 0, wrongSide: 0, restless: 0, mistake: "" };
  /** @type {{ x: number, y: number, heading: number, id: number }[]} */
  others = [];
  isOver = false;
  /** Meters to the red light in front, or Infinity. */
  redLight = Number.POSITIVE_INFINITY;
  #step = 0;
  #crossing;
  #waited = 0;
  #idle = 0;
  #best;
  #wheel = 0;
  /** @type {Set<Hole>} */
  #hit = new Set();
  /** @type {Hole[]} */
  #near = [];

  /** @param {Lesson} lesson */
  constructor(lesson) {
    const { route, start } = lesson;
    const from = route.at(start);
    this.lesson = lesson;
    this.car = new Car(from.x, from.y, route.heading(start));
    this.car.speed = 4;
    this.progress = start;
    this.#best = start;
    const next = route.crossings.findIndex(({ stop }) => stop > start + 6);
    this.#crossing = next < 0 ? route.crossings.length : next;
    this.#checkLight();
    this.#look();
  }

  /** What the car senses right now. */
  get senses() {
    return this.eyes.senses;
  }

  /** The junction that the car gets to next. */
  get nextCrossing() {
    return this.lesson.route.crossings[this.#crossing];
  }

  /**
   * @param {number} wheel
   * @param {number} pedal
   */
  act(wheel, pedal) {
    const { car, report, lesson } = this;
    const { route, surface } = lesson;
    report.restless += Math.abs(wheel - this.#wheel);
    this.#wheel = wheel;
    for (let half = 0; half < 2; half++) {
      car.move(wheel, pedal, STEP / 2);
      for (const hole of this.#near) {
        if (this.#hit.has(hole) || !car.drivesOver(hole)) continue;
        this.#hit.add(hole);
        report.holes++;
      }
    }
    this.#step++;
    this.progress = route.find(car.x, car.y, this.progress);
    report.seconds = this.#step * STEP;
    const left = route.aside(car.x, car.y, this.progress);
    if (left > LANE / 2 - 0.7) report.wrongSide += STEP;
    if (car.overhang(surface) > 0.4) report.mistake = "off the road";
    else if (Math.abs(left) > 7) report.mistake = "lost";
    else if (this.others.some((other) => collide(car, other))) report.mistake = "hit a car";
    if (this.progress > this.#best + 0.5) {
      this.#best = this.progress;
      this.#idle = 0;
    } else if (this.redLight > 32) {
      this.#idle += STEP;
      if (this.#idle > 9) report.mistake = "stuck";
    }
    report.meters = this.#best - lesson.start;
    if (report.mistake === "") this.#checkLight();
    this.isOver = report.mistake !== "" || this.#step >= STEPS || this.progress > route.length - 24;
    if (!this.isOver) this.#look();
  }

  #checkLight() {
    const { route, waits } = this.lesson;
    const next = route.crossings[this.#crossing];
    this.redLight = Number.POSITIVE_INFINITY;
    if (next === undefined) return;
    const gap = next.stop - this.progress;
    if (gap < 32) this.#waited += STEP;
    if (this.#waited <= waits[this.#crossing]) this.redLight = Math.max(0, gap - 2.2);
    if (gap >= 1.2) return;
    if (this.redLight < 32) this.report.mistake = "ran a red light";
    this.#crossing++;
    this.#waited = 0;
  }

  #look() {
    const { car, lesson, progress } = this;
    const { route, surface } = lesson;
    this.others = this.#traffic();
    this.#near = lesson.holes.filter(({ x, y }) => (x - car.x) ** 2 + (y - car.y) ** 2 < 1200);
    this.eyes.look(car, surface, route, progress, this.redLight, this.#near, this.others);
  }

  #traffic() {
    const { car, progress } = this;
    const { route, bus, oncoming } = this.lesson;
    const others = [];
    if (bus.length > 0) {
      const at = bus[this.#step];
      if (at - progress < 40 && at < route.length) {
        others.push({ ...route.at(at), heading: route.heading(at), id: BUS });
      }
    }
    for (let id = 0; id < oncoming.length; id++) {
      const at = oncoming[id] - ONCOMING_SPEED * this.#step * STEP;
      if (at < progress - 6 || at > progress + 40) continue;
      const lane = route.at(at);
      const heading = route.heading(at) + Math.PI;
      const x = lane.x + Math.sin(heading) * LANE;
      const y = lane.y - Math.cos(heading) * LANE;
      // Before a dead end, these cars drive our way. Nobody hits a learner from behind.
      const ahead = (x - car.x) * Math.cos(car.heading) + (y - car.y) * Math.sin(car.heading);
      if (ahead < 0 && Math.cos(heading - car.heading) > 0) continue;
      others.push({ x, y, heading, id });
    }
    return others;
  }
}

/**
 * What a driving instructor would say. Potholes only count in lessons about potholes.
 *
 * @param {Topic} topic
 * @param {Report} report
 */
export function isPassed(topic, { mistake, holes, meters }) {
  return mistake === "" && meters > 40 && (topic !== "pothole" || holes === 0);
}

/**
 * Takes a lesson from start to end, without showing it.
 *
 * @param {Float32Array} weights
 * @param {Lesson} lesson
 * @returns {Report}
 */
export function take(weights, lesson) {
  const drive = new Drive(lesson);
  const brain = new Brain(weights);
  while (!drive.isOver) {
    brain.think(drive.senses);
    drive.act(brain.wheel, brain.pedal);
  }
  return drive.report;
}

/**
 * Turns a report into points. This is all that the cars ever get to know about
 * how well they drove.
 *
 * @param {Report} report
 */
export function points({ meters, holes, wrongSide, restless, mistake }) {
  const failed = mistake === "" ? 0 : 50;
  return meters - 25 * holes - 4 * wrongSide - 0.3 * restless - failed;
}

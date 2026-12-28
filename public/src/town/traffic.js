import { Brain, WEIGHTS } from "../cars/brain.js";
import { Car, collide, LENGTH } from "../cars/car.js";
import { Eyes, SIGHT } from "../cars/eyes.js";
import { travel } from "../roads/route.js";
import { locate } from "../roads/streets.js";
import { Lights } from "./lights.js";

/** @typedef {import("../learning/lesson.js").Town} Town */
/** @typedef {import("../learning/lesson.js").Hole} Hole */
/** @typedef {import("../random.js").Random} Random */
/** @typedef {import("../roads/route.js").Route} Route */
/** @typedef {import("../roads/route.js").Leg} Leg */

/** Seconds between two steps of the traffic. */
export const TICK = 0.05;
/** Cars plan this many meters ahead, and plan again before they get there. */
const PLAN = 260;
/** One car for this many meters of road. */
const METERS_PER_CAR = 38;
const MOST_CARS = 26;
/** How different the cars on the road are, compared to the ones in the lessons. */
const VARIETY = 0.35;
/** Seconds that a crashed car stays where it is, and seconds until the hand has taken it away. */
const CRASHED = 1.4;
const LIFTED = 2;
/** Seconds that a car may stand on a free road or in a junction before the hand comes. */
const PATIENCE = 6;
/** The same for a car that waits for others. This ends every jam, sooner or later. */
const LONG_PATIENCE = 40;

/** @typedef {{ x: number, y: number, heading: number }} Neighbor */

/** Somebody who follows a route through the town. */
export class Traveler {
  progress = 0;
  /** Index of the next junction on the route. */
  crossing = 0;
  /** @type {Route} */
  route;
  #streets;
  #random;

  /**
   * @param {Town["streets"]} streets
   * @param {Leg} leg
   * @param {number} spot meters from the start of the street
   * @param {Random} random
   */
  constructor(streets, leg, spot, random) {
    this.#streets = streets;
    this.#random = random;
    this.route = travel(streets, [leg], spot + PLAN, random);
    this.jump(spot);
  }

  /**
   * Takes a new route.
   *
   * @param {readonly Leg[]} legs from the street where the car is now
   * @param {number} spot meters from the start of that street
   * @param {number} meters that the route needs at least
   */
  follow(legs, spot, meters) {
    this.route = travel(this.#streets, legs, meters, this.#random);
    this.jump(spot);
  }

  /** @param {number} meters */
  jump(meters) {
    this.progress = meters;
    const next = this.route.crossings.findIndex(({ stop }) => stop > meters);
    this.crossing = next < 0 ? this.route.crossings.length : next;
  }

  /** Tells the lights if this car is on a junction. @param {Lights} lights */
  occupy(lights) {
    if (this.isInJunction) lights.enter(this.route.crossings[this.crossing - 1].place);
  }

  get isInJunction() {
    return this.progress < (this.route.crossings[this.crossing - 1]?.clear ?? 0);
  }

  /**
   * Meters to the next stop line, if the car has to wait there.
   *
   * @param {Lights} lights
   * @param {readonly Neighbor[]} others
   */
  redLight(lights, others) {
    this.occupy(lights);
    const next = this.route.crossings[this.crossing];
    if (next === undefined) return Number.POSITIVE_INFINITY;
    const meters = next.stop - this.progress;
    if (meters < 1.2) {
      this.crossing++;
      lights.enter(next.place);
      return Number.POSITIVE_INFINITY;
    }
    if (meters > SIGHT + 4) return Number.POSITIVE_INFINITY;
    // Nobody asks for green as long as they might have to stop in the middle of the junction.
    if (this.#isFree(next, others) && lights.mayGo(next, meters)) return Number.POSITIVE_INFINITY;
    return Math.max(0, meters - 2.2);
  }

  /**
   * True when there is room for one more car behind a junction, even if everyone
   * who is on the way there has to stop. Two full junctions would block each other forever.
   *
   * @param {import("../roads/route.js").Crossing} junction
   * @param {readonly Neighbor[]} others
   */
  #isFree({ stop, clear }, others) {
    const { route } = this;
    const end = Math.min(route.crossings[this.crossing + 1]?.stop ?? route.length, clear + 45);
    let room = end - clear - LENGTH;
    for (const other of others) {
      for (let meters = stop + 4; meters < end; meters += 3) {
        const i = Math.round(meters);
        const [dx, dy] = [other.x - route.x[i], other.y - route.y[i]];
        if (dx * dx + dy * dy > 6) continue;
        const isSameWay = Math.cos(other.heading - route.heading(i)) > 0.5;
        if (isSameWay) room -= LENGTH + 2.6;
        break;
      }
    }
    return room > 0;
  }

  /**
   * Adds more streets to the route before it runs out.
   *
   * @param {number} x
   * @param {number} y
   */
  planAhead(x, y) {
    const { route, progress } = this;
    if (route.length - progress > 70) return;
    // Keep the street behind the car, so the lane under it stays exactly where it is.
    const leg = route.starts.findLastIndex((start) => start <= progress);
    const kept = Math.max(0, leg - 1);
    const guess = progress - route.starts[kept];
    this.route = travel(this.#streets, route.legs.slice(kept), guess + PLAN, this.#random);
    let best = { meters: guess, gap: Number.POSITIVE_INFINITY };
    for (let meters = Math.max(0, guess - 12); meters < guess + 12; meters++) {
      const spot = this.route.at(meters);
      const gap = Math.hypot(spot.x - x, spot.y - y);
      if (gap < best.gap) best = { meters, gap };
    }
    this.jump(this.route.find(x, y, best.meters));
    // The car can still be in the middle of the junction that it just entered.
    if (this.crossing > 0 && this.route.crossings[this.crossing - 1].stop > this.progress)
      this.crossing--;
  }
}

/** A car that drives with a brain. */
export class Learner {
  eyes = new Eyes();
  /** @type {"driving" | "crashed"} */
  state = "driving";
  /** Seconds in this state. */
  age = 0;
  /** Meters since it was put on the road. */
  meters = 0;
  /** Jumps when it goes through a pothole. */
  bounce = 0;
  /** @type {import("../learning/lesson.js").Mistake} */
  mistake = "";
  /** Meters to the red light in front, or Infinity. */
  redLight = Number.POSITIVE_INFINITY;
  /** Where it was one step ago, for a smooth picture. */
  before = { x: 0, y: 0, heading: 0 };
  /** @type {Set<Hole>} */
  #hit = new Set();
  #thinking = false;
  /** Seconds that it has been standing still, and how many of them without a reason. */
  #still = 0;
  #idle = 0;
  /** What makes this car different from the others, as long as it is on the road. */
  #nature;

  /**
   * @param {Traveler} traveler
   * @param {Random} random
   */
  constructor(traveler, random) {
    const { route, progress } = traveler;
    const spot = route.at(progress);
    this.traveler = traveler;
    this.brain = new Brain(new Float32Array(WEIGHTS));
    this.car = new Car(spot.x, spot.y, route.heading(progress));
    /** Decides its color. */
    this.luck = random.next();
    this.#nature = Float32Array.from({ length: WEIGHTS }, () => random.normal());
    this.#remember();
  }

  /**
   * @param {Float32Array} weights what the best ones know
   * @param {Float32Array} spread how sure they are of it
   */
  learn(weights, spread) {
    this.brain.weights = weights.map((weight, i) => weight + VARIETY * spread[i] * this.#nature[i]);
  }

  #remember() {
    const { x, y, heading } = this.car;
    this.before = { x, y, heading };
  }

  /**
   * @param {Town} town
   * @param {Lights} lights
   * @param {readonly Neighbor[]} others
   */
  move(town, lights, others) {
    this.age += TICK;
    this.bounce = Math.max(0, this.bounce - 3 * TICK);
    this.#remember();
    if (this.state === "crashed") {
      // It still blocks the junction, until the hand has taken it away.
      this.traveler.occupy(lights);
      this.car.speed *= 0.8;
      this.car.move(0, -1, TICK);
      return;
    }
    const { car, traveler, brain } = this;
    this.redLight = traveler.redLight(lights, others);
    const near = town.holes.filter(({ x, y }) => (x - car.x) ** 2 + (y - car.y) ** 2 < 1200);
    // It decides ten times a second, exactly like in the lessons.
    this.#thinking = !this.#thinking;
    if (this.#thinking) {
      const { route, progress } = traveler;
      this.eyes.look(car, town.surface, route, progress, this.redLight, near, others);
      brain.think(this.eyes.senses);
    }
    car.move(brain.wheel, brain.pedal, TICK);
    const progress = traveler.route.find(car.x, car.y, traveler.progress);
    this.meters += Math.max(0, progress - traveler.progress);
    traveler.progress = progress;
    for (const hole of near) {
      if (this.#hit.has(hole) || !car.drivesOver(hole)) continue;
      this.#hit.add(hole);
      this.bounce = 1;
    }
    for (const hole of this.#hit) if (!near.includes(hole)) this.#hit.delete(hole);
    traveler.planAhead(car.x, car.y);

    const isStill = car.speed < 0.3;
    const isWaiting = this.redLight < SIGHT || (this.eyes.stop < 8 && !traveler.isInJunction);
    this.#still = isStill ? this.#still + TICK : 0;
    this.#idle = isStill && !isWaiting ? this.#idle + TICK : 0;
    const left = traveler.route.aside(car.x, car.y, traveler.progress);
    if (car.overhang(town.surface) > 0.4) this.crash("off the road");
    else if (Math.abs(left) > 7) this.crash("lost");
    else if (this.#idle > PATIENCE || this.#still > LONG_PATIENCE) this.crash("stuck");
  }

  /** @param {import("../learning/lesson.js").Mistake} mistake */
  crash(mistake) {
    if (this.state === "crashed") return;
    this.state = "crashed";
    this.mistake = mistake;
    this.age = 0;
  }

  get isGone() {
    return this.state === "crashed" && this.age > LIFTED;
  }

  /** How far the hand has lifted it off the road, from 0 to 1. New cars come down the same way. */
  get lifted() {
    if (this.state === "crashed") return Math.max(0, (this.age - CRASHED) / (LIFTED - CRASHED));
    return Math.max(0, 1 - this.age / 0.35);
  }
}

/** A danfo. It knows the way, stops for passengers whenever it likes, and never crashes by itself. */
class Danfo {
  x = 0;
  y = 0;
  heading = 0;
  before = { x: 0, y: 0, heading: 0 };
  speed = 0;
  isStopping = false;
  #until = 5;
  #time = 0;
  #random;

  /** @param {Traveler} traveler @param {Random} random */
  constructor(traveler, random) {
    this.traveler = traveler;
    this.#random = random;
    this.#place();
    this.before = { x: this.x, y: this.y, heading: this.heading };
  }

  /**
   * @param {Lights} lights
   * @param {readonly Neighbor[]} others
   */
  move(lights, others) {
    const { traveler } = this;
    this.#time += TICK;
    this.before = { x: this.x, y: this.y, heading: this.heading };
    if (this.#time > this.#until) {
      this.isStopping = !this.isStopping;
      this.#until =
        this.#time + this.#random.between(this.isStopping ? 2 : 6, this.isStopping ? 4 : 16);
    }
    let room = traveler.redLight(lights, others);
    for (const other of others) {
      if (other === this) continue;
      const dx = other.x - this.x;
      const dy = other.y - this.y;
      const meters = Math.hypot(dx, dy);
      const isAhead = dx * Math.cos(this.heading) + dy * Math.sin(this.heading) > 0;
      if (!isAhead || meters > 26 || Math.cos(other.heading - this.heading) < 0) continue;
      const at = traveler.route.find(other.x, other.y, traveler.progress + meters);
      const gap = at - traveler.progress;
      if (gap <= 0 || Math.abs(traveler.route.aside(other.x, other.y, at)) > 2) continue;
      room = Math.min(room, gap - LENGTH - 2);
    }
    const { route, progress } = traveler;
    const bend = Math.abs(Math.sin(route.heading(progress + 8) - route.heading(progress)));
    let wanted = this.isStopping ? 0 : 8.5 - 5 * bend;
    wanted = Math.min(wanted, Math.sqrt(Math.max(0, room) * 5));
    this.speed += Math.max(-7 * TICK, Math.min(2.2 * TICK, wanted - this.speed));
    traveler.progress = Math.min(route.length, progress + this.speed * TICK);
    this.#place();
    traveler.planAhead(this.x, this.y);
  }

  /** Its brake lights are on. */
  get isBraking() {
    return this.isStopping && this.speed < 5;
  }

  #place() {
    const { route, progress } = this.traveler;
    const spot = route.at(progress);
    this.x = spot.x;
    this.y = spot.y;
    this.heading = Math.atan2(
      route.sin[Math.floor(progress)] * (1 - (progress % 1)) +
        route.sin[Math.min(route.length, Math.ceil(progress))] * (progress % 1),
      route.cos[Math.floor(progress)] * (1 - (progress % 1)) +
        route.cos[Math.min(route.length, Math.ceil(progress))] * (progress % 1),
    );
  }
}

/** Everyone who is on the road right now. */
export class Traffic {
  /** @type {Learner[]} */
  learners = [];
  /** @type {Danfo[]} */
  danfos = [];
  /** Somebody who drives themselves. @type {import("../game/player.js").Player | undefined} */
  player;
  /** The houses and trees that they can hit. @type {import("./scenery.js").Scenery} */
  scenery = { houses: [], trees: [], paint: [], signals: [] };
  step = TICK;
  #time = 0;
  /** When the last crashes were. @type {number[]} */
  #crashes = [];
  /** What the next cars will know. @type {Float32Array} */
  #weights = new Float32Array(WEIGHTS);
  /** How much each weight may differ from that. @type {Float32Array} */
  #spread = new Float32Array(WEIGHTS);
  #wait = 0;

  /**
   * @param {Town} town
   * @param {Random} random
   */
  constructor(town, random) {
    this.town = town;
    this.random = random;
    this.lights = new Lights(town.streets);
    const meters = town.streets.streets.reduce((sum, { length }) => sum + length, 0);
    this.room = Math.min(MOST_CARS, Math.floor(meters / METERS_PER_CAR));
    for (const spot of meters > 0 ? town.buses : []) {
      const { street, meters: along, left } = locate(town.streets, spot);
      const forward = left < 0;
      const start = forward ? along : town.streets.streets[street].length - along;
      const traveler = new Traveler(town.streets, { street, forward }, start, random);
      this.danfos.push(new Danfo(traveler, random));
    }
  }

  /** One step of TICK seconds. */
  move() {
    const { player } = this;
    const everyone = this.#everyone();
    for (const learner of this.learners) {
      const others = everyone.filter((other) => other !== learner.car);
      learner.move(this.town, this.lights, others);
    }
    for (const danfo of this.danfos) danfo.move(this.lights, everyone);
    const others = everyone.filter((other) => other !== player?.car);
    player?.move(this.lights, others, this.scenery);
    this.lights.move(TICK);
    this.#findCollisions();
    this.#time += TICK;
    for (const { state, age } of this.learners)
      if (state === "crashed" && age === 0) this.#crashes.push(this.#time);
    this.learners = this.learners.filter((learner) => !learner.isGone);
    this.#wait -= TICK;
    if (this.learners.length < this.room && this.#wait <= 0) {
      this.#wait = 0.12;
      this.#addLearner();
    }
  }

  /** Crashes in the last minute. */
  get crashes() {
    this.#crashes = this.#crashes.filter((time) => time > this.#time - 60);
    return this.#crashes.length;
  }

  /**
   * Everyone on the road learns what the best ones know by now.
   *
   * @param {Float32Array} weights
   * @param {Float32Array} spread
   */
  teach(weights, spread) {
    this.#weights = weights;
    this.#spread = spread;
    for (const learner of this.learners) learner.learn(weights, spread);
  }

  /** @returns {Neighbor[]} */
  #everyone() {
    const cars = this.learners.map(({ car }) => car);
    return [...cars, ...this.danfos, ...(this.player === undefined ? [] : [this.player.car])];
  }

  #findCollisions() {
    const { learners, player } = this;
    if (player !== undefined) {
      for (const learner of learners) {
        if (learner.lifted > 0 || !collide(player.car, learner.car)) continue;
        player.crash(learner.car);
        learner.crash("hit a car");
      }
      const danfo = this.danfos.find((danfo) => collide(player.car, danfo));
      if (danfo !== undefined) player.crash(danfo);
    }
    for (let i = 0; i < learners.length; i++) {
      const { car, state } = learners[i];
      const isNew = learners[i].age < 1 && state === "driving";
      for (let k = i + 1; k < learners.length; k++) {
        if (!collide(car, learners[k].car)) continue;
        learners[i].crash("hit a car");
        learners[k].crash("hit a car");
      }
      if (!isNew && this.danfos.some((danfo) => collide(car, danfo)))
        learners[i].crash("hit a car");
    }
  }

  #addLearner() {
    const traveler = this.#findRoom();
    if (traveler === undefined) return;
    const learner = new Learner(traveler, this.random);
    learner.learn(this.#weights, this.#spread);
    this.learners.push(learner);
  }

  /** A free spot in a lane, or nothing if the roads are full. */
  #findRoom() {
    const { streets } = this.town;
    const total = streets.streets.reduce((sum, { length }) => sum + length, 0);
    for (let attempt = 0; attempt < 12; attempt++) {
      let spot = this.random.next() * total;
      let street = 0;
      while (spot > streets.streets[street].length) spot -= streets.streets[street++].length;
      const { length } = streets.streets[street];
      if (length > 34) spot = Math.min(length - 16, Math.max(14, spot));
      const forward = this.random.next() < 0.5;
      const traveler = new Traveler(streets, { street, forward }, spot, this.random);
      const { x, y } = traveler.route.at(traveler.progress);
      const isFree = this.#everyone().every((other) => {
        // Nobody wants a car to fall from the sky right in front of them.
        const room = other === this.player?.car ? 30 : 13;
        return Math.hypot(other.x - x, other.y - y) > room;
      });
      if (isFree) return traveler;
    }
    return undefined;
  }
}

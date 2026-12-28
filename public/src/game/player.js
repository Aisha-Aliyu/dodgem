import { Brain, WEIGHTS } from "../cars/brain.js";
import { Car, LENGTH, WIDTH } from "../cars/car.js";
import { Eyes, SIGHT } from "../cars/eyes.js";
import { distance, wrap } from "../geometry.js";
import { locate } from "../roads/streets.js";
import { LANE } from "../roads/surface.js";
import { TICK, Traveler } from "../town/traffic.js";

/** @typedef {import("../learning/lesson.js").Town} Town */
/** @typedef {import("../learning/lesson.js").Hole} Hole */
/** @typedef {import("../random.js").Random} Random */
/** @typedef {import("../roads/route.js").Leg} Leg */
/** @typedef {import("../town/lights.js").Lights} Lights */
/** @typedef {import("../town/scenery.js").Scenery} Scenery */
/** @typedef {import("../town/traffic.js").Neighbor} Neighbor */
/** @typedef {"red light" | "crash" | "pothole" | "wrong side"} Mistake */

/** Where the road ends, and how fast a car can go beyond it. */
const KERB = 0.35;
const PAVEMENT = 2.3;
const PAVEMENT_SPEED = 7;
const GRASS_SPEED = 4.5;
const REVERSE_SPEED = 4;
/** Seconds in the wrong lane until it counts. Going around a pothole is fine. */
const WRONG_SIDE = 1.8;
/** After a crash, nothing else counts for a moment. */
const RECOVERY = 2.5;

/** The car that somebody drives, or that drives them. */
export class Player {
  /** What the hands and feet do: from 1, all the way left, to -1, and two pedals from 0 to 1. */
  hands = { wheel: 0, isHeld: false, gas: 0, brake: 0 };
  isReversing = false;
  isAutopilot = false;
  /** Meters to where the car has to stop, for the autopilot. */
  stop = Number.POSITIVE_INFINITY;
  /** What went wrong in the last step. @type {Mistake | undefined} */
  mistake;
  /** How hard it hit something in the last step, from 0 to 1. */
  bump = 0;
  /** Jumps when it goes through a pothole. */
  bounce = 0;
  /** Meters to the red light in front, or Infinity. */
  redLight = Number.POSITIVE_INFINITY;
  /** Where it was one step ago, for a smooth picture. */
  before = { x: 0, y: 0, heading: 0 };
  /** @type {"road" | "pavement" | "grass"} */
  ground = "road";
  eyes = new Eyes();
  brain = new Brain(new Float32Array(WEIGHTS));
  #back = 0;
  #wrongSide = 0;
  #safe = 0;
  #thinking = false;
  /** @type {Set<Hole>} */
  #hit = new Set();

  /**
   * @param {Town} town
   * @param {Leg} leg
   * @param {number} spot meters from the start of the street
   * @param {Random} random
   */
  constructor(town, leg, spot, random) {
    this.town = town;
    this.traveler = new Traveler(town.streets, leg, spot, random);
    const { route, progress } = this.traveler;
    const { x, y } = route.at(progress);
    this.car = new Car(x, y, route.heading(progress));
    this.#remember();
  }

  /** In meters per second, and less than zero backwards. */
  get speed() {
    return this.#back > 0 ? -this.#back : this.car.speed;
  }

  get isBraking() {
    return this.isAutopilot ? this.brain.pedal < -0.05 : this.hands.brake > 0.05;
  }

  /** Where the steering wheel is, from 1, all the way left, to -1. */
  get wheel() {
    return this.car.steering / 0.6;
  }

  /** The next turn: 1 for left, -1 for right, 0 for straight on, and how far away it is. */
  get turn() {
    const { route, progress, crossing } = this.traveler;
    const next = route.crossings[crossing];
    if (next === undefined) return { side: 0, meters: Number.POSITIVE_INFINITY };
    const angle = wrap(route.heading(next.clear + 3) - route.heading(next.stop - 3));
    return {
      side: Math.abs(angle) < 0.45 ? 0 : Math.sign(angle),
      meters: next.stop - progress,
    };
  }

  /** The street under the car, and where it is on that street. */
  get place() {
    const { street, meters } = locate(this.town.streets, this.car);
    const { line, length } = this.town.streets.streets[street];
    const k = Math.min(line.length - 2, Math.floor((meters / length) * (line.length - 1)));
    const angle = Math.atan2(line[k + 1].y - line[k].y, line[k + 1].x - line[k].x);
    const forward = Math.cos(this.car.heading - angle) > 0;
    return { leg: { street, forward }, spot: forward ? meters : length - meters };
  }

  #remember() {
    const { x, y, heading } = this.car;
    this.before = { x, y, heading };
  }

  /**
   * One step of the traffic.
   *
   * @param {Lights} lights
   * @param {readonly Neighbor[]} others
   * @param {Scenery} scenery
   */
  move(lights, others, scenery) {
    const { car, traveler, town } = this;
    this.mistake = undefined;
    this.bump = 0;
    this.bounce = Math.max(0, this.bounce - 3 * TICK);
    this.#safe = Math.max(0, this.#safe - TICK);
    this.#remember();
    this.#watchLight(lights, others);
    const near = town.holes.filter((hole) => distance(hole, car) < 34);
    if (this.isAutopilot) this.#think(near, others);
    this.#roll();
    this.#feelGround();
    this.#hitWalls(scenery);

    traveler.progress = traveler.route.find(car.x, car.y, traveler.progress);
    for (const hole of near) {
      if (this.#hit.has(hole) || !car.drivesOver(hole)) continue;
      this.#hit.add(hole);
      this.bounce = 1;
      this.#fail("pothole");
    }
    for (const hole of this.#hit) if (!near.includes(hole)) this.#hit.delete(hole);
    const left = traveler.route.aside(car.x, car.y, traveler.progress);
    const isWrong = left > LANE / 2 && left < LANE * 1.6 && this.speed > 1;
    this.#wrongSide = isWrong ? this.#wrongSide + TICK : 0;
    if (this.#wrongSide > WRONG_SIDE) {
      this.#wrongSide = -6;
      this.#fail("wrong side");
    }
  }

  /**
   * Another car is in the way. Whoever stands still or gets hit from behind did nothing wrong.
   *
   * @param {{ x: number, y: number }} other
   */
  crash({ x, y }) {
    const { car } = this;
    const ahead = (x - car.x) * Math.cos(car.heading) + (y - car.y) * Math.sin(car.heading);
    const isGuilty = this.#back > 0 || (car.speed > 0.5 && ahead > -LENGTH / 2);
    // Nobody can push another car out of the way.
    car.speed = Math.min(1.5, car.speed);
    if (this.#safe > 0) return;
    this.bump = 1;
    if (isGuilty) this.#fail("crash");
    this.#safe = RECOVERY;
    car.speed = 0;
    this.#back = 0;
  }

  /** @param {Mistake} mistake */
  #fail(mistake) {
    if (this.#safe > 0) return;
    this.mistake = mistake;
  }

  /** @param {Lights} lights @param {readonly Neighbor[]} others */
  #watchLight(lights, others) {
    const { traveler } = this;
    const next = traveler.route.crossings[traveler.crossing];
    const isAtLine = next !== undefined && next.stop - traveler.progress < 1.2;
    if (isAtLine && !lights.isGreen(next) && this.car.speed > 1) this.#fail("red light");
    this.redLight = traveler.redLight(lights, others);
  }

  /** @param {Hole[]} near @param {readonly Neighbor[]} others */
  #think(near, others) {
    // It decides ten times a second, exactly like in the lessons.
    this.#thinking = !this.#thinking;
    if (!this.#thinking) return;
    const { route, progress } = this.traveler;
    const stop = Math.min(this.redLight, this.stop < SIGHT ? this.stop : Number.POSITIVE_INFINITY);
    this.eyes.look(this.car, this.town.surface, route, progress, stop, near, others);
    this.brain.think(this.eyes.senses);
  }

  #roll() {
    const { car, hands } = this;
    if (this.isAutopilot) {
      this.isReversing = false;
      this.#back = 0;
      car.move(this.brain.wheel, this.brain.pedal, TICK);
      return;
    }
    const wheel = hands.isHeld ? hands.wheel : this.#help();
    // Whoever takes the reverse gear while the car still rolls forward has to stop first.
    const push = this.isReversing ? -0.6 * hands.gas : hands.gas;
    const pedal = hands.brake > 0 ? -hands.brake : push;
    car.move(wheel, car.speed > 0 || !this.isReversing ? pedal : 0, TICK);
    // Without gas, an electric car slows down by itself.
    if (hands.gas === 0) car.speed = Math.max(0, car.speed - 1.3 * TICK);
    if (!this.isReversing || car.speed > 0) {
      this.#back = 0;
      return;
    }
    const pull = hands.gas * 3 - hands.brake * 9 - (hands.gas === 0 ? 1.5 : 0);
    this.#back = Math.min(REVERSE_SPEED, Math.max(0, this.#back + pull * TICK));
    car.heading -= ((this.#back * Math.tan(car.steering)) / 2.7) * TICK;
    car.x -= Math.cos(car.heading) * this.#back * TICK;
    car.y -= Math.sin(car.heading) * this.#back * TICK;
  }

  /** Nobody holds the wheel, so the car keeps itself straight. It doesn't turn at junctions. */
  #help() {
    const { car, traveler } = this;
    const { route, progress } = traveler;
    const off = wrap(route.heading(progress + 3 + car.speed * 0.4) - car.heading);
    const aside = route.aside(car.x, car.y, progress);
    if (Math.abs(off) > 0.6 || Math.abs(aside) > LANE) return 0;
    const pull = Math.abs(aside) < 1.6 ? -0.12 * aside : 0;
    return Math.min(0.45, Math.max(-0.45, 1.5 * off + pull));
  }

  #feelGround() {
    const { car, town } = this;
    const away = town.surface.at(car.x, car.y);
    const ground = away < KERB ? "road" : away < PAVEMENT ? "pavement" : "grass";
    if (ground === "pavement" && this.ground === "road" && car.speed > 3) {
      this.bounce = Math.max(this.bounce, 0.6);
      this.bump = Math.max(this.bump, 0.25);
    }
    this.ground = ground;
    const limit =
      ground === "road"
        ? Number.POSITIVE_INFINITY
        : ground === "grass"
          ? GRASS_SPEED
          : PAVEMENT_SPEED;
    if (car.speed > limit) car.speed = Math.max(limit, car.speed - 14 * TICK);
  }

  /** Houses and trees don't move, so the car has to. @param {Scenery} scenery */
  #hitWalls({ houses, trees }) {
    const { car } = this;
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    let push = { x: 0, y: 0 };
    for (const [a, b] of [
      [LENGTH / 2, WIDTH / 2],
      [LENGTH / 2, -WIDTH / 2],
      [-LENGTH / 2, WIDTH / 2],
      [-LENGTH / 2, -WIDTH / 2],
    ]) {
      const [x, y] = [car.x + a * cos - b * sin, car.y + a * sin + b * cos];
      for (const house of houses) {
        const [dx, dy] = [x - house.x, y - house.y];
        if (dx * dx + dy * dy > 200) continue;
        const [c, s] = [Math.cos(house.angle), Math.sin(house.angle)];
        const [along, across] = [dx * c + dy * s, dy * c - dx * s];
        const [deepA, deepB] = [
          house.width / 2 - Math.abs(along),
          house.depth / 2 - Math.abs(across),
        ];
        if (deepA <= 0 || deepB <= 0) continue;
        const [outA, outB] =
          deepA < deepB ? [Math.sign(along) * deepA, 0] : [0, Math.sign(across) * deepB];
        const out = { x: outA * c - outB * s, y: outA * s + outB * c };
        if (Math.hypot(out.x, out.y) > Math.hypot(push.x, push.y)) push = out;
      }
    }
    for (const { x, y } of trees) {
      const [dx, dy] = [car.x - x, car.y - y];
      if (dx * dx + dy * dy > 9) continue;
      const [along, across] = [-dx * cos - dy * sin, dx * sin - dy * cos];
      const [deepA, deepB] = [
        LENGTH / 2 + 0.2 - Math.abs(along),
        WIDTH / 2 + 0.2 - Math.abs(across),
      ];
      if (deepA <= 0 || deepB <= 0) continue;
      const [outA, outB] =
        deepA < deepB ? [-Math.sign(along) * deepA, 0] : [0, -Math.sign(across) * deepB];
      push = { x: outA * cos - outB * sin, y: outA * sin + outB * cos };
    }
    const edge = this.town.surface.mat + 5;
    const [x, y] = [car.x + push.x, car.y + push.y].map((v) => Math.min(edge, Math.max(-edge, v)));
    if (x === car.x && y === car.y) return;
    this.bump = Math.max(this.bump, Math.min(1, Math.abs(this.speed) / 8));
    Object.assign(car, { x, y });
    car.speed *= 0.3;
    this.#back = 0;
  }
}

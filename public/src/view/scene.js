import { DISC, LENGTH, WIDTH } from "../cars/car.js";
import { BEAMS } from "../cars/eyes.js";
import { ENAMEL, HOUSE, MATTE } from "./engine.js";
import { printMat } from "./print.js";
import * as shapes from "./shapes.js";

/** @typedef {import("./engine.js").Engine} Engine */
/** @typedef {import("./shapes.js").Color} Color */
/** @typedef {import("../town/scenery.js").Scenery} Scenery */
/** @typedef {import("../town/scenery.js").Signal} Signal */
/** @typedef {{ x: number, y: number, heading: number }} Pose */

/**
 * A car that is learning.
 *
 * @typedef {object} Driver
 * @property {Pose} car
 * @property {Pose} before where it was one step ago
 * @property {"driving" | "crashed"} state
 * @property {number} age seconds in this state
 * @property {number} luck from 0 to 1, decides its color
 * @property {number} bounce from 1 to 0 after a pothole
 * @property {number} lifted from 0 to 1 when it is taken off the road
 */

/** @typedef {Pose & { before: Pose, isBraking: boolean }} Bus */

/**
 * Whatever drives in the town.
 *
 * @typedef {object} World
 * @property {readonly Driver[]} learners
 * @property {readonly Bus[]} danfos
 * @property {{ isGreen: (signal: Signal) => boolean }} lights
 */

/**
 * The car that shows what it sees.
 *
 * @typedef {object} Guide
 * @property {Pose} car
 * @property {import("../cars/eyes.js").Eyes} eyes
 * @property {{ route: import("../roads/route.js").Route, progress: number }} traveler
 */

/**
 * The car that somebody drives.
 *
 * @typedef {object} Mine
 * @property {Pose} car
 * @property {Pose} before where it was one step ago
 * @property {import("../game/garage.js").Model} model
 * @property {number} bounce from 1 to 0 after a pothole
 * @property {boolean} isBraking
 * @property {number} blink 1 for left, -1 for right, 0 when the lamps are off
 */

/**
 * Where a trip ends.
 *
 * @typedef {object} Goal
 * @property {{ x: number, y: number }} pin
 * @property {Pose} bay the place in the lane where the car has to stop
 * @property {Guide["traveler"]} way
 * @property {number} meters that are left
 */

const { light } = shapes;

const WALLS = ["#f4f1ea", "#ece7dc", "#e6e2d8", "#f1ece6", "#dcd8cf"].map(light);
const ROOFS = ["#c4543c", "#b7472f", "#cf6a4a", "#5f7584", "#7d8a8f", "#c4543c"].map(light);
const LEAVES = ["#6f9b3c", "#86ad48", "#5b8a37", "#97b653", "#4f7d3a"].map(light);
/** Colors of enamel. Yellow is missing, because it belongs to the danfos. */
const CARS = [
  "#d23b2e",
  "#2c67b0",
  "#f5f3ee",
  "#1f8a86",
  "#e8762c",
  "#31343a",
  "#8fb8d8",
  "#b8325e",
].map(light);
const TRUNK = light("#7b5b41");
const PAINT = light("#eeece4");
const RED = light("#ff3b2f");
const GREEN = light("#35e07a");
const OFF = light("#34383c");
const BEAM = light("#8fe3ff");
const NEAR = light("#ff8a5c");
const PATH = light("#57b8ff");
const PENCIL = light("#e0362a");
const MARK = light("#ffb300");
const ORANGE = light("#ff9d1e");

/** From the inside, the bonnet is a little higher. Otherwise nobody would see it. */
const SEAT = 0.05;

/** The lines around the place where a trip ends: meters ahead, to the left, and how big they are. */
const BAY = [
  [3.6, 0, 0.3, 2.9],
  [-3.6, 0, 0.3, 2.9],
  [0, 1.3, 7, 0.3],
  [0, -1.3, 7, 0.3],
];

/** Seconds that a new house needs to pop up. */
const GROW = 0.7;

/** Turns the town into copies of a few shapes. */
export class Scene {
  #engine;
  /** @type {Record<"walls" | "roofs" | "crowns" | "cars" | "danfos" | "kekes" | "bonnets" | "signs" | "poles" | "holes" | "pencil" | "pins", import("./engine.js").Copies>} */
  #solids;
  #contacts;
  #carContacts;
  #lamps;
  #sight;
  /** @type {Scenery} */
  #scenery = { houses: [], trees: [], paint: [], signals: [] };
  /** @type {readonly { x: number, y: number, radius: number }[]} */
  #holes = [];
  /** When each house and tree popped up, by its place. @type {Map<string, number>} */
  #born = new Map();
  #time = 0;
  #growing = true;
  /** Half the width of the mat on the desk. */
  #mat = 0;

  /** @param {Engine} engine */
  constructor(engine) {
    this.#engine = engine;
    const box = shapes.box();
    this.#solids = {
      walls: engine.copies(box),
      roofs: engine.copies(shapes.gable()),
      crowns: engine.copies(shapes.sponge()),
      cars: engine.copies(shapes.car()),
      danfos: engine.copies(shapes.danfo()),
      kekes: engine.copies(shapes.keke()),
      bonnets: engine.copies(shapes.bonnet()),
      signs: engine.copies(shapes.learnerSign()),
      poles: engine.copies(shapes.trafficLight()),
      holes: engine.copies(shapes.hole()),
      pencil: engine.copies(shapes.pencil()),
      pins: engine.copies(shapes.pin()),
    };
    this.#contacts = engine.copies(box);
    this.#carContacts = engine.copies(box);
    this.#lamps = engine.copies(box);
    this.#sight = engine.copies(box);
  }

  /**
   * @param {Scenery} scenery
   * @param {readonly { x: number, y: number, radius: number }[]} holes
   * @param {import("../roads/surface.js").Surface} surface
   * @returns {number[]} how many seconds it takes until each new house or tree pops up
   */
  setTown(scenery, holes, surface) {
    this.#scenery = scenery;
    this.#holes = holes;
    this.#growing = true;
    this.#engine.setSurface(surface);
    if (surface.mat !== this.#mat) {
      this.#mat = surface.mat;
      this.#engine.setPrint(printMat(surface.mat));
      this.#solids.pencil.clear();
      this.#solids.pencil.add([14, surface.mat + 31, 0], -0.1, [1, 1, 1], PAINT);
    }
    const places = new Set([...scenery.houses, ...scenery.trees].map(key));
    for (const place of this.#born.keys()) if (!places.has(place)) this.#born.delete(place);
    const delays = [];
    for (const place of places) {
      if (this.#born.has(place)) continue;
      const [x, y] = place.split(" ").map(Number);
      // They pop up one after the other, in a wave.
      const delay = 0.25 + (Math.hypot(x + 80, y - 80) / 226) * 0.7;
      this.#born.set(place, this.#time + delay);
      delays.push(delay);
    }
    return delays;
  }

  /** @param {number} seconds */
  move(seconds) {
    this.#time += seconds;
    if (!this.#growing) return;
    this.#growing = [...this.#born.values()].some((born) => this.#time < born + GROW);
    this.#furnish();
  }

  /** How tall something is right now, as a share of its full size. @param {{ x: number, y: number }} thing */
  #size(thing) {
    const age = (this.#time - (this.#born.get(key(thing)) ?? 0)) / GROW;
    if (age >= 1) return 1;
    if (age <= 0) return 0;
    // A little too tall at first, then it settles.
    return 1 - Math.cos(age * 7.5) * (1 - age) ** 2;
  }

  #furnish() {
    const { walls, roofs, crowns, poles, holes } = this.#solids;
    for (const copies of [walls, roofs, crowns, poles, holes, this.#contacts]) copies.clear();
    const { houses, trees, paint, signals } = this.#scenery;
    for (const house of houses) {
      const { x, y, angle, width, depth, height, pointed, luck } = house;
      const size = this.#size(house);
      if (size <= 0) continue;
      const wall = pointed ? shapes.GABLE : WALLS[Math.floor(luck * WALLS.length)];
      const roof = ROOFS[Math.floor(((luck * 7.1) % 1) * ROOFS.length)];
      const tall = height * size;
      walls.add([x, y, 0], angle, [width, depth, tall], wall, HOUSE, luck * 0.99);
      this.#contacts.add([x, y, 0], angle, [width, depth, 1], PAINT, 0.42 * size);
      if (pointed) {
        roofs.add(
          [x, y, tall - 0.04],
          angle,
          [width + 0.8, depth + 1.1, depth * 0.44 * size],
          roof,
        );
      } else {
        walls.add([x, y, tall], angle, [width + 0.35, depth + 0.35, 0.4], wall);
        const [a, b] = [width * (0.28 - 0.4 * luck), depth * 0.12];
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        const top = /** @type {const} */ ([
          x + a * cos - b * sin,
          y + a * sin + b * cos,
          tall + 0.4,
        ]);
        walls.add(
          top,
          angle,
          [2.6, 2.2, 1.5 * size],
          WALLS[(Math.floor(luck * 50) + 2) % WALLS.length],
        );
      }
    }
    for (const tree of trees) {
      const { x, y, radius, trunk, luck } = tree;
      const size = this.#size(tree);
      if (size <= 0) continue;
      const leaf = LEAVES[Math.floor(luck * LEAVES.length)];
      walls.add([x, y, 0], luck * 6, [0.26, 0.26, (trunk + 0.6) * size], TRUNK);
      crowns.add(
        [x, y, (trunk + radius * 0.82) * size],
        luck * 6,
        [radius * size, radius * size, radius * size],
        leaf,
      );
      this.#contacts.add([x, y, 0], 0, [radius * 1.1, radius * 1.1, 1], PAINT, 0.32 * size);
    }
    for (const { x, y, angle, length, width } of paint) {
      walls.add([x, y, 0], angle, [length, width, 0.018], PAINT);
    }
    for (const { x, y, angle } of signals) poles.add([x, y, 0], angle, [1, 1, 1], PAINT);
    this.#holes.forEach(({ x, y, radius }, i) => {
      holes.add([x, y, 0], i * 1.7, [radius, radius, 1], PAINT);
    });
  }

  /**
   * @param {World} world
   * @param {number} share how far the picture is between the last step and this one
   * @param {object} mode
   * @param {boolean} mode.learning cars without a license wear a sign on the roof
   * @param {Guide} [mode.followed]
   * @param {readonly import("../geometry.js").Point[]} [mode.stroke] what a finger is drawing
   * @param {boolean} [mode.drawing] marks the potholes, which are hard to see from far away
   * @param {Mine} [mode.mine]
   * @param {boolean} [mode.isInside] the camera sits in that car, or in the followed one
   * @param {Goal} [mode.goal]
   */
  drive(
    { learners, danfos: buses, lights },
    share,
    { learning, followed, stroke = [], drawing = false, mine, isInside = false, goal },
  ) {
    const { cars, danfos, kekes, bonnets, signs, pins } = this.#solids;
    for (const copies of [cars, danfos, kekes, bonnets, signs, pins]) copies.clear();
    for (const copies of [this.#carContacts, this.#lamps, this.#sight]) copies.clear();
    if (mine !== undefined) this.#park(mine, share, isInside);
    if (goal !== undefined) this.#showGoal(goal);
    for (const { x, y } of drawing ? this.#holes : []) {
      this.#sight.add([x, y, 0.04], Math.PI / 4, [3.2, 3.2, 0.01], MARK, 0.55);
    }
    for (let i = 1; i < stroke.length; i++) {
      const [a, b] = [stroke[i - 1], stroke[i]];
      const place = /** @type {const} */ ([(a.x + b.x) / 2, (a.y + b.y) / 2, 0.06]);
      const length = Math.hypot(b.x - a.x, b.y - a.y) + 0.6;
      this.#sight.add(place, Math.atan2(b.y - a.y, b.x - a.x), [length, 0.9, 0.02], PENCIL, 0.95);
    }
    for (const learner of learners) {
      const { x, y, heading } = between(learner.before, learner.car, share);
      const { bounce, lifted, luck, state, age } = learner;
      const shake = state === "crashed" ? Math.sin(age * 38) * Math.exp(-age * 6) * 0.16 : 0;
      const roll = shake + Math.sin(bounce * 9) * bounce * 0.12;
      const up = Math.abs(Math.sin(bounce * Math.PI)) * 0.22 + lifted * lifted * 16;
      const size = 1 - 0.75 * lifted ** 3;
      const color = CARS[Math.floor(luck * CARS.length)];
      const isAround = isInside && learner.car === followed?.car;
      const shape = isAround ? bonnets : cars;
      shape.add(
        [x, y, up + (isAround ? SEAT : 0)],
        heading,
        [size, size, size],
        color,
        ENAMEL,
        roll,
      );
      if (learning && !isAround)
        signs.add([x, y, up + 1.4 * size], heading, [size, size, size], PAINT, MATTE, roll);
      this.#carContacts.add([x, y, 0], heading, [LENGTH, WIDTH, 1], PAINT, 0.62 * (1 - lifted));
      if (learner.car === followed?.car && state === "driving")
        this.#showSight(followed, x, y, heading);
    }
    for (const bus of buses) {
      const { x, y, heading } = between(bus.before, bus, share);
      danfos.add([x, y, 0], heading, [1, 1, 1], PAINT, ENAMEL);
      this.#carContacts.add([x, y, 0], heading, [LENGTH + 0.2, WIDTH + 0.05, 1], PAINT, 0.62);
      if (bus.isBraking) {
        this.#lamp(x, y, heading, -2.42, 0.65, 0.91, RED);
        this.#lamp(x, y, heading, -2.42, -0.65, 0.91, RED);
      }
    }
    for (const signal of this.#scenery.signals) {
      const isGreen = lights.isGreen(signal);
      this.#lamp(signal.x, signal.y, signal.angle, 0.19, 0, 3.42, isGreen ? OFF : RED);
      this.#lamp(signal.x, signal.y, signal.angle, 0.19, 0, 3.0, OFF);
      this.#lamp(signal.x, signal.y, signal.angle, 0.19, 0, 2.58, isGreen ? GREEN : OFF);
    }
  }

  /** @param {Mine} mine @param {number} share @param {boolean} isInside */
  #park({ car, before, model, bounce, isBraking, blink }, share, isInside) {
    const { x, y, heading } = between(before, car, share);
    const roll = Math.sin(bounce * 9) * bounce * 0.12;
    const up = Math.abs(Math.sin(bounce * Math.PI)) * 0.16;
    const color = light(model.color);
    const { cars, danfos, kekes, bonnets } = this.#solids;
    const shape = isInside ? bonnets : { car: cars, danfo: danfos, keke: kekes }[model.shape];
    shape.add([x, y, up + (isInside ? SEAT : 0)], heading, [1, 1, 1], color, ENAMEL, roll);
    this.#carContacts.add([x, y, 0], heading, [LENGTH, WIDTH, 1], PAINT, 0.62);
    if (isInside) return;
    const [back, wide, high] = model.lamps;
    for (const side of [-1, 1]) {
      if (isBraking) this.#lamp(x, y, heading, -back, side * wide, high, RED);
      if (blink !== side) continue;
      this.#lamp(x, y, heading, -back - 0.02, side * wide, high, ORANGE);
      this.#lamp(x, y, heading, back - 0.05, side * wide, high - 0.1, ORANGE);
    }
  }

  /** @param {Goal} goal */
  #showGoal({ pin, bay, way: { route, progress }, meters }) {
    // From far away it stands above the houses. Close by, its head has to be in the picture.
    const deep = (shapes.PIN - 4.6) * Math.min(1, Math.max(0, 1 - (meters - 15) / 70));
    this.#solids.pins.add([pin.x, pin.y, -deep], 0, [1, 1, 1], PAINT);
    const beat = 0.5 + 0.5 * Math.sin(this.#time * 5);
    const [cos, sin] = [Math.cos(bay.heading), Math.sin(bay.heading)];
    for (const [ahead, left, length, width] of BAY) {
      const [x, y] = [bay.x + ahead * cos - left * sin, bay.y + ahead * sin + left * cos];
      this.#sight.add([x, y, 0.06], bay.heading, [length, width, 0.01], PENCIL, 0.5 + 0.45 * beat);
    }
    for (let k = 4; k < Math.min(meters, 90); k += 2) {
      const { x, y } = route.at(progress + k);
      const pale = Math.min(1, (k - 3) / 6) * (1 - k / 95);
      this.#sight.add(
        [x, y, 0.05],
        route.heading(progress + k),
        [2.05, 0.7, 0.01],
        PATH,
        0.6 * pale,
      );
    }
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} angle
   * @param {number} ahead
   * @param {number} left
   * @param {number} up
   * @param {Color} color
   */
  #lamp(x, y, angle, ahead, left, up, color) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const place = /** @type {const} */ ([
      x + ahead * cos - left * sin,
      y + ahead * sin + left * cos,
      up - 0.15,
    ]);
    this.#lamps.add(place, angle, [0.05, 0.3, 0.3], color, 1);
  }

  /**
   * Shows what a car knows: how far each beam gets, and where the satnav leads.
   *
   * @param {Guide} guide
   * @param {number} x
   * @param {number} y
   * @param {number} heading
   */
  #showSight({ eyes, traveler }, x, y, heading) {
    BEAMS.forEach((beam, i) => {
      const angle = heading + beam;
      const start = DISC + 0.9;
      const length = Math.max(0.1, eyes.beams[i] - start);
      const middle = start + length / 2;
      const place = /** @type {const} */ ([
        x + Math.cos(angle) * middle,
        y + Math.sin(angle) * middle,
        0.55,
      ]);
      const close = Math.max(0, 1 - eyes.beams[i] / 12);
      const color = /** @type {Color} */ (
        BEAM.map((value, k) => value + (NEAR[k] - value) * close)
      );
      this.#sight.add(place, angle, [length, 0.07, 0.02], color, 0.75);
      const end = /** @type {const} */ ([
        x + Math.cos(angle) * eyes.beams[i],
        y + Math.sin(angle) * eyes.beams[i],
        0.42,
      ]);
      this.#sight.add(end, angle, [0.16, 0.16, 0.16], color, 0.95);
    });
    const { route, progress } = traveler;
    for (let k = 3; k < 34; k++) {
      const spot = route.at(progress + k);
      const place = /** @type {const} */ ([spot.x, spot.y, 0.05]);
      this.#sight.add(
        place,
        route.heading(progress + k),
        [1, 0.8, 0.01],
        PATH,
        0.62 * (1 - k / 34),
      );
    }
  }

  get parts() {
    return {
      solids: Object.values(this.#solids),
      contacts: [this.#contacts, this.#carContacts],
      glows: [this.#lamps, this.#sight],
    };
  }
}

/** @param {{ x: number, y: number }} thing */
function key({ x, y }) {
  return `${x.toFixed(1)} ${y.toFixed(1)}`;
}

/**
 * @param {{ x: number, y: number, heading: number }} a
 * @param {{ x: number, y: number, heading: number }} b
 * @param {number} share
 */
function between(a, b, share) {
  const turn = b.heading - a.heading;
  return {
    x: a.x + (b.x - a.x) * share,
    y: a.y + (b.y - a.y) * share,
    heading: a.heading + (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * share,
  };
}

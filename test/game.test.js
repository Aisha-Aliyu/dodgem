import assert from "node:assert/strict";
import { test } from "node:test";
import { motorTone } from "../public/src/audio/sound.js";
import { WEIGHTS } from "../public/src/cars/brain.js";
import { GRADUATE } from "../public/src/cars/graduate.js";
import { Game } from "../public/src/game/game.js";
import { MODELS, nextModel } from "../public/src/game/garage.js";
import { Player } from "../public/src/game/player.js";
import { Trip } from "../public/src/game/trip.js";
import { Random } from "../public/src/random.js";
import { exits } from "../public/src/roads/route.js";
import { findWays } from "../public/src/roads/satnav.js";
import { Editor } from "../public/src/town/editor.js";
import { sampleDraft } from "../public/src/town/samples.js";
import { furnish } from "../public/src/town/scenery.js";
import { TICK, Traffic } from "../public/src/town/traffic.js";
import { line, ring, town } from "./help.js";

/** @typedef {import("../public/src/learning/lesson.js").Town} Town */
/** @typedef {import("../public/src/game/player.js").Mistake} Mistake */

const EMPTY = { houses: [], trees: [], paint: [], signals: [] };
const GREEN = /** @type {import("../public/src/town/lights.js").Lights} */ (
  /** @type {unknown} */ ({ isGreen: () => true, mayGo: () => true, enter() {} })
);
const RED = /** @type {typeof GREEN} */ (
  /** @type {unknown} */ ({ isGreen: () => false, mayGo: () => false, enter() {} })
);

/** @param {Town} where @param {number} [spot] @param {boolean} [forward] */
function playerIn(where, spot = 20, forward = true) {
  return new Player(where, { street: 0, forward }, spot, new Random(1));
}

/**
 * @param {Player} player
 * @param {number} seconds
 * @param {{ lights?: typeof GREEN, scenery?: import("../public/src/town/scenery.js").Scenery }} [around]
 * @returns {Mistake[]} what went wrong
 */
function drive(player, seconds, { lights = GREEN, scenery = EMPTY } = {}) {
  /** @type {Mistake[]} */
  const mistakes = [];
  for (let t = 0; t < seconds; t += TICK) {
    player.move(lights, [], scenery);
    if (player.mistake !== undefined) mistakes.push(player.mistake);
  }
  return mistakes;
}

test("the satnav finds a way to every street, and nobody finds a shorter one", () => {
  const { streets } = new Editor(sampleDraft("city")).town;
  const random = new Random(5);
  const start = { street: 0, forward: true };
  const ways = findWays(streets, start);
  assert.equal(ways.length, 2 * streets.streets.length, "both directions of every street");
  /** @param {import("../public/src/roads/route.js").Leg} leg */
  const name = ({ street, forward }) => `${street} ${forward}`;
  const shortest = new Map(ways.map(({ legs, meters }) => [name(legs[legs.length - 1]), meters]));
  for (const { legs } of ways) {
    for (let i = 1; i < legs.length; i++)
      assert.ok(exits(streets, legs[i - 1]).some((exit) => name(exit) === name(legs[i])));
  }
  for (let walk = 0; walk < 300; walk++) {
    let leg = start;
    let meters = 0;
    for (let turn = 0; turn < 9; turn++) {
      meters += streets.streets[leg.street].length;
      leg = random.pick(exits(streets, leg));
      assert.ok((shortest.get(name(leg)) ?? 0) <= meters + 1e-6, `${name(leg)} in ${meters} m`);
    }
  }
});

test("the car speeds up with gas, stops with the brake, and rolls out without either", () => {
  const player = playerIn(town(line([-75, 0], [75, 0])));
  player.hands.gas = 1;
  drive(player, 3);
  const { speed } = player;
  assert.ok(speed > 7, `only ${speed} m/s after three seconds`);
  player.hands.gas = 0;
  drive(player, 1);
  assert.ok(player.speed < speed - 0.8 && player.speed > speed - 3);
  player.hands.brake = 1;
  drive(player, 1);
  assert.equal(player.speed, 0);
});

test("without a hand on the wheel the car stays in its lane", () => {
  const player = playerIn(town(ring(60)));
  player.hands.gas = 1;
  for (let k = 0; k < 30; k++) {
    if (player.speed > 8) player.hands.gas = 0;
    else player.hands.gas = 1;
    drive(player, 0.5);
    const { route, progress } = player.traveler;
    const aside = route.aside(player.car.x, player.car.y, progress);
    assert.ok(Math.abs(aside) < 1, `${aside.toFixed(1)} m beside the lane`);
    player.traveler.planAhead(player.car.x, player.car.y);
  }
  assert.equal(player.ground, "road");
});

test("the wheel turns the car to the side where somebody turns it", () => {
  for (const wheel of [1, -1]) {
    const player = playerIn(town(line([-75, 0], [75, 0])));
    player.hands.gas = 1;
    drive(player, 1);
    const before = player.car.heading;
    Object.assign(player.hands, { wheel, isHeld: true });
    drive(player, 0.6);
    assert.equal(Math.sign(player.car.heading - before), wheel);
  }
});

test("the reverse gear drives backwards, and only from a standstill", () => {
  const player = playerIn(town(line([-75, 0], [75, 0])));
  player.hands.gas = 1;
  drive(player, 2);
  player.isReversing = true;
  const { x } = player.car;
  drive(player, 0.5);
  assert.ok(player.car.x > x, "it still rolls forward");
  drive(player, 4);
  assert.ok(player.speed < -1 && player.speed >= -4, `${player.speed} m/s`);
  assert.ok(player.car.x < x);
});

test("nobody drives through a house or a tree", () => {
  const where = town(line([-75, 0], [75, 0]));
  const house = { x: 0, y: -2, angle: 0.4, width: 9, depth: 8, height: 6, pointed: true, luck: 0 };
  const tree = { x: 0, y: -2, radius: 1.5, trunk: 1.2, luck: 0 };
  for (const scenery of [
    { ...EMPTY, houses: [house] },
    { ...EMPTY, trees: [tree] },
  ]) {
    const player = playerIn(where, 40);
    player.hands.gas = 1;
    let bump = 0;
    for (let t = 0; t < 8; t += TICK) {
      player.move(GREEN, [], scenery);
      bump = Math.max(bump, player.bump);
    }
    assert.ok(player.car.x < 0, "it came through");
    assert.ok(bump > 0.5, "nobody felt it");
  }
});

test("grass and pavement slow the car down", () => {
  const player = playerIn(town(line([-75, 0], [75, 0])));
  player.hands.gas = 1;
  drive(player, 3);
  player.car.y = -20;
  drive(player, 1);
  assert.equal(player.ground, "grass");
  assert.ok(player.speed < 5, `${player.speed} m/s on the grass`);
});

test("red lights, potholes and the wrong side are mistakes, and each one counts once", () => {
  const crossing = town(line([-75, 0], [75, 0]), line([0, -75], [0, 75]));
  const west = crossing.streets.streets.findIndex(({ line }) => line.every(({ x }) => x < 5));
  const { from } = crossing.streets.streets[west];
  const isFromEdge = (crossing.streets.places.get(from)?.arms.length ?? 0) === 1;
  for (const [lights, wanted] of /** @type {const} */ ([
    [RED, ["red light"]],
    [GREEN, []],
  ])) {
    const leg = { street: west, forward: isFromEdge };
    const player = new Player(crossing, leg, 20, new Random(1));
    player.hands.gas = 0.6;
    const { stop } = player.traveler.route.crossings[0];
    const mistakes = [];
    while (player.traveler.progress < stop + 1) mistakes.push(...drive(player, TICK, { lights }));
    assert.deepEqual(mistakes, wanted);
  }

  const straight = town(line([-75, 0], [75, 0]));
  straight.holes.push({ x: 0, y: -1.9, radius: 0.55 });
  const player = playerIn(straight, 40);
  player.hands.gas = 0.6;
  assert.deepEqual(drive(player, 8), ["pothole"]);

  straight.holes.pop();
  const other = playerIn(straight);
  other.hands.gas = 0.4;
  drive(other, 1);
  Object.assign(other.car, { y: 1.9 });
  Object.assign(other.hands, { wheel: 0, isHeld: true });
  assert.deepEqual(drive(other, 4), ["wrong side"]);
});

test("whoever stands still or gets hit from behind did nothing wrong", () => {
  const where = town(line([-75, 0], [75, 0]));
  /** @param {number} speed @param {number} ahead @param {boolean} [isBack] */
  const hit = (speed, ahead, isBack = false) => {
    const player = playerIn(where, 40);
    player.hands.gas = 1;
    player.isReversing = isBack;
    drive(player, speed > 0 ? 2 : 0.1);
    if (speed === 0) player.car.speed = 0;
    player.mistake = undefined;
    player.crash({ x: player.car.x + ahead, y: player.car.y });
    assert.equal(player.bump, 1);
    return player.mistake;
  };
  assert.equal(hit(5, 4), "crash");
  assert.equal(hit(5, -4), undefined);
  assert.equal(hit(0, 4), undefined);
  assert.equal(hit(5, -4, true), "crash", "it drove backwards into somebody");
});

test("a trip ends where the pin is, and only when the car stands still", () => {
  const where = town(ring(60));
  const player = playerIn(where);
  const trip = new Trip(player, 0, new Random(3));
  const { seconds } = trip;
  assert.ok(trip.meters > 60 && seconds > 0);
  assert.ok(Math.hypot(trip.pin.x - trip.bay.x, trip.pin.y - trip.bay.y) > 2, "not on the lane");
  player.hands.gas = 1;
  let passed = 0;
  for (let t = 0; t < 240 && !trip.isOver; t += TICK) {
    // The first time, it drives by without stopping.
    const isClose = trip.meters < 6;
    if (isClose && passed > 1) Object.assign(player.hands, { gas: 0, brake: 1 });
    else player.hands.gas = player.speed < 7 ? 1 : 0;
    const before = trip.meters;
    player.move(GREEN, [], EMPTY);
    trip.move(TICK);
    if (trip.meters > before + 20) passed++;
    if (passed < 2) assert.equal(trip.isOver, false, "it is over although the car still drives");
  }
  assert.equal(trip.isOver, true);
  const { x, y } = player.car;
  assert.ok(Math.hypot(trip.bay.x - x, trip.bay.y - y) < 8);
  assert.ok(trip.seconds < 0, "two extra rounds take too long");
  assert.equal(trip.stars, 2);
});

test("the satnav finds a new way when somebody takes a wrong turn", () => {
  const { town: city } = new Editor(sampleDraft("city"));
  const random = new Random(11);
  const player = new Player(city, { street: 0, forward: true }, 5, random);
  const trip = new Trip(player, 4, random);
  // The car is somewhere else all of a sudden, and looks the other way.
  const other = city.streets.streets.reduce((a, b) => (b.length > a.length ? b : a));
  const k = Math.floor(other.line.length / 2);
  const [a, b] = [other.line[k], other.line[k + 1]];
  Object.assign(player.car, { ...a, heading: Math.atan2(b.y - a.y, b.x - a.x), speed: 2 });
  for (let t = 0; t < 1.5; t += TICK) {
    player.move(GREEN, [], EMPTY);
    trip.move(TICK);
  }
  const { route, progress } = player.traveler;
  assert.ok(Math.abs(route.aside(player.car.x, player.car.y, progress)) < 4, "the way starts here");
  const end = route.at(progress + trip.meters);
  assert.ok(Math.hypot(end.x - trip.bay.x, end.y - trip.bay.y) < 2, "and leads to the same pin");
});

test("a trained autopilot gets to three pins in the city", () => {
  const { town: city } = new Editor(sampleDraft("city"));
  const random = new Random(7);
  const traffic = new Traffic(city, random);
  traffic.scenery = furnish(city.streets, city.surface);
  traffic.teach(GRADUATE, new Float32Array(WEIGHTS));
  traffic.room = 8;
  const player = new Player(city, { street: 0, forward: true }, 20, random);
  player.brain.weights = GRADUATE;
  player.isAutopilot = true;
  traffic.player = player;
  for (let number = 0; number < 3; number++) {
    const trip = new Trip(player, number, random);
    for (let t = 0; t < 150 && !trip.isOver; t += TICK) {
      traffic.move();
      trip.move(TICK);
    }
    assert.ok(trip.isOver, `trip ${number} never ended`);
    assert.ok(trip.stars > 1);
  }
});

test("a drive starts where the road is free, and stars are kept", () => {
  /** @type {Map<string, string>} */
  const memory = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (/** @type {string} */ key) => memory.get(key) ?? null,
      setItem: (/** @type {string} */ key, /** @type {string} */ text) => memory.set(key, text),
    },
  });
  /** @type {string[]} */
  const unlocked = [];
  const nothing = () => {};
  const parts = /** @type {ConstructorParameters<typeof Game>[0]} */ (
    /** @type {unknown} */ ({
      sound: { drive: nothing, win: nothing, speak: nothing, warn: nothing, bump: nothing },
      cockpit: { release: nothing, shout: nothing },
      random: new Random(2),
      finished: (
        /** @type {Trip} */ _,
        /** @type {readonly import("../public/src/game/garage.js").Model[]} */ models,
      ) => unlocked.push(...models.map(({ name }) => name)),
    })
  );
  for (const name of /** @type {const} */ (["ring", "village", "city"])) {
    const where = new Editor(sampleDraft(name)).town;
    const game = new Game(parts);
    const traffic = new Traffic(where, new Random(4));
    for (let i = 0; i < 200; i++) traffic.move();
    game.park(traffic, GRADUATE);
    const { player } = game;
    assert.ok(player !== undefined);
    const { route, progress } = player.traveler;
    for (const { x, y } of where.holes) {
      const at = route.find(x, y, progress + 15);
      const isInTheWay = at > progress && at < progress + 30 && Math.abs(route.aside(x, y, at)) < 2;
      assert.ok(!isInTheWay, `a pothole ${at - progress} m ahead in the ${name}`);
    }
    for (const { car } of traffic.learners)
      assert.ok(Math.hypot(car.x - player.car.x, car.y - player.car.y) > 20);
  }

  const game = new Game(parts);
  const traffic = new Traffic(town(ring(60)), new Random(4));
  traffic.room = 0;
  traffic.learners = [];
  game.park(traffic, GRADUATE);
  assert.ok(game.player !== undefined);
  game.player.isAutopilot = true;
  game.start();
  for (let t = 0; t < 120 && game.trip?.isOver === false; t += TICK) {
    traffic.move();
    game.move();
  }
  assert.equal(game.trip?.stars, 3);
  assert.deepEqual(unlocked, ["Blue"]);
  assert.equal(new Game(parts).profile.stars, 3, "they are still there on the next day");
  // Somebody could write anything into the memory of their browser.
  memory.set("dodgem player", JSON.stringify({ stars: 1, model: 7, trips: "many", seat: 3 }));
  const { profile } = new Game(parts);
  assert.deepEqual(profile, { stars: 1, trips: 0, model: 0, seat: "inside", isLoud: true });
});

test("every car in the garage costs more than the one before", () => {
  assert.equal(MODELS.filter(({ stars }) => stars === 0).length, 2);
  for (let i = 2; i < MODELS.length; i++) assert.ok(MODELS[i].stars > MODELS[i - 1].stars);
  assert.equal(nextModel(0)?.name, "Blue");
  assert.equal(nextModel(6)?.name, "Black");
  assert.equal(nextModel(1000), undefined);
});

test("a motor gets higher with the speed, and lower when it takes the next gear", () => {
  for (const shape of /** @type {const} */ (["car", "danfo", "keke"])) {
    let gears = 1;
    let before = motorTone(shape, 0);
    for (let speed = 0.1; speed <= 14; speed += 0.1) {
      const tone = motorTone(shape, speed);
      assert.ok(tone > 15 && tone < 420);
      if (tone < before) {
        gears++;
        assert.ok(before / tone > 1.5, `gear ${gears} of the ${shape} starts too high`);
      }
      before = tone;
    }
    assert.equal(gears, shape === "car" ? 1 : 4);
  }
});

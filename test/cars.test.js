import assert from "node:assert/strict";
import { test } from "node:test";
import { Brain, WEIGHTS } from "../public/src/cars/brain.js";
import { Car, collide, TOP_SPEED } from "../public/src/cars/car.js";
import { BEAMS, Eyes, SIGHT } from "../public/src/cars/eyes.js";
import { Random } from "../public/src/random.js";
import { plan } from "../public/src/roads/route.js";
import { line, town } from "./help.js";

/** @param {Car} car @param {number} wheel @param {number} pedal @param {number} seconds */
function drive(car, wheel, pedal, seconds) {
  for (let time = 0; time < seconds; time += 0.05) car.move(wheel, pedal, 0.05);
}

test("full throttle never gets faster than the top speed", () => {
  const car = new Car(0, 0, 0);
  for (let step = 0; step < 1200; step++) {
    car.move(0, 1, 0.05);
    assert.ok(car.speed < TOP_SPEED, `${car.speed} m/s`);
  }
  assert.ok(car.speed > 10);
  assert.equal(car.y, 0);
});

test("a wheel in a pothole counts, brushing its edge doesn't", () => {
  const car = new Car(0, 0, 0);
  assert.equal(car.drivesOver({ x: 1, y: 0.9, radius: 0.55 }), true);
  assert.equal(car.drivesOver({ x: 1, y: 1.4, radius: 0.55 }), false);
  assert.equal(car.drivesOver({ x: 4, y: 0.9, radius: 0.55 }), false);
});

test("the brakes stop a car and don't make it drive backwards", () => {
  const car = new Car(0, 0, 0);
  car.speed = 12;
  drive(car, 0, -1, 5);
  assert.equal(car.speed, 0);
  assert.ok(car.x > 6 && car.x < 12, `it took ${car.x.toFixed(1)} m`);
});

test("a fast car can't turn as sharply as a slow one", () => {
  const radius = (/** @type {number} */ speed) => {
    const car = new Car(0, 0, 0);
    car.speed = speed;
    car.steering = 0.6;
    const before = car.heading;
    car.move(1, 0, 0.05);
    return (speed * 0.05) / (car.heading - before);
  };
  assert.ok(radius(3) < 5);
  assert.ok(radius(12) > 20);
});

test("cars that overlap collide, and cars in two lanes don't", () => {
  const car = { x: 0, y: 0, heading: 0 };
  assert.equal(collide(car, { x: 3, y: 0.5, heading: 0.2 }), true);
  assert.equal(collide(car, { x: 0, y: 4, heading: Math.PI }), false);
  assert.equal(collide(car, { x: 9, y: 0, heading: 0 }), false);
});

test("beams stop at the edge of the road, and at other cars", () => {
  const { streets, surface } = town(line([-60, 0], [60, 0]));
  const [{ line: road }] = streets.streets;
  const forward = road[0].x < 0;
  const route = plan(streets, [{ street: 0, forward }]);
  const car = new Car(-20, -2, 0);
  const progress = 40;
  const eyes = new Eyes();
  const straight = BEAMS.indexOf(0);
  eyes.look(car, surface, route, progress, Number.POSITIVE_INFINITY, [], []);
  assert.equal(eyes.beams[straight], SIGHT);
  const right = 2 / Math.sin(-BEAMS[0]);
  assert.ok(Math.abs(eyes.beams[0] - right) < 0.15, `${eyes.beams[0]} instead of ${right}`);

  eyes.look(
    car,
    surface,
    route,
    progress,
    Number.POSITIVE_INFINITY,
    [],
    [{ x: -5, y: -2, heading: 0 }],
  );
  assert.ok(eyes.beams[straight] > 11 && eyes.beams[straight] < 14);
  assert.ok(eyes.stop < 12, "it is a car to stop for");
});

test("a brain answers with numbers between -1 and 1", () => {
  const random = new Random(7);
  const brain = new Brain(Float32Array.from({ length: WEIGHTS }, () => 3 * random.normal()));
  const senses = new Eyes().senses.map(() => random.between(-1, 1));
  brain.think(senses);
  assert.ok(Math.abs(brain.wheel) <= 1 && Math.abs(brain.pedal) <= 1);
  const { wheel, pedal } = brain;
  brain.think(senses);
  assert.deepEqual([brain.wheel, brain.pedal], [wheel, pedal]);
});

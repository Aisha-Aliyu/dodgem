import assert from "node:assert/strict";
import { test } from "node:test";
import { Random } from "../public/src/random.js";
import { Network } from "../public/src/roads/network.js";
import { plan, travel } from "../public/src/roads/route.js";
import { locate, survey } from "../public/src/roads/streets.js";
import { LANE, Surface } from "../public/src/roads/surface.js";
import { count, draw, line, ring, town } from "./help.js";

test("one stroke makes one road with two dead ends", () => {
  const network = draw(line([-50, 0], [50, 0]));
  assert.deepEqual(count(network), { streets: 1, junctions: 0, deadEnds: 2 });
});

test("a stroke that ends where it started makes a ring", () => {
  const network = draw(ring(40));
  assert.deepEqual(count(network), { streets: 1, junctions: 0, deadEnds: 0 });
});

test("two roads that cross make one junction", () => {
  const network = draw(line([-50, 0], [50, 0]), line([0, -50], [0, 50]));
  assert.deepEqual(count(network), { streets: 4, junctions: 1, deadEnds: 4 });
});

test("a road that ends near another one joins it", () => {
  const network = draw(line([-50, 0], [50, 0]), line([0, 50], [0, 6]));
  assert.deepEqual(count(network), { streets: 3, junctions: 1, deadEnds: 3 });
});

test("junctions that are too close become one", () => {
  const network = draw(line([-60, 0], [60, 0]), line([-8, -50], [-8, 50]), line([8, -50], [8, 50]));
  assert.equal(count(network).junctions, 1);
});

test("a dot is not a road", () => {
  const network = draw();
  assert.equal(network.draw(line([0, 0], [3, 0])), false);
  assert.equal(network.isEmpty, true);
});

test("roads stay on the mat", () => {
  const network = draw(line([-200, 70], [200, 70]));
  for (const { x, y } of network.points.values()) {
    assert.ok(Math.abs(x) <= 67 && Math.abs(y) <= 67, `${x}, ${y} is too close to the edge`);
  }
});

test("erasing the middle of a road leaves two roads", () => {
  const network = draw(line([-60, 0], [60, 0]));
  assert.equal(network.erase({ x: 0, y: 0 }, 6), true);
  assert.deepEqual(count(network), { streets: 2, junctions: 0, deadEnds: 4 });
});

test("the eraser cuts a long straight road that has only two points", () => {
  const network = Network.from([
    [
      { x: -60, y: 0 },
      { x: 60, y: 0 },
    ],
  ]);
  assert.equal(network.erase({ x: 1, y: 0 }, 5), true);
  assert.deepEqual(count(network), { streets: 2, junctions: 0, deadEnds: 4 });
});

test("no bend is sharper than a car can drive", () => {
  const { streets } = survey(draw(line([-50, -30], [0, 30], [50, -30])));
  assert.equal(streets.length, 1);
  const [{ line: road }] = streets;
  assert.ok(road.length > 60, "the bend is still there");
  for (let i = 2; i < road.length - 2; i++) {
    const before = Math.atan2(road[i].y - road[i - 2].y, road[i].x - road[i - 2].x);
    const after = Math.atan2(road[i + 2].y - road[i].y, road[i + 2].x - road[i].x);
    const turn = Math.abs(Math.atan2(Math.sin(after - before), Math.cos(after - before)));
    assert.ok(4 / turn > 6, `a radius of ${(4 / turn).toFixed(1)} m`);
  }
});

test("the surface knows how far it is to the edge of the road", () => {
  const surface = new Surface(survey(draw(line([-60, 0], [60, 0]))), 90);
  assert.ok(Math.abs(surface.at(0, 0) + LANE) < 0.1, "the middle");
  assert.ok(Math.abs(surface.at(10, LANE)) < 0.1, "the edge");
  assert.ok(Math.abs(surface.at(-10, 10) - (10 - LANE)) < 0.1, "beside the road");
  assert.ok(surface.at(500, 500) > 10, "far away");
});

test("a spot knows how far away the nearest road is, even past its end", () => {
  const streets = survey(draw(line([-50, 0], [50, 0])));
  const [{ line: road }] = streets.streets;
  const end = Math.max(road[0].x, road[road.length - 1].x);
  const { street, left } = locate(streets, { x: end + 25, y: 0 });
  assert.equal(street, 0);
  assert.ok(Math.abs(Math.abs(left) - 25) < 0.01, `${left} m`);
});

test("cars drive on the right", () => {
  const { streets } = town(line([-60, 0], [60, 0]));
  for (const forward of [true, false]) {
    const route = plan(streets, [{ street: 0, forward }]);
    for (let meters = 5; meters < route.length - 5; meters += 5) {
      const { y } = route.at(meters);
      const right = Math.cos(route.heading(meters)) > 0 ? -LANE / 2 : LANE / 2;
      assert.ok(Math.abs(y - right) < 0.1, `${y} instead of ${right}`);
    }
  }
});

test("a route is as long as somebody needs it, also on the inside of a bend", () => {
  const { streets } = town(ring(12));
  for (const forward of [true, false]) {
    const route = travel(streets, [{ street: 0, forward }], 500, new Random(1));
    assert.ok(route.length >= 500, `only ${route.length} m`);
  }
});

test("a road that folds back onto itself still leads somewhere", () => {
  const folded = [-40, 0, -280, 0, -120, 0, -40, 0, 160, 0];
  const points = [];
  for (let i = 0; i < folded.length; i += 2)
    points.push({ x: folded[i] / 4, y: folded[i + 1] / 4 });
  const streets = survey(Network.from([points]));
  const route = plan(streets, [{ street: 0, forward: true }]);
  assert.ok(route.length > 60);
  assert.ok([...route.x, ...route.y, ...route.cos, ...route.starts].every(Number.isFinite));
});

test("a route keeps to its lane", () => {
  const { streets, surface } = town(
    ring(50),
    line([-70, 0], [70, 0]),
    line([0, -70], [0, 70]),
    line([40, 40], [64, 64]),
  );
  for (let seed = 0; seed < 20; seed++) {
    const random = new Random(seed);
    const street = Math.floor(random.next() * streets.streets.length);
    const route = travel(streets, [{ street, forward: seed % 2 === 0 }], 400, random);
    for (let meters = 0; meters < route.length; meters++) {
      const { x, y } = route.at(meters);
      assert.ok(surface.at(x, y) < -1, `seed ${seed} leaves the road after ${meters} m`);
    }
    for (const { stop, clear } of route.crossings) assert.ok(stop < clear);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { Camera, STEEPEST } from "../public/src/view/camera.js";
import { CarCamera, SEAT_NAMES } from "../public/src/view/car-camera.js";
import { cross, minus, unit } from "../public/src/view/matrix.js";
import { bonnet, CORNER_SIZE, car, danfo } from "../public/src/view/shapes.js";

/** @param {number} width @param {number} height @param {number} pitch */
function cameraFor(width, height, pitch) {
  const camera = new Camera();
  camera.resize(width, height, { top: 0, right: 0, bottom: 0, left: 0 });
  const corners = [-82, 82].flatMap((x) => [-82, 82].map((y) => ({ x, y })));
  camera.frame(corners, -Math.PI / 2, pitch);
  arrive(camera);
  return camera;
}

/** Skips the way to where the camera is going. @param {Camera} camera */
function arrive(camera) {
  camera.move(100);
}

test("the whole mat fits on the screen, also on a narrow phone", () => {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [280, 653],
  ]) {
    const camera = cameraFor(width, height, STEEPEST);
    const [left, right] = [camera.ground(0, height / 2), camera.ground(width, height / 2)];
    assert.ok(left.x < -81.5 && right.x > 81.5, `from ${left.x} to ${right.x} at ${width}`);
  }
});

test("two fingers hold on to the ground while they turn and zoom", () => {
  for (const pitch of [STEEPEST, 1.2]) {
    const camera = cameraFor(800, 800, pitch);
    camera.goal.distance = 80;
    arrive(camera);
    const [from, to] = [
      { x: 560, y: 500 },
      { x: 540, y: 470 },
    ];
    const before = camera.ground(from.x, from.y);
    camera.pinch({ from, to, zoom: 1.1, twist: 0.35 });
    arrive(camera);
    const after = camera.ground(to.x, to.y);
    const drift = Math.hypot(after.x - before.x, after.y - before.y);
    assert.ok(drift < 0.6, `the ground moved ${drift.toFixed(2)} m under the fingers`);
  }
});

test("a wild swipe right before a pinch doesn't break the picture", () => {
  const camera = cameraFor(800, 800, 0.22);
  camera.turn(0, -44);
  camera.pinch({ from: { x: 550, y: 400 }, to: { x: 545, y: 400 }, zoom: 1.1, twist: 0 });
  arrive(camera);
  assert.ok(camera.matrix.every(Number.isFinite));
});

/**
 * Where something is in a picture: from -1 to 1, to the right and up.
 *
 * @param {import("../public/src/view/matrix.js").Matrix} matrix
 * @param {readonly [number, number, number]} spot
 */
function project(matrix, [x, y, z]) {
  const [a, b, , w] = [0, 1, 2, 3].map(
    (k) => matrix[k] * x + matrix[k + 4] * y + matrix[k + 8] * z + matrix[k + 12],
  );
  return { x: a / w, y: b / w, isInFront: w > 0 };
}

/** @param {CarCamera} camera @param {{ x: number, y: number, heading: number }} car */
function follow(camera, car) {
  for (let k = 0; k < 60; k++) camera.move(0.1, car);
}

test("the car stays in the part of the picture that nothing covers", () => {
  const car = { x: 12, y: -7, heading: 2.2 };
  for (const [width, height, left, bottom] of [
    [844, 390, 0, 0],
    [844, 390, 380, 0],
    [810, 1080, 0, 500],
    [2560, 1080, 0, 0],
  ]) {
    for (const seat of SEAT_NAMES.filter((name) => name !== "inside")) {
      const camera = new CarCamera();
      camera.resize(width, height, { left, bottom });
      camera.take(seat, 0);
      follow(camera, car);
      const { x, y, isInFront } = project(camera.matrix, [car.x, car.y, 0.7]);
      const place = `${seat} at ${width} by ${height}: ${x.toFixed(2)}, ${y.toFixed(2)}`;
      const middle = left / width;
      assert.ok(isInFront && Math.abs(x - middle) < 0.6 * (1 - middle), place);
      assert.ok(y > (2 * bottom) / height - 1 && y < 1, place);
    }
  }
});

test("the camera comes closer before it would end up in a house", () => {
  const house = { x: -9, y: 0, angle: 0.3, width: 9, depth: 9, height: 6, pointed: true, luck: 0 };
  const car = { x: 0, y: 0, heading: 0 };
  const camera = new CarCamera();
  camera.take("behind", 0);
  follow(camera, car);
  const free = camera.eye[0];
  camera.houses = [house];
  follow(camera, car);
  assert.ok(free < -8 && camera.eye[0] > -4.5 && camera.eye[0] < -1, `${camera.eye[0]}`);
});

test("the mirror shows what is behind the car, and swaps nothing", () => {
  const camera = new CarCamera();
  const { matrix } = camera.mirror({ x: 0, y: 0, heading: 0 }, 3);
  // In a mirror, a car behind on the left is on the left. A camera would have it on the right.
  const left = project(matrix, [-40, 3, 1]);
  assert.ok(left.isInFront && left.x < 0 && left.x > -1);
  assert.equal(project(matrix, [40, 0, 1]).isInFront, false);
});

test("the nose of the car has no folds", () => {
  const shape = bonnet();
  for (let at = 0; at < shape.length; at += 3 * CORNER_SIZE) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const [x, y, z] = shape.subarray(at + k * CORNER_SIZE);
      return /** @type {const} */ ([x, y, z]);
    });
    const [, side] = unit(cross(minus(b, a), minus(c, a)));
    const y = a[1] + b[1] + c[1];
    assert.ok(side * Math.sign(y) > -0.5, "a piece of the body faces the wrong side");
  }
});

test("tires face the road", () => {
  for (const shape of [car(), danfo()]) {
    let count = 0;
    for (let at = 0; at < shape.length; at += 3 * CORNER_SIZE) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const [x, y, z] = shape.subarray(at + k * CORNER_SIZE);
        return /** @type {const} */ ([x, y, z]);
      });
      if (Math.min(a[2], b[2], c[2]) > 0.01) continue;
      const [, , up] = unit(cross(minus(b, a), minus(c, a)));
      assert.ok(up < 0.001, "a piece of a tire faces up");
      if (up < -0.9) count++;
    }
    assert.ok(count >= 8, `only ${count} pieces touch the road`);
  }
});

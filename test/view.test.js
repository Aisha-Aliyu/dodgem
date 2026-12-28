import assert from "node:assert/strict";
import { test } from "node:test";
import { Camera, STEEPEST } from "../public/src/view/camera.js";
import { cross, minus, unit } from "../public/src/view/matrix.js";
import { CORNER_SIZE, car, danfo } from "../public/src/view/shapes.js";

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

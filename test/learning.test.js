import assert from "node:assert/strict";
import { test } from "node:test";
import { HIDDEN, WEIGHTS } from "../public/src/cars/brain.js";
import { SENSES } from "../public/src/cars/eyes.js";
import { teach } from "../public/src/learning/class.js";
import { Evolution, PUPILS } from "../public/src/learning/evolution.js";
import { DRIVES, EXERCISES, examine, examTown } from "../public/src/learning/exam.js";
import { prepare, take, topics } from "../public/src/learning/lesson.js";
import { School } from "../public/src/learning/school.js";
import { Random } from "../public/src/random.js";
import { load, save } from "../public/src/storage.js";
import { Editor } from "../public/src/town/editor.js";
import { sampleDraft } from "../public/src/town/samples.js";
import { line, ring, town } from "./help.js";

/** @typedef {import("../public/src/learning/school.js").Classroom} Classroom */
/** @typedef {import("../public/src/learning/lesson.js").Town} Town */

/** A brain that ignores the world and only ever does one thing with the pedal. @param {number} pedal */
function stubborn(pedal) {
  const weights = new Float32Array(WEIGHTS);
  weights[(SENSES + 1) * HIDDEN + HIDDEN + 1] = pedal;
  return weights;
}
const RECKLESS = stubborn(3);

/** @param {Town} place @returns {Classroom} */
const classroom = (place) => async (notes, brains) => teach(place, notes, brains);

test("the same note gives the same lesson, and the same drive", () => {
  const place = town(ring(50), line([-60, 0], [60, 0]));
  const drive = () => take(RECKLESS, prepare(place, "junction", new Random(12)));
  assert.deepEqual(drive(), drive());
});

test("a car that never turns doesn't get far on a ring road", () => {
  const place = town(ring(45));
  for (let seed = 0; seed < 10; seed++) {
    const lesson = { ...prepare(place, "bends", new Random(seed)), oncoming: [] };
    const { mistake, meters } = take(RECKLESS, lesson);
    assert.equal(mistake, "off the road");
    assert.ok(meters < 60);
  }
});

test("a car that never brakes runs the red light", () => {
  const place = town(line([-60, 0], [60, 0]), line([0, -60], [0, 60]));
  for (let seed = 0; seed < 10; seed++) {
    const lesson = prepare(place, "red light", new Random(seed));
    const waits = lesson.waits.map(() => 60);
    assert.equal(take(RECKLESS, { ...lesson, waits }).mistake, "ran a red light");
  }
});

test("a car that only brakes is stuck", () => {
  const { mistake, seconds } = take(stubborn(-3), prepare(town(ring(60)), "bends", new Random(1)));
  assert.equal(mistake, "stuck");
  assert.ok(seconds > 9);
});

test("evolution gets closer to what is good, without knowing what that is", () => {
  const random = new Random(4);
  const secret = Float32Array.from({ length: WEIGHTS }, () => random.between(-1, 1));
  /** @param {Float32Array} brain */
  const score = (brain) => -Math.hypot(...brain.map((weight, i) => weight - secret[i]));
  const evolution = new Evolution();
  const start = score(evolution.average);
  for (let generation = 0; generation < 150; generation++) {
    const brains = Array.from({ length: PUPILS }, () => evolution.invent(random));
    evolution.learn(brains, brains.map(score));
  }
  assert.ok(score(evolution.average) > start / 3, `from ${start} to ${score(evolution.average)}`);
});

test("it makes no difference how many classrooms there are", async () => {
  const place = town(ring(50));
  const [one, three] = [new School(new Random(8)), new School(new Random(8))];
  const room = classroom(place);
  for (let generation = 0; generation < 3; generation++) {
    await one.runGeneration(["bends"], [room]);
    await three.runGeneration(["bends"], [room, room, room]);
  }
  assert.deepEqual(one.evolution.average, three.evolution.average);
});

test("a class gets more lessons about what it is bad at", async () => {
  const lessons = { bends: 0, junction: 0 };
  /** @type {Classroom} In this classroom everyone passes bends, and nobody passes junctions. */
  const room = async (notes, brains) => {
    for (const { topic } of notes) lessons[/** @type {"bends" | "junction"} */ (topic)]++;
    const answers = Array.from({ length: brains.length / WEIGHTS }, () => notes).flat();
    return {
      scores: Float32Array.from(answers, () => 0),
      passed: Uint8Array.from(answers, ({ topic }) => (topic === "bends" ? 1 : 0)),
    };
  };
  const school = new School(new Random(6));
  for (let i = 0; i < 40; i++) await school.runGeneration(["bends", "junction"], [room]);
  assert.ok(lessons.junction > 1.7 * lessons.bends, JSON.stringify(lessons));
  assert.ok(lessons.bends > 100, "nobody should forget how to drive around a bend");
  assert.ok((school.skills.get("bends") ?? 0) > 0.95);
  assert.equal(school.skills.get("junction"), 0);
});

test("a brain that knows nothing fails every exercise of the test", () => {
  for (const { topic, passed, reports } of examine(RECKLESS)) {
    assert.equal(reports.length, DRIVES);
    assert.ok(passed <= 1, `${topic}: ${passed}`);
  }
});

test("the roads of the test have everything in them", () => {
  const { town: place } = examTown();
  assert.deepEqual(topics({ ...place, buses: [{ x: 0, y: 0 }] }), EXERCISES);
  assert.equal(place.holes.length, 6);
});

// This is the whole idea in one test, so it may take a while.
test("cars learn what their town can teach, and only that", { timeout: 240_000 }, async () => {
  /** @param {Town} place @param {number} generations */
  const learnIn = async (place, generations) => {
    const school = new School(new Random(2));
    for (let i = 0; i < generations; i++)
      await school.runGeneration(topics(place), [classroom(place)]);
    return Object.fromEntries(
      examine(school.evolution.average).map(({ topic, passed }) => [topic, passed]),
    );
  };
  const [fromRing, fromCity] = [
    await learnIn(new Editor(sampleDraft("ring")).town, 100),
    await learnIn(new Editor(sampleDraft("city")).town, 220),
  ];
  const total = Object.values(fromCity).reduce((sum, passed) => sum + passed, 0);
  assert.ok(total >= 45, `the cars from the city pass ${total} of 60: ${JSON.stringify(fromCity)}`);
  assert.ok(fromRing.junction <= 3 && fromRing["dead end"] <= 3, JSON.stringify(fromRing));
});

test("what the cars know is still there tomorrow", () => {
  /** @type {Map<string, string>} */
  const shelf = new Map();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (/** @type {string} */ key) => shelf.get(key) ?? null,
      setItem: (/** @type {string} */ key, /** @type {string} */ value) => shelf.set(key, value),
    },
  });
  assert.equal(load(), undefined);
  const { evolution } = new School(new Random(1));
  evolution.average.fill(0.5);
  evolution.generation = 12;
  const draft = sampleDraft("village");
  save({ draft, brain: evolution, skills: { bends: 0.8 }, hasLicense: true });
  const memory = load();
  assert.equal(JSON.stringify(memory?.draft), JSON.stringify(draft));
  assert.deepEqual(memory?.brain.average, evolution.average);
  assert.equal(memory?.brain.generation, 12);
  assert.equal(memory?.skills.bends, 0.8);
  assert.equal(memory?.hasLicense, true);
  for (const broken of ["", "{}", "[1", '{"town":"A","average":[]}']) {
    for (const key of shelf.keys()) shelf.set(key, broken);
    assert.equal(load(), undefined, broken);
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { MODELS } from "../public/src/game/garage.js";
import { EXERCISES } from "../public/src/learning/exam.js";
import { garageNews, news, tripReport, verdict } from "../public/src/ui/words.js";

/** @typedef {import("../public/src/learning/lesson.js").Topic} Topic */

/** Results with this many passed drives for each exercise. @param {...number} passed */
const results = (...passed) =>
  EXERCISES.map((topic, i) => ({ topic, reports: [], passed: passed[i] }));

/** @param {Partial<Record<Topic, number>>} shares */
const skills = (shares) => new Map(/** @type {[Topic, number][]} */ (Object.entries(shares)));

const everything = skills(Object.fromEntries(EXERCISES.map((topic) => [topic, 0.9])));

test("one mistake in every exercise is still a pass", () => {
  assert.match(verdict(results(9, 9, 9, 9, 9, 9), everything).text, /passed/);
  assert.match(verdict(results(10, 10, 10, 10, 10, 8), everything).text, /^Failed at danfos/);
});

test("the verdict says what is missing in the town, and hands over the right tool", () => {
  const { text, wish } = verdict(
    results(10, 9, 10, 10, 2, 9),
    skills({ bends: 0.9, junction: 0.9, "red light": 0.9, "dead end": 0.9, danfo: 0.9 }),
  );
  assert.match(text, /no potholes/);
  assert.equal(wish?.tool, "hole");
});

test("cars that only know their own roads need other roads, and beginners need practice", () => {
  const good = verdict(results(10, 9, 10, 6, 9, 9), everything);
  assert.match(good.text, /new to them/);
  assert.equal(good.wish?.tool, "road");
  const half = skills(Object.fromEntries(EXERCISES.map((topic) => [topic, 0.4])));
  const weak = verdict(results(10, 9, 10, 6, 9, 9), half);
  assert.match(weak.text, /more practice/);
  assert.equal(weak.wish, undefined);
});

test("the news follow the skills", () => {
  assert.match(news(new Map(), [], 50), /no roads yet/);
  assert.match(news(new Map(), EXERCISES, 0), /know nothing/);
  assert.match(news(skills({ bends: 0.1 }), ["bends"], 30), /off the road/);
  assert.match(
    news(skills({ bends: 0.9, pothole: 0.2 }), ["bends", "pothole"], 60),
    /Next: potholes/,
  );
  assert.match(news(everything, EXERCISES, 200), /ready for the driving test/);
});

test("the report of a trip says what went wrong", () => {
  assert.deepEqual(tripReport({ mistakes: [], seconds: 4.2, stars: 3 }), {
    title: "Perfect drive",
    lines: ["No mistakes", "In time"],
  });
  const { title, lines } = tripReport({
    mistakes: ["pothole", "red light", "pothole"],
    seconds: -0.4,
    stars: 1,
  });
  assert.equal(title, "You got there");
  assert.deepEqual(lines, ["3 mistakes: pothole, red light", "1 second too late"]);
});

test("the garage always has something to look forward to", () => {
  assert.equal(garageNews([], 5), "1 more star for the orange car");
  assert.equal(
    garageNews([MODELS[2], MODELS[3]], 6),
    "New in your garage: the blue car and the orange car",
  );
  assert.match(garageNews([], 999), /every car/);
});

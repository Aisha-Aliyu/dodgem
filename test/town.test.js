import assert from "node:assert/strict";
import { test } from "node:test";
import { WEIGHTS } from "../public/src/cars/brain.js";
import { prepare, take, topics } from "../public/src/learning/lesson.js";
import { Random } from "../public/src/random.js";
import { Editor } from "../public/src/town/editor.js";
import { fits, fromText, toText } from "../public/src/town/link.js";
import { SAMPLES, sampleDraft } from "../public/src/town/samples.js";
import { furnish } from "../public/src/town/scenery.js";
import { Traffic } from "../public/src/town/traffic.js";
import { line } from "./help.js";

/** @typedef {import("../public/src/geometry.js").Point} Point */
/** @typedef {import("../public/src/town/editor.js").Tool} Tool */

const EMPTY = { roads: [], holes: [], buses: [] };

/** @param {Editor} editor @param {readonly Point[]} stroke */
function drawRoad(editor, stroke) {
  editor.start("road", stroke[0]);
  for (let i = 1; i < stroke.length; i++) editor.move("road", stroke[i], stroke[i - 1]);
  return editor.finish("road", stroke[stroke.length - 1]);
}

/** @param {Editor} editor @param {Tool} tool @param {Point} spot */
function tap(editor, tool, spot) {
  editor.start(tool, spot);
  return editor.finish(tool, spot);
}

test("a town can teach what is in it, and nothing else", () => {
  const editor = new Editor(EMPTY);
  assert.deepEqual(topics(editor.town), []);
  drawRoad(editor, line([-60, 0], [60, 0]));
  assert.deepEqual(topics(editor.town), ["bends", "dead end"]);
  drawRoad(editor, line([0, -60], [0, 60]));
  tap(editor, "hole", { x: 35, y: 2 });
  tap(editor, "bus", { x: -35, y: 2 });
  const all = ["bends", "junction", "red light", "dead end", "pothole", "danfo"];
  assert.deepEqual(topics(editor.town), all);
});

test("a second tap takes a pothole or a danfo away again", () => {
  const editor = new Editor(EMPTY);
  drawRoad(editor, line([-60, 0], [60, 0]));
  for (const tool of /** @type {Tool[]} */ (["hole", "bus"])) {
    tap(editor, tool, { x: 5, y: -2 });
    assert.equal(editor.town.holes.length + editor.town.buses.length, 1);
    tap(editor, tool, { x: 5, y: -2 });
    assert.equal(editor.town.holes.length + editor.town.buses.length, 0);
  }
});

test("potholes need a road, and room to drive around them", () => {
  const editor = new Editor(EMPTY);
  assert.notEqual(tap(editor, "hole", { x: 0, y: 0 }), "");
  drawRoad(editor, line([-60, 0], [60, 0]));
  assert.notEqual(tap(editor, "hole", { x: 0, y: 30 }), "");
  assert.equal(tap(editor, "hole", { x: 0, y: -2 }), "");
  assert.notEqual(tap(editor, "hole", { x: 7, y: -2 }), "", "two in a row leave no way through");
  assert.equal(editor.town.holes.length, 1);
});

test("what is on a road goes when the road goes, and undo brings it back", () => {
  const editor = new Editor(EMPTY);
  drawRoad(editor, line([-60, 0], [60, 0]));
  tap(editor, "hole", { x: 30, y: 2 });
  tap(editor, "bus", { x: 30, y: -2 });
  editor.start("erase", { x: 10, y: 0 });
  editor.move("erase", { x: 60, y: 0 }, { x: 10, y: 0 });
  editor.finish("erase", { x: 60, y: 0 });
  assert.deepEqual([editor.town.holes.length, editor.town.buses.length], [0, 0]);
  editor.undo();
  assert.deepEqual([editor.town.holes.length, editor.town.buses.length], [1, 1]);
});

test("undo brings back exactly what was there", () => {
  for (const name of /** @type {(keyof typeof SAMPLES)[]} */ (Object.keys(SAMPLES))) {
    const editor = new Editor(sampleDraft(name));
    assert.deepEqual(editor.draft, sampleDraft(name));
    tap(editor, "hole", { x: -30, y: 44 });
    const { draft } = editor;
    editor.clear();
    editor.undo();
    assert.deepEqual(editor.draft, draft);
    editor.clear();
    editor.load(draft);
    assert.deepEqual(editor.draft, draft);
  }
});

test("a danfo starts in the lane that somebody taps, today and tomorrow", () => {
  for (const [y, heading] of [
    [-6, 0],
    [-0.1, 0],
    [0.1, Math.PI],
    [6, Math.PI],
  ]) {
    const editor = new Editor(EMPTY);
    drawRoad(editor, line([-60, 0], [60, 0]));
    assert.equal(tap(editor, "bus", { x: 0, y }), "");
    for (const { town } of [editor, new Editor(editor.draft)]) {
      const [danfo] = new Traffic(town, new Random(1)).danfos;
      assert.ok(Math.abs(Math.cos(danfo.heading) - Math.cos(heading)) < 0.01, `tapped at ${y}`);
    }
  }
});

test("nobody can draw a town that is too big to be saved", () => {
  const roads = Array.from({ length: 80 }, (_, i) => [-240, -240 + i, -80, -240 + i]);
  const editor = new Editor({ roads, holes: [], buses: [] });
  const before = JSON.stringify(editor.draft);
  assert.match(drawRoad(editor, line([25, 50], [65, 50])), /full/);
  assert.equal(JSON.stringify(editor.draft), before);
  assert.equal(editor.canUndo, false);
  assert.ok(fits(editor.draft));

  const more = Array.from({ length: 81 }, (_, i) => [-240, -240 + i, -80, -240 + i]);
  assert.equal(editor.load({ roads: more, holes: [], buses: [] }), false);
  assert.equal(JSON.stringify(editor.draft), before);
});

test("a stroke that isn't finished doesn't get saved", () => {
  const editor = new Editor(sampleDraft("village"));
  const before = JSON.stringify(editor.draft);
  editor.start("road", { x: -60, y: 60 });
  editor.move("road", { x: 60, y: -60 }, { x: -60, y: 60 });
  editor.preview();
  assert.equal(JSON.stringify(editor.draft), before);
  editor.finish("road", { x: 60, y: -60 });
  assert.notEqual(JSON.stringify(editor.draft), before);
});

test("a stroke that is called off changes nothing", () => {
  const editor = new Editor(sampleDraft("village"));
  const before = JSON.stringify(editor.draft);
  editor.start("road", { x: -60, y: 60 });
  editor.move("road", { x: 60, y: -60 }, { x: -60, y: 60 });
  editor.preview();
  editor.cancel();
  assert.equal(JSON.stringify(editor.draft), before);
  assert.equal(editor.canUndo, false);
});

test("two points that share a spot by chance don't connect their roads", () => {
  const editor = new Editor(EMPTY);
  drawRoad(editor, line([36, -48], [-3, 60], [32, -11], [-8, -38]));
  drawRoad(editor, line([26, -27], [1, 37], [-49, -18]));
  drawRoad(editor, line([-36, 47], [39, 21], [-52, 11], [-55, -8]));
  const { draft } = editor;
  const inside = draft.roads.flatMap((road) => {
    const spots = [];
    for (let i = 2; i < road.length - 2; i += 2) spots.push(`${road[i]} ${road[i + 1]}`);
    return spots;
  });
  assert.equal(new Set(inside).size, inside.length - 1, "this drawing has such a pair");
  assert.deepEqual(new Editor(draft).draft, draft);
});

test("a town is the same, no matter in which order its roads come", () => {
  const draft = sampleDraft("city");
  const random = new Random(9);
  for (let round = 0; round < 10; round++) {
    const roads = draft.roads
      .map((road) => ({ road, luck: random.next(), isBack: random.next() < 0.5 }))
      .sort((a, b) => a.luck - b.luck)
      .map(({ road, isBack }) => {
        const points = road.flatMap((x, i) => (i % 2 === 0 ? [[x, road[i + 1]]] : []));
        return (isBack ? points.reverse() : points).flat();
      });
    assert.deepEqual(new Editor({ ...draft, roads }).draft, draft);
  }

  const ring = sampleDraft("ring");
  const [road] = ring.roads;
  // Somebody could have started to draw it anywhere.
  const turned = [...road.slice(40), ...road.slice(2, 42)];
  assert.deepEqual(new Editor({ ...ring, roads: [turned] }).draft, ring);
});

test("a town survives the trip through a link", () => {
  for (const name of /** @type {(keyof typeof SAMPLES)[]} */ (Object.keys(SAMPLES))) {
    const draft = sampleDraft(name);
    const text = toText(draft);
    assert.match(text, /^[\w-]+$/);
    assert.ok(text.length < 500);
    assert.equal(JSON.stringify(fromText(text)), JSON.stringify(draft));
  }
});

test("a link can have a larger mat, but not a giant one", () => {
  const road = [-460, 0, 0, 20, 460, 0];
  const draft = { roads: [road], holes: [[0, -8]], buses: [], mat: 120 };
  assert.deepEqual(fromText(toText(draft)), draft);
  for (const mat of [0, 80, 170, 2000])
    assert.equal(fromText(toText({ ...draft, mat })), undefined, `${mat} m`);
  assert.equal(fromText(toText({ ...draft, mat: undefined })), undefined, "off the usual mat");
});

test("a broken link gives no town, whatever is wrong with it", () => {
  const good = toText(sampleDraft("city"));
  for (const text of [
    "",
    "A",
    "?",
    "%3Cscript%3E",
    good.slice(0, -3),
    `${good}AA`,
    "Ag",
    "A".repeat(9000),
  ]) {
    assert.equal(fromText(text), undefined, text.slice(0, 20));
  }
  const random = new Random(3);
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  for (let round = 0; round < 3000; round++) {
    const text = [...good];
    for (let k = 0; k < 4; k++)
      text[Math.floor(random.next() * text.length)] = random.pick([...letters]);
    const draft = fromText(text.join(""));
    for (const value of draft?.roads.flat() ?? [])
      assert.ok(Math.abs(value) <= 4 * (draft?.mat ?? 80));
  }
});

test("the strangest town in a link does no harm", () => {
  const huge = Array.from({ length: 600 }, (_, i) => [i % 2 === 0 ? -300 : 300, i - 300]).flat();
  assert.equal(fromText(toText({ roads: [huge], holes: [], buses: [] })), undefined);
  const many = Array.from({ length: 7 }, () => [0, 0]);
  assert.equal(fromText(toText({ roads: [], holes: [], buses: many })), undefined);

  const random = new Random(11);
  const spot = () => [0, 0].map(() => Math.round(random.between(-320, 320)));
  for (let round = 0; round < 40; round++) {
    const middle = spot();
    const draft = {
      // Some of them all start at the same spot, which makes a junction with many arms.
      roads: Array.from({ length: 1 + (round % 9) }, () => [
        ...(round % 2 === 0 ? middle : spot()),
        ...Array.from({ length: Math.floor(random.between(0, 6)) }, spot).flat(),
      ]),
      holes: Array.from({ length: round % 5 }, spot),
      buses: Array.from({ length: round % 3 }, spot),
    };
    const read = fromText(toText(draft));
    assert.ok(read !== undefined);
    const { town, isEmpty } = new Editor(read);
    if (isEmpty) continue;
    furnish(town.streets, town.surface);
    for (const topic of topics(town)) take(new Float32Array(WEIGHTS), prepare(town, topic, random));
    const traffic = new Traffic(town, random);
    for (let k = 0; k < 100; k++) traffic.move();
  }
});

test("any scribble makes a town that works and can be saved", () => {
  const tools = /** @type {Tool[]} */ (["road", "road", "road", "hole", "hole", "bus", "erase"]);
  for (let seed = 0; seed < 12; seed++) {
    const random = new Random(seed);
    const editor = new Editor(EMPTY);
    for (let step = 0; step < 8; step++) {
      const tool = random.pick(tools);
      let spot = { x: random.between(-80, 80), y: random.between(-80, 80) };
      let angle = random.between(0, 6);
      editor.start(tool, spot);
      for (let k = 0; k < (tool === "road" ? random.between(2, 60) : 4); k++) {
        const last = spot;
        angle += random.between(-0.35, 0.35);
        spot = { x: last.x + 3 * Math.cos(angle), y: last.y + 3 * Math.sin(angle) };
        editor.move(tool, spot, last);
      }
      editor.finish(tool, spot);
    }
    const { town } = editor;
    const copy = new Editor(editor.draft).town;
    const [lines, copied] = [town, copy].map(({ streets }) =>
      streets.streets.map((one) => one.line),
    );
    assert.deepEqual(copied, lines, `seed ${seed} is different after saving`);
    if (editor.isEmpty) continue;
    assert.deepEqual(topics(copy), topics(town));
    for (const topic of topics(town)) {
      const [lesson, same] = [town, copy].map((one) => prepare(one, topic, new Random(seed)));
      assert.deepEqual(same.route.at(same.start), lesson.route.at(lesson.start));
      take(new Float32Array(WEIGHTS), lesson);
    }
    const traffic = new Traffic(town, random);
    for (let k = 0; k < 200; k++) traffic.move();
  }
});

test("houses and trees stay off the road", () => {
  const { town } = new Editor(sampleDraft("city"));
  const { houses, trees } = furnish(town.streets, town.surface);
  assert.ok(houses.length > 20 && trees.length > 60);
  for (const { x, y, angle, width, depth } of houses) {
    for (const [a, b] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const [along, across] = [(a * width) / 2, (b * depth) / 2];
      const corner = town.surface.at(
        x + along * Math.cos(angle) - across * Math.sin(angle),
        y + along * Math.sin(angle) + across * Math.cos(angle),
      );
      assert.ok(corner > 2);
    }
  }
  for (const { x, y } of trees) assert.ok(town.surface.at(x, y) > 2);
});

test("only one road of a junction has green, and danfos keep to it", () => {
  const { town } = new Editor(sampleDraft("city"));
  const traffic = new Traffic(town, new Random(5));
  const { signals } = furnish(town.streets, town.surface);
  let wasGreen = 0;
  for (let step = 0; step < 2400; step++) {
    traffic.move();
    assert.equal(traffic.danfos.length, town.buses.length);
    const green = signals
      .filter((signal) => traffic.lights.isGreen(signal))
      .map(({ place }) => place);
    assert.equal(new Set(green).size, green.length);
    wasGreen += green.length;
    for (const { x, y } of traffic.danfos)
      assert.ok(town.surface.at(x, y) < -1, "a danfo left the road");
  }
  assert.ok(wasGreen > 0);
});

test("nobody waits in the middle of a junction", () => {
  const { town } = new Editor(sampleDraft("city"));
  const buses = [8, 15, 22].flatMap((k) =>
    town.streets.streets
      .filter(({ line }) => k < line.length - 5)
      .map(({ line }) => ({ x: line[k].x + (k % 2 ? 1.5 : -1.5), y: line[k].y })),
  );
  const traffic = new Traffic({ ...town, buses: buses.slice(0, 16) }, new Random(1));
  // Learners would crash into everyone, so only the danfos drive.
  traffic.room = 0;
  const waited = traffic.danfos.map(() => 0);
  for (let step = 0; step < 8000; step++) {
    traffic.move();
    assert.equal(traffic.danfos.length, 16);
    traffic.danfos.forEach(({ speed, traveler }, i) => {
      waited[i] = speed < 0.2 && traveler.isInJunction ? waited[i] + traffic.step : 0;
      // Danfos stop for passengers wherever they like, but never for more than four seconds.
      assert.ok(waited[i] < 6, `danfo ${i} blocks a junction after ${step * traffic.step} s`);
    });
  }
});

test("a crashed car blocks its junction until it is gone", () => {
  const editor = new Editor(EMPTY);
  drawRoad(editor, line([-60, 0], [60, 0]));
  drawRoad(editor, line([0, -60], [0, 60]));
  tap(editor, "bus", { x: -25, y: -2 });
  tap(editor, "bus", { x: 2, y: -25 });
  const { town } = editor;
  const traffic = new Traffic(town, new Random(2));
  traffic.room = 1;
  traffic.move();
  const [learner] = traffic.learners;
  const { traveler } = learner;
  traveler.jump(traveler.route.crossings[0].stop + 4);
  Object.assign(learner.car, traveler.route.at(traveler.progress));
  learner.crash("stuck");
  traffic.room = 0;

  const { signals } = furnish(town.streets, town.surface);
  const isGreen = () => signals.some((signal) => traffic.lights.isGreen(signal));
  let steps = 0;
  for (; !learner.isGone; steps++) {
    assert.equal(isGreen(), false, `a danfo got green after ${steps} steps`);
    traffic.move();
  }
  assert.ok(steps > 30);
  for (let step = 0; step < 100 && !isGreen(); step++) traffic.move();
  assert.equal(isGreen(), true, "the danfos were waiting for this");
});

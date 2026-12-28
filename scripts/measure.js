// Finds out what cars learn in each of the ready-made towns: eight classes per town learn
// for 160 generations and take the driving test. The numbers on the website and in the
// README come from here. It takes a few minutes per town.
//
//   node scripts/measure.js            all towns
//   node scripts/measure.js village    just one
import { teach } from "../public/src/learning/class.js";
import { examine } from "../public/src/learning/exam.js";
import { topics } from "../public/src/learning/lesson.js";
import { School } from "../public/src/learning/school.js";
import { Random } from "../public/src/random.js";
import { Editor } from "../public/src/town/editor.js";
import { SAMPLES, sampleDraft } from "../public/src/town/samples.js";

const CLASSES = 8;
const GENERATIONS = 160;

const wanted = process.argv.slice(2);
const names = /** @type {(keyof typeof SAMPLES)[]} */ (
  wanted.length > 0 ? wanted : Object.keys(SAMPLES)
);

for (const name of names) {
  const { town } = new Editor(sampleDraft(name));
  /** Passed drives in the test, and the share of passed lessons at home. */
  const totals = new Map(/** @type {[string, number][]} */ ([]));
  const home = new Map(/** @type {[string, number][]} */ ([]));
  let licenses = 0;
  const begin = performance.now();
  for (let seed = 1; seed <= CLASSES; seed++) {
    const school = new School(new Random(seed));
    for (let i = 0; i < GENERATIONS; i++) {
      await school.runGeneration(topics(town), [
        async (notes, brains) => teach(town, notes, brains),
      ]);
    }
    const results = examine(school.evolution.average);
    for (const { topic, passed } of results) totals.set(topic, (totals.get(topic) ?? 0) + passed);
    for (const [topic, share] of school.skills) home.set(topic, (home.get(topic) ?? 0) + share);
    if (results.every(({ passed }) => passed >= 9)) licenses++;
  }
  const seconds = (performance.now() - begin) / 1000 / CLASSES;
  const averages = [...totals].map(([topic, sum]) => `${topic} ${(sum / CLASSES).toFixed(1)}`);
  const shares = [...home].map(([topic, sum]) => `${topic} ${Math.round((100 * sum) / CLASSES)}%`);
  console.log(`${SAMPLES[name].title}: ${averages.join(", ")}`);
  console.log(`  at home: ${shares.join(", ")}`);
  console.log(`  ${licenses} of ${CLASSES} classes passed, ${seconds.toFixed(0)} s per class`);
}

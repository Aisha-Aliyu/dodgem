// Trains the drivers that keep the traffic going while your own cars still have to learn.
// Classes go to school in the city until one of them passes the driving test without a
// single mistake. What it knows ends up in public/src/cars/graduate.js.
//
//   node scripts/train.js
import { writeFile } from "node:fs/promises";
import { teach } from "../public/src/learning/class.js";
import { examine } from "../public/src/learning/exam.js";
import { topics } from "../public/src/learning/lesson.js";
import { School } from "../public/src/learning/school.js";
import { Random } from "../public/src/random.js";
import { Editor } from "../public/src/town/editor.js";
import { sampleDraft } from "../public/src/town/samples.js";

const GENERATIONS = 400;
const { town } = new Editor(sampleDraft("city"));

for (let seed = 1; ; seed++) {
  const school = new School(new Random(seed));
  for (let i = 1; i <= GENERATIONS; i++) {
    await school.runGeneration(topics(town), [async (notes, brains) => teach(town, notes, brains)]);
    if (i < 200 || i % 20 !== 0) continue;
    const weights = school.evolution.average.map((weight) => Math.round(weight * 1000) / 1000);
    const passed = examine(weights).reduce((sum, result) => sum + result.passed, 0);
    console.log(`Class ${seed}, generation ${i}: ${passed} of 60 drives`);
    if (passed < 60) continue;
    const numbers = [...weights].map((weight) => Number(weight.toFixed(3))).join(", ");
    await writeFile(
      new URL("../public/src/cars/graduate.js", import.meta.url),
      `/**
 * What a class knew after ${i} generations in the city, when it passed all 60 drives of the
 * test. \`node scripts/train.js\` makes this file.
 */
// biome-ignore format: only numbers
// biome-ignore lint/suspicious/noApproximativeNumericConstant: they only look like famous ones
export const GRADUATE = new Float32Array([${numbers}]);
`,
    );
    process.exit();
  }
}

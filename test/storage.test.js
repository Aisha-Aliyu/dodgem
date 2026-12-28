import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { loadTowns, saveTowns } from "../public/src/storage.js";
import { toText } from "../public/src/town/link.js";
import { sampleDraft } from "../public/src/town/samples.js";

/** @type {Map<string, string>} */
const memory = new Map();
let isFull = false;

beforeEach(() => {
  memory.clear();
  isFull = false;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (/** @type {string} */ key) => memory.get(key) ?? null,
      setItem(/** @type {string} */ key, /** @type {string} */ text) {
        if (isFull) throw new DOMException("There is no room left", "QuotaExceededError");
        memory.set(key, text);
      },
    },
  });
});

const town = toText(sampleDraft("ring"));

test("saved towns are there again, with the newest one first", () => {
  assert.deepEqual(loadTowns(), []);
  const towns = [
    { name: "Second", town, isReal: true },
    { name: "First", town: toText(sampleDraft("village")), isReal: false },
  ];
  saveTowns(towns);
  assert.deepEqual(loadTowns(), towns);
});

test("nothing strange comes out of the memory, whatever is in it", () => {
  for (const text of ["", "{", "null", "7", '{"name":"x"}', '[null, 3, {"name": 4}]']) {
    memory.set("dodgem towns", text);
    assert.deepEqual(loadTowns(), [], text);
  }
  memory.set(
    "dodgem towns",
    JSON.stringify([
      { name: "Broken", town: "nonsense" },
      { name: "x".repeat(500), town, isReal: "yes" },
    ]),
  );
  assert.deepEqual(loadTowns(), [{ name: "x".repeat(40), town, isReal: false }]);
});

test("there is room for forty towns, and a full memory breaks nothing", () => {
  saveTowns(Array.from({ length: 60 }, (_, i) => ({ name: `Town ${i}`, town })));
  assert.equal(loadTowns().length, 40);
  isFull = true;
  saveTowns([]);
  assert.equal(loadTowns().length, 40);
});

import { SAMPLES, sampleDraft } from "../town/samples.js";
import { find, findButton, make, say } from "./dom.js";
import { HINTS } from "./words.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("../town/editor.js").Editor} Editor */
/** @typedef {import("../town/editor.js").Tool} Tool */

/** The tools for building roads, and the finger that uses them. */
export class DrawPanel {
  /** @type {Tool} */
  tool = "road";
  #editor;
  #changed;
  #hint = find("[data-hint]");
  #tools = /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll("[name=tool]"));
  /** @type {Point} */
  #last = { x: 0, y: 0 };
  #isDrawing = false;
  #hasMoved = false;
  #nextPreview = 0;

  /**
   * @param {Editor} editor
   * @param {() => void} changed the town looks different now
   */
  constructor(editor, changed) {
    this.#editor = editor;
    this.#changed = changed;
    for (const input of this.#tools) {
      input.addEventListener("change", () => this.pick(/** @type {Tool} */ (input.value)));
    }
    findButton("[data-undo]").addEventListener("click", () => this.#edit(() => editor.undo()));
    findButton("[data-clear]").addEventListener("click", () => this.#edit(() => editor.clear()));
    const samples = find("[data-samples]");
    for (const [name, { title }] of Object.entries(SAMPLES)) {
      const button = make("button", "plain", title);
      button.setAttribute("type", "button");
      button.addEventListener("click", () => {
        this.#edit(() => editor.load(sampleDraft(/** @type {keyof typeof SAMPLES} */ (name))));
      });
      samples.append(button);
    }
    this.pick("road");
  }

  /** @param {Tool} tool */
  pick(tool) {
    this.tool = tool;
    for (const input of this.#tools) input.checked = input.value === tool;
    this.refresh();
  }

  /**
   * @param {"start" | "move" | "end" | "cancel"} phase
   * @param {Point} spot on the ground
   */
  draw(phase, spot) {
    const editor = this.#editor;
    if (phase === "start") {
      this.#isDrawing = true;
      editor.start(this.tool, spot);
      this.refresh();
    } else if (phase === "move") {
      editor.move(this.tool, spot, this.#last);
      this.#hasMoved = true;
    } else {
      this.#isDrawing = false;
      this.#hasMoved = false;
      if (phase === "cancel") editor.cancel();
      this.refresh(phase === "end" ? editor.finish(this.tool, spot) : "");
    }
    this.#last = spot;
    if (this.tool === "erase" || !this.#isDrawing) this.#changed();
  }

  /**
   * Lets the road grow under the finger. Slow phones do this less often, but the
   * red line always keeps up.
   *
   * @param {number} now in milliseconds
   */
  grow(now) {
    if (!this.#isDrawing || !this.#hasMoved || this.tool !== "road" || now < this.#nextPreview)
      return;
    this.#hasMoved = false;
    const begin = performance.now();
    this.#editor.preview();
    this.#changed();
    const took = performance.now() - begin;
    this.#nextPreview = now + 30 + 2.5 * took;
  }

  /** @param {() => void} change */
  #edit(change) {
    change();
    this.refresh();
    this.#changed();
  }

  /** Says what to do, and turns the buttons on that make sense right now. */
  refresh(advice = "") {
    const { isEmpty, canUndo } = this.#editor;
    const isLost = isEmpty && this.tool !== "road";
    say(this.#hint, advice || (isLost ? "Draw a road first." : HINTS[this.tool]));
    findButton("[data-done]").disabled = isEmpty;
    findButton("[data-clear]").disabled = isEmpty;
    findButton("[data-undo]").disabled = !canUndo;
  }
}

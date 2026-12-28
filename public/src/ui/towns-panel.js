import { survey } from "../roads/streets.js";
import { loadTowns, saveTowns } from "../storage.js";
import { fromText, toText } from "../town/link.js";
import { fromDraft } from "../town/plan.js";
import { SAMPLES, sampleDraft } from "../town/samples.js";
import { find, make } from "./dom.js";
import { drawPlan } from "./plan.js";

/** @typedef {import("../town/plan.js").Draft} Draft */
/** @typedef {import("../storage.js").SavedTown} SavedTown */

/**
 * @typedef {object} Actions
 * @property {(draft: Draft) => void} open
 * @property {(town: string) => void} share
 */

/** All towns that somebody has saved, and the ready-made ones. */
export class TownsPanel {
  #list = find("[data-towns]");
  #actions;

  /** @param {Actions} actions */
  constructor(actions) {
    this.#actions = actions;
  }

  /**
   * Keeps a town. One that is already there only moves to the front.
   *
   * @param {Draft} draft
   * @param {string} [name]
   * @param {boolean} [isReal] its roads come from a map
   * @returns {string} its name
   */
  keep(draft, name, isReal = false) {
    const town = toText(draft);
    const towns = loadTowns();
    const same = towns.find((one) => one.town === town);
    const names = new Set(towns.map((one) => one.name));
    let number = 1;
    while (names.has(`Town ${number}`)) number++;
    const kept = same ?? { name: name ?? `Town ${number}`, town, isReal };
    saveTowns([kept, ...towns.filter((one) => one !== same)]);
    return kept.name;
  }

  /** @param {Draft} here the town that is on the mat right now */
  show(here) {
    const now = toText(here);
    const own = loadTowns().map((one) => this.#ownCard(one, now));
    const samples = Object.entries(SAMPLES).map(([name, { title }]) => {
      const draft = sampleDraft(/** @type {keyof typeof SAMPLES} */ (name));
      return this.#card(title, draft, now, [make("p", "name", title)]);
    });
    this.#list.replaceChildren(...own, ...samples);
  }

  /** @param {SavedTown} saved @param {string} now */
  #ownCard(saved, now) {
    const draft = /** @type {Draft} */ (fromText(saved.town));
    const name = /** @type {HTMLInputElement} */ (make("input", "name"));
    name.value = saved.name;
    name.maxLength = 40;
    name.setAttribute("aria-label", "Name of this town");
    name.addEventListener("change", () => {
      const towns = loadTowns();
      for (const one of towns)
        if (one.town === saved.town) one.name = name.value.trim() || saved.name;
      saveTowns(towns);
    });
    name.addEventListener("keydown", ({ key }) => {
      if (key === "Enter") name.blur();
    });
    const links = make("div", "extras");
    const share = make("button", "plain", "Share");
    share.addEventListener("click", () => this.#actions.share(saved.town));
    const remove = make("button", "plain", "Delete");
    remove.addEventListener("click", () => {
      if (remove.dataset.sure === undefined) {
        remove.dataset.sure = "";
        remove.textContent = "Tap again to delete";
        return;
      }
      saveTowns(loadTowns().filter(({ town }) => town !== saved.town));
      card.remove();
    });
    for (const button of [share, remove]) button.setAttribute("type", "button");
    links.append(share, remove);
    const card = this.#card(saved.name, draft, now, [name, links]);
    return card;
  }

  /**
   * @param {string} title
   * @param {Draft} draft
   * @param {string} now
   * @param {readonly HTMLElement[]} below
   */
  #card(title, draft, now, below) {
    const card = make("li", toText(draft) === now ? "is-here" : "");
    const button = make("button", "town");
    button.setAttribute("type", "button");
    button.setAttribute("aria-label", `Open ${title}`);
    button.addEventListener("click", () => this.#actions.open(draft));
    const canvas = document.createElement("canvas");
    canvas.width = 390;
    canvas.height = 300;
    const { network } = fromDraft(draft);
    drawPlan(canvas, survey(network), network.mat);
    button.append(canvas);
    card.append(button, ...below);
    return card;
  }
}

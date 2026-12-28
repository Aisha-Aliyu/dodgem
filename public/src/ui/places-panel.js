import { loadRoads, search } from "../map/atlas.js";
import { traceTown } from "../map/trace.js";
import { Random } from "../random.js";
import { find, findButton, make, say } from "./dom.js";

/** @typedef {import("../map/atlas.js").Place} Place */
/** @typedef {import("../map/atlas.js").Road} Road */
/** @typedef {import("../town/plan.js").Draft} Draft */

/** Places to start with. */
const IDEAS = [
  { name: "Emir's Palace", area: "Kano, Nigeria", lat: 11.9834, lon: 8.523 },
  { name: "Adeola Odeku Street", area: "Lagos, Nigeria", lat: 6.4305, lon: 3.4164 },
  { name: "Shibuya Crossing", area: "Tokyo, Japan", lat: 35.6595, lon: 139.7005 },
  { name: "Arc de Triomphe", area: "Paris, France", lat: 48.8738, lon: 2.295 },
];
/** How many real meters fit on the mat, from close to far away. */
const ZOOMS = [260, 420, 600, 860, 1200];

/** Finds a real place and puts its roads on the mat. */
export class PlacesPanel {
  #hint = find("[data-places-hint]");
  #results = find("[data-results]");
  #zoom = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll("[data-zoom]"));
  #closer = findButton("[data-closer]");
  #wider = findButton("[data-wider]");
  #input = /** @type {HTMLInputElement} */ (find("#place"));
  #show;
  #keep;
  /** @type {{ place: Place, roads: Road[], zoom: number, draft?: Draft } | undefined} */
  #found;
  /** Answers that come after somebody has already asked for something else don't count. */
  #question = 0;

  /**
   * @param {(draft: Draft) => void} show puts a town on the mat, just to look at it
   * @param {(draft: Draft, name: string) => void} keep
   */
  constructor(show, keep) {
    this.#show = show;
    this.#keep = keep;
    find("[data-search]").addEventListener("submit", (event) => {
      event.preventDefault();
      this.#input.blur();
      this.#search(this.#input.value.trim());
    });
    this.#closer.addEventListener("click", () => this.#change(-1));
    this.#wider.addEventListener("click", () => this.#change(1));
    findButton("[data-keep]").addEventListener("click", () => {
      if (this.#found?.draft !== undefined) this.#keep(this.#found.draft, this.#found.place.name);
    });
  }

  open() {
    this.#question++;
    this.#found = undefined;
    this.#input.value = "";
    say(this.#hint, "Type the name of a place. Its real roads become your town.");
    this.#list(IDEAS);
  }

  /** @param {boolean} isShown */
  #offerZoom(isShown) {
    for (const row of this.#zoom) row.hidden = !isShown;
  }

  /** @param {readonly Place[]} places */
  #list(places) {
    this.#offerZoom(false);
    this.#results.replaceChildren(
      ...places.map((place) => {
        const item = make("li", "");
        const button = make("button", "", place.name);
        button.setAttribute("type", "button");
        button.append(make("small", "", place.area));
        button.addEventListener("click", () => this.#load(place));
        item.append(button);
        return item;
      }),
    );
  }

  /** @param {string} name */
  async #search(name) {
    if (name === "") return;
    const question = ++this.#question;
    this.#list([]);
    say(this.#hint, `Looking for ${name}...`);
    try {
      const places = await search(name);
      if (question !== this.#question) return;
      say(
        this.#hint,
        places.length > 0 ? "Which one do you mean?" : `Nobody knows ${name}. Try another name.`,
      );
      this.#list(places);
    } catch (error) {
      this.#fail(question, error);
    }
  }

  /** @param {Place} place */
  async #load(place) {
    const question = ++this.#question;
    this.#list([]);
    say(this.#hint, `Getting the roads of ${place.name}...`);
    try {
      const roads = await loadRoads(place);
      if (question !== this.#question) return;
      this.#found = { place, roads, zoom: 1 };
      this.#build();
    } catch (error) {
      this.#fail(question, error);
    }
  }

  /** @param {number} question @param {unknown} error */
  #fail(question, error) {
    console.warn(error);
    if (question !== this.#question) return;
    say(this.#hint, "The map didn't answer. Check your connection and try again.");
    this.#list(IDEAS);
  }

  /** @param {number} step */
  #change(step) {
    if (this.#found === undefined) return;
    this.#found.zoom = Math.min(ZOOMS.length - 1, Math.max(0, this.#found.zoom + step));
    this.#build();
  }

  #build() {
    const found = this.#found;
    if (found === undefined) return;
    const { place, roads, zoom } = found;
    const across = ZOOMS[zoom];
    found.draft = traceTown(roads, across, new Random(Math.round((place.lat + place.lon) * 1000)));
    this.#offerZoom(true);
    this.#closer.disabled = zoom === 0;
    this.#wider.disabled = zoom === ZOOMS.length - 1;
    findButton("[data-keep]").disabled = found.draft === undefined;
    if (found.draft === undefined) {
      say(this.#hint, `There are no roads this close to ${place.name}. Try "Wider".`);
      return;
    }
    say(this.#hint, `${place.name}: ${across} real meters from one side to the other.`);
    this.#show(found.draft);
  }
}

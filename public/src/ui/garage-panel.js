import { MODELS } from "../game/garage.js";
import { find, make } from "./dom.js";

/** The cars from the side, drawn on a card of 54 by 28. */
const SHAPES = {
  car: "M3 20c0-5 1-7 6-8l5-5c1.500-1.500 4-2 7-2h8c3 0 5 .8 7 2.500l5 5c6 .6 10 2 10 7.500Z",
  danfo: "M4 21V6.500C4 4.500 5 3.500 7 3.500h29c2 0 3.500.7 4.500 2.500l4 7c4 .6 5.500 2 5.500 8Z",
  keke: "M8 21V6h27l5 8c4 .8 6 3 6 7Z",
};
const WINDOWS = {
  car: "M15 12l4-4c1-1 2-1.300 4-1.300h2V12ZM28 6.700h1.500c2.500 0 4 .5 5.300 1.800L38 12H28Z",
  danfo: "M8 7h7v5.500H8ZM18 7h7v5.500h-7ZM28 7h6.500l3 5.500H28Z",
  keke: "M13 9h8v6h-8ZM25 9h7.500l3.500 6H25Z",
};
const AXLES = { car: [14, 41], danfo: [14, 41], keke: [14, 40] };

const SVG = "http://www.w3.org/2000/svg";

/** @param {string} name @param {Record<string, string | number>} settings */
function draw(name, settings) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(settings)) element.setAttribute(key, String(value));
  return element;
}

/** @param {import("../game/garage.js").Model} model */
function picture({ shape, color }) {
  const svg = draw("svg", { viewBox: "0 0 54 28", "aria-hidden": "true" });
  svg.append(
    draw("path", { d: SHAPES[shape], fill: color, stroke: "#16201c", "stroke-width": 1.3 }),
    draw("path", { d: WINDOWS[shape], fill: "#16201c" }),
    ...AXLES[shape].map((cx) =>
      draw("circle", { cx, cy: 21, r: 4.2, fill: "#c9ccce", stroke: "#16201c", "stroke-width": 2 }),
    ),
  );
  return svg;
}

/** The cars to choose from, and what the others cost. */
export class GaragePanel {
  #list = find("[data-models]");
  #choose;

  /** @param {(index: number) => void} choose */
  constructor(choose) {
    this.#choose = choose;
  }

  /** @param {number} stars @param {number} chosen */
  show(stars, chosen) {
    this.#list.replaceChildren(
      ...MODELS.map((model, index) => {
        const button = /** @type {HTMLButtonElement} */ (make("button", "model"));
        const isLocked = model.stars > stars;
        button.type = "button";
        button.disabled = isLocked;
        button.setAttribute("role", "radio");
        button.setAttribute("aria-checked", String(index === chosen));
        button.append(picture(model), isLocked ? `${model.stars} stars` : model.name);
        button.addEventListener("click", () => {
          this.#choose(index);
          this.show(stars, index);
        });
        return button;
      }),
    );
    this.#list
      .querySelector('[aria-checked="true"]')
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }
}

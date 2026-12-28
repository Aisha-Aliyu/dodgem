import { Network } from "../roads/network.js";
import { locate } from "../roads/streets.js";
import { LANE } from "../roads/surface.js";
import { buildTown, fromDraft, MOST_BUSES, MOST_HOLES, placeHole, toDraft } from "./plan.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("../learning/lesson.js").Hole} Hole */
/** @typedef {import("../learning/lesson.js").Town} Town */
/** @typedef {import("./plan.js").Draft} Draft */
/** @typedef {"road" | "hole" | "bus" | "erase"} Tool */
/** @typedef {{ network: Network, holes: Hole[], buses: Point[] }} Plan */

/** How many steps can be undone. */
const MEMORY = 60;
/** How close a tap has to be to a pothole or a danfo to mean that one, in meters. */
const TOUCH = 5;
/** Radius of the eraser in meters. */
const RUBBER = 5;

/** The town while somebody works on it. */
export class Editor {
  /** @type {Plan} */
  #plan;
  /** @type {Plan[]} */
  #history = [];
  /** What was there before the finger came down. @type {Plan | undefined} */
  #before;
  /** @type {Point[]} */
  #stroke = [];
  /** @type {Town} */
  town;

  /** @param {Draft} draft */
  constructor(draft) {
    this.#plan = fromDraft(draft);
    const { network, holes, buses } = this.#plan;
    this.town = buildTown(network, holes, buses);
  }

  /** The line that a finger is drawing right now. */
  get stroke() {
    return this.#stroke;
  }

  get isEmpty() {
    return this.#plan.network.isEmpty;
  }

  get canUndo() {
    return this.#history.length > 0;
  }

  get draft() {
    const { network, holes, buses } = this.#plan;
    return toDraft(network, holes, buses);
  }

  /**
   * A finger comes down.
   *
   * @param {Tool} tool
   * @param {Point} spot
   */
  start(tool, spot) {
    this.#before = this.#plan;
    this.#stroke = tool === "road" ? [spot] : [];
    if (tool === "erase") this.#rub(spot, spot);
  }

  /**
   * It moves.
   *
   * @param {Tool} tool
   * @param {Point} spot
   * @param {Point} last where it was before
   */
  move(tool, spot, last) {
    if (tool === "road") this.#stroke.push(spot);
    if (tool === "erase") this.#rub(last, spot);
  }

  /** Builds the road under the finger, before it is finished. */
  preview() {
    if (this.#before === undefined || this.#stroke.length < 2) return;
    const network = this.#before.network.copy();
    if (network.draw(this.#stroke)) this.#change({ ...this.#before, network });
  }

  /**
   * It goes up again.
   *
   * @param {Tool} tool
   * @param {Point} spot
   * @returns {string} what to tell the person who draws, or nothing
   */
  finish(tool, spot) {
    const before = this.#before ?? this.#plan;
    const stroke = this.#stroke;
    this.#before = undefined;
    this.#stroke = [];
    let advice = "";
    if (tool === "road") {
      const network = before.network.copy();
      if (network.draw(stroke)) this.#change({ ...before, network });
      else {
        this.#change(before);
        advice = stroke.length < 3 ? "Hold your finger down and draw." : "That road was too short.";
      }
    } else if (tool === "hole") advice = this.#tapHole(spot);
    else if (tool === "bus") advice = this.#tapBus(spot);
    if (this.#plan !== before) this.#remember(before);
    return advice;
  }

  /** Forgets what the finger was doing. */
  cancel() {
    if (this.#before !== undefined) this.#change(this.#before);
    this.#before = undefined;
    this.#stroke = [];
  }

  undo() {
    const last = this.#history.pop();
    if (last !== undefined) this.#change(last);
  }

  clear() {
    this.#remember(this.#plan);
    this.#change({ network: new Network(), holes: [], buses: [] });
  }

  /** @param {Draft} draft */
  load(draft) {
    this.#remember(this.#plan);
    this.#change(fromDraft(draft));
  }

  /** @param {Plan} plan */
  #remember(plan) {
    this.#history.push(plan);
    if (this.#history.length > MEMORY) this.#history.shift();
  }

  /** @param {Plan} plan */
  #change({ network, holes, buses }) {
    if (network === this.#plan.network) {
      this.#plan = { network, holes, buses };
      this.town = { ...this.town, holes, buses };
      return;
    }
    // Potholes and danfos go when their road goes.
    const town = buildTown(network, [], []);
    /** @type {Hole[]} */
    const placed = [];
    for (const { x, y } of holes) {
      const hole = placeHole(town.streets, { x, y }, placed);
      if (hole !== undefined) placed.push(hole);
    }
    /** @param {Point} spot */
    const isOnRoad = (spot) => !network.isEmpty && Math.abs(locate(town.streets, spot).left) < LANE;
    this.#plan = { network, holes: placed, buses: buses.filter(isOnRoad) };
    this.town = { ...town, holes: this.#plan.holes, buses: this.#plan.buses };
  }

  /** @param {Point} from @param {Point} to */
  #rub(from, to) {
    const network = this.#plan.network.copy();
    let isGone = false;
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 3);
    for (let k = 0; k <= steps; k++) {
      const share = steps === 0 ? 0 : k / steps;
      const spot = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
      if (network.erase(spot, RUBBER)) isGone = true;
    }
    if (isGone) this.#change({ ...this.#plan, network });
  }

  /** @param {Point} spot */
  #tapHole(spot) {
    const { holes } = this.#plan;
    const near = nearest(holes, spot);
    if (near !== undefined) {
      this.#change({ ...this.#plan, holes: holes.filter((hole) => hole !== near) });
      return "";
    }
    if (this.isEmpty) return "A pothole needs a road first.";
    if (holes.length >= MOST_HOLES) return "That's enough potholes, even for this town.";
    const hole = placeHole(this.town.streets, spot, holes);
    if (hole === undefined) return "No room for a pothole there. Try the middle of a longer road.";
    this.#change({ ...this.#plan, holes: [...holes, hole] });
    return "";
  }

  /** @param {Point} spot */
  #tapBus(spot) {
    const { buses } = this.#plan;
    const near = nearest(buses, spot);
    if (near !== undefined) {
      this.#change({ ...this.#plan, buses: buses.filter((bus) => bus !== near) });
      return "";
    }
    if (this.isEmpty) return "A danfo needs a road first.";
    if (buses.length >= MOST_BUSES) return "More danfos than this would block the whole town.";
    if (Math.abs(locate(this.town.streets, spot).left) > LANE + 3)
      return "Tap on a road to put a danfo there.";
    this.#change({ ...this.#plan, buses: [...buses, spot] });
    return "";
  }
}

/**
 * @template {Point} Thing
 * @param {readonly Thing[]} things
 * @param {Point} spot
 * @returns {Thing | undefined}
 */
function nearest(things, spot) {
  return things.find((thing) => Math.hypot(thing.x - spot.x, thing.y - spot.y) < TOUCH);
}

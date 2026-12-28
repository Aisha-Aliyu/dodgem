import { distance } from "../geometry.js";
import { Network } from "../roads/network.js";
import { fits } from "./link.js";
import {
  buildTown,
  fromDraft,
  MOST_BUSES,
  MOST_HOLES,
  placeBus,
  placeHole,
  toDraft,
} from "./plan.js";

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
  /** @type {Town} */
  town;
  /** @type {Draft[]} */
  #history;
  /** What was there before the finger came down. @type {Plan | undefined} */
  #before;
  /** @type {Point[]} */
  #stroke = [];

  /**
   * @param {Draft} draft
   * @param {readonly Draft[]} [history] what undo brings back, the newest one last
   */
  constructor(draft, history = []) {
    const { plan, town } = settle(fromDraft(draft));
    this.#plan = plan;
    this.town = town;
    this.#history = [...history];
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

  /** @returns {readonly Draft[]} */
  get history() {
    return this.#history;
  }

  /** The town without what a finger is still busy with. */
  get draft() {
    const { network, holes, buses } = this.#before ?? this.#plan;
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
    if (network.draw(this.#stroke)) this.#rebuild({ ...this.#before, network });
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
      if (network.draw(stroke)) this.#rebuild({ ...before, network });
      else {
        this.#restore(before);
        advice = stroke.length < 3 ? "Hold your finger down and draw." : "That road was too short.";
      }
    } else if (tool === "hole") advice = this.#tapHole(spot);
    else if (tool === "bus") advice = this.#tapBus(spot);
    if (this.#plan === before) return advice;
    if (!fits(this.draft)) {
      this.#restore(before);
      return "This town is full. There is no room for more roads.";
    }
    this.#remember(before);
    return advice;
  }

  /** Forgets what the finger was doing. */
  cancel() {
    if (this.#before !== undefined) this.#restore(this.#before);
    this.#before = undefined;
    this.#stroke = [];
  }

  undo() {
    const last = this.#history.pop();
    if (last !== undefined) this.#rebuild(fromDraft(last));
  }

  clear() {
    this.#remember(this.#plan);
    this.#rebuild({ network: new Network(), holes: [], buses: [] });
  }

  /**
   * @param {Draft} draft
   * @returns {boolean} false when it is too big
   */
  load(draft) {
    this.cancel();
    const before = this.#plan;
    this.#rebuild(fromDraft(draft));
    if (!fits(this.draft)) {
      this.#restore(before);
      return false;
    }
    this.#remember(before);
    return true;
  }

  /** @param {Plan} plan */
  #remember({ network, holes, buses }) {
    this.#history.push(toDraft(network, holes, buses));
    if (this.#history.length > MEMORY) this.#history.shift();
  }

  /** The roads are different. @param {Plan} plan */
  #rebuild(plan) {
    ({ plan: this.#plan, town: this.town } = settle(plan));
  }

  /** The roads are the same, but something on them changed. @param {Partial<Plan>} change */
  #replace(change) {
    this.#plan = { ...this.#plan, ...change };
    const { holes, buses } = this.#plan;
    this.town = { ...this.town, holes, buses };
  }

  /** Everything is exactly as it was before. @param {Plan} plan */
  #restore(plan) {
    if (plan === this.#plan) return;
    this.#plan = plan;
    this.town = buildTown(plan.network, plan.holes, plan.buses);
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
    if (isGone) this.#rebuild({ ...this.#plan, network });
  }

  /** @param {Point} spot */
  #tapHole(spot) {
    const { holes } = this.#plan;
    const near = nearest(holes, spot);
    if (near !== undefined) {
      this.#replace({ holes: holes.filter((hole) => hole !== near) });
      return "";
    }
    if (this.isEmpty) return "A pothole needs a road first.";
    if (holes.length >= MOST_HOLES) return "That's enough potholes, even for this town.";
    const hole = placeHole(this.town.streets, spot, holes);
    if (hole === undefined) return "No room for a pothole there. Try the middle of a longer road.";
    this.#replace({ holes: [...holes, hole] });
    return "";
  }

  /** @param {Point} spot */
  #tapBus(spot) {
    const { buses } = this.#plan;
    const near = nearest(buses, spot);
    if (near !== undefined) {
      this.#replace({ buses: buses.filter((bus) => bus !== near) });
      return "";
    }
    if (this.isEmpty) return "A danfo needs a road first.";
    if (buses.length >= MOST_BUSES) return "More danfos than this would block the whole town.";
    const bus = placeBus(this.town.streets, spot);
    if (bus === undefined) return "Tap on a road to put a danfo there.";
    this.#replace({ buses: [...buses, bus] });
    return "";
  }
}

/**
 * Builds a town from a plan. Potholes and danfos follow their road when it moves
 * a little, and they go when it goes.
 *
 * @param {Plan} plan
 * @returns {{ plan: Plan, town: Town }}
 */
function settle({ network, holes, buses }) {
  const town = buildTown(network, [], []);
  for (const hole of holes) stay(town.holes, hole, placeHole(town.streets, hole, town.holes));
  for (const bus of buses) stay(town.buses, bus, placeBus(town.streets, bus));
  return { plan: { network, holes: town.holes, buses: town.buses }, town };
}

/**
 * @template {Point} Thing
 * @param {Thing[]} things
 * @param {Thing} thing
 * @param {Thing | undefined} place where it would be if somebody put it there now
 */
function stay(things, thing, place) {
  if (place !== undefined) things.push(distance(thing, place) < 0.5 ? thing : place);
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

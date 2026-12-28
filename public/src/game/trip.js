import { distance } from "../geometry.js";
import { plan } from "../roads/route.js";
import { findWay, findWays } from "../roads/satnav.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("../random.js").Random} Random */
/** @typedef {import("../roads/route.js").Leg} Leg */
/** @typedef {import("./player.js").Mistake} Mistake */
/** @typedef {import("./player.js").Player} Player */

/** The first trip is about this long, in meters, and every trip is a little longer. */
const FIRST_TRIP = 130;
const LONGER = 22;
const LONGEST = 340;
/** How much longer or shorter than that it can be. */
const SPREAD = 60;
/** Nobody has to stop closer to a junction than this. */
const ROOM = 17;
/** How close to the pin the car has to stop. */
export const NEAR = 6;
/** The pin stands on the pavement, this far to the right of the lane. */
const ASIDE = 2.9;
/** Seconds for a trip: some to get going, some for every junction, and the rest for the way. */
const START = 12;
const PER_JUNCTION = 8;
const PACE = 1 / 6.2;

/** A drive to a pin somewhere in the town. */
export class Trip {
  /** @type {Mistake[]} */
  mistakes = [];
  isOver = false;
  /** Meters that are left. */
  meters = 0;
  /** Seconds that are left. Less than zero is too late. */
  seconds = 0;
  #player;
  /** @type {{ leg: Leg, spot: number }} */
  #goal;
  /** Meters along the route to that spot. */
  #end = 0;
  #lost = 0;

  /**
   * @param {Player} player
   * @param {number} number of the trip, from 0
   * @param {Random} random
   */
  constructor(player, number, random) {
    this.#player = player;
    this.#goal = choose(player, Math.min(LONGEST, FIRST_TRIP + LONGER * number), random);
    const lane = plan(player.town.streets, [this.#goal.leg]);
    const heading = lane.heading(this.#goal.spot);
    /** The place in the lane where the car has to stop. */
    this.bay = { ...lane.at(this.#goal.spot), heading };
    /** Where the pin stands. @type {Point} */
    this.pin = {
      x: this.bay.x + Math.sin(heading) * ASIDE,
      y: this.bay.y - Math.cos(heading) * ASIDE,
    };
    this.#findWay();
    const { route, progress } = player.traveler;
    const junctions = route.crossings.filter(({ stop }) => stop > progress && stop < this.#end);
    this.seconds = Math.ceil(START + PER_JUNCTION * junctions.length + PACE * this.meters);
  }

  /** One for getting there, one for a clean drive, and one for being in time. */
  get stars() {
    return 1 + (this.mistakes.length === 0 ? 1 : 0) + (this.seconds >= 0 ? 1 : 0);
  }

  /** @param {number} seconds */
  move(seconds) {
    if (this.isOver) return;
    const player = this.#player;
    const { car, traveler, mistake } = player;
    this.seconds -= seconds;
    if (mistake !== undefined) this.mistakes.push(mistake);
    const { route, progress } = traveler;
    this.meters = this.#end - progress;
    const isWrongWay = Math.cos(car.heading - route.heading(progress)) < -0.2;
    const isAway = Math.abs(route.aside(car.x, car.y, progress)) > 6.5;
    this.#lost = isAway || (isWrongWay && player.speed > 1) ? this.#lost + seconds : 0;
    if (this.#lost > 0.8 || this.meters < -NEAR - 3) this.#findWay();
    player.stop = this.meters > -NEAR ? Math.max(0, this.meters - 1) : Number.POSITIVE_INFINITY;
    if (Math.abs(this.meters) < NEAR && Math.abs(player.speed) < 1) this.isOver = true;
  }

  #findWay() {
    const { traveler, town, place } = this.#player;
    const { leg, spot } = this.#goal;
    const isHere = place.leg.street === leg.street && place.leg.forward === leg.forward;
    const legs =
      isHere && place.spot < spot - 1 ? [place.leg] : findWay(town.streets, place.leg, leg);
    if (legs === undefined) return;
    const meters = legs.reduce((sum, { street }) => sum + town.streets.streets[street].length, 0);
    traveler.follow(legs, place.spot, meters + 90);
    const { route } = traveler;
    this.#lost = 0;
    const first = Math.max(0, route.starts[legs.length - 1]);
    const last = Math.min(route.length, first + town.streets.streets[leg.street].length);
    this.#end = first;
    for (let k = first; k < last; k++) {
      if (distance(route.at(k), this.bay) < distance(route.at(this.#end), this.bay)) this.#end = k;
    }
    this.meters = this.#end - traveler.progress;
  }
}

/**
 * Looks for a place that is about this far away.
 *
 * @param {Player} player
 * @param {number} meters
 * @param {Random} random
 * @returns {{ leg: Leg, spot: number }}
 */
function choose({ place, town }, meters, random) {
  const { streets } = town.streets;
  const places = findWays(town.streets, place.leg).map((way) => {
    const leg = way.legs[way.legs.length - 1];
    const { length } = streets[leg.street];
    const room = Math.min(ROOM, length / 2);
    const spot = random.between(room, length - room);
    const isAhead =
      leg.street === place.leg.street && leg.forward === place.leg.forward && spot > place.spot;
    const start = isAhead ? 0 : way.meters;
    return { leg, spot, off: Math.abs(start + spot - place.spot - meters) };
  });
  const good = places.filter(({ off }) => off < SPREAD);
  if (good.length > 0) return random.pick(good);
  return places.reduce((a, b) => (b.off < a.off ? b : a));
}

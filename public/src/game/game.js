import { distance } from "../geometry.js";
import { plan } from "../roads/route.js";
import { locate } from "../roads/streets.js";
import { loadProfile, saveProfile } from "../storage.js";
import { TICK } from "../town/traffic.js";
import { MODELS } from "./garage.js";
import { Player } from "./player.js";
import { Trip } from "./trip.js";

/** @typedef {import("../audio/sound.js").Sound} Sound */
/** @typedef {import("../random.js").Random} Random */
/** @typedef {import("../town/traffic.js").Traffic} Traffic */
/** @typedef {import("../ui/cockpit.js").Cockpit} Cockpit */

/** The satnav speaks when a turn is this close, in meters. */
const CALL = 42;
/** The car blinks from here on. */
const BLINK = 30;
/** Seconds that others wait before they use the horn. */
const PATIENCE = 4.5;
/** Meters from the last junction to where the car waits for its driver. */
const START = 12;

/** Everything that happens while somebody drives: trips, stars and the car they have. */
export class Game {
  profile = loadProfile();
  /** @type {Player | undefined} */
  player;
  /** @type {Trip | undefined} */
  trip;
  /** 1 for left, -1 for right, 0 when the lamps are off. */
  blink = 0;
  #sound;
  #cockpit;
  #random;
  #finished;
  /** @type {Traffic | undefined} */
  #traffic;
  /** The junction that the satnav has already talked about. */
  #called = -1;
  #side = 0;
  #time = 0;
  #waited = 0;

  /**
   * @param {object} parts
   * @param {Sound} parts.sound
   * @param {Cockpit} parts.cockpit
   * @param {Random} parts.random
   * @param {(trip: Trip, unlocked: readonly import("./garage.js").Model[]) => void} parts.finished
   */
  constructor({ sound, cockpit, random, finished }) {
    this.#sound = sound;
    this.#cockpit = cockpit;
    this.#random = random;
    this.#finished = finished;
    const { profile } = this;
    if ((MODELS[profile.model]?.stars ?? Infinity) > profile.stars) profile.model = 0;
    sound.isOn = profile.isLoud;
  }

  get model() {
    return MODELS[this.profile.model];
  }

  save() {
    saveProfile(this.profile);
  }

  /**
   * Puts the car on the road, if it isn't there yet.
   *
   * @param {Traffic} traffic
   * @param {Float32Array} brain for the autopilot
   */
  park(traffic, brain) {
    if (this.player === undefined || this.#traffic !== traffic) {
      this.#traffic = traffic;
      const { leg, spot } = chooseStart(traffic);
      this.player = new Player(traffic.town, leg, spot, this.#random);
      this.trip = undefined;
      const { x, y } = this.player.car;
      traffic.learners = traffic.learners.filter(
        ({ car }) => Math.hypot(car.x - x, car.y - y) > 26,
      );
      traffic.player = this.player;
    }
    this.player.brain.weights = brain;
    this.#cockpit.player = this.player;
  }

  /** Starts a trip, unless one is already going on. */
  start() {
    if (this.player === undefined || (this.trip !== undefined && !this.trip.isOver)) return;
    this.trip = new Trip(this.player, this.profile.trips, this.#random);
    this.#called = -1;
    this.#waited = 0;
    // An iPhone only lets a page talk if it starts to right after a tap, like this one.
    this.#sound.speak("Follow the blue line");
  }

  /** Takes the car off the road. */
  leave() {
    this.#cockpit.release();
    this.#cockpit.player = undefined;
    if (this.#traffic !== undefined) this.#traffic.player = undefined;
    this.player = undefined;
    this.trip = undefined;
    this.#sound.drive();
  }

  /** One step, right after the traffic has moved. */
  move() {
    const { player, trip } = this;
    if (player === undefined || trip === undefined || trip.isOver) return;
    this.#time += TICK;
    trip.move(TICK);
    if (player.bump > 0) this.#sound.bump(player.bump);
    if (player.mistake !== undefined) {
      if (player.mistake === "pothole") this.#sound.bump(0.45);
      this.#sound.warn();
      this.#cockpit.shout(player.mistake);
    }
    this.#guide(player);
    this.#wait(player);
    if (trip.isOver) this.#finish(trip);
  }

  /** The satnav and the indicators. @param {Player} player */
  #guide(player) {
    const { side, meters } = player.turn;
    const { crossing, isInJunction } = player.traveler;
    const isNext = this.trip !== undefined && meters < this.trip.meters;
    if (isNext && meters < CALL && this.#called !== crossing) {
      this.#called = crossing;
      this.#sound.speak(side === 0 ? "Straight on" : side > 0 ? "Turn left" : "Turn right");
    }
    if (!isInJunction) this.#side = isNext && meters < BLINK ? side : 0;
    this.blink = (this.#time * 1.5) % 1 < 0.55 ? this.#side : 0;
  }

  /** Whoever dreams at a green light hears it from the others. @param {Player} player */
  #wait(player) {
    const { car } = player;
    const isWaiting = player.redLight !== Number.POSITIVE_INFINITY || Math.abs(player.speed) > 0.5;
    this.#waited = isWaiting ? 0 : this.#waited + TICK;
    if (this.#waited < PATIENCE) return;
    this.#waited = -3;
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    const isInTheWay = [
      ...(this.#traffic?.danfos ?? []),
      ...(this.#traffic?.learners ?? []).map((one) => one.car),
    ].some((other) => {
      const [dx, dy] = [other.x - car.x, other.y - car.y];
      const behind = -(dx * cos + dy * sin);
      return behind > 3 && behind < 14 && Math.abs(dy * cos - dx * sin) < 3;
    });
    if (isInTheWay) this.#sound.impatience();
  }

  /** @param {Trip} trip */
  #finish(trip) {
    const { profile } = this;
    const before = profile.stars;
    profile.stars += trip.stars;
    profile.trips++;
    this.save();
    this.blink = 0;
    this.#side = 0;
    this.#cockpit.release();
    this.#sound.win(trip.stars);
    this.#sound.speak("You have arrived");
    this.#finished(
      trip,
      MODELS.filter(({ stars }) => stars > before && stars <= profile.stars),
    );
  }

  /** What the car sounds like right now. */
  hum() {
    const { player } = this;
    if (player === undefined) {
      this.#sound.drive();
      return;
    }
    const { hands, brain, isAutopilot, ground, car } = player;
    this.#sound.drive({
      shape: this.model.shape,
      speed: Math.abs(player.speed),
      gas: isAutopilot ? Math.max(0, brain.pedal) : hands.gas,
      brake: isAutopilot ? Math.max(0, -brain.pedal) : hands.brake,
      slide: car.slide,
      ground,
      isBlinking: this.#side !== 0,
    });
  }
}

/**
 * Finds the lane with the longest way to the first pothole or junction, so
 * there is room to get used to the car.
 *
 * @param {Traffic} traffic
 */
function chooseStart({ town: { streets, holes }, danfos }) {
  const found = holes.map((hole) => locate(streets, hole));
  const starts = streets.streets.flatMap(({ length }, street) =>
    [true, false].map((forward) => {
      const leg = { street, forward };
      const spot = Math.min(START, 0.3 * length);
      const ahead = found
        .filter((hole) => hole.street === street && (forward ? hole.left < 1 : hole.left > -1))
        .map(({ meters }) => (forward ? meters : length - meters) - spot)
        .filter((meters) => meters > 0);
      const place = plan(streets, [leg]).at(spot);
      const isTaken = danfos.some((danfo) => distance(danfo, place) < 16);
      return { leg, spot, free: isTaken ? 0 : Math.min(length - spot, ...ahead) };
    }),
  );
  return starts.reduce((a, b) => (b.free > a.free ? b : a));
}

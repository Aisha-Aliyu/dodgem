import { NEAR } from "../game/trip.js";
import { BrainView } from "./brain-view.js";
import { find, findButton, say } from "./dom.js";
import { drawMap, roadsOf } from "./plan.js";
import { spotOf } from "./stage.js";
import { SHOUTS } from "./words.js";

/** @typedef {import("../game/player.js").Player} Player */
/** @typedef {import("../game/player.js").Mistake} Mistake */
/** @typedef {import("../game/trip.js").Trip} Trip */

/**
 * What the buttons in the car do.
 *
 * @typedef {object} Actions
 * @property {(isDown: boolean) => void} horn
 * @property {() => void} seat takes the next camera
 * @property {() => void} pause
 * @property {() => void} autopilot it takes over
 */

/** How far the steering wheel turns to each side, in radians. */
const LOCK = 2;
/** Milliseconds between two pictures of the map. */
const MAP_PACE = 60;

/** The steering wheel, the pedals and the screen of a car. */
export class Cockpit {
  /** @type {Player | undefined} */
  #player;
  #root = document.documentElement;
  #wheel = find("[data-wheel]");
  #rim = /** @type {SVGElement} */ (this.#wheel.querySelector("svg"));
  #brake = findButton("[data-brake]");
  #gas = findButton("[data-gas]");
  #gear = findButton("[data-gear]");
  #horn = findButton("[data-horn]");
  #autopilot = findButton("[data-autopilot]");
  #direction = find("[data-direction]");
  #arrow = /** @type {SVGUseElement} */ (this.#direction.querySelector("use"));
  #meters = find("[data-direction] span");
  #speed = find("[data-speed]");
  #clock = find("[data-clock]");
  #shout = find("[data-shout]");
  #map = /** @type {HTMLCanvasElement} */ (find("[data-map]"));
  #pen = /** @type {CanvasRenderingContext2D} */ (this.#map.getContext("2d"));
  #mind = /** @type {HTMLCanvasElement} */ (find("[data-mind]"));
  #brain = new BrainView(this.#mind, true);
  /** @type {{ streets: object, path: Path2D } | undefined} */
  #roads;
  #angle = 0;
  /** @type {Set<string>} */
  #keys = new Set();
  /** True while a key turns the wheel. */
  #isKey = false;
  #nextMap = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #timer;
  #actions;

  /** @param {Actions} actions */
  constructor(actions) {
    this.#actions = actions;
    this.#holdWheel();
    this.#press(this.#brake, (isDown) => this.#use({ brake: isDown ? 1 : 0 }));
    this.#press(this.#gas, (isDown) => this.#use({ gas: isDown ? 1 : 0 }));
    this.#press(this.#horn, actions.horn);
    this.#gear.addEventListener("click", () => this.#shift(!this.#player?.isReversing));
    this.#autopilot.addEventListener("click", () => this.#toggleAutopilot());
    find("#drive").addEventListener("contextmenu", (event) => event.preventDefault());
    // Otherwise a finger near the edge of an iPhone would go back to the last page.
    for (const part of [this.#wheel, this.#brake, this.#gas])
      part.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false });
  }

  /** @param {Player | undefined} player */
  set player(player) {
    this.#player = player;
    this.#keys.clear();
    if (player === undefined) return;
    this.#engage(player.isAutopilot);
    this.#shift(player.isReversing);
  }

  /** @param {{ gas?: number, brake?: number }} feet */
  #use(feet) {
    const player = this.#player;
    if (player === undefined) return;
    // Whoever steps on a pedal wants to drive. Letting go of one means nothing.
    if (player.isAutopilot && (feet.gas || feet.brake)) this.#engage(false);
    Object.assign(player.hands, feet);
    this.#root.classList.add("knows-pedals");
  }

  /** @param {boolean} isBack */
  #shift(isBack) {
    if (this.#player !== undefined) this.#player.isReversing = isBack;
    this.#gear.classList.toggle("is-back", isBack);
    this.#gear.setAttribute("aria-label", `Gear: ${isBack ? "back" : "forward"}`);
  }

  #toggleAutopilot() {
    const isOn = !this.#player?.isAutopilot;
    this.#engage(isOn);
    if (isOn) this.#actions.autopilot();
  }

  /** @param {boolean} isOn */
  #engage(isOn) {
    if (this.#player === undefined) return;
    this.#player.isAutopilot = isOn;
    if (isOn) this.#shift(false);
    this.#push(0, 0);
    this.#autopilot.setAttribute("aria-pressed", String(isOn));
    this.#mind.hidden = !isOn;
    this.#map.hidden = isOn;
  }

  /** What the pedals look like. @param {number} gas @param {number} brake */
  #push(gas, brake) {
    this.#gas.classList.toggle("is-down", gas > 0);
    this.#brake.classList.toggle("is-down", brake > 0);
  }

  /**
   * A button that counts for as long as somebody holds it down.
   *
   * @param {HTMLElement} button
   * @param {(isDown: boolean) => void} change
   */
  #press(button, change) {
    /** @param {boolean} isDown */
    const set = (isDown) => {
      change(isDown);
      button.classList.toggle("is-down", isDown);
    };
    button.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      button.setPointerCapture(event.pointerId);
      set(true);
    });
    button.addEventListener("lostpointercapture", () => set(false));
    button.addEventListener("keydown", ({ key, repeat }) => {
      if (key === "Enter" && !repeat) set(true);
    });
    button.addEventListener("keyup", ({ key }) => {
      if (key === "Enter") set(false);
    });
  }

  #holdWheel() {
    const wheel = this.#wheel;
    let last = 0;
    /** @param {PointerEvent} event */
    const angleOf = (event) => {
      const { left, top, width, height } = wheel.getBoundingClientRect();
      const middle = spotOf({ clientX: left + width / 2, clientY: top + height / 2 });
      const { x, y } = spotOf(event);
      return Math.atan2(y - middle.y, x - middle.x);
    };
    wheel.addEventListener("pointerdown", (event) => {
      if (this.#player === undefined) return;
      wheel.setPointerCapture(event.pointerId);
      if (this.#player.isAutopilot) this.#engage(false);
      last = angleOf(event);
      this.#angle = this.#player.wheel * LOCK;
      this.#steer(0, true);
    });
    wheel.addEventListener("pointermove", (event) => {
      if (!wheel.hasPointerCapture(event.pointerId)) return;
      const now = angleOf(event);
      const turned = now - last;
      last = now;
      this.#steer(turned - 2 * Math.PI * Math.round(turned / (2 * Math.PI)), true);
    });
    wheel.addEventListener("lostpointercapture", () => this.#steer(0, false));
  }

  /** @param {number} turned clockwise, in radians @param {boolean} isHeld */
  #steer(turned, isHeld) {
    const player = this.#player;
    if (player === undefined) return;
    this.#angle = Math.min(LOCK, Math.max(-LOCK, this.#angle - turned));
    player.hands.isHeld = isHeld;
    player.hands.wheel = this.#angle / LOCK;
  }

  /**
   * The keyboard: arrows or WASD, H for the horn, C for the camera, E for the autopilot.
   *
   * @param {KeyboardEvent} event
   * @param {boolean} isDown
   * @returns {boolean} whether it was one of those keys
   */
  type(event, isDown) {
    const player = this.#player;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const name = /** @type {Record<string, string>} */ ({
      ArrowLeft: "left",
      a: "left",
      ArrowRight: "right",
      d: "right",
      ArrowUp: "up",
      w: "up",
      ArrowDown: "down",
      s: "down",
      " ": "down",
      h: "horn",
      c: "seat",
      p: "pause",
      e: "autopilot",
    })[key];
    if (player === undefined || name === undefined || event.metaKey || event.ctrlKey) return false;
    if (isDown === this.#keys.has(name)) return true;
    if (isDown) this.#keys.add(name);
    else this.#keys.delete(name);
    if (name === "horn") {
      this.#horn.classList.toggle("is-down", isDown);
      this.#actions.horn(isDown);
    } else if (name === "seat" && isDown) this.#actions.seat();
    else if (name === "pause" && isDown) this.#actions.pause();
    else if (name === "autopilot" && isDown) this.#toggleAutopilot();
    else if (name === "up" || name === "down") {
      // On a keyboard, the brake turns into the reverse gear once the car stands still.
      if (isDown && Math.abs(player.speed) < 0.4) this.#shift(name === "down");
      const [up, down] = ["up", "down"].map((one) => (this.#keys.has(one) ? 1 : 0));
      const [gas, brake] = player.isReversing ? [down, up] : [up, down];
      this.#use({ gas, brake });
      this.#push(gas, brake);
    }
    return true;
  }

  /** Lets go of everything. */
  release() {
    this.#keys.clear();
    if (this.#player !== undefined)
      Object.assign(this.#player.hands, { wheel: 0, isHeld: false, gas: 0, brake: 0 });
    this.#push(0, 0);
    this.#horn.classList.remove("is-down");
    this.#actions.horn(false);
  }

  /**
   * @param {Trip} trip
   * @param {number} seconds since the last picture
   * @param {number} now in milliseconds
   */
  show(trip, seconds, now) {
    const player = this.#player;
    if (player === undefined) return;
    this.#steerWithKeys(player, seconds);
    const angle = player.hands.isHeld ? this.#angle : player.wheel * LOCK;
    this.#rim.style.rotate = `${-angle}rad`;
    if (player.isAutopilot) this.#push(player.brain.pedal - 0.1, -player.brain.pedal - 0.1);
    say(this.#speed, String(Math.round(Math.abs(player.speed) * 3.6)));
    this.#showClock(trip.seconds);
    this.#showDirection(player, trip);
    if (now < this.#nextMap) return;
    this.#nextMap = now + MAP_PACE;
    this.#wheel.setAttribute("aria-valuenow", String(Math.round(-player.wheel * 100)));
    if (player.isAutopilot) this.#brain.draw(player.brain, player.eyes.senses);
    else this.#drawMap(player, trip);
  }

  /** @param {Player} player @param {number} seconds */
  #steerWithKeys(player, seconds) {
    const side = (this.#keys.has("left") ? 1 : 0) - (this.#keys.has("right") ? 1 : 0);
    if (side !== 0) {
      if (player.isAutopilot) this.#engage(false);
      // Less at high speed, or every tap on a key would end on the pavement.
      const most = LOCK * Math.max(0.3, 1 - Math.abs(player.speed) / 17);
      const reach = 5.5 * seconds;
      this.#angle += Math.min(reach, Math.max(-reach, side * most - this.#angle));
      player.hands.isHeld = true;
      player.hands.wheel = this.#angle / LOCK;
    } else if (player.hands.isHeld && !this.#wheel.matches(":active") && this.#isKey) {
      player.hands.isHeld = false;
      this.#angle = 0;
    }
    this.#isKey = side !== 0;
  }

  /** @param {number} seconds */
  #showClock(seconds) {
    const whole = Math.floor(Math.abs(seconds));
    const text = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
    say(this.#clock, seconds < 0 ? `+${text}` : text);
    this.#clock.classList.toggle("is-late", seconds < 0);
  }

  /** @param {Player} player @param {Trip} trip */
  #showDirection(player, trip) {
    const { side, meters } = player.turn;
    const isLast = trip.meters < meters;
    const icon = isLast ? "#arrive" : side === 0 ? "#straight" : "#turn";
    if (this.#arrow.getAttribute("href") !== icon) this.#arrow.setAttribute("href", icon);
    this.#direction.classList.toggle("is-left", !isLast && side > 0);
    const left = Math.max(0, isLast ? trip.meters : meters);
    const text = `${left < 20 ? Math.round(left) : 5 * Math.round(left / 5)} m`;
    say(this.#meters, isLast && left < NEAR ? "Stop here" : text);
  }

  /** @param {Player} player @param {Trip} trip */
  #drawMap(player, trip) {
    const { streets } = player.town;
    if (this.#roads?.streets !== streets) this.#roads = { streets, path: roadsOf(streets) };
    const [width, height] = [2 * this.#map.clientWidth, 2 * this.#map.clientHeight];
    if (this.#map.width !== width) Object.assign(this.#map, { width, height });
    const { route, progress } = player.traveler;
    const to = Math.max(progress, progress + trip.meters);
    const way = { route, from: progress, to, pin: trip.pin };
    drawMap(this.#pen, this.#roads.path, player.car, way);
  }

  /** Says in big letters what went wrong. @param {Mistake} mistake */
  shout(mistake) {
    this.#shout.textContent = SHOUTS[mistake];
    this.#shout.classList.add("is-shown");
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#shout.classList.remove("is-shown"), 1500);
  }
}

import { Sound } from "./audio/sound.js";
import { GRADUATE } from "./cars/graduate.js";
import { Game } from "./game/game.js";
import { distance } from "./geometry.js";
import { EXERCISES } from "./learning/exam.js";
import { topics } from "./learning/lesson.js";
import { Rooms } from "./learning/rooms.js";
import { School } from "./learning/school.js";
import { Random } from "./random.js";
import { isOutdated, load, save } from "./storage.js";
import { Editor } from "./town/editor.js";
import { fromText, toText } from "./town/link.js";
import { buildTown, fromDraft } from "./town/plan.js";
import { isSample, sampleDraft } from "./town/samples.js";
import { furnish } from "./town/scenery.js";
import { Traffic } from "./town/traffic.js";
import { Cockpit } from "./ui/cockpit.js";
import { find, findButton, make, say } from "./ui/dom.js";
import { DrawPanel } from "./ui/draw-panel.js";
import { GaragePanel } from "./ui/garage-panel.js";
import { listen } from "./ui/gestures.js";
import { PlacesPanel } from "./ui/places-panel.js";
import { RidePanel } from "./ui/ride-panel.js";
import { SkillList } from "./ui/skill-list.js";
import {
  fillScreen,
  hasJustWoken,
  hideWhenIdle,
  isNarrow,
  isTouch,
  keepAwake,
} from "./ui/stage.js";
import { TestPanel } from "./ui/test-panel.js";
import { TownsPanel } from "./ui/towns-panel.js";
import { garageNews, news, tripReport } from "./ui/words.js";
import { Camera, LENS, STEEPEST } from "./view/camera.js";
import { CarCamera, SEAT_NAMES } from "./view/car-camera.js";
import { Scene } from "./view/scene.js";

/** @typedef {import("./view/engine.js").Engine} Engine */
/** @typedef {import("./learning/lesson.js").Town} Town */
/** @typedef {import("./learning/lesson.js").Topic} Topic */
/** @typedef {import("./town/editor.js").Tool} Tool */
/** @typedef {import("./town/replay.js").Replay} Replay */
/** @typedef {import("./town/traffic.js").Learner} Learner */
/** @typedef {import("./ui/stage.js").Spot} Spot */
/** @typedef {import("./view/car-camera.js").SeatName} SeatName */
/** @typedef {"menu" | "drive" | "garage" | "learn" | "draw" | "test" | "ride" | "towns" | "places"} Mode */

/** The direction from which people first see the town. */
const YAW = -1.9;
const PITCH = 0.92;
/** Meters around the roads that should be in the picture, too. */
const MARGIN = 13;
/** Milliseconds for a generation. Fast computers wait, so people can see how the cars get better. */
const PACE = 180;
/** Once the cars know everything, there is no hurry. */
const SLOW_PACE = 1200;
const SAVE_EVERY = 4000;
/** A frame that takes longer than this, in seconds, means that the picture has too many pixels. */
const SLOW_FRAME = 1 / 36;
/** Seconds until only the town is left on the screen. */
const IDLE = 5;
/** What the camera shows behind the menu, and for how many seconds. */
const SHOW = /** @type {[SeatName, number][]} */ ([
  ["behind", 9],
  ["side", 7],
  ["above", 8],
]);
/** Fewer cars than on the roads where they learn, so there is room to drive. */
const QUIET_TRAFFIC = 0.55;
/** New houses that people can hear. */
const POPS = 9;
const SEATS = { inside: "Inside", behind: "Behind", above: "Above", side: "Side" };

/** Puts everything together: the town, the cars, the lessons, the panels and the cameras. */
export class App {
  #canvas;
  #engine;
  #scene;
  #camera = new Camera();
  #carCamera = new CarCamera();
  #random = new Random(Date.now());
  #rooms = new Rooms(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 2) - 1)));
  #sound = new Sound();
  /** @type {School} */
  #school;
  #hasLicense = false;
  /** @type {Editor} */
  #editor;
  /** @type {Traffic} */
  #traffic;
  /** Who drives in the town: cars that know how to, or the ones that are still learning. */
  #isClassOut = false;
  /** @type {Mode} */
  #mode = "menu";
  #isPaused = false;
  /** A town that somebody only looks at. @type {Town | undefined} */
  #visit;

  #cockpit;
  #game;
  #garage;
  #skills = new SkillList(find("[data-skills]"));
  #draw;
  #ride = new RidePanel();
  #test;
  #towns;
  #places;
  #generation = find("[data-generation]");
  #crashes = find("[data-crashes]");
  #news = find("[data-news]");
  #noise = findButton("[data-noise]");
  /** Brings the panels back that went away because nobody touched anything. */
  #wake = hideWhenIdle(
    IDLE,
    () => this.#mode === "learn" || this.#mode === "ride",
    () => {
      this.#needsFit = true;
    },
  );

  /** The town on the screen. @type {Town | undefined} */
  #shown;
  /** The town that the lessons are in. */
  #learnedTown = "";
  #isCalm = matchMedia("(prefers-reduced-motion: reduce)");
  /** False once somebody moved the camera. */
  #isAimed = true;
  #needsFit = true;
  #quality = 1;
  #frameTime = 1 / 60;
  #last = 0;
  #clock = 0;
  #depth = 0.2;
  #savedAt = 0;
  #newsAt = 0;
  /** Where a finger draws. @type {Spot} */
  #pencil = { x: 0, y: 0 };
  /** The car that the menu shows, which of the views it is, and for how long. */
  #star = /** @type {{ car?: Learner, view: number, seconds: number }} */ ({ view: 0, seconds: 0 });
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #toastTimer;
  /** True once this tab gives way to what another one has saved. */
  #isLeaving = false;

  /**
   * @param {Engine} engine
   * @param {HTMLCanvasElement} canvas
   */
  constructor(engine, canvas) {
    this.#engine = engine;
    this.#canvas = canvas;
    this.#scene = new Scene(engine);

    this.#school = new School(this.#random.fork());
    const { draft, history, knowledge } = load();
    this.#editor = new Editor(draft ?? sampleDraft("city"), history);
    if (knowledge !== undefined) {
      Object.assign(this.#school.evolution, knowledge.brain);
      for (const [topic, share] of Object.entries(knowledge.skills)) {
        this.#school.skills.set(/** @type {Topic} */ (topic), share);
      }
      this.#hasLicense = knowledge.hasLicense;
    }
    this.#traffic = this.#sendCars();
    this.#cockpit = new Cockpit({
      horn: (isDown) => this.#sound.honk(isDown),
      seat: () => this.#nextSeat(),
      pause: () => this.#pause(!this.#isPaused),
      autopilot: () => {
        if (this.#knowledge < 0.5)
          this.#toast("Your autopilot can't do much yet. It learns when you teach your cars.");
      },
    });
    this.#game = new Game({
      sound: this.#sound,
      cockpit: this.#cockpit,
      random: this.#random,
      finished: (trip, unlocked) => this.#showResult(trip, unlocked),
    });
    this.#garage = new GaragePanel((index) => {
      this.#game.profile.model = index;
      this.#game.save();
    });
    this.#draw = new DrawPanel(this.#editor, () => {
      this.#showTown();
      this.#traffic = this.#sendCars();
    });
    this.#test = new TestPanel(
      (town) => {
        // The results can arrive after somebody has already left.
        if (this.#mode === "test") this.#showTown(town);
      },
      (tool) => {
        this.#draw.pick(tool);
        this.#open("draw");
      },
    );
    this.#towns = new TownsPanel({
      open: (town) => {
        this.#editor.load(town);
        this.#save();
        this.#open("menu");
      },
      share: (town) => this.#share(town),
    });
    this.#places = new PlacesPanel(
      (town) => {
        const { network, holes, buses } = fromDraft(town);
        this.#visit = buildTown(network, holes, buses);
        this.#showTown(this.#visit);
        this.#isAimed = true;
        this.#needsFit = true;
      },
      (town, name) => {
        this.#towns.keep(town, name, true);
        this.#editor.load(town);
        this.#save();
        this.#open("menu");
        this.#toast(`${name} is in My towns now`);
      },
    );
    if (isNarrow()) this.#toast("Turn your screen to see more of the town");
    this.#openLink();
  }

  start() {
    this.#listen();
    history.replaceState(null, "");
    this.#enter("menu");
    const { x, y } = this.#editor.town.streets.streets[0]?.line[0] ?? { x: 0, y: 0 };
    if (!this.#isCalm.matches) {
      this.#carCamera.eye = [x + 30, y - 60, 110];
      this.#carCamera.take("behind", 3.2);
    }
    requestAnimationFrame((now) => {
      this.#last = now;
      this.#frame(now);
      document.documentElement.classList.add("is-ready");
    });
    this.#learn();
  }

  #listen() {
    listen(this.#canvas, {
      isDrawing: () => this.#mode === "draw",
      draw: (phase, { x, y }) => {
        const spot = this.#camera.ground(x, y);
        if (phase === "move") this.#sound.scratch(distance(spot, this.#pencil));
        this.#pencil = spot;
        this.#draw.draw(phase, spot);
      },
      tap: (spot) => this.#tap(spot),
      turn: (right, down) => this.#grab(() => this.#camera.turn(right, down)),
      pinch: (change) => this.#grab(() => this.#camera.pinch(change)),
      zoom: (spot, zoom) =>
        this.#grab(() => this.#camera.pinch({ from: spot, to: spot, zoom, twist: 0 })),
    });
    this.#canvas.addEventListener("keydown", (event) => this.#press(event));
    document.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type !== "radio") return;
      if (this.#mode === "drive") {
        if (event.key === "Escape" || (this.#isPaused && event.key === "p"))
          this.#pause(!this.#isPaused);
        else if (!this.#isStopped && this.#cockpit.type(event, true)) event.preventDefault();
      } else if (event.key === "Escape")
        this.#open(this.#mode === "test" || this.#mode === "ride" ? "learn" : "menu");
    });
    document.addEventListener("keyup", (event) => {
      if (this.#mode === "drive") this.#cockpit.type(event, false);
    });
    // A finger only counts for the sound when it goes up again, and a mouse when it goes down.
    for (const event of ["pointerdown", "pointerup", "click", "keydown"])
      addEventListener(event, () => this.#sound.wake(), { capture: true });
    document.addEventListener("click", ({ target }) => {
      if (target instanceof Element && target.closest("button, a, label") !== null)
        this.#sound.click();
    });

    for (const button of document.querySelectorAll("[data-open]")) {
      const mode = /** @type {Mode} */ (button.getAttribute("data-open"));
      button.addEventListener("click", () => {
        // Browsers only allow this right after a tap.
        if (this.#mode === "menu" || mode === "drive") fillScreen();
        this.#open(mode);
      });
    }
    for (const button of document.querySelectorAll("[data-back]")) {
      button.addEventListener("click", () => this.#open("menu"));
    }
    for (const button of document.querySelectorAll("[data-seat]")) {
      button.addEventListener("click", () => this.#nextSeat());
    }
    findButton("[data-stop]").addEventListener("click", () => this.#pause(true));
    findButton("[data-resume]").addEventListener("click", () => this.#pause(false));
    findButton("[data-next-trip]").addEventListener("click", () => this.#startTrip());
    findButton("[data-next]").addEventListener("click", () => {
      this.#ride.next(this.#traffic);
      this.#carCamera.take(this.#carCamera.seat, 0.9);
    });
    findButton("[data-save]").addEventListener("click", () => {
      const name = this.#towns.keep(this.#editor.draft);
      this.#toast(`Saved as ${name}. You find it in My towns.`);
    });
    findButton("[data-new-town]").addEventListener("click", () => {
      this.#draw.clear();
      this.#open("draw");
    });
    this.#noise.addEventListener("click", () => this.#turnSound(!this.#sound.isOn));
    this.#turnSound(this.#sound.isOn);
    this.#listenForForget(findButton("[data-forget]"));
    const pause = findButton("[data-pause]");
    pause.addEventListener("click", () => {
      this.#isPaused = !this.#isPaused;
      say(pause, this.#isPaused ? "Play" : "Pause");
    });

    // The back button of a phone leads back to the menu.
    window.addEventListener("popstate", ({ state }) => this.#enter(state?.mode ?? "menu"));
    window.addEventListener("hashchange", () => {
      if (this.#openLink()) this.#enter("menu");
    });
    document.addEventListener("visibilitychange", () => {
      this.#sound.hide(document.hidden);
      if (document.hidden) {
        this.#save();
        if (this.#mode === "drive") this.#pause(true);
      } else {
        this.#catchUp();
        keepAwake(this.#mode !== "menu");
      }
    });
    window.addEventListener("focus", () => this.#catchUp());
    const observer = new ResizeObserver(() => {
      this.#needsFit = true;
    });
    for (const element of [this.#canvas, ...document.querySelectorAll(".panel, .plates, .shelf")])
      observer.observe(element);
  }

  /** @param {boolean} isOn */
  #turnSound(isOn) {
    const { profile } = this.#game;
    if (profile.isLoud !== isOn) {
      profile.isLoud = isOn;
      this.#game.save();
      this.#sound.turn(isOn);
    }
    this.#noise.setAttribute("aria-pressed", String(isOn));
    this.#noise.querySelector("use")?.setAttribute("href", isOn ? "#loud" : "#silent");
  }

  /** Forgetting takes a second tap, because it can't be undone. @param {HTMLButtonElement} button */
  #listenForForget(button) {
    const label = button.textContent ?? "";
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    button.addEventListener("click", () => {
      clearTimeout(timer);
      const isSure = button.dataset.sure !== undefined;
      if (isSure) {
        this.#school = new School(this.#random.fork());
        this.#hasLicense = false;
        this.#newsAt = 0;
        this.#teach();
        this.#showProgress();
        this.#save();
        delete button.dataset.sure;
      } else {
        button.dataset.sure = "";
        timer = setTimeout(() => {
          delete button.dataset.sure;
          say(button, label);
        }, 3000);
      }
      say(button, isSure ? label : "Tap again to forget");
    });
  }

  /** @param {Mode} mode */
  #open(mode) {
    if (mode === this.#mode) return;
    if (mode === "menu") {
      history.back();
      return;
    }
    this.#newsAt = 0;
    if (mode === "drive" && this.#editor.isEmpty) {
      this.#toast("Draw a road first, so there is something to drive on");
      if (this.#mode === "draw") return;
      mode = "draw";
    }
    if (this.#mode === "menu") history.pushState({ mode }, "");
    else history.replaceState({ mode }, "");
    this.#enter(mode);
  }

  /** @param {Mode} mode */
  #enter(mode) {
    const before = this.#mode;
    const wasInCar = this.#isInCar;
    this.#mode = mode;
    const root = document.documentElement;
    root.classList.toggle("is-drawing", mode === "draw");
    for (const section of document.querySelectorAll("main > section"))
      section.toggleAttribute("hidden", section.id !== mode);
    if (before === "draw") {
      this.#editor.cancel();
      this.#save();
    }
    this.#wake();
    this.#visit = undefined;
    this.#isPaused = false;
    say(findButton("[data-pause]"), "Pause");
    if ((before === "drive" || before === "garage") && mode !== "drive" && mode !== "garage")
      this.#game.leave();

    // Nobody drives while somebody draws. New cars come when the roads are ready.
    const isClassOut = mode === "learn" || mode === "ride";
    const isNewTown = this.#traffic.town !== this.#editor.town;
    if (before === "draw" || isNewTown || isClassOut !== this.#isClassOut) {
      this.#isClassOut = isClassOut;
      this.#traffic = this.#sendCars();
    }
    if (mode === "test") this.#takeTest();
    else this.#showTown();
    if (mode === "draw") this.#draw.refresh();
    if (mode === "ride") this.#ride.next(this.#traffic);
    if (mode === "towns") this.#towns.show(this.#editor.draft);
    if (mode === "places") this.#places.open();
    if (mode === "drive" || mode === "garage") {
      this.#game.park(this.#traffic, this.#school.evolution.average);
      find("[data-pause-card]").hidden = true;
      if (mode === "drive") this.#startTrip();
      else this.#garage.show(this.#game.profile.stars, this.#game.profile.model);
    }
    this.#offerSound();
    keepAwake(mode !== "menu");
    say(find("[data-knowledge]"), `${Math.round(100 * this.#knowledge)}%`);
    for (const place of document.querySelectorAll("[data-stars]"))
      place.textContent = String(this.#game.profile.stars);
    find(`#${mode}`).focus({ preventScroll: true });
    this.#clock = 0;
    this.#showProgress();
    this.#sit(wasInCar);
    this.#isAimed = true;
    this.#camera.ease = 0.3;
    this.#fit();
  }

  /** The camera belongs to a car, and not to somebody who looks at the town. */
  get #isInCar() {
    return ["menu", "drive", "garage", "ride"].includes(this.#mode);
  }

  /** Finds the right place for the camera. @param {boolean} wasInCar */
  #sit(wasInCar) {
    const camera = this.#carCamera;
    if (!this.#isInCar) {
      // Up again, a little closer than where the camera will stop.
      if (wasInCar) this.#camera.pose = { ...this.#camera.goal, yaw: YAW, distance: 180 };
      return;
    }
    const { seat } = this.#game.profile;
    const own = SEAT_NAMES.find((name) => name === seat) ?? "inside";
    const wanted = { menu: "behind", garage: "side", drive: own, ride: own }[
      /** @type {"menu" | "garage" | "drive" | "ride"} */ (this.#mode)
    ];
    if (!wasInCar) camera.comeFrom(this.#camera, LENS);
    this.#star = { view: 0, seconds: 0 };
    camera.take(/** @type {SeatName} */ (wanted), this.#isCalm.matches ? 0 : wasInCar ? 0.9 : 1.7);
    this.#nameSeat();
  }

  #nextSeat() {
    const camera = this.#carCamera;
    const next = SEAT_NAMES[(SEAT_NAMES.indexOf(camera.seat) + 1) % SEAT_NAMES.length];
    camera.take(next, this.#isCalm.matches ? 0 : 0.6);
    this.#game.profile.seat = next;
    this.#game.save();
    this.#nameSeat();
  }

  #nameSeat() {
    say(find("[data-seat-name]"), SEATS[this.#carCamera.seat]);
  }

  #startTrip() {
    find("[data-result]").hidden = true;
    this.#offerSound();
    this.#game.start();
    if (this.#game.profile.trips > 0) return;
    const how = isTouch() ? "Follow" : "Drive with the arrow keys. Follow";
    this.#toast(`${how} the blue line, and stop next to the red pin.`);
  }

  /** The pause or the end of a trip is on the screen. */
  get #isStopped() {
    return this.#isPaused || !find("[data-result]").hidden;
  }

  /** Nobody needs the button for the sound while they drive. The pause has it, too. */
  #offerSound() {
    this.#noise.hidden = this.#mode === "drive" && !this.#isStopped;
  }

  /** @param {boolean} isPaused */
  #pause(isPaused) {
    if (this.#mode !== "drive" || !find("[data-result]").hidden) return;
    this.#isPaused = isPaused;
    find("[data-pause-card]").hidden = !isPaused;
    this.#offerSound();
    this.#cockpit.release();
    if (isPaused) {
      this.#sound.drive();
      findButton("[data-resume]").focus();
    }
  }

  /**
   * @param {import("./game/trip.js").Trip} trip
   * @param {readonly import("./game/garage.js").Model[]} unlocked
   */
  #showResult(trip, unlocked) {
    const { stars: total } = this.#game.profile;
    const stars = find("[data-result-stars]");
    stars.replaceChildren(
      ...[1, 2, 3].map((number) => {
        const star = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        star.setAttribute("viewBox", "0 0 24 24");
        if (number <= trip.stars) star.classList.add("is-won");
        const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
        use.setAttribute("href", "#star");
        star.append(use);
        return star;
      }),
    );
    const { title, lines } = tripReport(trip);
    say(find("[data-result-title]"), title);
    find("[data-result-list]").replaceChildren(
      ...lines.map((line) => make("li", "", line)),
      make("li", "is-news", garageNews(unlocked, total)),
    );
    find("[data-result]").hidden = false;
    this.#offerSound();
    findButton("[data-next-trip]").focus();
  }

  /** How much the own cars have learned, from 0 to 1. The autopilot can do as much as they can. */
  get #knowledge() {
    const { skills } = this.#school;
    let sum = 0;
    for (const share of skills.values()) sum += share;
    return sum / EXERCISES.length;
  }

  /** Puts new cars on the roads. */
  #sendCars() {
    const traffic = new Traffic(this.#editor.town, this.#random.fork());
    if (!this.#isClassOut) traffic.room = Math.ceil(traffic.room * QUIET_TRAFFIC);
    this.#teach(traffic);
    return traffic;
  }

  /** @param {Traffic} [traffic] */
  #teach(traffic = this.#traffic) {
    const { average, spread } = this.#school.evolution;
    if (this.#isClassOut) traffic.teach(average, spread);
    // Everybody else has a license. Your own cars join them when they have passed the test.
    else traffic.teach(this.#hasLicense ? average : GRADUATE, new Float32Array(average.length));
  }

  async #takeTest() {
    const school = this.#school;
    const { skills } = school;
    const { average } = school.evolution;
    const atHome = new Map(
      topics(this.#editor.town).map((topic) => [topic, skills.get(topic) ?? 0]),
    );
    try {
      const didPass = await this.#test.take(average, this.#rooms.examine(average), atHome);
      // Cars that had to forget everything in the meantime don't get the license of the old ones.
      if (didPass && school === this.#school) {
        this.#hasLicense = true;
        this.#save();
      }
    } catch (error) {
      console.error(error);
      this.#toast("The test broke down, please try again");
    }
  }

  /** Learning never ends, but it waits when nobody watches. */
  async #learn() {
    for (;;) {
      const begin = performance.now();
      const { town, draft, isEmpty } = this.#editor;
      if (document.hidden || this.#isPaused || isEmpty || !this.#isClassOut) {
        await rest(150);
        continue;
      }
      const name = toText(draft);
      if (name !== this.#learnedTown) {
        this.#learnedTown = name;
        this.#rooms.setTown(draft);
      }
      const school = this.#school;
      const here = topics(town);
      try {
        await school.runGeneration(here, this.#rooms.open());
      } catch (error) {
        console.error(error);
        await rest(2000);
        continue;
      }
      if (school !== this.#school) continue;
      this.#teach();
      this.#showProgress();
      if (begin - this.#savedAt > SAVE_EVERY) this.#save();
      const isGood = here.every((topic) => (school.skills.get(topic) ?? 0) > 0.9);
      await rest((isGood ? SLOW_PACE : PACE) - (performance.now() - begin));
    }
  }

  #showProgress() {
    const { evolution, skills } = this.#school;
    const here = topics(this.#editor.town);
    say(this.#generation, `Generation ${evolution.generation}`);
    this.#skills.show(skills, here);
    const now = performance.now();
    if (now < this.#newsAt) return;
    this.#newsAt = now + 2000;
    const { crashes } = this.#traffic;
    say(this.#crashes, `${crashes} ${crashes === 1 ? "crash" : "crashes"} last minute`);
    say(this.#news, news(skills, here, evolution.generation));
  }

  #save() {
    this.#savedAt = performance.now();
    // With two tabs, the one that somebody uses is right.
    if (this.#isLeaving || (!document.hasFocus() && isOutdated())) return;
    save(this.#editor, {
      brain: this.#school.evolution,
      skills: Object.fromEntries(this.#school.skills),
      hasLicense: this.#hasLicense,
    });
  }

  /** Somebody comes back to this tab after they played in another one. */
  #catchUp() {
    if (document.hidden || !isOutdated()) return;
    this.#isLeaving = true;
    location.reload();
  }

  /** Opens the town from the address, if there is one. */
  #openLink() {
    const text = new URLSearchParams(location.hash.slice(1)).get("town");
    if (text === null) return false;
    history.replaceState(null, "", location.pathname);
    const draft = fromText(text);
    const { draft: before, isEmpty } = this.#editor;
    if (draft === undefined || !this.#editor.load(draft)) {
      this.#toast("There is no town in that link");
      return false;
    }
    this.#traffic = this.#sendCars();
    // Nobody should lose their own town because a friend sent them another one.
    if (!isEmpty && !isSample(before)) {
      const name = this.#towns.keep(before);
      this.#toast(`Your own town is still there. It is in My towns, as ${name}.`);
    }
    return true;
  }

  /** @param {string} town */
  async #share(town) {
    const { href } = new URL(`/#town=${town}`, location.href);
    try {
      if (isTouch() && navigator.share !== undefined) {
        await navigator.share({
          title: "Dodgem",
          text: "Teach some cars to drive on my roads.",
          url: href,
        });
      } else {
        await navigator.clipboard.writeText(href);
        this.#toast("Link copied");
      }
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "AbortError")
        this.#toast("Your browser didn't allow that");
    }
  }

  /** @param {string} text */
  #toast(text) {
    const toast = find("[data-toast]");
    toast.textContent = text;
    toast.classList.add("is-shown");
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(
      () => toast.classList.remove("is-shown"),
      1600 + 60 * text.length,
    );
  }

  /** @param {Town} [town] */
  #showTown(town = this.#visit ?? this.#editor.town) {
    if (town === this.#shown) return;
    this.#shown = town;
    const scenery = furnish(town.streets, town.surface);
    const delays = this.#scene.setTown(scenery, town.holes, town.surface);
    this.#camera.mat = town.surface.mat;
    this.#carCamera.houses = scenery.houses;
    if (town === this.#traffic.town) this.#traffic.scenery = scenery;
    if (this.#isCalm.matches) this.#scene.move(5);
    // A few of them are enough to hear a whole town.
    else for (const delay of delays.slice(0, POPS)) this.#sound.pop(delay);
  }

  /** What moves on the roads right now. @returns {Traffic | Replay} */
  get #world() {
    return (this.#mode === "test" ? this.#test.replay : undefined) ?? this.#traffic;
  }

  /** @param {number} now */
  #frame(now) {
    requestAnimationFrame((next) => this.#frame(next));
    const seconds = Math.min(0.1, Math.max(0, (now - this.#last) / 1000));
    this.#last = now;
    this.#checkSpeed(seconds);
    if (this.#needsFit) this.#fit();

    const mode = this.#mode;
    const isDrawing = mode === "draw";
    if (isDrawing) this.#draw.grow(now);
    if (!isDrawing && mode !== "places" && mode !== "towns" && !this.#isPaused) {
      this.#clock += seconds;
      while (this.#clock >= this.#world.step) {
        this.#clock -= this.#world.step;
        this.#world.move();
        if (mode === "test") this.#test.move();
        if (mode === "drive") this.#game.move();
      }
    }
    const world = this.#world;
    const share = Math.min(1, this.#clock / world.step);
    if (mode === "ride") this.#ride.show(this.#traffic, now);
    if (mode === "drive" && this.#game.trip !== undefined && !this.#isPaused) {
      this.#cockpit.show(this.#game.trip, seconds, now);
      this.#game.hum();
    }
    this.#sound.sing();
    const view = this.#isInCar ? this.#followCar(seconds, share) : this.#lookDown(seconds);
    this.#scene.move(seconds);
    this.#scene.drive(this.#visit === undefined ? world : EMPTY, share, {
      learning: mode === "test" || (this.#isClassOut && !this.#hasLicense),
      followed: this.#followed,
      stroke: this.#editor.stroke,
      drawing: isDrawing,
      isInside: (mode === "drive" || mode === "ride") && this.#carCamera.isInside,
      ...this.#ownCar,
    });
    const depth = isDrawing || this.#isInCar ? 1 : 0.17;
    this.#depth += (depth - this.#depth) * (1 - Math.exp(-seconds / 0.25));
    this.#engine.draw({
      view,
      mirror: this.#mirror,
      ...this.#scene.parts,
      focus: this.#isInCar ? 0.5 : this.#camera.focus,
      depth: this.#depth > 0.98 ? 1 : this.#depth,
      drawing: isDrawing,
    });
  }

  /** The car of whoever plays, for the scene. */
  get #ownCar() {
    const { player, trip, model, blink } = this.#game;
    if (player === undefined) return {};
    const { car, before, bounce, isBraking } = player;
    const mine = { car, before, bounce, isBraking, model, blink };
    if (this.#mode !== "drive" || trip === undefined) return { mine };
    const goal = { pin: trip.pin, bay: trip.bay, way: player.traveler, meters: trip.meters };
    return { mine, goal };
  }

  /** What is behind the car, while somebody sits in it. */
  get #mirror() {
    const { player } = this.#game;
    const isInside = this.#mode === "drive" && this.#carCamera.isInside && player !== undefined;
    document.documentElement.classList.toggle("is-inside", isInside);
    if (!isInside) return undefined;
    const glass = find("[data-mirror]");
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    if (glass.offsetWidth === 0) return undefined;
    const [wide, high] = [glass.clientWidth, glass.clientHeight];
    const left = width / 2 - wide / 2;
    const top = glass.offsetTop + glass.clientTop;
    const box = [left / width, 1 - (top + high) / height, wide / width, high / height];
    return { view: this.#carCamera.mirror(player.car, wide / high), box };
  }

  /** @param {number} seconds */
  #lookDown(seconds) {
    const car = this.#followed?.car;
    if (car !== undefined) {
      this.#camera.goal.x = car.x + Math.cos(car.heading) * 9;
      this.#camera.goal.y = car.y + Math.sin(car.heading) * 9;
    }
    this.#camera.move(seconds);
    return this.#camera;
  }

  /** @param {number} seconds @param {number} share */
  #followCar(seconds, share) {
    const camera = this.#carCamera;
    const body = this.#findBody(seconds);
    if (body !== undefined) {
      const { car, before } = body;
      const turn = car.heading - before.heading;
      const heading =
        before.heading + (turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) * share;
      camera.move(seconds, {
        x: before.x + (car.x - before.x) * share,
        y: before.y + (car.y - before.y) * share,
        // In the garage, the camera walks around the car.
        heading: this.#mode === "garage" ? heading + this.#last / 3800 : heading,
        steering: car.steering,
        bounce: body.bounce,
      });
    }
    return camera;
  }

  /** The car that the camera belongs to. @param {number} seconds */
  #findBody(seconds) {
    if (this.#mode === "ride") return this.#ride.rider;
    if (this.#mode !== "menu") return this.#game.player;
    // The menu goes from car to car, like the start of a film.
    const star = this.#star;
    star.seconds += seconds;
    const isGone = star.car === undefined || !this.#traffic.learners.includes(star.car);
    const [, time] = SHOW[star.view % SHOW.length];
    if (isGone || star.car?.state === "crashed" || star.seconds > time) {
      const cars = this.#traffic.learners.filter(
        ({ state, age }) => state === "driving" && age > 0.5,
      );
      const next = cars[Math.floor(this.#random.next() * cars.length)];
      if (next === undefined) return star.car;
      if (!isGone) star.view++;
      star.car = next;
      star.seconds = 0;
      const isCut = this.#carCamera.eye[2] < 60;
      if (isCut) this.#carCamera.take(SHOW[star.view % SHOW.length][0], 0);
    }
    return star.car;
  }

  /** The car that shows what it sees. */
  get #followed() {
    if (this.#mode === "ride") return this.#ride.rider;
    if (this.#mode === "test") return this.#test.replay?.driver;
    return undefined;
  }

  /** Fewer pixels for phones that can't keep up. @param {number} seconds */
  #checkSpeed(seconds) {
    this.#frameTime += (seconds - this.#frameTime) * 0.03;
    if (this.#frameTime < SLOW_FRAME || this.#quality < 0.5 || this.#last < 3000) return;
    this.#quality *= 0.8;
    this.#frameTime = 1 / 60;
    this.#needsFit = true;
  }

  /** Fits the picture into the part of the game that nothing covers. */
  #fit() {
    this.#needsFit = false;
    const canvas = this.#canvas;
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = Math.min(2, devicePixelRatio) * this.#quality;
    const size = [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))];
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;

    const cover = find(this.#mode === "menu" ? ".plates" : `#${this.#mode}`);
    const isGone = document.documentElement.classList.contains("is-idle");
    const right = cover.offsetLeft + cover.offsetWidth;
    const isBeside = right < width - 40;
    const isBelow = !isBeside && cover.matches(".panel, .shelf");
    const left = isBeside && !isGone ? right : 0;
    const bottom = isBelow && !isGone ? height - cover.offsetTop : 0;
    this.#carCamera.resize(width, height, { left, bottom });
    this.#camera.resize(width, height, { top: 12, right: 0, bottom: bottom || 12, left });
    if (this.#isAimed) this.#aim();
  }

  /** Points the camera at what matters in this mode. */
  #aim() {
    const camera = this.#camera;
    const { streets, surface } = this.#visit ?? this.#editor.town;
    if (this.#mode === "draw") camera.frame(square(surface.mat + 2), -Math.PI / 2, STEEPEST);
    else if (this.#mode === "test") camera.frame(square(26), YAW, 0.86);
    else {
      const lines = streets.streets.flatMap(({ line }) => line);
      const spots = lines.flatMap((spot) => square(MARGIN, spot));
      camera.frame(spots.length === 0 ? square(surface.mat) : spots, YAW, PITCH);
    }
  }

  /** Somebody takes the camera in their own hands. @param {() => void} move */
  #grab(move) {
    if (this.#isInCar) return;
    this.#isAimed = false;
    this.#camera.ease = 0.05;
    move();
  }

  /** Whoever taps on a car rides along in it. @param {Spot} spot */
  #tap(spot) {
    if (this.#mode !== "learn" || hasJustWoken()) return;
    const { x, y } = this.#camera.ground(spot.x, spot.y);
    const reach = Math.max(4, 26 * this.#camera.metersPerPixel);
    const near = this.#traffic.learners
      .filter(({ state }) => state === "driving")
      .map((learner) => ({ learner, meters: Math.hypot(learner.car.x - x, learner.car.y - y) }))
      .filter(({ meters }) => meters < reach)
      .sort((a, b) => a.meters - b.meters);
    if (near.length === 0) return;
    this.#open("ride");
    this.#ride.rider = near[0].learner;
  }

  /** @param {KeyboardEvent} event */
  #press(event) {
    const middle = { x: this.#canvas.clientWidth / 2, y: this.#canvas.clientHeight / 2 };
    /** @param {number} zoom */
    const zoom = (zoom) => this.#camera.pinch({ from: middle, to: middle, zoom, twist: 0 });
    /** @type {Record<string, () => void>} */
    const moves = {
      ArrowLeft: () => this.#camera.turn(-30, 0),
      ArrowRight: () => this.#camera.turn(30, 0),
      ArrowUp: () => this.#camera.turn(0, 24),
      ArrowDown: () => this.#camera.turn(0, -24),
      "+": () => zoom(1.2),
      "=": () => zoom(1.2),
      "-": () => zoom(1 / 1.2),
    };
    if (event.key === "Enter" && this.#mode === "learn") this.#open("ride");
    else if (moves[event.key] !== undefined && !event.metaKey && !event.ctrlKey && !this.#isInCar) {
      event.preventDefault();
      this.#grab(moves[event.key]);
    }
  }
}

/** Nobody drives in a town that somebody only looks at. */
const EMPTY = { learners: [], danfos: [], step: 0.05, lights: { isGreen: () => false } };

/** The corners of a square. @param {number} half @param {Spot} [middle] */
function square(half, { x, y } = { x: 0, y: 0 }) {
  return [-half, half].flatMap((dx) => [-half, half].map((dy) => ({ x: x + dx, y: y + dy })));
}

/** @param {number} milliseconds */
function rest(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, milliseconds));
  });
}

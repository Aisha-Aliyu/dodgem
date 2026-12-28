import { topics } from "./learning/lesson.js";
import { Rooms } from "./learning/rooms.js";
import { School } from "./learning/school.js";
import { Random } from "./random.js";
import { MAT } from "./roads/network.js";
import { isOutdated, load, save } from "./storage.js";
import { Editor } from "./town/editor.js";
import { fromText, toText } from "./town/link.js";
import { sampleDraft } from "./town/samples.js";
import { furnish } from "./town/scenery.js";
import { Traffic } from "./town/traffic.js";
import { find, findButton, say } from "./ui/dom.js";
import { DrawPanel } from "./ui/draw-panel.js";
import { listen } from "./ui/gestures.js";
import { RidePanel } from "./ui/ride-panel.js";
import { SkillList } from "./ui/skill-list.js";
import { TestPanel } from "./ui/test-panel.js";
import { news } from "./ui/words.js";
import { Camera, STEEPEST } from "./view/camera.js";
import { printMat } from "./view/print.js";
import { Scene } from "./view/scene.js";

/** @typedef {import("./view/engine.js").Engine} Engine */
/** @typedef {import("./learning/lesson.js").Town} Town */
/** @typedef {import("./learning/lesson.js").Topic} Topic */
/** @typedef {import("./town/editor.js").Tool} Tool */
/** @typedef {import("./town/replay.js").Replay} Replay */
/** @typedef {import("./ui/gestures.js").Spot} Spot */
/** @typedef {"learn" | "draw" | "test" | "ride"} Mode */

/** The direction from which people first see the town. */
const YAW = -1.9;
const PITCH = 0.92;
/** The mat reaches a little further than the grid that is printed on it. */
const MAT_EDGE = MAT + 6;
/** Meters around the roads that should be in the picture, too. */
const MARGIN = 13;
/** Milliseconds for a generation. Fast computers wait, so people can see how the cars get better. */
const PACE = 180;
/** Once the cars know everything, there is no hurry. */
const SLOW_PACE = 1200;
const SAVE_EVERY = 4000;
/** A frame that takes longer than this, in seconds, means that the picture has too many pixels. */
const SLOW_FRAME = 1 / 36;

/** Puts everything together: the town, the lessons, the panels and the camera. */
export class App {
  #canvas;
  #engine;
  #scene;
  #camera = new Camera();
  #random = new Random(Date.now());
  #rooms = new Rooms(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 2) - 1)));
  /** @type {School} */
  #school;
  #hasLicense = false;
  /** @type {Editor} */
  #editor;
  /** @type {Traffic} */
  #traffic;
  /** @type {Mode} */
  #mode = "learn";
  #isPaused = false;

  #skills = new SkillList(find("[data-skills]"));
  #draw;
  #ride = new RidePanel();
  #test;
  #generation = find("[data-generation]");
  #crashes = find("[data-crashes]");
  #news = find("[data-news]");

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
  /** How far somebody turned their head while riding along. */
  #look = 0;
  #savedAt = 0;
  #newsAt = 0;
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
    engine.setPrint(printMat(MAT, MAT_EDGE));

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
    if (this.#openLink() && draft !== undefined) this.#explainUndo();
  }

  start() {
    this.#listen();
    history.replaceState(null, "");
    this.#enter("learn");
    if (!this.#isCalm.matches) Object.assign(this.#camera.pose, { yaw: YAW - 0.7, distance: 560 });
    else this.#camera.pose = { ...this.#camera.goal };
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
      draw: (phase, { x, y }) => this.#draw.draw(phase, this.#camera.ground(x, y)),
      tap: (spot) => this.#tap(spot),
      turn: (right, down) => this.#grab(() => this.#turn(right, down)),
      pinch: (change) => this.#grab(() => this.#camera.pinch(change)),
      zoom: (spot, zoom) =>
        this.#grab(() => this.#camera.pinch({ from: spot, to: spot, zoom, twist: 0 })),
    });
    this.#canvas.addEventListener("keydown", (event) => this.#press(event));
    document.addEventListener("keydown", ({ key }) => {
      if (key === "Escape") this.#open("learn");
    });

    for (const button of document.querySelectorAll("[data-open]")) {
      button.addEventListener("click", () =>
        this.#open(/** @type {Mode} */ (button.getAttribute("data-open"))),
      );
    }
    for (const button of document.querySelectorAll("[data-back]")) {
      button.addEventListener("click", () => this.#open("learn"));
    }
    findButton("[data-next]").addEventListener("click", () => this.#ride.next(this.#traffic));
    findButton("[data-share]").addEventListener("click", () => this.#share());
    this.#listenForForget(findButton("[data-forget]"));
    const pause = findButton("[data-pause]");
    pause.addEventListener("click", () => {
      this.#isPaused = !this.#isPaused;
      say(pause, this.#isPaused ? "Play" : "Pause");
    });

    // The back button of a phone leads back to the town.
    window.addEventListener("popstate", ({ state }) => this.#enter(state?.mode ?? "learn"));
    window.addEventListener("hashchange", () => {
      if (!this.#openLink()) return;
      this.#enter("learn");
      this.#explainUndo();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.#save();
      else this.#catchUp();
    });
    window.addEventListener("focus", () => this.#catchUp());
    const observer = new ResizeObserver(() => {
      this.#needsFit = true;
    });
    for (const element of [this.#canvas, ...document.querySelectorAll(".panel")])
      observer.observe(element);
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
        this.#teachTraffic();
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
    if (mode === "learn") {
      history.back();
      return;
    }
    this.#newsAt = 0;
    if (this.#mode === "learn") history.pushState({ mode }, "");
    else history.replaceState({ mode }, "");
    this.#enter(mode);
  }

  /** @param {Mode} mode */
  #enter(mode) {
    const before = this.#mode;
    this.#mode = mode;
    document.documentElement.classList.toggle("is-drawing", mode === "draw");
    for (const panel of document.querySelectorAll(".panel")) {
      panel.toggleAttribute("hidden", panel.id !== mode);
    }
    if (before === "draw") {
      this.#editor.cancel();
      this.#save();
    }
    // Nobody drives while somebody draws. New cars come when the roads are ready.
    if (before === "draw" || mode === "draw") this.#traffic = this.#sendCars();
    if (mode === "test") this.#takeTest();
    else this.#showTown();
    if (mode === "draw") this.#draw.refresh();
    if (mode === "ride") this.#ride.next(this.#traffic);
    find(`#${mode}`).focus({ preventScroll: true });
    this.#clock = 0;
    this.#look = 0;
    this.#showProgress();
    this.#isAimed = true;
    this.#camera.ease = 0.3;
    this.#fit();
  }

  /** Puts new cars on the roads. */
  #sendCars() {
    const { evolution } = this.#school;
    const traffic = new Traffic(this.#editor.town, this.#random.fork());
    traffic.teach(evolution.average, evolution.spread);
    return traffic;
  }

  #teachTraffic() {
    const { average, spread } = this.#school.evolution;
    this.#traffic.teach(average, spread);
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
      if (
        document.hidden ||
        this.#isPaused ||
        isEmpty ||
        this.#mode === "draw" ||
        this.#mode === "test"
      ) {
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
      this.#teachTraffic();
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
    if (draft === undefined || !this.#editor.load(draft)) {
      this.#toast("There is no town in that link");
      return false;
    }
    this.#traffic = this.#sendCars();
    return true;
  }

  #explainUndo() {
    this.#toast("To get your own town back, tap Draw roads and then Undo");
  }

  async #share() {
    const { href } = new URL(`/#town=${toText(this.#editor.draft)}`, location.href);
    const isPhone = matchMedia("(pointer: coarse)").matches;
    try {
      if (isPhone && navigator.share !== undefined) {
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
  #showTown(town = this.#editor.town) {
    if (town === this.#shown) return;
    this.#shown = town;
    this.#scene.setTown(furnish(town.streets, town.surface), town.holes, town.surface);
    if (this.#isCalm.matches) this.#scene.move(5);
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

    const isDrawing = this.#mode === "draw";
    if (isDrawing) this.#draw.grow(now);
    if (!isDrawing && !this.#isPaused) {
      this.#clock += seconds;
      while (this.#clock >= this.#world.step) {
        this.#clock -= this.#world.step;
        this.#world.move();
        if (this.#mode === "test") this.#test.move();
      }
    }
    const world = this.#world;
    if (this.#mode === "ride") this.#ride.show(this.#traffic, now);
    this.#follow();
    this.#camera.move(seconds);
    this.#scene.move(seconds);
    this.#scene.drive(world, Math.min(1, this.#clock / world.step), {
      learning: this.#mode === "test" || !this.#hasLicense,
      followed: this.#followed,
      stroke: this.#editor.stroke,
      drawing: isDrawing,
    });
    const depth = isDrawing ? 1 : this.#mode === "ride" ? 0.3 : 0.17;
    this.#depth += (depth - this.#depth) * (1 - Math.exp(-seconds / 0.25));
    this.#engine.draw({
      camera: this.#camera.matrix,
      eye: this.#camera.eye,
      ...this.#scene.parts,
      focus: this.#camera.focus,
      depth: this.#depth,
      drawing: isDrawing,
    });
  }

  /** The car that shows what it sees. */
  get #followed() {
    if (this.#mode === "ride") return this.#ride.rider;
    if (this.#mode === "test") return this.#test.replay?.driver;
    return undefined;
  }

  /** Keeps the camera on the car. */
  #follow() {
    const car = this.#followed?.car;
    if (car === undefined) return;
    const { goal } = this.#camera;
    const ahead = this.#mode === "ride" ? 7 : 9;
    goal.x = car.x + Math.cos(car.heading) * ahead;
    goal.y = car.y + Math.sin(car.heading) * ahead;
    if (this.#mode === "ride") goal.yaw = car.heading + Math.PI + this.#look;
  }

  /** Fewer pixels for phones that can't keep up. @param {number} seconds */
  #checkSpeed(seconds) {
    this.#frameTime += (seconds - this.#frameTime) * 0.03;
    if (this.#frameTime < SLOW_FRAME || this.#quality < 0.5 || this.#last < 3000) return;
    this.#quality *= 0.8;
    this.#frameTime = 1 / 60;
    this.#needsFit = true;
  }

  /** Fits the picture into the part of the window that no panel covers. */
  #fit() {
    this.#needsFit = false;
    const canvas = this.#canvas;
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = Math.min(2, devicePixelRatio) * this.#quality;
    const size = [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))];
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;

    const panel = find(`#${this.#mode}`).getBoundingClientRect();
    const isBeside = panel.right < width - 40;
    this.#camera.resize(width, height, {
      top: isBeside ? 24 : 60,
      right: 0,
      bottom: isBeside ? 12 : height - panel.top,
      left: isBeside ? panel.right : 0,
    });
    if (this.#isAimed) this.#aim();
  }

  /** Points the camera at what matters in this mode. */
  #aim() {
    const camera = this.#camera;
    if (this.#mode === "draw") camera.frame(square(MAT + 2), -Math.PI / 2, STEEPEST);
    else if (this.#mode === "learn") {
      const lines = this.#editor.town.streets.streets.flatMap(({ line }) => line);
      const spots = lines.flatMap((spot) => square(MARGIN, spot));
      camera.frame(spots.length === 0 ? square(MAT) : spots, YAW, PITCH);
    } else if (this.#mode === "test") camera.frame(square(26), YAW, 0.86);
    else camera.frame(square(11), camera.goal.yaw, 0.48);
  }

  /** Somebody takes the camera in their own hands. @param {() => void} move */
  #grab(move) {
    this.#isAimed = false;
    this.#camera.ease = this.#mode === "ride" ? 0.14 : 0.05;
    move();
  }

  /** @param {number} right @param {number} down */
  #turn(right, down) {
    this.#camera.turn(right, down);
    if (this.#mode === "ride") this.#look -= right * 0.006;
  }

  /** Whoever taps on a car rides along in it. @param {Spot} spot */
  #tap(spot) {
    if (this.#mode !== "learn" && this.#mode !== "ride") return;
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
    const middle = { x: innerWidth / 2, y: innerHeight / 2 };
    /** @param {number} zoom */
    const zoom = (zoom) => this.#camera.pinch({ from: middle, to: middle, zoom, twist: 0 });
    /** @type {Record<string, () => void>} */
    const moves = {
      ArrowLeft: () => this.#turn(-30, 0),
      ArrowRight: () => this.#turn(30, 0),
      ArrowUp: () => this.#turn(0, 24),
      ArrowDown: () => this.#turn(0, -24),
      "+": () => zoom(1.2),
      "=": () => zoom(1.2),
      "-": () => zoom(1 / 1.2),
    };
    if (event.key === "Enter" && this.#mode === "learn") this.#open("ride");
    else if (moves[event.key] !== undefined && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      this.#grab(moves[event.key]);
    }
  }
}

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

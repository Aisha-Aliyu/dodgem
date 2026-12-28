import { App } from "./app.js";
import { Engine } from "./view/engine.js";

const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector("#town"));

/** Leaves nothing but a card that says why there is no town. */
function giveUp() {
  // A phone puts the game on its side, but nobody wants to read like that.
  document.documentElement.classList.add("is-typing");
  for (const part of document.querySelectorAll("main > section, [data-noise], .mat"))
    part.toggleAttribute("hidden", part.id !== "sorry");
}

try {
  const engine = new Engine(canvas);
  // Phones take the graphics card away from pages in the background. Starting again is the safest way back.
  canvas.addEventListener("webglcontextlost", () => location.reload());
  // The numbers on the mat need the font. Without it they still look fine.
  await Promise.race([
    document.fonts.load('600 40px "Overpass"'),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]).catch(() => {});
  new App(engine, canvas).start();
} catch (error) {
  console.error(error);
  giveUp();
}

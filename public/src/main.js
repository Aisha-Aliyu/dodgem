import { App } from "./app.js";
import { Engine } from "./view/engine.js";

const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector("#town"));

/** @param {string} text */
function giveUp(text) {
  for (const panel of document.querySelectorAll(".panel"))
    panel.toggleAttribute("hidden", panel.id !== "sorry");
  const place = document.querySelector("[data-sorry]");
  if (place !== null) place.textContent = text;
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
  giveUp(
    "This browser can't draw the town. It needs WebGL 2, which most browsers have had since 2021.",
  );
}

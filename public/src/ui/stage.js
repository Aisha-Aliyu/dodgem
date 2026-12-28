/** @typedef {{ x: number, y: number }} Spot */

/** A phone that is held upright. The style sheet puts the game on its side then. */
const upright = matchMedia("(orientation: portrait) and (pointer: coarse) and (max-width: 600px)");
const touch = matchMedia("(pointer: coarse)");
const root = document.documentElement;

/** True on a screen for fingers. */
export const isTouch = () => touch.matches;

/** @type {ReturnType<typeof setTimeout> | undefined} */
let typing;

// Nobody can type sideways, so the game stands up for as long as the keyboard is there.
addEventListener("focusin", ({ target }) => {
  if (!isTouch() || !(target instanceof HTMLInputElement) || target.type === "radio") return;
  clearTimeout(typing);
  root.classList.add("is-typing");
});
addEventListener("focusout", () => {
  clearTimeout(typing);
  // Not at once, or the button that somebody taps next would run away from their finger.
  typing = setTimeout(() => root.classList.remove("is-typing"), 300);
});

/**
 * Where a finger is, in pixels from the top left corner of the game.
 *
 * @param {{ clientX: number, clientY: number }} event
 * @returns {Spot}
 */
export function spotOf({ clientX, clientY }) {
  const isTurned = upright.matches && !root.classList.contains("is-typing");
  return isTurned ? { x: clientY, y: innerWidth - clientX } : { x: clientX, y: clientY };
}

/**
 * Phones play in full screen, on the long side. Browsers that can't hold the long
 * side stay as they are: an iPhone has no full screen, and an iPad puts its own
 * button on top of the game.
 */
export async function fillScreen() {
  const { orientation } =
    /** @type {{ orientation?: { lock?: (way: string) => Promise<void> } }} */ (
      /** @type {unknown} */ (screen)
    );
  if (!isTouch() || document.fullscreenElement || orientation?.lock === undefined) return;
  try {
    await root.requestFullscreen({ navigationUI: "hide" });
    await orientation.lock("landscape");
  } catch {
    // Somebody can forbid it, and the game works without it.
  }
}

/** True when a tablet would show more of the town if somebody turned it. */
export const isNarrow = () => isTouch() && !upright.matches && innerHeight > innerWidth;

/** @type {WakeLockSentinel | undefined} */
let light;

/** The screen stays on while somebody only watches. @param {boolean} isOn */
export async function keepAwake(isOn) {
  const before = light;
  light = undefined;
  try {
    await before?.release();
    if (isOn) light = await navigator.wakeLock?.request("screen");
  } catch {
    // Phones with an empty battery refuse.
  }
}

let didWake = false;

/** True when the last touch only brought the panel back. */
export const hasJustWoken = () => didWake;

/**
 * Hides everything but the town when nobody has touched anything for a while.
 *
 * @param {number} seconds
 * @param {() => boolean} isAllowed
 * @param {() => void} changed
 * @returns {() => void} shows everything again
 */
export function hideWhenIdle(seconds, isAllowed, changed) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @param {boolean} isHidden */
  const hide = (isHidden) => {
    if (isHidden === root.classList.contains("is-idle")) return;
    root.classList.toggle("is-idle", isHidden);
    changed();
  };
  const wake = () => {
    hide(false);
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Somebody who uses the keyboard needs to see where they are.
      const isLost = document.querySelector(".panel :focus-visible") === null;
      hide(isLost && isAllowed());
    }, seconds * 1000);
  };
  for (const type of ["pointerdown", "pointermove", "keydown", "wheel"]) {
    const listener = () => {
      if (type === "pointerdown") didWake = root.classList.contains("is-idle");
      wake();
    };
    addEventListener(type, listener, { passive: true, capture: true });
  }
  wake();
  return wake;
}

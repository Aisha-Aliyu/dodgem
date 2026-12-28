/** @typedef {{ x: number, y: number }} Spot pixels from the top left corner */

/**
 * @typedef {object} Listener
 * @property {() => boolean} isDrawing whether one finger draws or moves the camera
 * @property {(phase: "start" | "move" | "end" | "cancel", spot: Spot) => void} draw
 * @property {(spot: Spot) => void} tap
 * @property {(dx: number, dy: number) => void} turn
 * @property {(change: { from: Spot, to: Spot, zoom: number, twist: number }) => void} pinch
 * @property {(spot: Spot, zoom: number) => void} zoom
 */

/** A finger that moved less than this, in pixels, was a tap. */
const TAP = 9;

/**
 * Understands fingers, mice and pens.
 *
 * @param {HTMLElement} element
 * @param {Listener} listener
 */
export function listen(element, listener) {
  /** @type {Map<number, Spot>} */
  const fingers = new Map();
  /** @type {Spot | undefined} */
  let first;
  let moved = 0;
  let isStroke = false;
  let isPan = false;
  let isPinch = false;

  /** @param {MouseEvent} event @returns {Spot} */
  const spotOf = ({ clientX, clientY }) => ({ x: clientX, y: clientY });

  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button > 2) return;
    element.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, spotOf(event));
    if (fingers.size === 1) {
      first = spotOf(event);
      moved = 0;
      isPan = event.button === 2 || event.button === 1 || event.shiftKey;
      isStroke = listener.isDrawing() && !isPan;
      if (isStroke) listener.draw("start", first);
      return;
    }
    isPinch = true;
    if (!isStroke) return;
    // A second finger means that the first one didn't want to draw.
    isStroke = false;
    listener.draw("cancel", spotOf(event));
  });

  element.addEventListener("pointermove", (event) => {
    const before = fingers.get(event.pointerId);
    if (before === undefined) return;
    const now = spotOf(event);
    moved = Math.max(moved, first === undefined ? 0 : Math.hypot(now.x - first.x, now.y - first.y));
    if (fingers.size === 1) {
      if (isStroke) listener.draw("move", now);
      else if (isPan) listener.pinch({ from: before, to: now, zoom: 1, twist: 0 });
      // Two fingers never leave at the same time. The last one doesn't mean anything.
      else if (moved > TAP && !isPinch) listener.turn(now.x - before.x, now.y - before.y);
    } else if (fingers.size === 2) {
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1] ?? now;
      const [ax, ay] = [before.x - other.x, before.y - other.y];
      const [bx, by] = [now.x - other.x, now.y - other.y];
      moved = TAP + 1;
      listener.pinch({
        from: { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 },
        to: { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 },
        zoom: Math.hypot(bx, by) / Math.max(1, Math.hypot(ax, ay)),
        twist: Math.atan2(ax * by - ay * bx, ax * bx + ay * by),
      });
    }
    fingers.set(event.pointerId, now);
  });

  /** @param {PointerEvent} event */
  const lift = (event) => {
    if (!fingers.delete(event.pointerId) || fingers.size > 0) return;
    const spot = spotOf(event);
    if (isStroke) listener.draw(event.type === "pointerup" ? "end" : "cancel", spot);
    else if (moved <= TAP && !isPinch && event.type === "pointerup") listener.tap(spot);
    isStroke = false;
    isPinch = false;
  };
  element.addEventListener("pointerup", lift);
  element.addEventListener("pointercancel", lift);

  element.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const pixels = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      listener.zoom(spotOf(event), Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.0016)));
    },
    { passive: false },
  );
  element.addEventListener("contextmenu", (event) => event.preventDefault());
}

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("../roads/streets.js").Streets} Streets */
/** @typedef {import("../roads/route.js").Route} Route */

/** @param {CanvasRenderingContext2D | Path2D} path @param {readonly Point[]} line */
function trace(path, line) {
  line.forEach(({ x, y }, i) => {
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
}

/** All roads as one path, in meters. @param {Streets} streets */
export function roadsOf({ streets }) {
  const path = new Path2D();
  for (const { line } of streets) trace(path, line);
  return path;
}

/**
 * A small picture of a town from above, like a plan that is printed on the mat.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Streets} streets
 * @param {number} mat half the width of the mat in meters
 */
export function drawPlan(canvas, streets, mat) {
  const pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  const { width, height } = canvas;
  const scale = Math.min(width, height) / (2 * mat - 8);
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.fillStyle = "#1d6b52";
  pen.fillRect(0, 0, width, height);
  pen.setTransform(scale, 0, 0, -scale, width / 2, height / 2);
  pen.lineCap = "round";
  pen.lineJoin = "round";
  const roads = roadsOf(streets);
  for (const [wide, color] of /** @type {[number, string][]} */ ([
    [11.5, "#dcdcd4"],
    [7.5, "#2e3639"],
  ])) {
    pen.lineWidth = wide;
    pen.strokeStyle = color;
    pen.stroke(roads);
  }
}

/**
 * What the satnav shows: the roads around the car, and the way to the pin.
 *
 * @param {CanvasRenderingContext2D} pen
 * @param {Path2D} roads
 * @param {{ x: number, y: number, heading: number }} car always looks up
 * @param {{ route: Route, from: number, to: number, pin: Point }} way
 */
export function drawMap(pen, roads, { x, y, heading }, { route, from, to, pin }) {
  const { width, height } = pen.canvas;
  const scale = Math.min(width / 75, height / 62);
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.translate(width / 2, height * 0.78);
  pen.scale(scale, -scale);
  pen.rotate(Math.PI / 2 - heading);
  pen.translate(-x, -y);
  pen.lineCap = "round";
  pen.lineJoin = "round";
  for (const [wide, color] of /** @type {[number, string][]} */ ([
    [9, "#aeb8b1"],
    [7, "#ffffff"],
  ])) {
    pen.lineWidth = wide;
    pen.strokeStyle = color;
    pen.stroke(roads);
  }
  pen.beginPath();
  const way = [];
  for (let meters = from; meters < to; meters += 2) way.push(route.at(meters));
  way.push(route.at(to));
  trace(pen, way);
  pen.lineWidth = 3.4;
  pen.strokeStyle = "#0a5aa3";
  pen.stroke();
  pen.beginPath();
  pen.arc(pin.x, pin.y, 4, 0, 2 * Math.PI);
  pen.fillStyle = "#c8201a";
  pen.fill();
  pen.lineWidth = 1.2;
  pen.strokeStyle = "#ffffff";
  pen.stroke();

  pen.translate(x, y);
  pen.rotate(heading);
  pen.beginPath();
  trace(pen, [
    { x: 6, y: 0 },
    { x: -4.2, y: 4.2 },
    { x: -2, y: 0 },
    { x: -4.2, y: -4.2 },
  ]);
  pen.closePath();
  pen.fillStyle = "#16201c";
  pen.fill();
  pen.stroke();
}

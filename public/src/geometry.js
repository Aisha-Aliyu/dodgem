/** @typedef {{ x: number, y: number }} Point */

/**
 * @param {Point} a
 * @param {Point} b
 */
export function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * @param {Point} a
 * @param {Point} b
 * @param {number} share 0 is a, 1 is b
 * @returns {Point}
 */
export function mix(a, b, share) {
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}

/** @param {readonly Point[]} line */
export function lengthOf(line) {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += distance(line[i - 1], line[i]);
  return sum;
}

/**
 * How far along a segment the point nearest to p lies. 0 is a, 1 is b.
 *
 * @param {Point} p
 * @param {Point} a
 * @param {Point} b
 */
export function nearestShare(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const square = dx * dx + dy * dy;
  if (square === 0) return 0;
  const share = ((p.x - a.x) * dx + (p.y - a.y) * dy) / square;
  return Math.min(1, Math.max(0, share));
}

/**
 * The same line, with points at equal distances of about `step`.
 *
 * @param {readonly Point[]} line
 * @param {number} step
 * @returns {Point[]}
 */
export function resample(line, step) {
  const total = lengthOf(line);
  if (line.length < 2 || total === 0) return line.slice(0, 1);
  const pieces = Math.max(1, Math.round(total / step));
  const exact = total / pieces;
  const points = [line[0]];
  let walked = 0;
  let index = 1;
  for (let piece = 1; piece < pieces; piece++) {
    const target = piece * exact;
    while (walked + distance(line[index - 1], line[index]) < target) {
      walked += distance(line[index - 1], line[index]);
      index++;
    }
    const gap = distance(line[index - 1], line[index]);
    // Two points on the same spot have no gap between them.
    points.push(mix(line[index - 1], line[index], (target - walked) / (gap || 1)));
  }
  points.push(line[line.length - 1]);
  return points;
}

/**
 * Rounds off corners: every point becomes the average of its neighbors. The
 * ends stay where they are, unless the line is a ring.
 *
 * @param {readonly Point[]} line points at equal distances
 * @param {number} reach how many neighbors on each side
 * @param {boolean} [ring]
 * @returns {Point[]}
 */
export function smooth(line, reach, ring = false) {
  const count = line.length;
  return line.map((_, i) => {
    const near = ring ? reach : Math.min(reach, i, count - 1 - i);
    let x = 0;
    let y = 0;
    for (let k = i - near; k <= i + near; k++) {
      const point = line[(k + count) % count];
      x += point.x;
      y += point.y;
    }
    return { x: x / (2 * near + 1), y: y / (2 * near + 1) };
  });
}

/**
 * The angle in radians, from -PI to PI.
 *
 * @param {number} angle
 */
export function wrap(angle) {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

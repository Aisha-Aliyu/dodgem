import { distance, lengthOf, resample, wrap } from "../geometry.js";
import { Network } from "../roads/network.js";
import { fits } from "../town/link.js";
import { buildTown, placeBus, placeHole, toDraft } from "../town/plan.js";

/** @typedef {import("../geometry.js").Point} Point */
/** @typedef {import("../random.js").Random} Random */
/** @typedef {import("../town/plan.js").Draft} Draft */
/** @typedef {import("./atlas.js").Road} Road */

/** The big roads get drawn first, so the small ones have to fit in. */
const KINDS = ["motorway", "trunk", "primary", "secondary", "tertiary", "minor"];
/** Real places get a larger mat, half as wide as this, in meters. */
const LARGE_MAT = 120;
/** Roads end this far from the middle of the mat. */
const LIMIT = LARGE_MAT - 14;
/** A piece of road that is shorter than this isn't worth it. */
const SHORTEST = 16;
/** Two roads side by side need this much room, or their junctions would become one. */
const ROOM = 27;
/** All roads together. More than this, and there is no space left for houses. */
const LONGEST = 2600;
const HOLES = 12;
const BUSES = 3;

/**
 * Draws a town along the roads of a real place, the way somebody would with a
 * finger on a map: first the big roads, then the small ones as long as they fit.
 *
 * @param {readonly Road[]} roads in meters from the middle
 * @param {number} across how many real meters go from one side of the mat to the other
 * @param {Random} random decides where the potholes and the danfos are
 * @returns {Draft | undefined} nothing when there are no roads
 */
export function traceTown(roads, across, random) {
  const scale = (2 * LIMIT) / across;
  /** @type {{ rank: number, line: Point[] }[]} */
  const pieces = [];
  for (const { kind, line } of roads) {
    const rank = KINDS.indexOf(kind);
    if (rank < 0) continue;
    const small = line.map(({ x, y }) => ({ x: x * scale, y: y * scale }));
    for (const inside of cut(small)) pieces.push({ rank, line: inside });
  }
  const strokes = join(pieces)
    .map((stroke) => ({ ...stroke, length: lengthOf(stroke.line) }))
    .filter(({ length }) => length > SHORTEST)
    .sort((a, b) => a.rank - b.rank || b.length - a.length);

  let network = new Network(LARGE_MAT);
  /** @type {(Point & { angle: number })[]} Every third meter of all roads that are already there. */
  const taken = [];
  for (const { line } of strokes) {
    if (network.length > LONGEST) break;
    const even = resample(line, 3);
    const spots = even.slice(1).map((b, i) => {
      const a = even[i];
      return { ...b, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    });
    const isBlocked = spots.filter((spot) => taken.some((other) => isBeside(spot, other)));
    if (isBlocked.length > 0.66 * spots.length) continue;
    const next = network.copy();
    if (!next.draw(line)) continue;
    // One that winds to and fro across the others would swallow them.
    if (next.length < network.length || !fits(toDraft(next, [], []))) continue;
    network = next;
    taken.push(...spots);
  }
  network.keepLargest();
  return network.isEmpty ? undefined : furnishRoads(network, random);
}

/**
 * True when a road runs along another one that is already there. One that crosses
 * it, or that goes on where it ends, is fine.
 *
 * @param {Point & { angle: number }} spot
 * @param {Point & { angle: number }} other
 */
function isBeside(spot, other) {
  const [dx, dy] = [spot.x - other.x, spot.y - other.y];
  const gap = Math.hypot(dx, dy);
  if (gap < 5) return true;
  if (gap > ROOM || Math.abs(Math.sin(spot.angle - other.angle)) > 0.6) return false;
  return Math.abs(dy * Math.cos(other.angle) - dx * Math.sin(other.angle)) > 5;
}

/** Potholes and danfos, because no town is without them. @param {Network} network @param {Random} random */
function furnishRoads(network, random) {
  const town = buildTown(network, [], []);
  const lines = town.streets.streets.map(({ line }) => line);
  for (let attempt = 0; attempt < 60; attempt++) {
    const line = random.pick(lines);
    const spot = random.pick(line);
    const beside = { x: spot.x + random.between(-3, 3), y: spot.y + random.between(-3, 3) };
    if (town.holes.length < HOLES) {
      const hole = placeHole(town.streets, beside, town.holes);
      if (hole !== undefined) town.holes.push(hole);
    }
    if (town.buses.length < BUSES && line.length > 14) {
      const bus = placeBus(town.streets, beside);
      if (bus !== undefined) town.buses.push(bus);
    }
  }
  return toDraft(network, town.holes, town.buses);
}

/** Cuts off what is beyond the edge of the mat. @param {readonly Point[]} line @returns {Point[][]} */
function cut(line) {
  /** @type {Point[][]} */
  const pieces = [];
  /** @type {Point[] | undefined} */
  let piece;
  for (let i = 1; i < line.length; i++) {
    const inside = clip(line[i - 1], line[i]);
    if (inside === undefined) {
      piece = undefined;
      continue;
    }
    if (piece === undefined || inside.isCutBefore) {
      piece = [inside.a];
      pieces.push(piece);
    }
    piece.push(inside.b);
    if (inside.isCutAfter) piece = undefined;
  }
  return pieces;
}

/**
 * The part of a straight line that lies on the mat (Liang-Barsky).
 *
 * @param {Point} a
 * @param {Point} b
 */
function clip(a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  let [first, last] = [0, 1];
  for (const [step, room] of [
    [-dx, a.x + LIMIT],
    [dx, LIMIT - a.x],
    [-dy, a.y + LIMIT],
    [dy, LIMIT - a.y],
  ]) {
    if (step === 0 && room < 0) return undefined;
    if (step < 0) first = Math.max(first, room / step);
    if (step > 0) last = Math.min(last, room / step);
  }
  if (first >= last) return undefined;
  return {
    a: { x: a.x + dx * first, y: a.y + dy * first },
    b: { x: a.x + dx * last, y: a.y + dy * last },
    isCutBefore: first > 0,
    isCutAfter: last < 1,
  };
}

/**
 * Maps cut roads into many short pieces. This puts together what goes straight on.
 *
 * @param {readonly { rank: number, line: Point[] }[]} pieces
 */
function join(pieces) {
  const waiting = [...pieces];
  /** @type {{ rank: number, line: Point[] }[]} */
  const strokes = [];
  while (waiting.length > 0) {
    const stroke = /** @type {{ rank: number, line: Point[] }} */ (waiting.pop());
    let line = [...stroke.line];
    for (const _ of ["one end", "the other end"]) {
      for (;;) {
        const next = findNext(line, stroke.rank, waiting);
        if (next === undefined) break;
        waiting.splice(waiting.indexOf(next.piece), 1);
        line.push(...next.line.slice(1));
      }
      line = line.reverse();
    }
    strokes.push({ rank: stroke.rank, line });
  }
  return strokes;
}

/**
 * @param {readonly Point[]} line
 * @param {number} rank
 * @param {readonly { rank: number, line: Point[] }[]} waiting
 */
function findNext(line, rank, waiting) {
  const end = line[line.length - 1];
  const before = line[line.length - 2];
  const angle = Math.atan2(end.y - before.y, end.x - before.x);
  let best = 0.9;
  /** @type {{ piece: { rank: number, line: Point[] }, line: Point[] } | undefined} */
  let found;
  for (const piece of waiting) {
    if (piece.rank !== rank) continue;
    for (const way of [piece.line, [...piece.line].reverse()]) {
      if (distance(way[0], end) > 0.8) continue;
      const turn = Math.abs(wrap(Math.atan2(way[1].y - way[0].y, way[1].x - way[0].x) - angle));
      if (turn >= best) continue;
      best = turn;
      found = { piece, line: way };
    }
  }
  return found;
}

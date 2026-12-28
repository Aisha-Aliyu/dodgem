import { distance, lengthOf, mix, nearestShare, resample, smooth, wrap } from "../geometry.js";

/** @typedef {import("../geometry.js").Point} Point */

/** Half the width of the usual square mat, in meters. */
export const MAT = 80;

/** Meters between two points of a road. */
const SPACING = 5;
/** Points further apart than this get new ones in between, so the eraser never misses a road. */
const WIDEST_GAP = 9;
/** A stroke that comes this close to a road becomes part of it. */
const SNAP = 8;
/** Two junctions closer than this become one, because cars need room to stop between them. */
const SHORTEST_BLOCK = 28;
/** A dead end needs room for its turning circle. */
const SHORTEST_DEAD_END = 26;
/** Radius in meters of the sharpest bend that a road can have. */
const TIGHTEST_BEND = 11;
/** Keeps roads, and the turning circles at their ends, on the mat. */
const EDGE = 13;

/**
 * The roads as a graph: points, and which of them are linked. A point with two
 * neighbors is part of a road, one neighbor makes a dead end, and three or more
 * make a junction.
 */
export class Network {
  /** @type {Map<number, Point>} */
  points = new Map();
  /** @type {Map<number, Set<number>>} */
  links = new Map();
  #nextId = 0;

  /** @param {number} [mat] half the width of the mat that the roads are on */
  constructor(mat = MAT) {
    this.mat = mat;
  }

  get isEmpty() {
    return this.points.size === 0;
  }

  /** All roads together, in meters. */
  get length() {
    let sum = 0;
    for (const [a, others] of this.links)
      for (const b of others) if (a < b) sum += distance(this.at(a), this.at(b));
    return sum;
  }

  /**
   * Puts roads back together that were taken apart by `chains`.
   *
   * @param {readonly (readonly Point[])[]} lines lines that meet share the same end point
   * @param {number} [mat]
   */
  static from(lines, mat) {
    const network = new Network(mat);
    /** @type {Map<string, number>} */
    const ids = new Map();
    for (const line of lines) {
      /** @type {number | undefined} */
      let last;
      line.forEach((point, i) => {
        // Roads only meet at their ends. Anywhere else, two points can share a spot by chance.
        const isEnd = i === 0 || i === line.length - 1;
        const key = `${point.x} ${point.y}`;
        const id = (isEnd ? ids.get(key) : undefined) ?? network.#add(point);
        if (isEnd) ids.set(key, id);
        if (last !== undefined) network.#link(last, id);
        last = id;
      });
    }
    network.#tidyUp();
    return network;
  }

  /**
   * Adds the road that a finger drew. It joins the roads it touches.
   *
   * @param {readonly Point[]} stroke
   * @returns {boolean} false when the stroke was too short to be a road
   */
  draw(stroke) {
    const line = tidy(stroke, this.mat - EDGE);
    if (line.length < 4) return false;
    const before = this.copy();
    const ring = line[0] === line[line.length - 1];
    /** @type {number[]} */
    const laid = [];
    for (const point of ring ? line.slice(0, -1) : line) {
      // The last few points are always close by, so they don't count as another road.
      const id = this.#join(point, laid.slice(-3)) ?? this.#add(point);
      const last = laid.at(-1);
      if (last !== undefined) this.#link(last, id);
      if (id !== last) laid.push(id);
    }
    if (ring) this.#link(laid[laid.length - 1], laid[0]);
    this.#tidyUp();
    if (this.#isSameAs(before)) return false;
    return true;
  }

  /**
   * Removes the roads near a point.
   *
   * @param {Point} center
   * @param {number} radius
   */
  erase(center, radius) {
    const gone = [...this.points].filter(([, point]) => distance(point, center) < radius);
    for (const [id] of gone) this.#remove(id);
    if (gone.length > 0) this.#tidyUp();
    return gone.length > 0;
  }

  /** Removes all roads that aren't connected to most of the others. */
  keepLargest() {
    /** @type {Set<number>[]} */
    const groups = [];
    for (const id of this.points.keys()) {
      if (groups.some((group) => group.has(id))) continue;
      const group = new Set([id]);
      for (const member of group) for (const other of this.neighbors(member)) group.add(other);
      groups.push(group);
    }
    const largest = groups.reduce((a, b) => (b.size > a.size ? b : a), new Set());
    for (const id of [...this.points.keys()]) if (!largest.has(id)) this.#remove(id);
  }

  /** @param {number} id */
  neighbors(id) {
    return [...(this.links.get(id) ?? [])];
  }

  /** @returns {Network} */
  copy() {
    const twin = new Network(this.mat);
    twin.points = new Map([...this.points].map(([id, point]) => [id, { ...point }]));
    twin.links = new Map([...this.links].map(([id, others]) => [id, new Set(others)]));
    twin.#nextId = this.#nextId;
    return twin;
  }

  /**
   * The roads as lines of point ids, cut at every junction and dead end. In a
   * ring without junctions, the first id is also the last.
   *
   * Their order and direction only depend on where the roads are. The same town
   * would give other lessons after it was saved, if they depended on how it was drawn.
   *
   * @returns {number[][]}
   */
  chains() {
    /** @param {number} a @param {number} b */
    const compare = (a, b) => this.at(a).x - this.at(b).x || this.at(a).y - this.at(b).y;
    /** @param {readonly number[]} a @param {readonly number[]} b */
    const compareAll = (a, b) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const order = compare(a[i], b[i]);
        if (order !== 0) return order;
      }
      return a.length - b.length;
    };
    return this.#walk()
      .map((chain) => {
        const isRing = chain[0] === chain[chain.length - 1] && this.#degree(chain[0]) === 2;
        if (isRing) {
          const loop = chain.slice(1);
          const start = loop.indexOf(loop.reduce((a, b) => (compare(b, a) < 0 ? b : a)));
          chain = [...loop.slice(start), ...loop.slice(0, start + 1)];
        }
        const back = [...chain].reverse();
        return compareAll(back, chain) < 0 ? back : chain;
      })
      .sort(compareAll);
  }

  /** The same roads, in any order. @returns {number[][]} */
  #walk() {
    /** @type {number[][]} */
    const chains = [];
    /** @type {Set<string>} */
    const walked = new Set();
    /** @param {number} from @param {number} to */
    const walk = (from, to) => {
      const chain = [from, to];
      walked.add(`${from} ${to}`);
      while (this.#degree(chain[chain.length - 1]) === 2 && chain.at(-1) !== from) {
        const here = chain[chain.length - 1];
        const [a, b] = this.neighbors(here);
        chain.push(a === chain[chain.length - 2] ? b : a);
      }
      walked.add(`${chain[chain.length - 1]} ${chain[chain.length - 2]}`);
      chains.push(chain);
    };
    for (const id of this.points.keys()) {
      if (this.#degree(id) === 2) continue;
      for (const next of this.neighbors(id)) if (!walked.has(`${id} ${next}`)) walk(id, next);
    }
    const reached = new Set(chains.flat());
    for (const id of this.points.keys()) {
      if (reached.has(id)) continue;
      walk(id, this.neighbors(id)[0]);
      for (const other of chains[chains.length - 1]) reached.add(other);
    }
    return chains;
  }

  /** @param {number} id */
  at(id) {
    return /** @type {Point} */ (this.points.get(id));
  }

  /**
   * @param {Point} point
   * @returns {number} the id of the new point
   */
  #add(point) {
    const id = this.#nextId++;
    this.points.set(id, onGrid(point));
    this.links.set(id, new Set());
    return id;
  }

  /** @param {number} a @param {number} b */
  #link(a, b) {
    if (a === b) return;
    this.links.get(a)?.add(b);
    this.links.get(b)?.add(a);
  }

  /** @param {number} a @param {number} b */
  #unlink(a, b) {
    this.links.get(a)?.delete(b);
    this.links.get(b)?.delete(a);
  }

  /** @param {number} id */
  #remove(id) {
    for (const other of this.neighbors(id)) this.#unlink(id, other);
    this.links.delete(id);
    this.points.delete(id);
  }

  /** @param {number} id */
  #degree(id) {
    return this.links.get(id)?.size ?? 0;
  }

  /**
   * Finds the road that a point touches, and gives back the point on it.
   *
   * @param {Point} point
   * @param {readonly number[]} except
   */
  #join(point, except) {
    let best = SNAP;
    /** @type {[number, number, number] | undefined} */
    let found;
    for (const [a, others] of this.links) {
      for (const b of others) {
        if (b < a || except.includes(a) || except.includes(b)) continue;
        const share = nearestShare(point, this.at(a), this.at(b));
        const gap = distance(point, mix(this.at(a), this.at(b), share));
        if (gap < best) {
          best = gap;
          found = [a, b, share];
        }
      }
    }
    if (found === undefined) return undefined;
    const [a, b, share] = found;
    const spot = mix(this.at(a), this.at(b), share);
    if (distance(spot, this.at(a)) < 2) return a;
    if (distance(spot, this.at(b)) < 2) return b;
    const id = this.#add(spot);
    this.#unlink(a, b);
    this.#link(a, id);
    this.#link(id, b);
    return id;
  }

  /** Merges junctions that are too close and removes ends that are too short. */
  #tidyUp() {
    for (;;) {
      for (const id of [...this.points.keys()]) if (this.#degree(id) === 0) this.#remove(id);
      do this.#roundCorners();
      while (this.#fillGaps());
      const chain = this.chains().find((ids) => this.#isTooShort(ids));
      if (chain === undefined) return;
      const first = chain[0];
      const last = chain[chain.length - 1];
      if (first === last || this.#degree(first) < 3 || this.#degree(last) < 3) {
        for (let i = 1; i < chain.length; i++) this.#unlink(chain[i - 1], chain[i]);
      } else {
        this.#merge(chain);
      }
    }
  }

  /** Where a side road disappears, a corner can stay behind that no car could take. */
  #roundCorners() {
    for (let round = 0; round < 60; round++) {
      let isSharp = false;
      for (const [id, point] of this.points) {
        if (this.#degree(id) !== 2) continue;
        const [a, b] = this.neighbors(id).map((other) => this.at(other));
        const turn = wrap(
          Math.atan2(b.y - point.y, b.x - point.x) - Math.atan2(point.y - a.y, point.x - a.x),
        );
        const reach = (distance(a, point) + distance(point, b)) / 2;
        if (Math.abs(turn) < reach / TIGHTEST_BEND + 0.12) continue;
        isSharp = true;
        this.points.set(id, onGrid(mix(point, mix(a, b, 0.5), 0.5)));
      }
      if (!isSharp) return;
    }
  }

  /** @returns {boolean} true when there were any */
  #fillGaps() {
    const before = this.points.size;
    for (const [a, others] of [...this.links]) {
      for (const b of [...others]) {
        const gap = distance(this.at(a), this.at(b));
        if (a > b || gap <= WIDEST_GAP) continue;
        this.#unlink(a, b);
        const pieces = Math.ceil(gap / WIDEST_GAP);
        let last = a;
        for (let k = 1; k < pieces; k++) {
          const id = this.#add(mix(this.at(a), this.at(b), k / pieces));
          this.#link(last, id);
          last = id;
        }
        this.#link(last, b);
      }
    }
    return this.points.size > before;
  }

  /** @param {readonly number[]} chain */
  #isTooShort(chain) {
    const length = lengthOf(chain.map((id) => this.at(id)));
    const first = chain[0];
    const last = chain[chain.length - 1];
    if (first === last) return length < 60;
    if (this.#degree(first) > 1 && this.#degree(last) > 1) return length < SHORTEST_BLOCK;
    return length < SHORTEST_DEAD_END;
  }

  /**
   * Turns two junctions, and the short road between them, into one junction.
   *
   * @param {readonly number[]} chain
   */
  #merge(chain) {
    const first = chain[0];
    const last = chain[chain.length - 1];
    const middle = this.#add(mix(this.at(first), this.at(last), 0.5));
    const arms = [...this.neighbors(first), ...this.neighbors(last)];
    const gone = new Set(chain);
    for (const id of gone) this.#remove(id);
    for (const arm of arms) if (!gone.has(arm)) this.#link(middle, arm);
    // Points right next to the new junction would bend its roads.
    for (const arm of this.neighbors(middle)) {
      if (this.#degree(arm) !== 2 || distance(this.at(arm), this.at(middle)) > 9) continue;
      const beyond = this.neighbors(arm).find((id) => id !== middle);
      if (beyond === undefined || this.links.get(middle)?.has(beyond)) continue;
      this.#remove(arm);
      this.#link(middle, beyond);
    }
  }

  /** @param {Network} other */
  #isSameAs(other) {
    if (this.points.size !== other.points.size) return false;
    for (const id of this.points.keys()) if (!other.points.has(id)) return false;
    return true;
  }
}

/** Points lie on a grid of quarter meters, so a town is the same after it was saved. @param {Point} point */
function onGrid({ x, y }) {
  return { x: Math.round(x * 4) / 4, y: Math.round(y * 4) / 4 };
}

/**
 * Turns a shaky stroke into an even line. Ends that nearly meet become a ring,
 * which starts and ends with the very same point.
 *
 * @param {readonly Point[]} stroke
 * @param {number} limit how far from the middle a road can be
 */
function tidy(stroke, limit) {
  const inside = stroke.map(({ x, y }) => ({
    x: Math.min(limit, Math.max(-limit, x)),
    y: Math.min(limit, Math.max(-limit, y)),
  }));
  let line = resample(inside, 1);
  if (line.length < 12) return [];
  const ring = line.length > 60 && distance(line[0], line[line.length - 1]) < 14;
  if (ring) line = resample([...line, line[0]], 1).slice(0, -1);
  line = smooth(line, 5, ring);
  // Cars can't take bends that are too sharp, so round them off.
  for (let round = 0; round < 40 && tightest(line, ring) < TIGHTEST_BEND; round++) {
    line = smooth(line, 4, ring);
  }
  if (!ring) return resample(line, SPACING);
  const even = resample([...line, line[0]], SPACING);
  even[even.length - 1] = even[0];
  return even;
}

/**
 * The radius of the sharpest bend.
 *
 * @param {readonly Point[]} line
 * @param {boolean} ring
 */
function tightest(line, ring) {
  const reach = 3;
  let radius = Number.POSITIVE_INFINITY;
  for (let i = ring ? 0 : reach; i < line.length - (ring ? 0 : reach); i++) {
    const a = line[(i - reach + line.length) % line.length];
    const b = line[i];
    const c = line[(i + reach) % line.length];
    const turn = wrap(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
    radius = Math.min(
      radius,
      (distance(a, b) + distance(b, c)) / 2 / Math.max(1e-6, Math.abs(turn)),
    );
  }
  return radius;
}

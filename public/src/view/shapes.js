import { cross, dot, minus, unit } from "./matrix.js";

/** @typedef {import("./matrix.js").Vector} Vector */
/** @typedef {[number, number, number]} Color red, green and blue as light, not as on a screen */

/**
 * @typedef {object} Triangle
 * @property {readonly [Vector, Vector, Vector]} corners counterclockwise, seen from outside
 * @property {Color} color
 * @property {boolean} [painted] takes the color of the single car or house instead
 */

/** Numbers for each corner: position, normal, color, and whether it is painted. */
export const CORNER_SIZE = 10;

/**
 * Screens show colors brighter than the numbers say. Light has to be added up
 * without that, so this takes it out.
 *
 * @param {string} hex
 * @returns {Color}
 */
export function light(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  /** @param {number} byte */
  const straight = (byte) => ((byte & 255) / 255) ** 2.2;
  return [straight(value >> 16), straight(value >> 8), straight(value)];
}

const GLASS = light("#20262d");
const RUBBER = light("#1d1e20");
const METAL = light("#c9ccce");
const WHITE = light("#fbfaf6");
const LEARNER_RED = light("#d9261c");
/** The walls of a house with a pointed roof go on under the roof. */
export const GABLE = light("#ece8de");
const LAMP = light("#fff6dc");
const TAIL = light("#c4161c");
const BLACK = light("#17181a");

/**
 * Works out which way every corner faces, and packs the triangles for the
 * graphics card. Faces that meet at a small angle look round, others get an edge.
 *
 * @param {readonly Triangle[]} triangles
 * @param {number} [crease] in degrees
 */
function pack(triangles, crease = 35) {
  const flat = triangles.map(({ corners: [a, b, c] }) => cross(minus(b, a), minus(c, a)));
  /** @type {Map<string, number[]>} */
  const meeting = new Map();
  /** @param {Vector} corner */
  const key = (corner) => corner.map((value) => Math.round(value * 1000)).join(" ");
  triangles.forEach(({ corners }, i) => {
    for (const corner of corners) {
      const list = meeting.get(key(corner));
      if (list === undefined) meeting.set(key(corner), [i]);
      else list.push(i);
    }
  });
  const limit = Math.cos((crease * Math.PI) / 180);
  const out = new Float32Array(triangles.length * 3 * CORNER_SIZE);
  let at = 0;
  triangles.forEach(({ corners, color, painted }, i) => {
    const own = unit(flat[i]);
    for (const corner of corners) {
      /** @type {[number, number, number]} */
      const sum = [0, 0, 0];
      for (const other of meeting.get(key(corner)) ?? []) {
        if (dot(unit(flat[other]), own) < limit) continue;
        for (let k = 0; k < 3; k++) sum[k] += flat[other][k];
      }
      out.set(corner, at);
      out.set(unit(sum), at + 3);
      out.set(color, at + 6);
      out[at + 9] = painted ? 1 : 0;
      at += CORNER_SIZE;
    }
  });
  return out;
}

/**
 * @param {Vector} a
 * @param {Vector} b
 * @param {Vector} c
 * @param {Vector} d
 * @param {Color} color
 * @param {boolean} [painted]
 * @returns {Triangle[]}
 */
function quad(a, b, c, d, color, painted) {
  return [
    { corners: [a, b, c], color, painted },
    { corners: [a, c, d], color, painted },
  ];
}

/**
 * @param {Vector} low the corner with the smallest numbers
 * @param {Vector} high
 * @param {Color} color
 * @param {boolean} [painted]
 */
function block([x0, y0, z0], [x1, y1, z1], color, painted) {
  /** @type {Triangle[]} */
  const out = [];
  out.push(...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, painted));
  out.push(...quad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], color, painted));
  out.push(...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, painted));
  out.push(...quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], color, painted));
  out.push(...quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], color, painted));
  out.push(...quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], color, painted));
  return out;
}

/** A box of one by one by one, standing on the ground. */
export function box() {
  return pack(block([-0.5, -0.5, 0], [0.5, 0.5, 1], WHITE, true));
}

/** A roof with two sides, one by one by one. The ridge runs from back to front. */
export function gable() {
  /** @type {Vector} */
  const back = [-0.5, 0, 1];
  /** @type {Vector} */
  const front = [0.5, 0, 1];
  return pack([
    ...quad([-0.5, -0.5, 0], [0.5, -0.5, 0], front, back, WHITE, true),
    ...quad([0.5, 0.5, 0], [-0.5, 0.5, 0], back, front, WHITE, true),
    { corners: [[-0.5, 0.5, 0], [-0.5, -0.5, 0], back], color: GABLE },
    { corners: [[0.5, -0.5, 0], [0.5, 0.5, 0], front], color: GABLE },
    ...quad([-0.5, 0.5, 0], [0.5, 0.5, 0], [0.5, -0.5, 0], [-0.5, -0.5, 0], GABLE),
  ]);
}

/** The top of a tree, like a piece of sponge. Radius 1, center at 0. */
export function sponge() {
  const t = (1 + Math.sqrt(5)) / 2;
  /** @type {Vector[]} */
  const points = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ]; // biome-ignore format: twelve corners of a die with twenty sides
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
    [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8],
    [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ]; // biome-ignore format: and its sides
  /** @param {Vector} v @returns {Vector} */
  const rough = (v) => {
    const [x, y, z] = unit(v);
    const bump = 1 + 0.09 * Math.sin(5 * x + 3 * z) * Math.cos(4 * y - 2 * x);
    return [x * bump, y * bump, z * bump * 0.94];
  };
  /** @param {Vector} a @param {Vector} b @returns {Vector} */
  const half = (a, b) => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  /** @type {Triangle[]} */
  const out = [];
  for (const [i, j, k] of faces) {
    const [a, b, c] = [unit(points[i]), unit(points[j]), unit(points[k])];
    const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
    for (const face of [
      [a, ab, ca],
      [ab, b, bc],
      [ca, bc, c],
      [ab, bc, ca],
    ]) {
      const [p, q, r] = face.map(rough);
      out.push({ corners: [p, q, r], color: WHITE, painted: true });
    }
  }
  return pack(out, 60);
}

/**
 * One slice through a car, from the bottom to the roof. Slices follow each
 * other from the back to the front.
 *
 * @typedef {object} Slice
 * @property {number} x
 * @property {number} width half the width of the body
 * @property {number} bottom
 * @property {number} belt where the windows start
 * @property {number} top
 * @property {number} roof half the width at the top
 */

/**
 * Stretches a skin over the slices.
 *
 * @param {readonly Slice[]} slices
 * @param {(slice: Slice) => [number, number][]} outline points on the left half, from below to the top
 * @param {(band: number, a: Slice, b: Slice) => { color: Color, painted: boolean }} look
 */
function skin(slices, outline, look) {
  /** @type {Triangle[]} */
  const out = [];
  for (let i = 1; i < slices.length; i++) {
    const [a, b] = [slices[i - 1], slices[i]];
    const [from, to] = [outline(a), outline(b)];
    for (let band = 0; band + 1 < from.length; band++) {
      const { color, painted } = look(band, a, b);
      /** @type {Vector[]} */
      const [p, q, r, s] = [
        [a.x, from[band][0], from[band][1]],
        [b.x, to[band][0], to[band][1]],
        [b.x, to[band + 1][0], to[band + 1][1]],
        [a.x, from[band + 1][0], from[band + 1][1]],
      ];
      /** @param {Vector} v @returns {Vector} */
      const other = ([x, y, z]) => [x, -y, z];
      out.push(...quad(q, p, s, r, color, painted));
      out.push(...quad(other(p), other(q), other(r), other(s), color, painted));
    }
  }
  for (const [slice, turn] of /** @type {[Slice, boolean][]} */ ([
    [slices[0], false],
    [slices[slices.length - 1], true],
  ])) {
    const half = outline(slice);
    const ring = [...half.map(([y, z]) => [y, z]), ...half.map(([y, z]) => [-y, z]).reverse()];
    for (let k = 2; k < ring.length; k++) {
      /** @type {Vector[]} */
      const [p, q, r] = [ring[0], ring[k - 1], ring[k]].map(([y, z]) => [slice.x, y, z]);
      out.push({ corners: turn ? [p, q, r] : [p, r, q], color: WHITE, painted: true });
    }
  }
  return out;
}

/** @param {number} x @param {number} y @param {number} radius */
function wheel(x, y, radius) {
  const side = Math.sign(y);
  const inside = y - side * 0.24;
  /** @type {Triangle[]} */
  const out = [];
  const count = 16;
  /** @param {number} k @param {number} r @param {number} depth @returns {Vector} */
  const rim = (k, r, depth) => {
    const angle = (k / count) * 2 * Math.PI;
    return [x + r * Math.cos(angle), depth, radius + r * Math.sin(angle)];
  };
  for (let k = 0; k < count; k++) {
    /** @type {[Vector, Vector, Vector, Vector]} */
    const tread = [
      rim(k, radius, inside),
      rim(k + 1, radius, inside),
      rim(k + 1, radius, y),
      rim(k, radius, y),
    ];
    if (side > 0) tread.reverse();
    out.push(...quad(...tread, RUBBER));
    for (const [r, depth, color] of /** @type {[number, number, Color][]} */ ([
      [radius, y, RUBBER],
      [radius * 0.6, y + side * 0.012, METAL],
      [radius * 1.22, y - side * 0.1, BLACK],
    ])) {
      /** @type {[Vector, Vector]} */
      const edge = [rim(k, r, depth), rim(k + 1, r, depth)];
      if (side > 0) edge.reverse();
      out.push({ corners: [[x, depth, radius], ...edge], color });
    }
  }
  return out;
}

// biome-ignore format: a table
const CAR = [
    { x: -2.2,  width: 0.74, bottom: 0.34, belt: 0.78, top: 0.80, roof: 0.62 },
    { x: -2.12, width: 0.85, bottom: 0.28, belt: 0.88, top: 0.92, roof: 0.72 },
    { x: -1.85, width: 0.92, bottom: 0.22, belt: 0.93, top: 1.00, roof: 0.74 },
    { x: -1.45, width: 0.95, bottom: 0.20, belt: 0.94, top: 1.13, roof: 0.68 },
    { x: -0.75, width: 0.95, bottom: 0.20, belt: 0.94, top: 1.39, roof: 0.61 },
    { x: -0.15, width: 0.95, bottom: 0.20, belt: 0.93, top: 1.45, roof: 0.61 },
    { x: 0.35,  width: 0.95, bottom: 0.20, belt: 0.92, top: 1.40, roof: 0.61 },
    { x: 1.15,  width: 0.94, bottom: 0.20, belt: 0.89, top: 0.96, roof: 0.74 },
    { x: 1.65,  width: 0.92, bottom: 0.22, belt: 0.80, top: 0.86, roof: 0.74 },
    { x: 2.0,   width: 0.85, bottom: 0.26, belt: 0.68, top: 0.74, roof: 0.68 },
    { x: 2.15,  width: 0.72, bottom: 0.32, belt: 0.58, top: 0.61, roof: 0.56 },
    { x: 2.2,   width: 0.6,  bottom: 0.36, belt: 0.52, top: 0.54, roof: 0.46 },
];

/** @param {readonly Slice[]} slices */
function carBody(slices) {
  return skin(
    slices,
    ({ width, bottom, belt, top, roof }) => {
      // The nose is flat, so these two come close there. They must not change places.
      const low = Math.min(bottom + 0.14, belt - 0.1);
      return [
        [0, bottom],
        [width * 0.9, bottom],
        [width, low],
        [width, Math.max(belt - 0.22, low + 0.02)],
        [width * 0.965, belt],
        [roof, top - 0.05],
        [roof * 0.72, top],
        [0, top + 0.015],
      ];
    },
    (band, a, b) => {
      const cabin = Math.min(a.top - a.belt, b.top - b.belt) > 0.05 && a.x > -1.9 && b.x < 1.2;
      if (band === 0) return { color: BLACK, painted: false };
      if (band === 4 && cabin) return { color: GLASS, painted: false };
      if (band > 4 && cabin && Math.abs(a.top - b.top) > 0.12)
        return { color: GLASS, painted: false };
      return { color: WHITE, painted: true };
    },
  );
}

/** What a driver sees of their own car through the windscreen. */
export function bonnet() {
  return pack(carBody(CAR.filter(({ x }) => x > 1)));
}

/** A small electric car, 4.4 meters long. */
export function car() {
  const parts = carBody(CAR);
  for (const x of [-1.36, 1.36]) for (const y of [-0.96, 0.96]) parts.push(...wheel(x, y, 0.33));
  for (const side of [-1, 1]) {
    const [y0, y1] = side < 0 ? [-0.8, -0.44] : [0.44, 0.8];
    parts.push(...block([1.98, y0, 0.55], [2.12, y1, 0.65], LAMP));
    parts.push(...block([-2.19, y0, 0.72], [-2.05, y1, 0.81], TAIL));
    const [m0, m1] = side < 0 ? [-1.12, -0.92] : [0.92, 1.12];
    parts.push(...block([0.72, m0, 0.9], [0.86, m1, 1.02], WHITE, true));
  }
  return pack(parts);
}

/** A danfo: the yellow minibus of Lagos, with its two black stripes. */
export function danfo() {
  // biome-ignore format: a table
  const slices = [
    { x: -2.35, width: 0.88, bottom: 0.36, belt: 1.20, top: 1.86, roof: 0.72 },
    { x: -2.25, width: 0.95, bottom: 0.30, belt: 1.20, top: 2.02, roof: 0.76 },
    { x: -1.2,  width: 0.97, bottom: 0.28, belt: 1.20, top: 2.08, roof: 0.78 },
    { x: 0.6,   width: 0.97, bottom: 0.28, belt: 1.20, top: 2.08, roof: 0.78 },
    { x: 1.35,  width: 0.97, bottom: 0.28, belt: 1.20, top: 2.02, roof: 0.76 },
    { x: 2.05,  width: 0.95, bottom: 0.28, belt: 1.18, top: 1.28, roof: 0.80 },
    { x: 2.28,  width: 0.90, bottom: 0.30, belt: 0.98, top: 1.06, roof: 0.76 },
    { x: 2.35,  width: 0.82, bottom: 0.36, belt: 0.86, top: 0.92, roof: 0.70 },
  ];
  const yellow = light("#f2b600");
  const parts = skin(
    slices,
    ({ width, bottom, belt, top, roof }) => {
      const low = Math.min(0.62, belt - 0.24);
      return [
        [0, bottom],
        [width * 0.94, bottom],
        [width, bottom + 0.1],
        [width, low],
        [width, low + 0.09],
        [width, low + 0.2],
        [width * 0.995, low + 0.29],
        [width * 0.98, Math.max(belt, low + 0.3)],
        [roof, top - 0.06],
        [roof * 0.8, top],
        [0, top + 0.02],
      ];
    },
    (band, a, b) => {
      const window = a.x > -2.3 && b.x < 2.2;
      if (band === 0 || band === 3 || band === 5) return { color: BLACK, painted: false };
      if (band === 7 && window) return { color: GLASS, painted: false };
      if (band > 7 && a.x > 1.3 && b.x < 2.2) return { color: GLASS, painted: false };
      return { color: yellow, painted: false };
    },
  ).map((triangle) =>
    triangle.painted ? { ...triangle, color: yellow, painted: false } : triangle,
  );
  for (const x of [-1.45, 1.45]) for (const y of [-0.98, 0.98]) parts.push(...wheel(x, y, 0.34));
  for (const [y0, y1] of [
    [-0.8, -0.5],
    [0.5, 0.8],
  ]) {
    parts.push(...block([2.2, y0, 0.62], [2.37, y1, 0.78], LAMP));
    parts.push(...block([-2.38, y0, 0.8], [-2.3, y1, 1.02], TAIL));
  }
  // Every danfo carries something on its roof.
  parts.push(...block([-1.5, -0.55, 2.1], [0.2, 0.55, 2.16], METAL));
  return pack(parts);
}

/** A keke, the three-wheeler that takes you anywhere in Kano. */
export function keke() {
  const yellow = light("#f2b600");
  const canvas = light("#22262b");
  const parts = skin(
    [
      { x: 0.42, width: 0.7, bottom: 0.32, belt: 0.86, top: 0.92, roof: 0.62 },
      { x: 0.85, width: 0.6, bottom: 0.34, belt: 0.92, top: 0.98, roof: 0.52 },
      { x: 1.2, width: 0.42, bottom: 0.36, belt: 0.88, top: 0.93, roof: 0.34 },
      { x: 1.42, width: 0.22, bottom: 0.4, belt: 0.72, top: 0.76, roof: 0.16 },
    ],
    ({ width, bottom, belt, top, roof }) => [
      [0, bottom],
      [width * 0.9, bottom],
      [width, bottom + 0.12],
      [width, belt],
      [roof, top],
      [0, top + 0.01],
    ],
    (band) => ({ color: band === 0 ? BLACK : yellow, painted: false }),
  );
  parts.push(...block([-1.5, -0.72, 0.34], [0.42, 0.72, 0.5], BLACK));
  parts.push(...block([-1.5, -0.72, 0.5], [-0.35, 0.72, 0.94], yellow));
  parts.push(...block([-1.5, -0.7, 0.94], [-1.4, 0.7, 1.6], yellow));
  parts.push(...block([-1.51, -0.42, 1.06], [-1.39, 0.42, 1.44], GLASS));
  parts.push(...block([-1.36, -0.64, 0.94], [-0.62, 0.64, 1.02], canvas));
  parts.push(...block([-0.1, -0.3, 0.5], [0.3, 0.3, 0.86], canvas));
  parts.push(...block([-1.56, -0.76, 1.6], [0.98, 0.76, 1.74], canvas));
  for (const y of [-0.68, 0.62]) {
    parts.push(...block([0.7, y, 0.86], [0.78, y + 0.06, 1.62], yellow));
    parts.push(...block([-0.42, y, 0.9], [-0.34, y + 0.06, 1.62], yellow));
  }
  parts.push(...block([0.76, -0.6, 0.96], [0.79, 0.6, 1.58], GLASS));
  parts.push(...block([1.36, -0.1, 0.62], [1.45, 0.1, 0.76], LAMP));
  for (const y of [-0.62, 0.62]) {
    parts.push(...wheel(-1.05, y, 0.25));
    parts.push(...block([-1.53, y - 0.08, 0.66], [-1.5, y + 0.08, 0.8], TAIL));
  }
  parts.push(...wheel(1.12, -0.07, 0.25), ...wheel(1.12, 0.07, 0.25));
  const scale = 1.14;
  return pack(
    parts.map((part) => {
      const [a, b, c] = part.corners.map(
        ([x, y, z]) => /** @type {Vector} */ ([x * scale, y * scale, z * scale]),
      );
      return { ...part, corners: [a, b, c] };
    }),
  );
}

/** How tall a pin is, in meters. */
export const PIN = 15;

/** The pin that marks where a trip ends. Somebody stuck it into the mat. */
export function pin() {
  const paint = light("#d9261c");
  // biome-ignore format: from the point to the top of the head
  const rings = [[0, 0.02], [0.4, 0.09], [PIN - 3, 0.09], [PIN - 2.95, 0.75], [PIN - 2.7, 0.95], [PIN - 2.45, 0.75], [PIN - 1.2, 0.55], [PIN - 0.8, 0.95], [PIN - 0.5, 1.3], [PIN - 0.17, 1.3], [PIN - 0.02, 1.12], [PIN, 0]];
  const count = 18;
  /** @param {number} k @param {readonly number[]} ring @returns {Vector} */
  const corner = (k, [z, radius]) => {
    const angle = (k / count) * 2 * Math.PI;
    return [radius * Math.cos(angle), radius * Math.sin(angle), z];
  };
  /** @type {Triangle[]} */
  const parts = [];
  for (let i = 1; i < rings.length; i++) {
    const color = i < 3 ? METAL : paint;
    for (let k = 0; k < count; k++) {
      const [a, b] = [rings[i - 1], rings[i]];
      parts.push(...quad(corner(k, a), corner(k + 1, a), corner(k + 1, b), corner(k, b), color));
    }
  }
  return pack(parts, 50);
}

/** The sign on the roof of a learner: a red L on white. */
export function learnerSign() {
  const parts = block([-0.34, -0.42, 0], [0.34, 0.42, 0.62], WHITE);
  for (const [x, turn] of [
    [0.345, 1],
    [-0.345, -1],
  ]) {
    /** @param {number} y0 @param {number} z0 @param {number} y1 @param {number} z1 */
    const bar = (y0, z0, y1, z1) =>
      block(
        [Math.min(x, x + turn * 0.02), y0, z0],
        [Math.max(x, x + turn * 0.02), y1, z1],
        LEARNER_RED,
      );
    parts.push(...(turn > 0 ? bar(-0.26, 0.1, -0.1, 0.52) : bar(0.1, 0.1, 0.26, 0.52)));
    parts.push(...bar(-0.26, 0.1, 0.26, 0.24));
  }
  // And one to see from above, for whoever flies over the town.
  parts.push(...block([-0.2, 0.08, 0.62], [0.24, 0.24, 0.64], LEARNER_RED));
  parts.push(...block([-0.24, -0.24, 0.62], [-0.08, 0.24, 0.64], LEARNER_RED));
  return pack(parts);
}

/** A traffic light on its pole. The lamps are separate, because they change. */
export function trafficLight() {
  const gray = light("#4b5055");
  return pack([
    ...block([-0.07, -0.07, 0], [0.07, 0.07, 3.1], gray),
    ...block([-0.18, -0.24, 2.3], [0.16, 0.24, 3.7], BLACK),
  ]);
}

/** A flat disc of radius 1 that lies on the road, with a ragged edge. */
export function hole() {
  /** @type {Triangle[]} */
  const out = [];
  const count = 18;
  const rim = light("#6d7072");
  const deep = light("#141517");
  /** @param {number} k @param {number} size @param {number} z @returns {Vector} */
  const edge = (k, size, z) => {
    const angle = ((k % count) / count) * 2 * Math.PI;
    const ragged = size * (1 + 0.13 * Math.sin(3 * angle + 1) + 0.09 * Math.cos(7 * angle));
    return [ragged * Math.cos(angle), ragged * Math.sin(angle), z];
  };
  for (let k = 0; k < count; k++) {
    out.push({
      corners: [[0, 0, 0.012], edge(k, 1.22, 0.012), edge(k + 1, 1.22, 0.012)],
      color: rim,
    });
    out.push({ corners: [[0, 0, 0.024], edge(k, 1, 0.024), edge(k + 1, 1, 0.024)], color: deep });
  }
  return pack(out);
}

/** The pencil on the desk, 90 meters long if you live in the town. */
export function pencil() {
  /** @type {Triangle[]} */
  const out = [];
  const paint = light("#d8432f");
  const wood = light("#dcb98a");
  const lead = light("#2a2b2e");
  const tin = light("#b9bcc0");
  const rubber = light("#e7a1a0");
  /** @param {number} k @param {number} x @param {number} radius @returns {Vector} */
  const corner = (k, x, radius) => {
    const angle = (k / 6) * 2 * Math.PI;
    return [x, radius * Math.cos(angle), 2.2 + radius * Math.sin(angle)];
  };
  // biome-ignore format: a table
  const parts = /** @type {[number, number, number, number, Color][]} */ ([
    [-45, 2.3, -41, 2.3, rubber], [-41, 2.6, -36, 2.6, tin], [-36, 2.5, 32, 2.5, paint],
    [32, 2.5, 41, 0.75, wood], [41, 0.75, 45, 0.08, lead],
  ]);
  for (const [x0, r0, x1, r1, color] of parts) {
    for (let k = 0; k < 6; k++) {
      out.push(
        ...quad(
          corner(k, x0, r0),
          corner(k + 1, x0, r0),
          corner(k + 1, x1, r1),
          corner(k, x1, r1),
          color,
        ),
      );
    }
  }
  for (let k = 0; k < 6; k++) {
    out.push({
      corners: [[-45, 0, 2.2], corner(k + 1, -45, 2.3), corner(k, -45, 2.3)],
      color: rubber,
    });
  }
  return pack(out, 20);
}

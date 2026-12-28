/**
 * 4 by 4 matrices the way WebGL wants them: 16 numbers, column by column.
 *
 * @typedef {Float32Array} Matrix
 * @typedef {readonly [number, number, number]} Vector
 */

/**
 * @param {Matrix} a
 * @param {Matrix} b
 * @returns {Matrix} first b, then a
 */
export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

/**
 * Things far away get smaller.
 *
 * @param {number} angle how much the camera sees from top to bottom, in radians
 * @param {number} aspect width divided by height
 * @param {number} near
 * @param {number} far
 * @returns {Matrix}
 */
export function perspective(angle, aspect, near, far) {
  const zoom = 1 / Math.tan(angle / 2);
  const out = new Float32Array(16);
  out[0] = zoom / aspect;
  out[5] = zoom;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

/**
 * Things far away stay the same size. The sun sees the world like this.
 *
 * @param {number} half
 * @param {number} near
 * @param {number} far
 * @returns {Matrix}
 */
export function orthographic(half, near, far) {
  const out = new Float32Array(16);
  out[0] = 1 / half;
  out[5] = 1 / half;
  out[10] = 2 / (near - far);
  out[14] = (far + near) / (near - far);
  out[15] = 1;
  return out;
}

/**
 * @param {Vector} eye
 * @param {Vector} target
 * @param {Vector} up
 * @returns {Matrix}
 */
export function lookAt(eye, target, up) {
  const back = unit(minus(eye, target));
  const right = unit(cross(up, back));
  const top = cross(back, right);
  // biome-ignore format: a matrix reads best as a square
  return new Float32Array([
    right[0], top[0], back[0], 0,
    right[1], top[1], back[1], 0,
    right[2], top[2], back[2], 0,
    -dot(right, eye), -dot(top, eye), -dot(back, eye), 1,
  ]);
}

/**
 * @param {Matrix} m
 * @returns {Matrix}
 */
export function invert(m) {
  const out = new Float32Array(16);
  const s = [];
  const c = [];
  for (let i = 0; i < 6; i++) {
    const [a, b] = PAIRS[i];
    s.push(m[a] * m[4 + b] - m[4 + a] * m[b]);
    c.push(m[8 + a] * m[12 + b] - m[12 + a] * m[8 + b]);
  }
  const size = s[0] * c[5] - s[1] * c[4] + s[2] * c[3] + s[3] * c[2] - s[4] * c[1] + s[5] * c[0];
  const f = 1 / size;
  out[0] = (m[5] * c[5] - m[6] * c[4] + m[7] * c[3]) * f;
  out[1] = (-m[1] * c[5] + m[2] * c[4] - m[3] * c[3]) * f;
  out[2] = (m[13] * s[5] - m[14] * s[4] + m[15] * s[3]) * f;
  out[3] = (-m[9] * s[5] + m[10] * s[4] - m[11] * s[3]) * f;
  out[4] = (-m[4] * c[5] + m[6] * c[2] - m[7] * c[1]) * f;
  out[5] = (m[0] * c[5] - m[2] * c[2] + m[3] * c[1]) * f;
  out[6] = (-m[12] * s[5] + m[14] * s[2] - m[15] * s[1]) * f;
  out[7] = (m[8] * s[5] - m[10] * s[2] + m[11] * s[1]) * f;
  out[8] = (m[4] * c[4] - m[5] * c[2] + m[7] * c[0]) * f;
  out[9] = (-m[0] * c[4] + m[1] * c[2] - m[3] * c[0]) * f;
  out[10] = (m[12] * s[4] - m[13] * s[2] + m[15] * s[0]) * f;
  out[11] = (-m[8] * s[4] + m[9] * s[2] - m[11] * s[0]) * f;
  out[12] = (-m[4] * c[3] + m[5] * c[1] - m[6] * c[0]) * f;
  out[13] = (m[0] * c[3] - m[1] * c[1] + m[2] * c[0]) * f;
  out[14] = (-m[12] * s[3] + m[13] * s[1] - m[14] * s[0]) * f;
  out[15] = (m[8] * s[3] - m[9] * s[1] + m[10] * s[0]) * f;
  return out;
}

const PAIRS = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
];

/**
 * @param {Matrix} m
 * @param {Vector} v
 * @returns {[number, number, number]}
 */
export function transform(m, [x, y, z]) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
  ];
}

/** @param {Vector} a @param {Vector} b @returns {[number, number, number]} */
export function minus(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** @param {Vector} a @param {Vector} b @returns {[number, number, number]} */
export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** @param {Vector} a @param {Vector} b */
export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** @param {Vector} v @returns {[number, number, number]} */
export function unit(v) {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

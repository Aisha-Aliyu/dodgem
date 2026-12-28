import { lookAt, multiply, orthographic, unit } from "./matrix.js";
import * as shaders from "./shaders.js";
import { CORNER_SIZE } from "./shapes.js";

/** @typedef {import("./matrix.js").Matrix} Matrix */
/** @typedef {import("./matrix.js").Vector} Vector */
/** @typedef {WebGL2RenderingContext} GL */

/** Numbers for each copy of a shape: place and angle, size and kind, paint and extra. */
const COPY_SIZE = 12;
/** What a copy is made of. */
export const MATTE = 0;
export const HOUSE = 1;
export const ENAMEL = 2;

const SHADOW_MAP = 2048;
/** Where the sun is, seen from the town. */
const SUN = unit([-0.52, -0.42, 0.95]);

/** Many copies of one shape, drawn in one go. */
export class Copies {
  count = 0;
  #room = 64;
  #numbers = new Float32Array(this.#room * COPY_SIZE);
  #changed = true;
  #gl;
  #buffer;

  /**
   * @param {GL} gl
   * @param {Float32Array} shape
   */
  constructor(gl, shape) {
    this.#gl = gl;
    this.corners = shape.length / CORNER_SIZE;
    this.layout = gl.createVertexArray();
    gl.bindVertexArray(this.layout);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
    for (const [index, size, offset] of [
      [0, 3, 0],
      [1, 3, 3],
      [2, 4, 6],
    ]) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, CORNER_SIZE * 4, offset * 4);
    }
    this.#buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(3 + k);
      gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, COPY_SIZE * 4, k * 16);
      gl.vertexAttribDivisor(3 + k, 1);
    }
    gl.bindVertexArray(null);
  }

  clear() {
    this.count = 0;
    this.#changed = true;
  }

  /**
   * @param {Vector} place
   * @param {number} angle
   * @param {Vector} size
   * @param {Vector} color
   * @param {number} [kind]
   * @param {number} [extra] a roll to the side, or a number that makes a house different
   */
  add(place, angle, size, color, kind = MATTE, extra = 0) {
    if (this.count === this.#room) {
      this.#room *= 2;
      const bigger = new Float32Array(this.#room * COPY_SIZE);
      bigger.set(this.#numbers);
      this.#numbers = bigger;
    }
    const at = this.count++ * COPY_SIZE;
    const numbers = this.#numbers;
    numbers[at] = place[0];
    numbers[at + 1] = place[1];
    numbers[at + 2] = place[2];
    numbers[at + 3] = angle;
    numbers[at + 4] = size[0];
    numbers[at + 5] = size[1];
    numbers[at + 6] = size[2];
    numbers[at + 7] = kind;
    numbers[at + 8] = color[0];
    numbers[at + 9] = color[1];
    numbers[at + 10] = color[2];
    numbers[at + 11] = extra;
    this.#changed = true;
  }

  draw() {
    if (this.count === 0) return;
    const gl = this.#gl;
    if (this.#changed) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
      const used = this.#numbers.subarray(0, this.count * COPY_SIZE);
      gl.bufferData(gl.ARRAY_BUFFER, used, gl.DYNAMIC_DRAW);
      this.#changed = false;
    }
    gl.bindVertexArray(this.layout);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, this.corners, this.count);
  }
}

/** A compiled pair of shaders, and where its settings are. */
class Program {
  /**
   * @param {GL} gl
   * @param {string} vertex
   * @param {string} fragment
   */
  constructor(gl, vertex, fragment) {
    this.gl = gl;
    this.program = gl.createProgram();
    for (const [type, source] of /** @type {[number, string][]} */ ([
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ])) {
      const shader = /** @type {WebGLShader} */ (gl.createShader(type));
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(shader) ?? "A shader did not compile.");
      }
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getProgramInfoLog(this.program) ?? "A program did not link.");
    }
    /** @type {Map<string, WebGLUniformLocation | null>} */
    this.places = new Map();
  }

  /** @param {Record<string, number | Matrix | readonly number[]>} settings */
  use(settings) {
    const { gl } = this;
    gl.useProgram(this.program);
    for (const [name, value] of Object.entries(settings)) {
      let place = this.places.get(name);
      if (place === undefined) {
        place = gl.getUniformLocation(this.program, name);
        this.places.set(name, place);
      }
      if (typeof value === "number") gl.uniform1f(place, value);
      else if (value.length === 16) gl.uniformMatrix4fv(place, false, value);
      else if (value.length === 3) gl.uniform3fv(place, value);
      else gl.uniform2fv(place, value);
    }
  }

  /** @param {string} name @param {number} unit_ */
  sampler(name, unit_) {
    this.use({});
    this.gl.uniform1i(this.gl.getUniformLocation(this.program, name), unit_);
  }
}

/**
 * Where somebody looks from.
 *
 * @typedef {object} View
 * @property {Matrix} matrix from the world to the screen
 * @property {Matrix} back and back again
 * @property {Vector} eye
 * @property {number} haze 0 for a model on a desk, 1 for a street
 */

/**
 * Everything to draw in one picture.
 *
 * @typedef {object} Picture
 * @property {View} view
 * @property {{ view: View, box: readonly number[] }} [mirror] what is behind the car, and the
 *   part of the picture where the mirror is: left, bottom, width and height from 0 to 1
 * @property {readonly Copies[]} solids
 * @property {readonly Copies[]} contacts
 * @property {readonly Copies[]} glows
 * @property {number} focus height of the sharp band on the screen, from 0 to 1
 * @property {number} depth half the height of that band. 1 makes everything sharp
 * @property {boolean} drawing
 */

/** Draws the town with nothing but WebGL. */
export class Engine {
  /** @type {GL} */
  gl;
  #solid;
  #shadow;
  #glow;
  #contact;
  #ground;
  #sky;
  #blur;
  #lens;
  /** From the town to the shadow map. @type {Matrix} */
  #sun = new Float32Array(16);
  #shadowMap;
  #surface;
  #print;
  /** @type {{ width: number, height: number, frames: WebGLFramebuffer[], textures: WebGLTexture[], buffers: WebGLRenderbuffer[] } | undefined} */
  #screen;
  #nothing;
  #half = 1;
  #mat = 1;

  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false });
    if (gl === null) throw new Error("This browser has no WebGL 2.");
    this.gl = gl;
    this.#solid = new Program(gl, shaders.SOLID_VERTEX, shaders.SOLID_FRAGMENT);
    this.#shadow = new Program(gl, shaders.SHADOW_VERTEX, shaders.SHADOW_FRAGMENT);
    this.#glow = new Program(gl, shaders.GLOW_VERTEX, shaders.GLOW_FRAGMENT);
    this.#contact = new Program(gl, shaders.CONTACT_VERTEX, shaders.CONTACT_FRAGMENT);
    this.#ground = new Program(gl, shaders.GROUND_VERTEX, shaders.GROUND_FRAGMENT);
    this.#sky = new Program(gl, shaders.SKY_VERTEX, shaders.SKY_FRAGMENT);
    this.#blur = new Program(gl, shaders.SCREEN_VERTEX, shaders.BLUR_FRAGMENT);
    this.#lens = new Program(gl, shaders.SCREEN_VERTEX, shaders.LENS_FRAGMENT);
    this.#nothing = gl.createVertexArray();

    this.#solid.sampler("shadows", 0);
    this.#ground.sampler("shadows", 0);
    this.#ground.sampler("surface", 1);
    this.#ground.sampler("print", 2);
    this.#blur.sampler("picture", 0);
    this.#lens.sampler("sharp", 0);
    this.#lens.sampler("soft", 1);

    this.#shadowMap = this.#makeShadowMap();
    this.#surface = this.#makeTexture(gl.LINEAR);
    this.#print = this.#makeTexture(gl.LINEAR_MIPMAP_LINEAR);
  }

  /** @param {Float32Array} shape */
  copies(shape) {
    return new Copies(this.gl, shape);
  }

  /**
   * Gives the ground its roads.
   *
   * @param {import("../roads/surface.js").Surface} surface
   */
  setSurface(surface) {
    const { gl } = this;
    this.#half = surface.half;
    this.#mat = surface.mat;
    const view = lookAt([SUN[0] * 260, SUN[1] * 260, SUN[2] * 260], [0, 0, 0], [0, 1, 0]);
    this.#sun = multiply(orthographic(surface.mat * 1.475, 60, 470), view);
    gl.bindTexture(gl.TEXTURE_2D, this.#surface);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    const { size, values } = surface;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, size, size, 0, gl.RED, gl.FLOAT, values);
  }

  /**
   * The numbers and letters that are printed on the mat.
   *
   * @param {HTMLCanvasElement} canvas
   */
  setPrint(canvas) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.#print);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** @param {Picture} picture */
  draw(picture) {
    const { view, mirror, solids, focus, depth } = picture;
    const { gl } = this;
    const { width, height, frames, textures } = this.#fit();
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);

    // What the sun can see is lit. Everything else is in the shade.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#shadowMap.frame);
    gl.viewport(0, 0, SHADOW_MAP, SHADOW_MAP);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    this.#shadow.use({ sun: this.#sun });
    for (const copies of solids) copies.draw();
    gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.bindFramebuffer(gl.FRAMEBUFFER, frames[0]);
    gl.viewport(0, 0, width, height);
    this.#paint(view, picture);
    if (mirror !== undefined) {
      const [left, bottom, wide, high] = mirror.box;
      const box = /** @type {const} */ ([
        Math.round(left * width),
        Math.round(bottom * height),
        Math.round(wide * width),
        Math.round(high * height),
      ]);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...box);
      gl.viewport(...box);
      // In a mirror, everything turns the other way around.
      gl.frontFace(gl.CW);
      this.#paint(mirror.view, picture);
      gl.frontFace(gl.CCW);
      gl.disable(gl.SCISSOR_TEST);
    }

    // Take the smooth edges out of the big buffer, then blur a small copy.
    const [, sharp] = frames;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, frames[0]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sharp);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.#nothing);
    const band = [focus, depth];
    if (depth < 1) this.#soften(band);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    this.#bind(textures[0], textures[2]);
    this.#lens.use({ focus: band });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Draws the town as somebody sees it.
   *
   * @param {View} view
   * @param {Picture} picture
   */
  #paint({ matrix: camera, back, eye, haze }, { solids, contacts, glows, drawing }) {
    const { gl } = this;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.#bind(this.#shadowMap.texture, this.#surface, this.#print);
    const light = { camera, eye, haze, sun: this.#sun, toSun: SUN };
    const ground = { reach: this.#half, mat_: this.#mat, drawing: drawing ? 1 : 0 };
    this.#ground.use({ ...light, ...ground });
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.#nothing);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.#contact.use({ camera });
    for (const copies of contacts) copies.draw();
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);

    this.#solid.use(light);
    for (const copies of solids) copies.draw();

    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    if (haze > 0) {
      gl.depthFunc(gl.LEQUAL);
      this.#sky.use({ back, eye });
      gl.bindVertexArray(this.#nothing);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);
    }

    gl.enable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.#glow.use({ camera });
    for (const copies of glows) copies.draw();
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  /** Blurs what is outside of the sharp band. @param {readonly number[]} band */
  #soften(band) {
    const { gl } = this;
    const { width, height, frames, textures } = this.#fit();
    const [, , first, second] = frames;
    gl.viewport(0, 0, width >> 1, height >> 1);
    const size = 2.6 / 900;
    for (const [
      frame,
      from,
      stride,
    ] of /** @type {[WebGLFramebuffer, WebGLTexture, number[]][]} */ ([
      [first, textures[0], [(size * height) / width, 0]],
      [second, textures[1], [0, size]],
    ])) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      this.#bind(from);
      this.#blur.use({ focus: band, stride });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  /** @param {...WebGLTexture} textures */
  #bind(...textures) {
    const { gl } = this;
    textures.forEach((texture, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  /** @param {number} filter */
  #makeTexture(filter) {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  #makeShadowMap() {
    const { gl } = this;
    const texture = this.#makeTexture(gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_MAP, SHADOW_MAP);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    return { texture, frame };
  }

  /** Makes the buffers as large as the canvas. */
  #fit() {
    const { gl } = this;
    const { width, height } = gl.canvas;
    if (this.#screen?.width === width && this.#screen.height === height) return this.#screen;
    for (const texture of this.#screen?.textures ?? []) gl.deleteTexture(texture);
    for (const frame of this.#screen?.frames ?? []) gl.deleteFramebuffer(frame);
    for (const buffer of this.#screen?.buffers ?? []) gl.deleteRenderbuffer(buffer);

    const big = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, big);
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const buffers = [];
    for (const [format, attachment] of [
      [gl.RGBA8, gl.COLOR_ATTACHMENT0],
      [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
    ]) {
      const buffer = gl.createRenderbuffer();
      buffers.push(buffer);
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
    }
    const frames = [big];
    const textures = [];
    for (const shrink of [0, 1, 1]) {
      const texture = this.#makeTexture(gl.LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width >> shrink, height >> shrink);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      frames.push(frame);
      textures.push(texture);
    }
    this.#screen = { width, height, frames, textures, buffers };
    return this.#screen;
  }
}

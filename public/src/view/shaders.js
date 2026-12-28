/** Shared by everything that is lit: the sun, the sky, and the way colors end up on a screen. */
const LIGHT = `
uniform vec3 toSun;
uniform vec3 eye;
uniform highp sampler2DShadow shadows;

const vec3 SUN = vec3(1.0, 0.93, 0.80) * 2.35;
const vec3 SKY = vec3(0.60, 0.74, 0.95) * 0.80;
const vec3 GROUND = vec3(0.52, 0.55, 0.44) * 0.62;

float sunlight(vec4 spot, float slope) {
  vec3 at = spot.xyz * 0.5 + 0.5;
  if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
  at.z -= mix(0.0016, 0.0005, slope);
  vec2 texel = 1.0 / vec2(textureSize(shadows, 0));
  float sum = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      sum += texture(shadows, vec3(at.xy + vec2(x, y) * texel * 1.25, at.z));
    }
  }
  return sum / 9.0;
}

vec3 skylight(vec3 normal) {
  return mix(GROUND, SKY, normal.z * 0.5 + 0.5);
}

vec3 onScreen(vec3 light) {
  vec3 soft = light / (1.0 + light * 0.32);
  return pow(clamp(soft * 0.80, 0.0, 1.0), vec3(1.0 / 2.2));
}

// From the street, things far away get paler. From above, the town is a model on a desk.
uniform float haze;
const vec3 HAZE = vec3(0.855, 0.905, 0.925);

vec3 throughAir(vec3 color, vec3 spot) {
  float far = distance(eye, spot) / 240.0;
  return mix(color, HAZE, haze * (1.0 - exp(-far * far)));
}
`;

/** Puts every copy of a shape in its place. */
const PLACE = `
layout(location = 0) in vec3 corner;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
layout(location = 3) in vec4 place;
layout(location = 4) in vec4 size;
layout(location = 5) in vec4 paint;

const float HOUSE = 1.0;

vec3 turned(vec3 v) {
  float roll = size.w == HOUSE ? 0.0 : paint.w;
  v = vec3(v.x, v.y * cos(roll) - v.z * sin(roll), v.y * sin(roll) + v.z * cos(roll));
  float c = cos(place.w);
  float s = sin(place.w);
  return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
}
`;

export const SOLID_VERTEX = `#version 300 es
precision highp float;
${PLACE}
uniform mat4 camera;
uniform mat4 sun;
out vec3 world;
out vec3 facing;
out vec3 tint;
out vec3 local;
out vec3 localNormal;
out vec4 shade;
flat out vec4 about;

void main() {
  local = corner * size.xyz;
  localNormal = normal;
  world = turned(local) + place.xyz;
  facing = turned(normal / max(size.xyz, vec3(0.001)));
  tint = mix(color.rgb, paint.rgb, color.a);
  about = vec4(size.xyz, size.w == HOUSE ? HOUSE + paint.w : size.w);
  shade = sun * vec4(world, 1.0);
  gl_Position = camera * vec4(world, 1.0);
}
`;

export const SOLID_FRAGMENT = `#version 300 es
precision highp float;
${LIGHT}
in vec3 world;
in vec3 facing;
in vec3 tint;
in vec3 local;
in vec3 localNormal;
in vec4 shade;
flat in vec4 about;
out vec4 result;

float edge(float distance) {
  return clamp(0.5 - distance / max(fwidth(distance), 0.0001), 0.0, 1.0);
}

// Windows and doors, cut out of the card that the houses are made of.
vec3 cutOut(vec3 wall, float seed) {
  bool side = abs(localNormal.x) > 0.5;
  float width = side ? about.y : about.x;
  float along = (side ? local.y : local.x) + width * 0.5;
  float floors = max(1.0, floor((about.z - 0.4) / 2.9));
  float tall = (about.z - 0.4) / floors;
  float columns = max(1.0, floor((width - 0.8) / 2.3));
  float wide = (width - 0.8) / columns;
  vec2 cell = vec2((along - 0.4) / wide, local.z / tall);
  vec2 inside = (fract(cell) - 0.5) * vec2(wide, tall);
  vec2 number = floor(cell);
  if (number.x < 0.0 || number.x >= columns || number.y >= floors) return wall;
  vec2 opening = vec2(0.52, 0.72);
  bool door = number.y == 0.0 && !side && number.x == floor(columns * fract(seed * 7.3));
  if (door) {
    opening = vec2(0.55, 1.05);
    inside.y = local.z - 1.05;
  } else {
    inside.y -= 0.12;
  }
  vec2 gap = abs(inside) - opening;
  float hole = edge(max(gap.x, gap.y));
  float depth = smoothstep(0.0, 0.5, opening.y - inside.y) * smoothstep(-0.1, 0.4, opening.x + inside.x);
  vec3 dark = mix(vec3(0.045, 0.055, 0.07), vec3(0.13, 0.16, 0.20), depth);
  if (door) dark = mix(vec3(0.05), vec3(0.20, 0.10, 0.07), depth);
  return mix(wall, dark, hole);
}

void main() {
  vec3 normal = normalize(facing);
  vec3 base = tint;
  bool house = about.w >= 1.0 && about.w < 2.0;
  if (house && abs(localNormal.z) < 0.5) base = cutOut(base, about.w - 1.0);
  float slope = max(dot(normal, toSun), 0.0);
  float direct = slope * sunlight(shade, slope);
  float nook = house ? mix(0.62, 1.0, smoothstep(0.0, 3.2, world.z)) : 1.0;
  vec3 light = base * (skylight(normal) * nook + SUN * direct);
  if (about.w >= 2.0) {
    // Enamel, like on a toy car.
    vec3 toEye = normalize(eye - world);
    float shine = pow(max(dot(normal, normalize(toEye + toSun)), 0.0), 70.0);
    float rim = pow(1.0 - max(dot(normal, toEye), 0.0), 4.0);
    light += SUN * shine * direct * 0.55 + SKY * rim * 0.35;
  }
  result = vec4(throughAir(onScreen(light), world), 1.0);
}
`;

export const SHADOW_VERTEX = `#version 300 es
precision highp float;
${PLACE}
uniform mat4 sun;
void main() {
  gl_Position = sun * vec4(turned(corner * size.xyz) + place.xyz, 1.0);
}
`;

export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}
`;

/** For things that shine by themselves: lamps, and the lines that show what a car sees. */
export const GLOW_VERTEX = `#version 300 es
precision highp float;
${PLACE}
uniform mat4 camera;
out vec4 tint;
void main() {
  tint = vec4(paint.rgb, size.w);
  float c = cos(place.w);
  float s = sin(place.w);
  vec3 v = corner * size.xyz;
  gl_Position = camera * vec4(vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z) + place.xyz, 1.0);
}
`;

export const GLOW_FRAGMENT = `#version 300 es
precision mediump float;
in vec4 tint;
out vec4 result;
void main() {
  result = vec4(pow(tint.rgb, vec3(1.0 / 2.2)) * tint.a, tint.a);
}
`;

/** The soft dark spot where something touches the ground. */
export const CONTACT_VERTEX = `#version 300 es
precision highp float;
${PLACE}
uniform mat4 camera;
out vec2 at;
flat out vec2 half_;
flat out float strength;
void main() {
  vec2 grown = size.xy * 0.5 + 1.2;
  at = corner.xy * 2.0 * grown;
  half_ = size.xy * 0.5;
  strength = size.w;
  float c = cos(place.w);
  float s = sin(place.w);
  gl_Position = camera * vec4(vec2(at.x * c - at.y * s, at.x * s + at.y * c) + place.xy, 0.012, 1.0);
}
`;

export const CONTACT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
flat in vec2 half_;
flat in float strength;
out vec4 result;
void main() {
  vec2 gap = abs(at) - half_ + 0.35;
  float away = length(max(gap, 0.0)) + min(max(gap.x, gap.y), 0.0);
  result = vec4(0.0, 0.0, 0.0, strength * (1.0 - smoothstep(-0.5, 1.3, away)));
}
`;

/** The desk, the cutting mat and the roads. One flat square, painted by one shader. */
export const GROUND_VERTEX = `#version 300 es
precision highp float;
uniform mat4 camera;
uniform mat4 sun;
out vec2 at;
out vec4 shade;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 1800.0 - 900.0;
  shade = sun * vec4(at, 0.0, 1.0);
  gl_Position = camera * vec4(at, 0.0, 1.0);
}
`;

export const GROUND_FRAGMENT = `#version 300 es
precision highp float;
${LIGHT}
uniform highp sampler2D surface;
uniform sampler2D print;
uniform float reach;
uniform float mat_;
uniform float drawing;
in vec2 at;
in vec4 shade;
out vec4 result;

const float SHEET = 6.0;
const float PAVEMENT = 2.3;

float roads(vec2 spot) {
  vec2 uv = (spot + reach) / (2.0 * reach);
  vec2 size = vec2(textureSize(surface, 0));
  return texture(surface, (uv * (size - 1.0) + 0.5) / size).r;
}

float edge(float distance) {
  return clamp(0.5 - distance / max(fwidth(distance), 0.0001), 0.0, 1.0);
}

float line(float distance, float width) {
  float blur = max(fwidth(distance), 0.0001);
  // Lines thinner than a pixel get paler instead of flickering.
  float seen = max(width, blur * 0.7);
  return clamp(0.5 - (abs(distance) - seen * 0.5) / blur, 0.0, 1.0) * width / seen;
}

float speckle(vec2 spot) {
  vec2 cell = floor(spot);
  return fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
}

float sheet(vec2 spot) {
  vec2 gap = abs(spot) - (mat_ + SHEET - 5.0);
  return length(max(gap, 0.0)) + min(max(gap.x, gap.y), 0.0) - 5.0;
}

void main() {
  float gap = sheet(at);
  vec2 slant = toSun.xy / toSun.z;

  // The desk, with the shadow of the mat on it.
  vec3 desk = vec3(0.545, 0.560, 0.560) * (0.985 + 0.03 * speckle(at * 0.8));
  float under = 1.0 - smoothstep(-2.5, 3.0, sheet(at + slant * 2.2));
  desk *= 1.0 - 0.45 * under;

  // The mat: green, with a printed grid.
  vec3 green = vec3(0.024, 0.150, 0.104);
  vec3 ink = vec3(0.30, 0.52, 0.38);
  vec3 mat = green * (0.96 + 0.08 * speckle(at * 5.0));
  vec2 ten = abs(fract(at / 10.0 + 0.5) - 0.5) * 10.0;
  float inside = edge(max(abs(at.x), abs(at.y)) - mat_);
  float grid = max(line(ten.x, 0.16), line(ten.y, 0.16)) * inside * 0.55;
  vec2 two = abs(fract(at / 2.0 + 0.5) - 0.5) * 2.0;
  vec2 border = mat_ - abs(at);
  float ticks = max(line(two.x, 0.14) * step(border.y, 1.6), line(two.y, 0.14) * step(border.x, 1.6)) * inside;
  float frame = line(max(abs(at.x), abs(at.y)) - mat_, 0.4);
  float slanted = max(line((at.x - at.y) * 0.7071, 0.12), line((at.x + at.y) * 0.7071, 0.12)) * inside * 0.4;
  vec4 printed = texture(print, at / (2.0 * (mat_ + SHEET)) + 0.5);
  mat = mix(mat, ink, max(max(max(grid, ticks), max(frame, slanted)), printed.r * 0.95));
  mat = mix(mat, ink * 1.5, edge(abs(gap + 0.35) - 0.2) * 0.35);
  vec3 base = mix(desk, mat, edge(gap));

  // Two layers of card on top: the pavement, and the road let into it.
  float away = roads(at);
  float fallen = roads(at + slant * 0.55);
  float kerb = roads(at + slant * 0.2);
  base *= 1.0 - 0.5 * (1.0 - smoothstep(PAVEMENT - 0.25, PAVEMENT + 0.25, fallen));
  vec3 card = vec3(0.60, 0.60, 0.575) * (0.97 + 0.05 * speckle(at * 4.0));
  vec2 slab = abs(fract(at / 1.5 + 0.5) - 0.5) * 1.5;
  card *= 1.0 - 0.06 * max(line(slab.x, 0.05), line(slab.y, 0.05));
  card = mix(card, vec3(0.82, 0.815, 0.78), line(away - 0.16, 0.32));
  card = mix(card, vec3(0.86, 0.855, 0.82), line(away - PAVEMENT + 0.1, 0.16) * 0.7);
  base = mix(base, card, edge(away - PAVEMENT));
  vec3 asphalt = vec3(0.048, 0.053, 0.060) * (0.92 + 0.16 * speckle(at * 7.0));
  asphalt *= 1.0 - 0.45 * smoothstep(-0.12, 0.12, kerb);
  asphalt = mix(asphalt, vec3(0.62), line(away + 0.42, 0.12) * 0.8);
  base = mix(base, asphalt, edge(away));

  float slope = toSun.z;
  vec3 light = base * (skylight(vec3(0.0, 0.0, 1.0)) + SUN * slope * sunlight(shade, slope));
  result = vec4(throughAir(onScreen(mix(light, light * 1.08, drawing)), vec3(at, 0.0)), 1.0);
}
`;

/** What is left of the picture behind everything else. */
export const SKY_VERTEX = `#version 300 es
precision highp float;
uniform mat4 back;
uniform vec3 eye;
out vec3 ray;
void main() {
  vec2 at = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0;
  vec4 far = back * vec4(at, 1.0, 1.0);
  ray = far.xyz / far.w - eye;
  gl_Position = vec4(at, 1.0, 1.0);
}
`;

/** The sky is made of card like everything else, and somebody glued clouds on it. */
export const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec3 ray;
out vec4 result;

const float TURN = 6.2831853;

float cloud(vec2 at, float seed) {
  float gap = length(at - vec2(-1.05, 0.0)) - 0.52;
  gap = min(gap, length(at - vec2(-0.38, 0.32 + 0.12 * seed)) - 0.72);
  gap = min(gap, length(at - vec2(0.42, 0.14)) - 0.64);
  gap = min(gap, length(at - vec2(1.08, -0.06)) - 0.44);
  return max(gap, -at.y - 0.2);
}

void main() {
  vec3 way = normalize(ray);
  float up = way.z;
  vec3 color = mix(vec3(0.855, 0.905, 0.925), vec3(0.56, 0.755, 0.87), smoothstep(0.0, 0.22, up));
  color = mix(color, vec3(0.33, 0.58, 0.79), smoothstep(0.2, 0.95, up));
  float around = atan(way.y, way.x);
  float height = asin(clamp(up, -1.0, 1.0));
  float pixel = length(fwidth(way)) * 0.7;
  for (int i = 0; i < 11; i++) {
    float n = float(i);
    float seed = fract(n * 0.618);
    float size = 0.05 + 0.055 * fract(n * 0.377);
    float aside = around - (n + 0.35 * sin(n * 5.1)) * TURN / 11.0;
    vec2 at = vec2(aside - TURN * round(aside / TURN), height - 0.17 - 0.17 * seed) / size;
    float soft = pixel / size;
    float under = clamp(0.5 - cloud(at + vec2(-0.14, 0.2), seed) / (soft + 0.12), 0.0, 1.0);
    float card = clamp(0.5 - cloud(at, seed) / soft, 0.0, 1.0);
    color = mix(color, color * 0.86, under);
    color = mix(color, vec3(0.972, 0.976, 0.968) - 0.035 * smoothstep(0.35, -0.2, at.y), card);
  }
  result = vec4(color, 1.0);
}
`;

export const SCREEN_VERTEX = `#version 300 es
precision highp float;
out vec2 uv;
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** How far a pixel is from the band that the lens is focused on. */
const FOCUS = `
uniform vec2 focus;
float blurAt(float y) {
  return smoothstep(focus.y, focus.y + 0.42, abs(y - focus.x));
}
`;

export const BLUR_FRAGMENT = `#version 300 es
precision highp float;
${FOCUS}
uniform sampler2D picture;
uniform vec2 stride;
in vec2 uv;
out vec4 result;
void main() {
  vec2 step_ = stride * blurAt(uv.y);
  vec3 sum = texture(picture, uv).rgb * 0.2042;
  sum += (texture(picture, uv + step_).rgb + texture(picture, uv - step_).rgb) * 0.1802;
  sum += (texture(picture, uv + step_ * 2.0).rgb + texture(picture, uv - step_ * 2.0).rgb) * 0.1238;
  sum += (texture(picture, uv + step_ * 3.0).rgb + texture(picture, uv - step_ * 3.0).rgb) * 0.0663;
  sum += (texture(picture, uv + step_ * 4.0).rgb + texture(picture, uv - step_ * 4.0).rgb) * 0.0276;
  result = vec4(sum, 1.0);
}
`;

/** A lens with a very shallow focus makes a town look like a toy. */
export const LENS_FRAGMENT = `#version 300 es
precision highp float;
${FOCUS}
uniform sampler2D sharp;
uniform sampler2D soft;
in vec2 uv;
out vec4 result;
void main() {
  float blur = blurAt(uv.y);
  vec3 color = mix(texture(sharp, uv).rgb, texture(soft, uv).rgb, clamp(blur * 2.5, 0.0, 1.0));
  vec2 away = uv - 0.5;
  color *= 1.0 - 0.16 * dot(away, away) * 2.0;
  result = vec4(color, 1.0);
}
`;

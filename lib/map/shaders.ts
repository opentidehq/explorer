/**
 * The water's four drawings, in WebGL 2. Everything moves in the vertex shaders, which read
 * the marks, the current and the links from three small textures, so a frame of a few thousand
 * marks is four draw calls and no work in JavaScript.
 *
 * A mark is four texels: where it was, where it goes (`x, y, radius, alpha` each), its
 * detection (0 none, 1 an objective, 2 a rule), and `pointed at, way it turns, paled,
 * selected`.
 */

/** Texels in a row of the marks' texture. */
export const TEXTURE_WIDTH = 512;

const COMMON = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D marks, lines, links;
uniform vec2 size;
/** How far the map is scrolled. */
uniform float scroll;
uniform float time, mixed, ratio, thick;
uniform vec3 red, deep, sun, ink;
out vec4 color;
out vec2 edge;

const float TAU = 6.2831853;
float hash(float n) { return fract(sin(n) * 43758.5453); }
vec4 mark(int i, int part) {
  int n = i * 4 + part;
  return texelFetch(marks, ivec2(n % ${TEXTURE_WIDTH}, n / ${TEXTURE_WIDTH}), 0);
}
float ease(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
vec4 place(vec2 at) {
  return vec4(at.x / size.x * 2. - 1., 1. - (at.y - scroll) / size.y * 2., 0., 1.);
}
void hide() { color = vec4(0.); edge = vec2(0.); gl_Position = vec4(2., 2., 0., 1.); }
/** A short stroke that ends at \`head\` and points along \`way\`. */
void stroke(vec2 head, vec2 way, float reach, float width) {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  edge = corner;
  gl_Position = place(head - way * reach * corner.x + vec2(-way.y, way.x) * (corner.y - .5) * width);
}
`;

/** A whirl: strokes that go round, a few of them on their way in, a little foam outside. */
export const WHIRL = `${COMMON}
uniform int per;
void main() {
  int i = gl_InstanceID / per;
  float n = float(gl_InstanceID - i * per) + float(i) * .37;
  vec4 from = mark(i, 0), to = mark(i, 1), kind = mark(i, 2), state = mark(i, 3);
  if (from.w < .01 && to.w < .01) { hide(); return; }
  vec4 seed = vec4(hash(n * 1.13 + .3), hash(n * 2.71 + 1.1), hash(n * 3.17 + 2.3), hash(n * 4.93 + 3.7));
  float moved = ease(mixed * 1.7 - seed.w * .7);
  vec2 center = mix(from.xy, to.xy, moved);
  float radius = mix(from.z, to.z, moved), alpha = mix(from.w, to.w, moved);
  if (alpha < .01 || radius < .5) { hide(); return; }

  float hot = max(state.x, state.w), spin = state.y;
  float life = fract(time * (.05 + .05 * seed.w) + seed.z);
  float inward = step(.8, seed.y);
  float r = radius * (.22 + .8 * sqrt(seed.y * 1.15)) + inward * radius * .9 * pow(1. - life, 2.);
  float speed = (1.1 + .9 * (1. - seed.y)) * (1. + .8 * hot) * sqrt(12. / max(radius, 4.));
  float reach = clamp(radius * (.5 + .45 * seed.w), 2.2, 18.);
  float fade = mix(1., smoothstep(0., .25, life) * smoothstep(1., .85, life), inward);
  vec3 tint = kind.x > .5 ? sun : mix(red, deep, step(.72, hash(n * 3.9)));
  float strength = fade * mix(1., .6, inward);
  if (hash(n * 8.81) > .74) {
    r = radius * (1.12 + .42 * seed.y);
    speed *= .55;
    reach = clamp(reach * 1.25, 2.2, 18.);
    tint = mix(ink, vec3(1.), .35);
    strength = .5;
  }
  float turn = seed.x * TAU + spin * time * speed;
  vec2 out_ = vec2(cos(turn), sin(turn));
  color = vec4(mix(tint, ink, state.z), alpha * strength * (.7 + .3 * seed.w));
  stroke(center + out_ * r, vec2(-out_.y, out_.x) * spin, reach,
    thick * (1. + .55 * hash(n * 5.3)) * (radius < 7. ? .8 : 1.));
}`;

/** The solid middle of a mark a rule detects, and the ring round one pointed at or open. */
export const CORE = `${COMMON}
flat out vec3 body;
void main() {
  vec4 from = mark(gl_InstanceID, 0), to = mark(gl_InstanceID, 1);
  vec4 kind = mark(gl_InstanceID, 2), state = mark(gl_InstanceID, 3);
  float moved = ease(mixed * 1.2 - .1);
  float radius = mix(from.z, to.z, moved), alpha = mix(from.w, to.w, moved);
  float ringed = max(state.x, state.w * 2.);
  body = vec3(kind.x, radius, ringed);
  if (alpha < .01 || (kind.x < 1.5 && ringed < .5)) { hide(); return; }
  vec2 corner = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (max(radius, 5.) * 1.5 + 5.);
  edge = corner;
  color = vec4(mix(kind.x > .5 ? sun : red, ink, state.z), alpha);
  gl_Position = place(mix(from.xy, to.xy, moved) + corner);
}`;

export const CORE_INK = `#version 300 es
precision highp float;
in vec4 color;
in vec2 edge;
flat in vec3 body;
out vec4 pixel;
void main() {
  float away = length(edge), radius = body.y, inside = 0.;
  if (body.x > 1.5) inside = smoothstep(radius * .42 + .6, radius * .42 - .6, away);
  vec3 tint = color.rgb;
  if (body.z > .5) {
    float width = body.z > 1.5 ? 1.5 : .8;
    float ring = smoothstep(width + .5, width - .5, abs(away - max(radius, 5.) * 1.42));
    tint = mix(tint, vec3(1.), ring * step(inside, .5));
    inside = max(inside, ring);
  }
  float alpha = max(inside * color.a, body.z > .5 ? inside : 0.);
  pixel = vec4(tint * alpha, alpha);
}`;

/** The current: strokes carried along lines that bend round every mark. */
export const FLOW = `${COMMON}
uniform int per;
uniform float strength;
uniform ivec2 extent;
vec2 along(int line, float u) {
  float x = clamp(u, 0., 1.) * float(extent.x - 1);
  int i = int(x);
  vec2 a = texelFetch(lines, ivec2(i, line), 0).xy;
  vec2 b = texelFetch(lines, ivec2(min(i + 1, extent.x - 1), line), 0).xy;
  return mix(a, b, x - float(i));
}
void main() {
  int line = gl_InstanceID / per;
  float n = float(gl_InstanceID) * .73;
  float start = (float(gl_InstanceID - line * per) + hash(float(line) * 3.3)) / float(per);
  float u = fract(start + time * (.016 + .01 * hash(float(line) * 7.7)));
  vec2 head = along(line, u), way = head - along(line, max(0., u - .012));
  float reach = length(way);
  if (reach < .05) { hide(); return; }
  color = vec4(ink, strength * (.3 + .7 * hash(n * 2.3)) * smoothstep(0., .05, u) * smoothstep(1., .95, u));
  stroke(head, way / reach, clamp(reach * 1.5, 3., 17.) * (.5 + .9 * hash(n * 1.9)), thick * .78);
}`;

/** A link: the same strokes, running from one object to the next. */
export const LINK = `${COMMON}
uniform int per;
vec2 curve(vec2 a, vec2 b, float bend, float u) {
  vec2 d = b - a, side = vec2(-d.y, d.x) * bend, p = a + d * .3 + side, q = a + d * .7 + side;
  float v = 1. - u;
  return v * v * v * a + 3. * v * v * u * p + 3. * v * u * u * q + u * u * u * b;
}
void main() {
  int i = gl_InstanceID / per;
  float n = float(gl_InstanceID) * .61;
  vec4 ends = texelFetch(links, ivec2(i * 2, 0), 0), look = texelFetch(links, ivec2(i * 2 + 1, 0), 0);
  vec4 seed = vec4(hash(n * 1.31 + .7), hash(n * 2.17 + 1.9), hash(n * 3.71 + .4), hash(n * 5.11 + 2.2));
  float far = max(40., length(ends.zw - ends.xy));
  if (seed.w > min(1., far / 150.)) { hide(); return; }
  float u = fract(time * (34. + 26. * seed.y) / far + seed.x);
  vec2 head = curve(ends.xy, ends.zw, look.x, u);
  vec2 way = normalize(head - curve(ends.xy, ends.zw, look.x, max(0., u - .02)) + vec2(1e-4));
  float j = (seed.z - .5) * 2.;
  color = vec4(look.y > .5 ? sun : vec3(1.), .95 * smoothstep(0., .06, u) * smoothstep(1., .92, u));
  stroke(head + vec2(-way.y, way.x) * j * j * j * 5., way, 5. + 6. * seed.w, thick * .95);
}`;

export const INK = `#version 300 es
precision mediump float;
in vec4 color;
in vec2 edge;
out vec4 pixel;
void main() {
  float alpha = color.a * (1. - edge.x * .85) * smoothstep(0., .3, edge.y) * smoothstep(1., .7, edge.y);
  pixel = vec4(color.rgb * alpha, alpha);
}`;

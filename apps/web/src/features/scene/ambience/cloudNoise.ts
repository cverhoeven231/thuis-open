/**
 * GLSL noise shared by the cloud shaders (sky backdrop and the 3D cloud
 * sprites), so both draw the same kind of cloud: gradient noise, fractal sums
 * and "billow" noise for the rounded bulges of cumulus.
 */
export const CLOUD_NOISE_GLSL = /* glsl */ `
vec2 hash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}

// Gradient noise, roughly -0.7 .. 0.7.
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(dot(hash(i), f), dot(hash(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
    mix(dot(hash(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(hash(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
    u.y);
}

const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6);

float fbm6(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = ROT * p;
    a *= 0.5;
  }
  return v;
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = ROT * p;
    a *= 0.5;
  }
  return v;
}

// Rounded bulges (1 - |noise|): the cauliflower texture of cumulus.
float billow(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * (1.0 - abs(noise(p) * 1.6));
    p = ROT * p;
    a *= 0.5;
  }
  return v;
}
`;

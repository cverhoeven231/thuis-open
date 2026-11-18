import { useEffect, useRef, useState } from 'react';
import type { RGB } from '../../../lib/color';
import { usePrefs } from '../../../state/ui';
import { onCameraAngles } from '../three/sceneStore';
import { CLOUD_NOISE_GLSL } from './cloudNoise';

/**
 * Procedural clouds behind the 3D home, drawn by a small fragment shader
 * on their own low-resolution canvas (clouds are soft, so a fraction of the
 * screen resolution is plenty).
 *
 * - Shape: fractal gradient noise with domain warping (no repeating blobs),
 *   edges eroded by finer noise so they fray like real cumulus.
 * - Light: a short march towards the sun (Beer–Lambert): the sun side is
 *   bright, thick parts and undersides turn grey; a warm rim on the sun side
 *   in the golden and blue hour.
 * - Cost: rendered once when the sky changes (eased over about two seconds)
 *   and once a minute, when the clouds have drifted a little. Nothing per frame.
 */

export interface CloudParams {
  /** 0 a couple of small clouds … 1 a closed cloud deck. */
  cover: number;
  opacity: number;
  light: RGB;
  shade: RGB;
  rim: RGB;
  rimAmount: number;
  /** Direction towards the sun on screen (x right, y up), any length. */
  sun: [number, number];
  /** Minutes; the clouds drift and change shape slowly with it. */
  time: number;
}

const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
uniform vec2 uResolution;
uniform float uThreshold;
uniform float uOpacity;
uniform vec3 uLight;
uniform vec3 uShade;
uniform vec3 uRim;
uniform float uRimAmount;
uniform vec2 uSun;
uniform float uTime;
varying vec2 vUv;

${CLOUD_NOISE_GLSL}

// Cloud density 0..1: a large-scale field decides where clouds are, billows shape them.
float density(vec2 p) {
  vec2 w = vec2(fbm3(p * 0.5 + vec2(0.0, uTime * 0.0012)), fbm3(p * 0.5 + vec2(4.7, 2.1 - uTime * 0.001)));
  float coverage = fbm6(p * 0.45 + 1.4 * w) + 0.5;
  float puffs = billow(p * 1.1 + 0.6 * w + vec2(uTime * 0.002, 0.0));
  float n = coverage * 0.75 + puffs * 0.35;
  return smoothstep(uThreshold, uThreshold + 0.04, n) * smoothstep(uThreshold - 0.02, uThreshold + 0.12, n);
}

void main() {
  float aspect = uResolution.x / uResolution.y;
  // Wider than tall, like clouds seen from the side; a slow drift to the east.
  vec2 p = vec2(vUv.x * aspect * 3.0 + uTime * 0.003, vUv.y * 4.6);
  float d = density(p);
  if (d < 0.004) {
    gl_FragColor = vec4(0.0);
    return;
  }
  // How much cloud lies between this point and the sun (Beer–Lambert): the sun side is bright.
  vec2 toSun = normalize(uSun + vec2(0.0001));
  float acc = density(p + toSun * 0.05) + density(p + toSun * 0.11) + density(p + toSun * 0.19) + density(p + toSun * 0.3);
  float lit = exp(-acc * 0.55);
  // Undersides and the shadowed core: cloud above this point.
  float under = clamp(density(p + vec2(0.0, 0.14)) - 0.35 * d, 0.0, 1.0);
  float light = clamp(0.18 + 0.82 * lit - 0.38 * under, 0.0, 1.0);
  vec3 col = mix(uShade, uLight, light);
  // Thin, sunlit edges: a silver lining by day, the warm light in the golden and blue hour.
  float edge = 1.0 - smoothstep(0.0, 0.7, d);
  col = mix(col, uLight, 0.35 * edge * lit);
  col = mix(col, uRim, clamp(uRimAmount * lit * (0.35 + edge), 0.0, 1.0));
  float alpha = smoothstep(0.0, 0.45, d) * uOpacity;
  gl_FragColor = vec4(col * alpha, alpha);
}`;

/**
 * Cloud cover (0–1) to the density threshold, measured from the noise above
 * (quantiles of 160 000 samples), so a cover of 0.4 really covers about 40 %.
 */
const COVER_THRESHOLD: Array<[number, number]> = [
  [0, 0.8],
  [0.05, 0.774],
  [0.1, 0.744],
  [0.2, 0.708],
  [0.3, 0.682],
  [0.4, 0.66],
  [0.5, 0.64],
  [0.6, 0.619],
  [0.7, 0.597],
  [0.8, 0.57],
  [0.9, 0.533],
  [0.95, 0.503],
  [1, 0.45],
];

function thresholdFor(cover: number): number {
  const c = Math.min(1, Math.max(0, cover));
  for (let i = 1; i < COVER_THRESHOLD.length; i++) {
    const [c1, t1] = COVER_THRESHOLD[i]!;
    const [c0, t0] = COVER_THRESHOLD[i - 1]!;
    if (c <= c1) return t0 + ((c - c0) / (c1 - c0)) * (t1 - t0);
  }
  return COVER_THRESHOLD.at(-1)![1];
}

interface GlState {
  gl: WebGLRenderingContext;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
  return shader;
}

function setup(canvas: HTMLCanvasElement): GlState | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  gl.useProgram(program);
  // One triangle that covers the screen.
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const names = ['uResolution', 'uThreshold', 'uOpacity', 'uLight', 'uShade', 'uRim', 'uRimAmount', 'uSun', 'uTime'];
  return { gl, uniforms: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)])) };
}

const rgb = (c: RGB): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpRgb = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function blend(a: CloudParams, b: CloudParams, t: number): CloudParams {
  return {
    cover: lerp(a.cover, b.cover, t),
    opacity: lerp(a.opacity, b.opacity, t),
    light: lerpRgb(a.light, b.light, t),
    shade: lerpRgb(a.shade, b.shade, t),
    rim: lerpRgb(a.rim, b.rim, t),
    rimAmount: lerp(a.rimAmount, b.rimAmount, t),
    sun: [lerp(a.sun[0], b.sun[0], t), lerp(a.sun[1], b.sun[1], t)],
    time: b.time,
  };
}

/** Changes ease over this long (a few renders, then nothing). */
const EASE_MS = 1800;

export function CloudLayer({ params }: { params: CloudParams }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef<GlState | null>(null);
  const shown = useRef<CloudParams | null>(null);
  const quality = usePrefs((s) => s.quality);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [lost, setLost] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      state.current = setup(canvas);
    } catch (error) {
      console.warn('[thuis] cloud shader failed; no clouds', error);
      state.current = null;
    }
    shown.current = null;
    const onLost = (e: Event) => {
      e.preventDefault();
      state.current = null;
    };
    const onRestored = () => setLost((n) => n + 1);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    const ro = new ResizeObserver(([entry]) => setSize([entry!.contentRect.width, entry!.contentRect.height]));
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [lost]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const s = state.current;
    if (!canvas || !s || !size[0] || !size[1]) return;
    // Soft clouds don't need full resolution: about half the CSS pixels (less in Zuinig).
    const scale = quality === 'low' ? 0.4 : 0.6;
    const w = Math.max(64, Math.round(size[0] * scale));
    const h = Math.max(64, Math.round(size[1] * scale));
    const resized = canvas.width !== w || canvas.height !== h;
    if (resized) {
      canvas.width = w;
      canvas.height = h;
    }
    const draw = (p: CloudParams) => {
      const { gl, uniforms: u } = s;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(u.uResolution!, w, h);
      gl.uniform1f(u.uThreshold!, thresholdFor(p.cover));
      gl.uniform1f(u.uOpacity!, p.opacity);
      gl.uniform3fv(u.uLight!, rgb(p.light));
      gl.uniform3fv(u.uShade!, rgb(p.shade));
      gl.uniform3fv(u.uRim!, rgb(p.rim));
      gl.uniform1f(u.uRimAmount!, p.rimAmount);
      gl.uniform2f(u.uSun!, p.sun[0], p.sun[1]);
      gl.uniform1f(u.uTime!, p.time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      shown.current = p;
    };
    const from = shown.current;
    if (!from || resized || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      draw(params);
      return;
    }
    // Ease from what's on screen to the new sky over a couple of seconds, then stop.
    let frame = 0;
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / EASE_MS);
      const e = t * t * (3 - 2 * t);
      draw(blend(from, params, e));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [params, size, quality, lost]);

  // Far layer parallax: the sky shifts a little as the camera turns (a transform, no re-render).
  useEffect(() => {
    let reference: number | null = null;
    return onCameraAngles(({ azimuth, polar }) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      reference ??= azimuth;
      const x = Math.max(-1, Math.min(1, (azimuth - reference) / 70)) * 12; // % of the canvas, within its 20 % margin
      const y = Math.max(-1, Math.min(1, (polar - 42) / 42)) * 4;
      canvas.style.transform = `translate3d(${x}%, ${y}%, 0)`;
    });
  }, []);

  return <canvas ref={canvasRef} className="sky__clouds" aria-hidden="true" />;
}

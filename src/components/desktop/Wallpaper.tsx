import { useEffect, useRef } from "react";

/* The view from the print shop, printed live as a four-colour halftone. The
   light follows the clock, and the inks slip out of register under the pointer. */

type Rgb = [number, number, number];

interface Light {
  hour: number;
  zenith: Rgb;
  horizon: Rgb;
  far: Rgb;
  near: Rgb;
  /** 0 by day, 1 at night: stars out, lamps lit. */
  dark: number;
}

const NIGHT = { zenith: [24, 32, 84], horizon: [78, 92, 158], far: [56, 72, 128], near: [16, 34, 58], dark: 1 } satisfies Omit<Light, "hour">;
const DAY = { zenith: [64, 164, 206], horizon: [250, 236, 196], far: [160, 212, 150], near: [74, 150, 58], dark: 0 } satisfies Omit<Light, "hour">;

const LIGHTS: Light[] = [
  { hour: 0, ...NIGHT },
  { hour: 5, ...NIGHT },
  { hour: 6.7, zenith: [120, 156, 206], horizon: [255, 190, 160], far: [234, 160, 168], near: [92, 128, 92], dark: 0.25 },
  { hour: 9, ...DAY },
  { hour: 15.5, ...DAY },
  { hour: 18.2, zenith: [106, 84, 156], horizon: [255, 160, 72], far: [204, 98, 104], near: [72, 44, 84], dark: 0.4 },
  { hour: 20, ...NIGHT },
  { hour: 24, ...NIGHT },
];

function lightAt(hour: number) {
  const next = LIGHTS.findIndex((light) => light.hour > hour);
  const a = LIGHTS[next - 1];
  const b = LIGHTS[next];
  const t = (hour - a.hour) / (b.hour - a.hour);
  const mix = (from: number, to: number) => from + (to - from) * t;
  const colour = (key: "zenith" | "horizon" | "far" | "near") => a[key].map((v, i) => mix(v, b[key][i]) / 255);
  // The sun crosses from 6 to 19; the moon has the rest.
  const sun = hour >= 6 && hour < 19;
  const travel = sun ? (hour - 6) / 13 : ((hour + 5) % 24) / 11;
  return { zenith: colour("zenith"), horizon: colour("horizon"), far: colour("far"), near: colour("near"), dark: mix(a.dark, b.dark), sun, travel };
}

const VERTEX = "attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }";

const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float ratio;
uniform vec3 zenith, horizon, far, near;
uniform float dark, sun, travel;
uniform vec2 pointer, pull;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float hill(float x, float i) {
  return 0.47 - i * 0.105
    + 0.055 * sin(x * (2.1 + i * 0.35) + i * 2.4 + 0.6)
    + 0.022 * sin(x * (5.3 - i * 0.7) + i * 4.1);
}

float cloud(vec2 p, vec2 c, float s) {
  p = (p - c) / s;
  float d = min(length(p) - 0.5, min(length(p - vec2(0.55, -0.12)) - 0.38, length(p + vec2(0.6, 0.14)) - 0.36));
  return step(d, 0.0) * step(-0.28, p.y);
}

// Position is in screen heights, from the bottom left.
vec3 scene(vec2 p) {
  float aspect = size.x / size.y;
  vec3 c = mix(horizon, zenith, smoothstep(0.38, 1.0, p.y));

  vec2 disc = vec2(aspect * mix(0.12, 0.88, travel), 0.42 + 0.38 * sin(travel * 3.14159));
  float d = length(p - disc);
  vec3 glow = mix(vec3(0.95, 0.94, 0.86), vec3(1.0, 0.82, 0.3), sun);
  c = mix(c, glow, 0.45 * smoothstep(0.42, 0.1, d));
  if (d < 0.105) {
    c = mix(vec3(0.97, 0.95, 0.86), mix(vec3(0.95, 0.36, 0.14), vec3(1.0, 0.78, 0.16), smoothstep(0.42, 0.72, disc.y)), sun);
    if (sun < 0.5 && (length(p - disc - vec2(0.03, 0.025)) < 0.024 || length(p - disc + vec2(0.035, 0.02)) < 0.016)) c *= 0.84;
  }

  float puff = max(cloud(p, vec2(aspect * 0.24, 0.80), 0.10), max(cloud(p, vec2(aspect * 0.63, 0.88), 0.07), cloud(p, vec2(aspect * 0.86, 0.70), 0.085)));
  c = mix(c, mix(vec3(1.0), horizon, 0.25 + 0.5 * dark), puff * (1.0 - 0.72 * dark));

  vec2 cell = floor(p * 34.0);
  vec2 star = (cell + 0.2 + 0.6 * vec2(hash(cell), hash(cell + 7.0))) / 34.0;
  if (hash(cell + 3.0) > 0.88 && d > 0.13) c = mix(c, vec3(1.0), dark * (1.0 - puff) * step(length(p - star), 0.0035));

  for (float i = 0.0; i < 4.0; i += 1.0) {
    // The print shop stands on the third hill, with the last one in front.
    if (i == 3.0) {
      vec2 at = vec2(aspect * 0.71, 0.0);
      at.y = hill(at.x, 2.0) - 0.012;
      vec2 q = (p - at) / 0.1;
      vec3 wall = mix(vec3(0.98, 0.93, 0.82), near * 1.5, dark * 0.8);
      vec3 roof = mix(vec3(0.76, 0.34, 0.12), near * 0.9, dark * 0.6);
      if (abs(q.x - 0.42) < 0.09 && q.y > 0.5 && q.y < 1.3) c = roof * 0.8;
      if (abs(q.x) < 0.7 && q.y > 0.0 && q.y < 0.62) {
        c = wall;
        vec3 pane = mix(vec3(0.22, 0.34, 0.4), vec3(1.0, 0.82, 0.28), step(0.2, dark));
        vec2 w = vec2(abs(abs(q.x) - 0.42), q.y - 0.32);
        if (w.x < 0.14 && abs(w.y) < 0.13) c = pane;
        if (abs(q.x) < 0.12 && q.y < 0.42) c = roof * 0.85;
      }
      if (q.y >= 0.6 && q.y < 1.1 && abs(q.x) < 0.86 - (q.y - 0.6) * 1.1) c = roof;
    }
    float top = hill(p.x, i);
    if (p.y < top) {
      c = mix(far, near, i / 3.0);
      float depth = top - p.y;
      c = mix(c, horizon, 0.34 * (1.0 - dark * 0.6) * smoothstep(0.07, 0.0, depth));
      // Ploughed rows on the nearest field.
      if (i == 3.0) {
        float row = (p.x - aspect * 0.38) / (0.22 + depth * 1.6);
        c *= 1.0 - 0.2 * step(0.5, fract(row * 5.0));
      }
    }
  }
  return c;
}

// How much of one ink a colour needs; black takes the grey out of the rest.
vec4 separate(vec3 c) {
  float light = max(max(c.r, c.g), max(c.b, 0.001));
  return vec4(1.0 - c / light, 1.0 - light);
}

float dots(vec2 px, float angle, float tone, float pitch) {
  float s = sin(angle), k = cos(angle);
  vec2 q = vec2(px.x * k + px.y * s, px.y * k - px.x * s) * 6.28318 / pitch;
  float screen = 0.5 + (cos(q.x) + cos(q.y)) * 0.25;
  return clamp((tone - screen) * pitch * 0.42 + 0.5, 0.0, 1.0) * step(0.015, tone);
}

// Sampling at the middle of each dot keeps every dot whole and round.
vec2 middle(vec2 px, float angle, float pitch) {
  float s = sin(angle), k = cos(angle);
  vec2 q = (floor(vec2(px.x * k + px.y * s, px.y * k - px.x * s) / pitch) + 0.5) * pitch;
  return vec2(q.x * k - q.y * s, q.y * k + q.x * s);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  float pitch = 5.5 * ratio;
  float reach = length(px - pointer) / (190.0 * ratio);
  vec2 slip = pull * exp(-reach * reach);
  vec2 pc = px - slip, pm = px + slip * 0.8, py = px + vec2(-slip.y, slip.x) * 0.9;

  float c = dots(pc, 0.2618, separate(scene(middle(pc, 0.2618, pitch) / size.y)).x, pitch);
  float m = dots(pm, 1.309, separate(scene(middle(pm, 1.309, pitch) / size.y)).y, pitch);
  float y = dots(py, 0.0, separate(scene(middle(py, 0.0, pitch) / size.y)).z, pitch);
  float k = dots(px, 0.7854, separate(scene(px / size.y)).w, pitch);

  vec3 sheet = vec3(0.985, 0.965, 0.92);
  sheet *= mix(vec3(1.0), vec3(0.08, 0.66, 0.86), c);
  sheet *= mix(vec3(1.0), vec3(0.92, 0.16, 0.5), m);
  sheet *= mix(vec3(1.0), vec3(1.0, 0.87, 0.12), y);
  sheet *= mix(vec3(1.0), vec3(0.13, 0.12, 0.15), k);
  gl_FragColor = vec4(sheet, 1.0);
}`;

/** Returns a draw function, or null where WebGL is missing and the plain CSS sky shows. */
function setUp(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, "at");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(program, name);

  return (pointer: { x: number; y: number }, pull: { x: number; y: number }) => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    const now = new Date();
    const light = lightAt(now.getHours() + now.getMinutes() / 60);
    gl.uniform2f(uniform("size"), width, height);
    gl.uniform1f(uniform("ratio"), ratio);
    for (const key of ["zenith", "horizon", "far", "near"] as const) gl.uniform3fv(uniform(key), light[key]);
    gl.uniform1f(uniform("dark"), light.dark);
    gl.uniform1f(uniform("sun"), light.sun ? 1 : 0);
    gl.uniform1f(uniform("travel"), light.travel);
    gl.uniform2f(uniform("pointer"), pointer.x * ratio, height - pointer.y * ratio);
    gl.uniform2f(uniform("pull"), pull.x * ratio, -pull.y * ratio);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

export function Wallpaper() {
  const canvas = useRef<HTMLCanvasElement>(null);

  // It draws only when something changes: size, the minute, or the pointer.
  useEffect(() => {
    const el = canvas.current;
    const draw = el && setUp(el);
    if (!el || !draw) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: 0, y: 0 };
    const pull = { x: 0, y: 0 };
    let frame = 0;
    const paint = () => {
      frame = 0;
      pull.x *= 0.9;
      pull.y *= 0.9;
      const moving = Math.hypot(pull.x, pull.y) > 0.1;
      if (!moving) pull.x = pull.y = 0;
      draw(pointer, pull);
      if (moving) request();
    };
    const request = () => {
      frame ||= requestAnimationFrame(paint);
    };
    const onMove = (event: PointerEvent) => {
      if (calm.matches) return;
      const box = el.getBoundingClientRect();
      const limit = (value: number) => Math.max(-22, Math.min(22, value));
      pull.x = limit(pull.x + event.movementX * 0.35);
      pull.y = limit(pull.y + event.movementY * 0.35);
      pointer.x = event.clientX - box.left;
      pointer.y = event.clientY - box.top;
      request();
    };
    const resize = new ResizeObserver(request);
    resize.observe(el);
    const minute = window.setInterval(request, 60_000);
    el.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.clearInterval(minute);
      el.removeEventListener("pointermove", onMove);
    };
  }, []);

  return <canvas ref={canvas} className="wallpaper" aria-hidden="true" />;
}

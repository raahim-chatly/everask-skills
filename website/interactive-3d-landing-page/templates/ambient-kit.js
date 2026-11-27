/* =============================================================================
   AMBIENT KIT — a world-agnostic toolkit for procedural, scroll-driven 3D
   landing pages ("quiet interactive art pieces"). Three.js r160, no assets.

   Use:  import * as KIT from './ambient-kit.js'      (development)
   Ship: paste this whole file into the page's single <script type="module">,
         after the page's own three.js imports, and delete the import lines below.

   Every module is independent. A world = a choice of modules + a palette table
   + a layout + camera keys + copy. See ambient-world-guide.md.
   ============================================================================= */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* =============================================================================
   1. Utilities
   ============================================================================= */
export const TAU = Math.PI * 2;
export const clamp = THREE.MathUtils.clamp;
export const lerp = THREE.MathUtils.lerp;
export const smooth = t => t * t * (3 - 2 * t);
export const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
/** frame-rate independent smoothing toward a target — use it for everything that follows something */
export const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** sRGB hex -> linear THREE.Color (safe for uniforms, vertex & instance colours) */
export const col = hex => new THREE.Color(hex);
export const nextFrame = () => new Promise(r => { requestAnimationFrame(() => r()); setTimeout(r, 80); }); // also resolves in background tabs
export const wait = ms => new Promise(r => setTimeout(r, ms));

export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/** seeded RNG: r() in [0,1), r.range(a,b), r.pick(arr), r.jitter(a) in [-a,a] */
export function makeRng(seed) {
  const f = mulberry32(seed);
  const r = () => f();
  r.range = (a, b) => a + (b - a) * f();
  r.pick = arr => arr[Math.floor(f() * arr.length)];
  r.jitter = a => (f() - .5) * 2 * a;
  return r;
}

/* =============================================================================
   2. Quality tier & shared uniforms
   ============================================================================= */
export function detectQuality() {
  const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const q = {
    mobile, reduced: mq.matches,
    dpr: Math.min(window.devicePixelRatio || 1, 1.5),
    fbm: mobile ? 3 : 5,               // noise octaves
    density: mobile ? .37 : 1,         // multiply swarm / particle counts by this
    mist: mobile ? 1 : 2,
    reflectDetail: mobile ? 0 : 1,     // clouds in reflections
  };
  mq.addEventListener?.('change', e => { q.reduced = e.matches; });
  return q;
}
/** uniforms shared by many materials: one assignment updates every shader */
export function createShared() {
  return { uTime: { value: 0 }, uFogColor: { value: new THREE.Color() }, uFogDensity: { value: .004 }, uPR: { value: 1 } };
}

/* =============================================================================
   3. State keyframes ("ENV")
   keys: array of N >= 2 plain objects with identical keys (Color, Vector3, number, name).
   env.compute(p) interpolates for p in [0,1] with eased segments.
   ============================================================================= */
export function createEnv(keys) {
  const env = {};
  for (const k in keys[0]) { const v = keys[0][k]; env[k] = (v && v.clone) ? v.clone() : v; }
  keys.forEach(k => { for (const n in k) if (k[n]?.isVector3 && /dir/i.test(n)) k[n].normalize(); });
  const n = keys.length - 1;
  env.compute = p => {
    const x = clamp(p, 0, 1) * n, i = Math.min(Math.floor(x), n - 1), f = smooth(x - i);
    const A = keys[i], B = keys[i + 1];
    for (const k in A) {
      const a = A[k], b = B[k];
      if (a === undefined || b === undefined) continue;
      if (a.isColor) env[k].copy(a).lerp(b, f);
      else if (a.isVector3) { env[k].copy(a).lerp(b, f); if (/dir/i.test(k)) env[k].normalize(); }
      else if (typeof a === 'number') env[k] = lerp(a, b, f);
    }
    env.segment = i; env.f = f; env.name = f < .5 ? A.name : B.name;
    return env;
  };
  return env;
}
/** copies env values into any uniform objects by naming convention: env.skyTop -> uSkyTop */
export function syncUniforms(env, ...targets) {
  for (const k in env) {
    const v = env[k];
    if (v == null || typeof v === 'function' || typeof v === 'string') continue;
    const name = 'u' + k[0].toUpperCase() + k.slice(1);
    for (const t of targets) {
      const u = t && t[name]; if (!u) continue;
      if (v.isColor || v.isVector3) u.value.copy(v); else if (typeof v === 'number') u.value = v;
    }
  }
}

/* =============================================================================
   4. GLSL building blocks
   ============================================================================= */
export function glslNoise(oct = 5) {
  return /* glsl */`
#ifndef KIT_NOISE
#define KIT_NOISE
#define FBM_OCT ${oct}
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float s = 0.0; float a = 0.5;
  for (int i = 0; i < FBM_OCT; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s / (1.0 - 2.0 * a); }
float warpFbm(vec2 p, float t){ vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3) - t)); return fbm(p + 1.8 * q); }
vec2 voronoi(vec2 p){ vec2 n = floor(p); vec2 f = fract(p); float d1 = 8.0; float d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
    vec2 g = vec2(float(i), float(j)); vec2 r = g + hash22(n + g) - f; float d = dot(r, r);
    if (d < d1){ d2 = d1; d1 = d; } else if (d < d2){ d2 = d; } }
  return vec2(sqrt(d1), sqrt(d2)); }
mat2 rot2(float a){ float c = cos(a); float s = sin(a); return mat2(c, s, -s, c); }
float fogAmount(float density, float depth){ return 1.0 - exp(-pow(density * max(depth, 0.0), 2.0)); }
#endif
`;
}

/* =============================================================================
   5. Sky: one function, optional layers.  layers = { sun, clouds, stars, moon,
   aurora, nebula, galaxy, shoot, haze, snell, fullsphere }
   - haze:       horizon melts into fog; below horizon = fog colour (worlds with a ground/sea)
   - fullsphere: gradient wraps the whole sphere (space)
   - snell:      bright rippling window + rays overhead (underwater)
   The same skyColor() is reused by water reflections.
   ============================================================================= */
const SKY_GLSL = /* glsl */`
uniform vec3 uSkyTop; uniform vec3 uSkyMid; uniform vec3 uSkyHorizon; uniform vec3 uFogColor; uniform float uTime;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunAmt; uniform float uGlowAmt; uniform float uSunSize;
uniform vec3 uMoonDir; uniform float uMoonAmt; uniform float uMoonSize;
uniform float uStars; uniform float uStarDensity; uniform float uAurora;
uniform float uCloudAmt; uniform vec3 uCloudLit; uniform vec3 uCloudDark;
uniform vec3 uNebulaA; uniform vec3 uNebulaB; uniform float uNebulaAmt; uniform float uGalaxyAmt; uniform vec3 uGalaxyAxis;
uniform vec4 uShoot; uniform vec2 uShootDir; uniform float uRays;

vec3 skyColor(vec3 d, float detail){
  float h = d.y;
#ifdef SKY_HAZE
  if (h < 0.0) return uFogColor;
#endif
#ifdef SKY_FULLSPHERE
  float hp = h * 0.5 + 0.5;
  vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.45, hp));
  col = mix(col, uSkyTop, smoothstep(0.4, 1.0, hp));
  float band = 0.6;
#else
  float hp = max(h, 0.0);
  vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.22, hp));
  col = mix(col, uSkyTop, smoothstep(0.15, 0.75, hp));
  float band = exp(-abs(h) * 6.0);
#endif
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 5.0) * 0.35 + pow(sd, 40.0) * 0.5) * uGlowAmt * (0.35 + 0.65 * band);
  float cov = 0.0;

#ifdef SKY_NEBULA
  {
    vec2 np = d.xz / (abs(d.y) + 0.9) * 1.6 + d.y * 1.7;
    float n = warpFbm(np, uTime * 0.004);
    float n2 = fbm(np * 2.3 + 7.0);
    vec3 neb = mix(uNebulaA, uNebulaB, smoothstep(0.35, 0.75, n2));
    col += neb * smoothstep(0.38, 0.85, n) * uNebulaAmt;
    col *= 1.0 - smoothstep(0.55, 0.8, fbm(np * 3.1 - 3.0)) * 0.45 * uNebulaAmt;   // dust lanes
  }
#endif
#ifdef SKY_GALAXY
  {
    float g = dot(d, uGalaxyAxis);
    vec2 gp = vec2(d.x + d.z * 0.7, d.y - d.z * 0.4) * 5.0;
    float gb = exp(-g * g * 28.0);
    col += vec3(0.82, 0.78, 0.92) * gb * (0.25 + 0.75 * fbm(gp)) * 0.35 * uGalaxyAmt;
    col *= 1.0 - gb * smoothstep(0.5, 0.75, fbm(gp * 2.2 + 3.0)) * 0.5 * uGalaxyAmt;
  }
#endif
#ifdef SKY_CLOUDS
  if (detail > 0.5 && h > 0.0){
    vec2 cp = d.xz / (h + 0.1) * 0.9 + vec2(uTime * 0.008, uTime * 0.003);
    float n = fbm(cp); float n2 = fbm(cp * 2.1 + vec2(4.2, 1.3) - uTime * 0.004);
    cov = smoothstep(0.6 - uCloudAmt * 0.3, 0.92, n * 0.8 + n2 * 0.32);
    cov *= smoothstep(0.015, 0.1, h) * (1.0 - smoothstep(0.5, 0.9, h) * 0.7);
    float lit = clamp(0.25 + (n2 - 0.4) * 1.4 + pow(sd, 3.0) * 0.5, 0.0, 1.0);
    vec3 cc = mix(uCloudDark, uCloudLit, lit);
    cc += uSunColor * pow(sd, 12.0) * 0.9 * uGlowAmt;
    cc += vec3(0.55, 0.6, 0.85) * pow(max(dot(d, uMoonDir), 0.0), 16.0) * 0.25 * uMoonAmt;
    col = mix(col, cc, cov * 0.88);
  }
#endif
#ifdef SKY_AURORA
  if (detail > 0.5 && uAurora > 0.001 && h > 0.0){
    vec2 ap = d.xz / (h + 0.2);
    float wv = fbm(ap * 0.35 + vec2(uTime * 0.01, 0.0));
    float y = ap.y + 1.2 + sin(ap.x * 0.8 + uTime * 0.05) * 0.35 + (wv - 0.5) * 0.8;
    float bandA = exp(-y * y * 2.2);
    float curtain = 0.55 + 0.45 * sin(ap.x * 3.0 + wv * 6.0 + uTime * 0.08);
    float rays = 0.6 + 0.4 * vnoise(vec2(ap.x * 14.0 + wv * 3.0, uTime * 0.2));
    float a = bandA * curtain * rays * smoothstep(0.03, 0.25, h) * (1.0 - smoothstep(0.65, 0.95, h));
    vec3 ac = mix(vec3(0.28, 0.80, 0.66), vec3(0.58, 0.44, 0.86), smoothstep(-0.3, 0.6, y));
    col += ac * a * uAurora * 0.5 * (1.0 - cov * 0.7);
  }
#endif
#ifdef SKY_STARS
  if (uStars > 0.001){
    float acc = 0.0;
    for (int L = 0; L < 2; L++){
      float sc = (L == 0) ? 70.0 : 140.0;
      vec3 g = d * sc; vec3 id = floor(g); vec3 f = fract(g) - 0.5;
      float rnd = hash13(id + float(L) * 17.0);
      if (rnd > uStarDensity){
        vec3 o = vec3(hash13(id + 3.1), hash13(id + 5.7), hash13(id + 9.2)) - 0.5;
        float b = smoothstep((L == 0) ? 0.11 : 0.09, 0.0, length(f - o * 0.6)) * (rnd - uStarDensity) / (1.0 - uStarDensity);
        acc += b * (0.6 + 0.4 * sin(uTime * (0.7 + rnd * 2.5) + rnd * 91.0));
      }
    }
    float hf = 1.0;
#ifndef SKY_FULLSPHERE
    hf = smoothstep(0.0, 0.2, h);
#endif
    col += vec3(0.95, 0.92, 1.0) * acc * uStars * 1.6 * hf * (1.0 - cov);
  }
#endif
#ifdef SKY_MOON
  {
    float md = dot(d, uMoonDir);
    float disc = smoothstep(cos(uMoonSize * 1.15), cos(uMoonSize * 0.85), md);
    vec3 mc = vec3(1.0, 0.95, 0.86) * (0.82 + 0.18 * vnoise(d.xy * 700.0 + d.z * 300.0));
    col += mc * disc * uMoonAmt * 1.7 * (1.0 - cov * 0.8);
    col += vec3(0.55, 0.62, 0.9) * (pow(max(md, 0.0), 400.0) * 0.45 + pow(max(md, 0.0), 24.0) * 0.07) * uMoonAmt;
  }
#endif
#ifdef SKY_SNELL
  {
    float win = smoothstep(0.6, 0.78, h);
    vec2 sp = d.xz / max(h, 0.05) * 3.0;
    float ripple = vnoise(sp + uTime * 0.3) * vnoise(sp * 1.7 - uTime * 0.25);
    col = mix(col, uSunColor * (0.7 + ripple * 0.9), win * uGlowAmt);
    float rays = pow(vnoise(normalize(d.xz + 1e-4) * 9.0 + vec2(uTime * 0.05, -uTime * 0.04)), 3.0);
    col += uSunColor * rays * smoothstep(0.05, 0.6, h) * (1.0 - win) * uRays * 0.6;
  }
#endif
#ifdef SKY_SHOOT
  if (uShoot.w > 0.0){
    vec2 spp = vec2(atan(d.z, d.x), asin(clamp(h, -1.0, 1.0)));
    vec2 head = uShoot.xy + uShootDir * uShoot.z * 0.5;
    vec2 tail = head - uShootDir * 0.14;
    vec2 pa = spp - tail; vec2 ba = head - tail;
    float t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    col += vec3(1.0, 0.93, 0.86) * smoothstep(0.0022, 0.0, length(pa - ba * t)) * t * t * uShoot.w * 3.0;
  }
#endif
#ifdef SKY_HAZE
  float haze = 1.0 - smoothstep(0.0, 0.09, h);
  col = mix(col, uFogColor, pow(haze, 1.4));
#endif
#ifdef SKY_SUN
  float disc0 = smoothstep(cos(uSunSize * 1.12), cos(uSunSize * 0.9), sd);
#ifdef SKY_HAZE
  disc0 *= smoothstep(-0.002, 0.004, h);
#endif
  col += uSunColor * disc0 * uSunAmt * 6.0 * (1.0 - cov * 0.7);
#endif
  return col;
}
`;

export function createSky(U, Q, layers = {}) {
  const defines = {};
  for (const [k, on] of Object.entries(layers)) if (on) defines['SKY_' + k.toUpperCase()] = '';
  const uniforms = {
    uTime: U.uTime, uFogColor: U.uFogColor,
    uSkyTop: { value: new THREE.Color() }, uSkyMid: { value: new THREE.Color() }, uSkyHorizon: { value: new THREE.Color() },
    uSunDir: { value: V3(0, .1, -1).normalize() }, uSunColor: { value: new THREE.Color(1, .8, .6) }, uSunAmt: { value: 1 }, uGlowAmt: { value: 1 }, uSunSize: { value: .045 },
    uMoonDir: { value: V3(0, .6, -.8).normalize() }, uMoonAmt: { value: 0 }, uMoonSize: { value: .026 },
    uStars: { value: 0 }, uStarDensity: { value: .92 }, uAurora: { value: 0 },
    uCloudAmt: { value: .5 }, uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() },
    uNebulaA: { value: new THREE.Color() }, uNebulaB: { value: new THREE.Color() }, uNebulaAmt: { value: 0 },
    uGalaxyAmt: { value: 0 }, uGalaxyAxis: { value: V3(.3, .8, .5).normalize() },
    uShoot: { value: new THREE.Vector4() }, uShootDir: { value: new THREE.Vector2(1, -.5) }, uRays: { value: 0 },
  };
  return { uniforms, defines, glsl: glslNoise(Q.fbm) + SKY_GLSL };
}

/** the backdrop sphere; call dome.follow(camera) every frame */
export function createSkyDome(sky, radius = 1000) {
  const mat = new THREE.ShaderMaterial({
    uniforms: sky.uniforms, defines: { ...sky.defines }, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: sky.glsl + `varying vec3 vDir; void main(){ gl_FragColor = vec4(skyColor(normalize(vDir), 1.0), 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  mesh.renderOrder = -10; mesh.frustumCulled = false;
  return { mesh, follow: cam => mesh.position.copy(cam.position) };
}

/** occasional shooting stars (or comets). Uses the sky's uShoot uniforms. */
export function createShootingStars(sky, { azimuth = [-2.6, -1.2], elevation = [.55, .95], every = [6, 15], duration = .9 } = {}) {
  const S = sky.uniforms.uShoot.value; let next = every[0], t = -1;
  const r = Math.random;
  return {
    update(dt, time, enabled) {
      if (t < 0) {
        S.w = 0;
        if (enabled && time > next) {
          t = 0; S.x = lerp(azimuth[0], azimuth[1], r()); S.y = lerp(elevation[0], elevation[1], r());
          sky.uniforms.uShootDir.value.set(r() * 2 - 1, -.6).normalize();
        }
        return;
      }
      t += dt / duration; S.z = t; S.w = Math.sin(Math.PI * clamp(t, 0, 1));
      if (t >= 1) { t = -1; S.w = 0; next = time + lerp(every[0], every[1], r()); }
    },
  };
}

/* =============================================================================
   6. Surfaces & atmosphere
   ============================================================================= */
/**
 * Reflective water plane (sea, lagoon, pond, frozen lake). Reflects skyColor().
 * opts: y, size, waves (0..2), detail (clouds in reflection), shallows (array of [x,z,radius],
 *       max 8 -> turquoise shallows + foam rings), ice (cracked frozen surface),
 *       pool { center:[x,z], radius } -> warm glow pooled under the swarm
 * env keys it reads: surface, shallow, poolAmt   (+ all sky keys, fogColor, fogDensity)
 */
export function createWater(sky, U, Q, { y = -45, size = 6000, waves = 1, detail = Q.reflectDetail, shallows = null, ice = false, pool = { center: [0, 0], radius: 50 } } = {}) {
  const defines = { ...sky.defines };
  if (shallows) defines.WATER_SHALLOWS = '';
  if (ice) defines.WATER_ICE = '';
  const isl = Array.from({ length: 8 }, (_, i) => shallows?.[i] ? V3(...shallows[i]) : V3());
  const uniforms = {
    ...sky.uniforms, uFogDensity: U.uFogDensity,
    uSurface: { value: col('#2c4a5e') }, uShallow: { value: col('#3f9a96') }, uPoolColor: { value: col('#ff9a50') }, uPoolAmt: { value: 0 },
    uWaves: { value: waves }, uDetail: { value: detail }, uIslands: { value: isl }, uIslandCount: { value: shallows ? Math.min(8, shallows.length) : 0 },
    uPoolCenter: { value: new THREE.Vector2(...pool.center) }, uPoolRadius: { value: pool.radius },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, defines,
    vertexShader: `varying vec3 vWorld; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: sky.glsl + /* glsl */`
      uniform vec3 uSurface; uniform vec3 uShallow; uniform vec3 uPoolColor; uniform float uPoolAmt; uniform float uWaves;
      uniform float uDetail; uniform float uFogDensity; uniform vec3 uIslands[8]; uniform int uIslandCount;
      uniform vec2 uPoolCenter; uniform float uPoolRadius;
      varying vec3 vWorld;
      void main(){
        vec2 p = vWorld.xz; float t = uTime;
        float dist = length(cameraPosition - vWorld);
        float atten = 1.0 / (1.0 + dist * 0.006);
        vec2 grad = vec2(0.0);
        vec2 d1 = normalize(vec2(1.0, 0.35)); vec2 d2 = normalize(vec2(-0.4, 1.0)); vec2 d3 = normalize(vec2(0.8, -0.6));
        grad += d1 * cos(dot(d1, p) * 0.06 + t * 0.5) * 0.054;
        grad += d2 * cos(dot(d2, p) * 0.11 + t * 0.7) * 0.05;
        grad += d3 * cos(dot(d3, p) * 0.23 + t * 1.0) * 0.041;
        vec2 q = p * 0.35 + vec2(t * 0.12, -t * 0.08); float e = 0.15; float n0 = vnoise(q);
        grad += vec2(vnoise(q + vec2(e, 0.0)) - n0, vnoise(q + vec2(0.0, e)) - n0) / e * 0.12;
        grad *= atten * uWaves;
#ifdef WATER_ICE
        grad *= 0.15;
#endif
        vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 R = reflect(-V, N); R.y = max(R.y, 0.002); R = normalize(R);
        vec3 refl = skyColor(R, uDetail);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 col = mix(uSurface, refl * 0.85, fres);
#ifdef WATER_ICE
        vec2 c1 = voronoi(p * 0.12); vec2 c2 = voronoi(p * 0.45 + 3.0);
        float crack = max(1.0 - smoothstep(0.0, 0.05, c1.y - c1.x), (1.0 - smoothstep(0.0, 0.04, c2.y - c2.x)) * 0.5);
        col = mix(col, uSurface * 1.6 + 0.03, 0.35);
        col = mix(col, col * 0.45, crack * 0.65 * atten);
#endif
        float s = vnoise(p * 1.3 + vec2(t * 0.9, t * 0.4)) * vnoise(p * 0.7 - vec2(t * 0.3, t * 0.8));
        s = pow(s, 6.0) * 60.0 * atten;
        col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 40.0) * s * uGlowAmt * 0.6;
        col += vec3(0.85, 0.9, 1.0) * pow(max(dot(R, uMoonDir), 0.0), 80.0) * s * uMoonAmt * 0.8;
#ifdef WATER_SHALLOWS
        float sh = 0.0; float foam = 0.0;
        for (int i = 0; i < 8; i++){
          if (i >= uIslandCount) break;
          vec3 il = uIslands[i];
          float dd = length(p - il.xy) - il.z;
          sh = max(sh, 1.0 - smoothstep(0.0, il.z * 0.9 + 6.0, dd));
          foam = max(foam, (1.0 - smoothstep(0.0, 0.9, abs(dd - 0.6 - sin(t * 0.8 + float(i)) * 0.35))) * (0.5 + 0.5 * vnoise(p * 2.5 + t)));
        }
        col = mix(col, uShallow, sh * 0.65 * (1.0 - fres * 0.6));
        col += vec3(0.9, 0.92, 0.95) * foam * 0.5 * atten * (0.4 + uGlowAmt * 0.6);
#endif
        float dc = length(p - uPoolCenter);
        col += uPoolColor * exp(-dc * dc / (uPoolRadius * uPoolRadius)) * uPoolAmt * (0.05 + s * 0.3);
        col = mix(col, uFogColor, fogAmount(uFogDensity * 0.8, dist));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = y;
  return { mesh, uniforms };
}

/** translucent mist banks (fbm alpha), faded near and far. */
export function createMist(sky, U, Q, { heights = [-34, -24], opacity = .28, size = 2400 } = {}) {
  const uniforms = { uTime: U.uTime, uFogColor: U.uFogColor, uSkyHorizon: sky.uniforms.uSkyHorizon, uOpacity: { value: opacity } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `varying vec3 vWorld; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: glslNoise(Q.fbm) + /* glsl */`
      uniform vec3 uFogColor; uniform vec3 uSkyHorizon; uniform float uTime; uniform float uOpacity; varying vec3 vWorld;
      void main(){
        vec2 p = vWorld.xz * 0.008 + vec2(uTime * 0.006, uTime * 0.003) + vWorld.y * 0.13;
        float a = smoothstep(0.42, 0.8, fbm(p) * 0.7 + fbm(p * 2.7 - uTime * 0.01) * 0.4) * uOpacity;
        float dist = length(vWorld - cameraPosition);
        a *= smoothstep(10.0, 70.0, dist) * (1.0 - smoothstep(700.0, 1150.0, dist));
        gl_FragColor = vec4(mix(uFogColor, uSkyHorizon, 0.35), a);
      }`,
  });
  const group = new THREE.Group();
  heights.slice(0, Q.mist).forEach(h => { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat); m.rotation.x = -Math.PI / 2; m.position.y = h; group.add(m); });
  return { group, uniforms };
}

/** flat-shaded heightfield ground (dunes, seabed, snowfield, meadow). */
export function createHeightfield({ size = 400, seg = 110, center = [0, 0, 0], height, color, material }) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i) + center[0], p.getZ(i) + center[2]));
  const geo = g.toNonIndexed(); geo.computeVertexNormals();
  const pos = geo.attributes.position, nrm = geo.attributes.normal, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 + center[0];
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3 + center[2];
    color(x, y, z, nrm.getY(i), c);
    for (let k = 0; k < 3; k++) cols.set([c.r, c.g, c.b], (i + k) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mesh = new THREE.Mesh(geo, material || new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .95 }));
  mesh.position.set(center[0], center[1], center[2]);
  return { mesh, heightAt: (x, z) => center[1] + height(x, z) };
}

/** a big planet / moon with latitude bands, day/night terminator and an atmosphere rim. */
export function createPlanet(sky, U, Q, { radius = 120, position = [0, -180, -260], colors = ['#b98a7a', '#7d5d8a', '#e3b090'], rim = '#f2a88a', bands = 9 } = {}) {
  const uniforms = {
    uTime: U.uTime, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity, uSunDir: sky.uniforms.uSunDir,
    uA: { value: col(colors[0]) }, uB: { value: col(colors[1]) }, uC: { value: col(colors[2]) }, uRim: { value: col(rim) }, uBands: { value: bands }, uNight: { value: col('#0b0f24') },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 vN; varying vec3 vL; varying vec3 vW; void main(){ vL = normalize(position); vN = normalize(mat3(modelMatrix) * normal); vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: glslNoise(Q.fbm) + /* glsl */`
      uniform float uTime; uniform vec3 uSunDir; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uRim; uniform vec3 uNight; uniform float uBands;
      uniform vec3 uFogColor; uniform float uFogDensity;
      varying vec3 vN; varying vec3 vL; varying vec3 vW;
      void main(){
        float lat = vL.y;
        float w = fbm(vec2(atan(vL.z, vL.x) * 1.5 + uTime * 0.01, lat * 6.0)) - 0.5;
        float b = sin((lat + w * 0.18) * uBands * 3.14159) * 0.5 + 0.5;
        vec3 base = mix(mix(uA, uB, b), uC, smoothstep(0.55, 0.9, fbm(vec2(lat * 18.0, w * 4.0))));
        vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        float lam = dot(N, uSunDir);
        vec3 c = mix(uNight, base, smoothstep(-0.15, 0.35, lam));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        c += uRim * fres * (0.25 + 0.9 * smoothstep(-0.3, 0.6, lam));
        c = mix(c, uFogColor, fogAmount(uFogDensity * 0.35, length(cameraPosition - vW)));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), mat);
  mesh.position.set(...position);
  return { mesh, uniforms };
}

/**
 * Projected light pattern added to any MeshStandardMaterial: 'caustics' (underwater)
 * or 'dapple' (sun through leaves). amount/color are uniform objects you can drive from env.
 */
export function addLightPattern(mat, U, Q, { type = 'caustics', scale = .35, amount = { value: 1 }, color = { value: col('#bfe8ff') } } = {}) {
  const prev = mat.onBeforeCompile;
  const fn = type === 'caustics'
    ? `float lightPattern(vec3 w){ vec2 p = w.xz * ${scale.toFixed(3)} + vec2(uTime * 0.05, uTime * 0.03);
         vec2 a = voronoi(p); vec2 b = voronoi(p * 1.3 + vec2(3.1, uTime * 0.07));
         return (pow(1.0 - smoothstep(0.0, 0.25, a.y - a.x), 3.0) + pow(1.0 - smoothstep(0.0, 0.25, b.y - b.x), 3.0)) * 0.5; }`
    : `float lightPattern(vec3 w){ vec2 p = w.xz * ${scale.toFixed(3)} + uTime * 0.02; return smoothstep(0.55, 0.72, fbm(p)); }`;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uTime = U.uTime; sh.uniforms.uPatAmt = amount; sh.uniforms.uPatColor = color;
    sh.vertexShader = 'varying vec3 vPatW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 patW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        patW = instanceMatrix * patW;
      #endif
      vPatW = (modelMatrix * patW).xyz;`);
    sh.fragmentShader = 'uniform float uTime; uniform float uPatAmt; uniform vec3 uPatColor; varying vec3 vPatW;\n' + glslNoise(Q.fbm) + fn + '\n' +
      sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      float patUp = abs(normalize(cross(dFdx(vPatW), dFdy(vPatW))).y);
      float patFar = 1.0 - smoothstep(25.0, 80.0, length(vPatW - cameraPosition));   // fade out before it aliases
      gl_FragColor.rgb += uPatColor * lightPattern(vPatW) * uPatAmt * patUp * patFar;`);
  };
  const key = (mat.customProgramCacheKey?.() || '') + '|pattern:' + type + scale;
  mat.customProgramCacheKey = () => key;
  return mat;
}

/* =============================================================================
   7. Lights helper: hemisphere + key + fill. Create ALL lights at boot.
   env keys: hemiSky, hemiGround, hemiInt, keyColor, keyInt, keyDir (or derived from sunDir/moonDir)
   ============================================================================= */
export function createLights(scene) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x333355, 1);
  const key = new THREE.DirectionalLight(0xffffff, 2);
  const fill = new THREE.DirectionalLight(0xffffff, .4);
  scene.add(hemi, key, fill);
  const dir = V3();
  return {
    hemi, key, fill,
    apply(env, keyDir) {
      if (env.hemiSky) { hemi.color.copy(env.hemiSky); hemi.groundColor.copy(env.hemiGround); hemi.intensity = env.hemiInt; }
      dir.copy(keyDir); key.position.copy(dir).multiplyScalar(100);
      if (env.keyColor) { key.color.copy(env.keyColor); key.intensity = env.keyInt; }
      fill.position.set(-dir.x, .5, -dir.z).multiplyScalar(100);
      if (env.skyMid) fill.color.copy(env.skyMid);
      fill.intensity = .35 + (env.hemiInt || 1) * .25;
    },
  };
}

/* =============================================================================
   8. Hero terrain: the "ring stack" generator + profiles
   A profile is: centre height, a list of rings [normRadius, height(xR), colourKey, radialJitter, verticalJitter],
   how many rings form the walkable top surface, and an optional tip (spike) or flat bottom.
   colours: { key: THREE.Color | THREE.Color[] (patchy mix) }
   ============================================================================= */
export const PROFILES = {
  /** grassy dome, overhanging lip, rocky underside tapering to a jagged point */
  floatingIsland: { center: .13, surface: 3, tip: -1.9, tipKey: 'rockC', spikes: [3, 5], spikeKey: 'rockC',
    rings: [[.45, .11, 'top', .015, .03], [.8, .06, 'top', .02, .03], [1, 0, 'edge', .02, .02], [1.04, -.13, 'lip', .05, .05], [.9, -.4, 'rockA', .1, .1], [.66, -.8, 'rockB', .14, .14], [.38, -1.25, 'rockC', .18, .16]] },
  /** lumpy rock, rough on all sides (space, cave ceilings) */
  asteroid: { center: .55, surface: 2, tip: -.95, tipKey: 'rockC', spikes: [1, 3], spikeKey: 'rockC',
    rings: [[.4, .5, 'top', .12, .1], [.75, .32, 'top', .12, .1], [1, 0, 'rockA', .1, .12], [.8, -.4, 'rockB', .14, .14], [.45, -.72, 'rockC', .16, .14]] },
  /** flat top, banded cliffs (desert mesas, canyon pillars) */
  mesa: { center: 0, surface: 2, tip: -1.8, tipKey: 'band4', spikes: [2, 4], spikeKey: 'band4',
    rings: [[.6, 0, 'top', .01, .01], [.95, 0, 'top', .01, .01], [1, -.06, 'band1', .02, .02], [1.02, -.25, 'band2', .03, .04], [.98, -.45, 'band3', .04, .04], [1, -.65, 'band4', .05, .05], [.8, -.95, 'band2', .1, .1], [.45, -1.3, 'band3', .15, .12]] },
  /** rounded hill / coral mound / snow drift sitting on the ground (flat bottom) */
  mound: { center: .9, surface: 3, tip: null, bottom: 0,
    rings: [[.35, .82, 'top', .04, .05], [.65, .6, 'top', .05, .06], [.88, .32, 'side', .06, .06], [1, 0, 'base', .05, .03]] },
  /** stepped terraces on a floating base (gardens, rice terraces, temples) */
  terrace: { center: .22, surface: 5, tip: -1.9, tipKey: 'rockC', spikes: [2, 4], spikeKey: 'rockC',
    rings: [[.35, .22, 'top', .005, .005], [.4, .12, 'step', .005, .005], [.62, .12, 'top', .01, .005], [.67, .03, 'step', .01, .005], [.95, .03, 'top', .015, .005],
            [1, -.05, 'edge', .02, .02], [1.03, -.15, 'lip', .05, .05], [.88, -.45, 'rockA', .1, .1], [.6, -.85, 'rockB', .14, .14], [.32, -1.3, 'rockC', .18, .16]] },
};

export function radiusFn(R, s) {
  const a = s * 6.28, b = s * 13.1, c = s * 27.7;
  return th => R * (1 + .14 * Math.sin(3 * th + a) + .08 * Math.sin(5 * th + b) + .05 * Math.sin(7 * th + c));
}

export function ringStack(R, seed, profile, colors, { segments = 14 } = {}) {
  const r = makeRng(seed * 7919 + 13);
  const rf = radiusFn(R, seed), S = segments;
  const rings = profile.rings.map(([rn, y, key, jr, jy], ri) => {
    const out = [];
    for (let i = 0; i < S; i++) {
      const th = (i + (ri % 2) * .5) / S * TAU, rad = rf(th) * rn * (1 + r.jitter(jr));
      out.push([Math.cos(th) * rad, y * R + r.jitter(jy) * R * .6, Math.sin(th) * rad]);
    }
    out.key = key; return out;
  });
  const center = [0, profile.center * R + r.jitter(.01) * R, 0];
  const tip = profile.tip != null ? [r.jitter(.15) * R, profile.tip * R * (.9 + r() * .3), r.jitter(.15) * R] : null;
  const bottom = [0, (profile.bottom ?? 0) * R, 0];
  const lowY = tip ? tip[1] : bottom[1];
  const ref = [0, (center[1] + lowY) / 2, 0];
  const pos = [], cols = [], c = new THREE.Color(), fallback = col('#777777');
  const colourFor = (key, cx, cz) => {
    const v = colors[key] || fallback;
    if (Array.isArray(v)) {
      const n = .5 + .5 * Math.sin(cx * .55 + seed) * Math.cos(cz * .5 - seed * 2), m = .5 + .5 * Math.sin(cx * .23 - cz * .31 + seed * 3);
      c.copy(v[0]); if (v[1]) c.lerp(v[1], n * .8); if (v[2]) c.lerp(v[2], m * .55);
    } else c.copy(v);
    return c;
  };
  function tri(a, b, d, key, rp = ref) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (a[0] + b[0] + d[0]) / 3, cy = (a[1] + b[1] + d[1]) / 3, cz = (a[2] + b[2] + d[2]) / 3;
    const ry = rp[1] === null ? 0 : cy - rp[1];
    if (nx * (cx - rp[0]) + ny * ry + nz * (cz - rp[2]) < 0) { const t = b; b = d; d = t; }
    pos.push(...a, ...b, ...d);
    colourFor(key, cx, cz);
    const k = 1 + (r() - .5) * .14;
    for (let i = 0; i < 3; i++) cols.push(c.r * k, c.g * k, c.b * k);
  }
  for (let i = 0; i < S; i++) tri(center, rings[0][i], rings[0][(i + 1) % S], rings[0].key);
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1];
    for (let i = 0; i < S; i++) { const i1 = (i + 1) % S; tri(A[i], B[i], B[i1], A.key); tri(A[i], B[i1], A[i1], A.key); }
  }
  const last = rings[rings.length - 1];
  for (let i = 0; i < S; i++) tri(last[i], tip || bottom, last[(i + 1) % S], tip ? profile.tipKey : last.key);
  if (tip && profile.spikes) {
    const n = profile.spikes[0] + Math.floor(r() * (profile.spikes[1] - profile.spikes[0] + 1));
    const anchorY = rings[Math.max(0, rings.length - 2)][0][1];
    const depthK = Math.abs(profile.tip) / 1.9;
    for (let s = 0; s < n; s++) {
      const th = r() * TAU, rn = .35 + r() * .3;
      const bx = Math.cos(th) * rf(th) * rn, bz = Math.sin(th) * rf(th) * rn, by = anchorY + r.jitter(.1) * R;
      const br = (.12 + r() * .12) * R, len = (.45 + r() * .8) * R * depthK;
      const base = [];
      for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + r() * .3; base.push([bx + Math.cos(a) * br, by + r.jitter(.05) * R, bz + Math.sin(a) * br]); }
      const t2 = [bx + r.jitter(.08) * R, by - len, bz + r.jitter(.08) * R];
      for (let i = 0; i < 5; i++) tri(base[i], base[(i + 1) % 5], t2, profile.spikeKey, [bx, null, bz]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geometry.computeVertexNormals();
  // walkable surface height (centre + first `surface` rings), piecewise linear in normalised radius
  const prof = [[0, profile.center], ...profile.rings.slice(0, profile.surface).map(([rn, y]) => [rn, y])];
  const topY = (lx, lz) => {
    const rn = Math.hypot(lx, lz) / rf(Math.atan2(lz, lx));
    for (let i = 1; i < prof.length; i++) if (rn <= prof[i][0]) return lerp(prof[i - 1][1], prof[i][1], (rn - prof[i - 1][0]) / (prof[i][0] - prof[i - 1][0])) * R;
    return prof[prof.length - 1][1] * R;
  };
  return { geometry, rf, topY, R };
}

/** a shared flat-shaded vertex-colour material for terrain */
export const terrainMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .93, metalness: 0 });

/** place a ringStack in a parent and attach handy helpers (world-space top height, edge points) */
export function placeLandmass(parent, rs, material, pos) {
  const mesh = new THREE.Mesh(rs.geometry, material); mesh.position.set(...pos); parent.add(mesh);
  return {
    mesh, R: rs.R, pos,
    top: (x, z) => pos[1] + rs.topY(x - pos[0], z - pos[2]),
    edge: (ang, rn = .88) => V3(pos[0] + Math.cos(ang) * rs.rf(ang) * rn, pos[1] + rs.topY(Math.cos(ang) * rs.rf(ang) * rn, Math.sin(ang) * rs.rf(ang) * rn), pos[2] + Math.sin(ang) * rs.rf(ang) * rn),
    randomPoint: (rng, maxRn = .78) => { const a = rng() * TAU, rn = Math.sqrt(rng()) * maxRn; return [pos[0] + Math.cos(a) * rs.rf(a) * rn, pos[2] + Math.sin(a) * rs.rf(a) * rn]; },
  };
}

/** rejection-sampled placement with exclusion zones */
export function createOccupancy() {
  const zones = [];
  return { add: (x, z, r) => zones.push([x, z, r]), free: (x, z, r) => zones.every(([ox, oz, or]) => Math.hypot(x - ox, z - oz) > or + r) };
}

/* =============================================================================
   9. Instanced props
   props.add(type, matrix, color) then props.build(parent).
   types: trunk, foliage, pine, frond, palmTrunk, crystal, kelp, tube, brain, stone, box, plank, post
   ============================================================================= */
const _GEO = {};
const geo = (name, make) => _GEO[name] || (_GEO[name] = make());
function bent(g, k, wob = .06) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + k * y * y); p.setZ(i, p.getZ(i) + wob * Math.sin(y * 3)); } g.computeVertexNormals(); return g; }
const PROP_GEOMETRY = {
  trunk: () => geo('trunk', () => { const g = new THREE.CylinderGeometry(.05, .1, 1, 5, 4); g.translate(0, .5, 0); return bent(g, .18); }),
  foliage: () => geo('foliage', () => new THREE.IcosahedronGeometry(1, 0)),
  pine: () => geo('pine', () => { const g = new THREE.ConeGeometry(.55, 1.3, 6); g.translate(0, .65, 0); return g; }),
  palmTrunk: () => geo('palmTrunk', () => { const g = new THREE.CylinderGeometry(.045, .09, 1, 6, 8); g.translate(0, .5, 0); return bent(g, .35, 0); }),
  frond: () => geo('frond', () => {         // drooping leaf strip along +x
    const n = 7, pos = [], idx = [];
    for (let i = 0; i <= n; i++) { const x = i / n, w = .16 * Math.sin(Math.PI * Math.min(x * 1.1, 1)) + .015, y = -.5 * x * x; pos.push(x, y, -w, x, y + .03, w); }
    for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }),
  crystal: () => geo('crystal', () => new THREE.OctahedronGeometry(1, 0)),
  kelp: () => geo('kelp', () => { const g = new THREE.CylinderGeometry(.04, .07, 1, 5, 10); g.translate(0, .5, 0); return g; }),
  tube: () => geo('tube', () => { const g = new THREE.CylinderGeometry(.14, .18, 1, 7); g.translate(0, .5, 0); return g; }),
  brain: () => geo('brain', () => new THREE.IcosahedronGeometry(1, 1)),
  stone: () => geo('stone', () => new THREE.DodecahedronGeometry(1, 0)),
  box: () => geo('box', () => new THREE.BoxGeometry(1, 1, 1)),
  plank: () => geo('box', () => new THREE.BoxGeometry(1, 1, 1)),
  post: () => geo('post', () => { const g = new THREE.CylinderGeometry(.03, .03, 1, 4); g.translate(0, .5, 0); return g; }),
};

/** wind / current sway for instanced vegetation. amp in local units; k grows with height. */
export function addSway(mat, U, amp = .035, { yOffset = 1, speed = 1 } = {}) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz; float k = position.y + ${yOffset.toFixed(2)};
        transformed.x += sin(uTime * ${(0.9 * speed).toFixed(3)} + ip.x * 0.6 + ip.z * 0.4) * ${amp.toFixed(4)} * k;
        transformed.z += cos(uTime * ${(0.7 * speed).toFixed(3)} + ip.z * 0.5) * ${(amp * .7).toFixed(4)} * k;
      #endif`);
  };
  const key = (mat.customProgramCacheKey?.() || '') + `|sway:${amp}:${yOffset}:${speed}`;
  mat.customProgramCacheKey = () => key;   // different amps must not share a cached program
  return mat;
}

export class Props {
  constructor(U, { glowStrength = 1.6 } = {}) {
    const std = (o = {}) => new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: .92, ...o });
    this.materials = {
      trunk: std({ roughness: 1 }), foliage: addSway(std(), U, .035), pine: addSway(std(), U, .025), frond: addSway(std({ side: THREE.DoubleSide }), U, .05, { yOffset: .6 }),
      palmTrunk: std(), crystal: new THREE.MeshBasicMaterial({ color: new THREE.Color(glowStrength, glowStrength, glowStrength) }),
      kelp: addSway(std(), U, .12, { yOffset: 0, speed: .6 }), tube: std(), brain: std(), stone: std({ roughness: .95 }), box: std({ roughness: .95 }), plank: std({ roughness: 1 }), post: std({ roughness: 1 }),
    };
    this.batches = new Map();
  }
  add(type, matrix, color) {
    if (!this.batches.has(type)) this.batches.set(type, { m: [], c: [] });
    const b = this.batches.get(type); b.m.push(matrix.clone()); b.c.push(color ? color.clone() : new THREE.Color(1, 1, 1));
  }
  build(parent) {
    const out = {};
    for (const [type, b] of this.batches) {
      const im = new THREE.InstancedMesh(PROP_GEOMETRY[type](), this.materials[type], b.m.length);
      b.m.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, b.c[i]); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere(); parent.add(im); out[type] = im;
    }
    return out;
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = V3(), _p = V3();
/**
 * kinds: crooked | pine | snowPine | palm | crystal | kelp | tube | brain | boulder
 * pal: { trunk, foliage:[Color], accent:[Color], accentChance, snow, crystal:[Color], coral:[Color] }
 */
export function plant(props, kind, x, y, z, h, r, pal = {}) {
  const pickC = arr => r.pick(arr).clone().multiplyScalar(r.range(.88, 1.1));
  if (kind === 'crooked' || kind === 'pine' || kind === 'snowPine') {
    const pine = kind !== 'crooked';
    _e.set(r.range(-.12, .12), r() * TAU, r.range(-.12, .12)); _q.setFromEuler(_e);
    _m.compose(_p.set(x, y - .08, z), _q, _s.set(h * .9, h * (pine ? .55 : 1), h * .9));
    props.add('trunk', _m, pal.trunk); const tm = _m.clone();
    if (pine) {
      const tiers = kind === 'snowPine' ? [[.2, .9], [.5, .7], [.8, .48]] : [[.25, .85], [.62, .62]];
      const base = pickC(pal.foliage);
      tiers.forEach(([t, sc], i) => {
        const top = V3(.18 * t * t, t, 0).applyMatrix4(tm);
        _e.set(r.range(-.05, .05), r() * TAU, r.range(-.05, .05)); _q.setFromEuler(_e);
        const c = kind === 'snowPine' ? base.clone().lerp(pal.snow, .35 + i * .25) : base;
        _m.compose(top, _q, _s.set(h * sc, h * sc * 1.1, h * sc)); props.add('pine', _m, c);
      });
      return;
    }
    const top = V3(.18, 1, .06 * Math.sin(3)).applyMatrix4(tm);
    const accent = pal.accent && r() < (pal.accentChance ?? .12);
    const c = accent ? pickC(pal.accent) : pickC(pal.foliage);
    const blobs = r() < .45 ? 2 : 1;
    for (let b = 0; b < blobs; b++) {
      const cs = h * r.range(.38, .55) * (b ? .7 : 1);
      _e.set(r() * TAU, r() * TAU, r() * TAU); _q.setFromEuler(_e);
      const off = b ? V3(r.range(-.4, .4) * h, -.25 * h, r.range(-.4, .4) * h) : V3(0, cs * .3, 0);
      _m.compose(top.clone().add(off), _q, _s.set(cs, cs * r.range(.7, .92), cs)); props.add('foliage', _m, c.clone().multiplyScalar(r.range(.9, 1.08)));
    }
  } else if (kind === 'palm') {
    const yaw = r() * TAU;
    _e.set(0, yaw, r.range(-.08, .08)); _q.setFromEuler(_e);
    _m.compose(_p.set(x, y - .05, z), _q, _s.set(h, h, h)); props.add('palmTrunk', _m, pal.trunk); const tm = _m.clone();
    const top = V3(.35, 1, 0).applyMatrix4(tm), n = 7, c = pickC(pal.foliage);
    for (let i = 0; i < n; i++) {
      _e.set(r.range(-.15, .15), i / n * TAU + r.range(-.2, .2), r.range(.15, .45), 'YXZ'); _q.setFromEuler(_e);
      _m.compose(top, _q, _s.setScalar(h * r.range(.5, .65))); props.add('frond', _m, c.clone().multiplyScalar(r.range(.85, 1.1)));
    }
  } else if (kind === 'crystal') {
    const n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      _e.set(r.range(-.4, .4), r() * TAU, r.range(-.4, .4)); _q.setFromEuler(_e);
      const s = h * r.range(.12, .22);
      _m.compose(_p.set(x + r.range(-.3, .3) * h, y + s, z + r.range(-.3, .3) * h), _q, _s.set(s, s * r.range(1.8, 3.2), s)); props.add('crystal', _m, pickC(pal.crystal));
    }
  } else if (kind === 'kelp') {
    _e.set(r.range(-.1, .1), r() * TAU, r.range(-.1, .1)); _q.setFromEuler(_e);
    _m.compose(_p.set(x, y - .1, z), _q, _s.set(h * 2.4, h * r.range(3, 6), h * 2.4)); props.add('kelp', _m, pickC(pal.foliage));
  } else if (kind === 'tube') {
    const n = 3 + Math.floor(r() * 4), c = pickC(pal.coral);
    for (let i = 0; i < n; i++) {
      _e.set(r.range(-.35, .35), 0, r.range(-.35, .35)); _q.setFromEuler(_e);
      _m.compose(_p.set(x + r.range(-.35, .35) * h, y - .05, z + r.range(-.35, .35) * h), _q, _s.set(h * .8, h * r.range(.6, 1.4), h * .8)); props.add('tube', _m, c.clone().multiplyScalar(r.range(.85, 1.1)));
    }
  } else if (kind === 'brain' || kind === 'boulder') {
    _e.set(r() * TAU, r() * TAU, r() * TAU); _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(h, h * r.range(.55, .8), h * r.range(.8, 1.1)));
    props.add(kind === 'brain' ? 'brain' : 'stone', _m, kind === 'brain' ? pickC(pal.coral) : (pal.stone || col('#857476')).clone().multiplyScalar(r.range(.8, 1.1)));
  }
}

/* =============================================================================
   10. Emissive "glow" registry: windows, lamps, bulbs — brightness follows the story
   ============================================================================= */
export function createGlows() {
  const list = [];
  return {
    material(hex = '#ffb46a', kind = 'warm') { const m = new THREE.MeshBasicMaterial({ color: hex }); list.push({ m, base: col(hex), kind }); return m; },
    update(fn) { for (const g of list) g.m.color.copy(g.base).multiplyScalar(fn(g.kind)); },
  };
}
export const prim = {
  /** add one primitive mesh to a parent */
  add(geo, mat, parent, x, y, z, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m; },
  /** cached flat-shaded standard material per hex */
  mat: (() => { const c = new Map(); return hex => c.get(hex) || (c.set(hex, new THREE.MeshStandardMaterial({ color: hex, flatShading: true, roughness: .9 })), c.get(hex)); })(),
};

/* =============================================================================
   11. Connectors: sagging rope bridge, glowing tether
   ============================================================================= */
/** returns { ropes: Mesh[], bulbs: Vector3[] }; planks/posts go into props */
export function ropeBridge(props, parent, a, b, r, { ropeMaterial, wood = col('#8a6450'), rope = col('#6b5446'), bulbsAt = [.3, .55, .8] } = {}) {
  const up = V3(0, 1, 0), len = a.distanceTo(b), sag = len * .09 + .3;
  const P = (t, lift = 0, k = 1) => V3().lerpVectors(a, b, t).add(V3(0, lift - sag * k * 4 * t * (1 - t), 0));
  const side = V3().subVectors(b, a).setY(0).normalize().cross(up).normalize();
  const n = Math.max(6, Math.floor(len / .42));
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n;
    if (i > 1 && i < n - 2 && r() < .05) continue;
    const p = P(t), T = P(Math.min(t + .01, 1)).sub(P(Math.max(t - .01, 0))).normalize();
    const S = V3().crossVectors(T, up).normalize(), Uu = V3().crossVectors(S, T).normalize();
    _m.makeBasis(S, Uu, T).scale(_s.set(1 + r.range(-.06, .04), .06, .3)).setPosition(p.x, p.y, p.z);
    props.add('plank', _m, wood.clone().multiplyScalar(r.range(.75, 1.1)));
    if (i % 3 === 0) for (const sd of [-1, 1]) {
      const p0 = P(t, .02).addScaledVector(side, sd * .5), p1 = P(t, .75, .85).addScaledVector(side, sd * .52);
      const dir = p1.clone().sub(p0), l = dir.length(); _q.setFromUnitVectors(up, dir.normalize());
      _m.compose(p0, _q, _s.set(.35, l, .35)); props.add('post', _m, rope);
    }
  }
  const ropes = [];
  const mat = ropeMaterial || new THREE.MeshStandardMaterial({ color: '#6b5446', roughness: 1 });
  for (const sd of [-1, 1]) for (const [lift, k, off] of [[.75, .85, .52], [.02, 1, .5]]) {
    const pts = []; for (let i = 0; i <= 14; i++) pts.push(P(i / 14, lift, k).addScaledVector(side, sd * off));
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, .022, 4, false), mat); parent.add(m); ropes.push(m);
  }
  for (const [t, sd] of [[0, -1], [0, 1], [1, -1], [1, 1]]) { _m.compose(P(t, -.1).addScaledVector(side, sd * .55), _q.identity(), _s.set(1.4, 1, 1.4)); props.add('post', _m, rope.clone().multiplyScalar(.85)); }
  const bulbs = bulbsAt.map((t, i) => P(t, .75, .85).addScaledVector(side, (i % 2 ? 1 : -1) * .52).add(V3(0, -.24, 0)));
  return { ropes, bulbs };
}
/** instanced glowing bulbs at positions */
export function bulbs(parent, positions, material, size = .1) {
  const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(size, 0), material, positions.length);
  positions.forEach((p, i) => { _m.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(i, _m); });
  parent.add(im); return im;
}
/** a glowing sagging tether with light pulses travelling along it (space cables, vines of light, power lines) */
export function tether(U, a, b, { color = '#9fd8ff', sag = .08, radius = .05, intensity = { value: 1 } } = {}) {
  const len = a.distanceTo(b), pts = [];
  for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push(V3().lerpVectors(a, b, t).add(V3(0, -len * sag * 4 * t * (1 - t), 0))); }
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uColor: { value: col(color) }, uI: intensity }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uI; varying vec2 vUv;
      void main(){ float pulse = smoothstep(0.96, 1.0, fract(vUv.x * 2.0 - uTime * 0.25));
        gl_FragColor = vec4(uColor * (0.5 + pulse * 3.0) * uI, 0.35 + pulse * 0.65); }`,
  });
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, radius, 5, false), mat);
}

/* =============================================================================
   12. SWARM — hundreds of glowing/living things animated entirely on the GPU
   motion: 'rise' (lanterns, embers, jellies) | 'fall' (petals, big snowflakes, leaves)
           'orbit' (satellites, seeds around a centre) | 'float' (candle boats drifting outward on water)
           'pulse' (jellyfish: rise with a breathing bell)
   body:   'lantern' (paper sky lantern) | 'jelly' (translucent bell) | 'petal' (lit tumbling quad)
           'orb' (glowing low-poly sphere)
   spawn(i, r) => { x, y, z, speed, scale, color: THREE.Color }
   env keys it reads (via syncUniforms on swarm.uniforms): swarm -> uIntensity is set by you, population -> uPopulation
   ============================================================================= */
const SWARM_MOTION = /* glsl */`
uniform float uTime; uniform float uRange; uniform float uPopulation; uniform float uMotion; uniform float uPointerStrength;
uniform vec3 uPointerOrigin; uniform vec3 uPointerDir; uniform vec3 uCenter; uniform vec2 uWind; uniform vec2 uFadeNear; uniform float uSurfaceY;
attribute vec3 aSpawn; attribute vec4 aParams; attribute vec3 aColor;
varying float vFade; varying vec3 vColor; varying float vSeed; varying float vPulse;
vec3 swarmCenter(out float fade, out float life){
  float seed = aParams.w; float speed = aParams.x;
  life = fract(aParams.y + uTime * speed / uRange);
  vec3 c = aSpawn; vPulse = 0.5;
#if defined(SWARM_RISE)
  c.y += life * uRange;
  c.x += sin(uTime * 0.35 + seed * 40.0) * 0.7 * life * uMotion + uWind.x * life * life * 26.0;
  c.z += cos(uTime * 0.27 + seed * 23.0) * 0.6 * life * uMotion + uWind.y * life * life * 26.0;
  c.y += sin(uTime * 0.8 + seed * 12.0) * 0.15 * uMotion;
#elif defined(SWARM_FALL)
  c.y -= life * uRange;
  c.x += sin(uTime * 0.6 + seed * 30.0) * 0.9 * uMotion + uWind.x * life * uRange * 0.3;
  c.z += cos(uTime * 0.5 + seed * 17.0) * 0.9 * uMotion + uWind.y * life * uRange * 0.3;
#elif defined(SWARM_ORBIT)
  vec2 rel = aSpawn.xz - uCenter.xz; float rad = max(length(rel), 1.0);
  float ang = atan(rel.y, rel.x) + uTime * speed / rad;
  c = vec3(uCenter.x + cos(ang) * rad, aSpawn.y + sin(ang * 2.0 + seed * 6.28) * 1.2 * uMotion, uCenter.z + sin(ang) * rad);
  life = 0.5;
#elif defined(SWARM_FLOAT)
  vec2 rel = aSpawn.xz - uCenter.xz; float a0 = atan(rel.y, rel.x);
  float rad = length(rel) + life * uRange; float ang = a0 + life * 0.6 * sign(seed - 0.5);
  c = vec3(uCenter.x + cos(ang) * rad, uSurfaceY + sin(uTime * 1.1 + seed * 20.0) * 0.06, uCenter.z + sin(ang) * rad);
#elif defined(SWARM_PULSE)
  float ph = uTime * (0.9 + seed * 0.6) + seed * 20.0;
  vPulse = 0.5 + 0.5 * sin(ph);
  c.y += life * uRange + sin(ph) * 0.25;
  c.x += sin(uTime * 0.2 + seed * 30.0) * 1.2 * life * uMotion;
  c.z += cos(uTime * 0.17 + seed * 11.0) * 1.2 * life * uMotion;
#endif
  vec3 rel3 = c - uPointerOrigin; float tp = max(dot(rel3, uPointerDir), 0.0);
  vec3 away = rel3 - uPointerDir * tp;
  c += normalize(away + vec3(0.0, 1e-3, 0.0)) * uPointerStrength * 2.6 * exp(-dot(away, away) / 7.0) * smoothstep(2.0, 8.0, tp);
  float vis = smoothstep(seed - 0.06, seed, uPopulation);
#if defined(SWARM_ORBIT)
  fade = vis;
#else
  fade = smoothstep(0.0, 0.06, life) * (1.0 - smoothstep(0.82, 1.0, life)) * vis;
#endif
  fade *= smoothstep(uFadeNear.x, uFadeNear.y, length(c - cameraPosition));   // never smother the camera
  return c;
}
`;
/** paper-lantern shading, reusable for any "paper" glowing object */
export const GLSL_LANTERN_SHADE = /* glsl */`
vec3 lanternShade(vec2 uv, vec3 base, vec3 n, vec3 v, float seed, float t){
  float y = uv.y;
  float glow = mix(2.0, 0.55, smoothstep(0.0, 1.0, y));
  float r = fract(uv.x * 6.0); r = min(r, 1.0 - r);
  float ribs = 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.05, r));
  float band = 1.0 - 0.35 * smoothstep(0.86, 0.94, y);
  float rim = 1.0 + 0.8 * (1.0 - smoothstep(0.0, 0.06, y));
  float flick = 0.86 + 0.14 * sin(t * 6.3 + seed * 50.0) * sin(t * 2.1 + seed * 21.0);
  float inner = gl_FrontFacing ? 1.0 : 1.3;
  float edge = 0.6 + 0.4 * abs(dot(normalize(n), normalize(v)));
  return base * glow * ribs * band * rim * flick * inner * edge;
}
`;
const BODY_GEOMETRY = {
  lantern: () => new THREE.CylinderGeometry(.27, .21, .56, 10, 1, true),
  jelly: () => new THREE.SphereGeometry(.5, 14, 7, 0, TAU, 0, Math.PI * .5),
  petal: () => new THREE.PlaneGeometry(.3, .2),
  orb: () => new THREE.IcosahedronGeometry(.2, 1),
};

export function createSwarm(U, { count = 500, spawn, motion = 'rise', body = 'lantern', halo = true, range = 110, center = [0, 0, 0], surfaceY = 0,
  wind = [.05, -.03], fadeNear = [2.5, 8], haloSize = 8, haloStrength = .42, light = null } = {}) {
  const N = count, r = makeRng(4242);
  const spawnA = new Float32Array(N * 3), params = new Float32Array(N * 4), colors = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const s = spawn(i, r);
    spawnA.set([s.x, s.y, s.z], i * 3); params.set([s.speed ?? .6, r(), s.scale ?? 1, r()], i * 4); colors.set([s.color.r, s.color.g, s.color.b], i * 3);
  }
  const uniforms = {
    uTime: U.uTime, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity, uPR: U.uPR,
    uRange: { value: range }, uPopulation: { value: 1 }, uMotion: { value: 1 }, uIntensity: { value: 1 },
    uPointerStrength: { value: 0 }, uPointerOrigin: { value: V3() }, uPointerDir: { value: V3(0, 0, -1) },
    uCenter: { value: V3(...center) }, uWind: { value: new THREE.Vector2(...wind) }, uFadeNear: { value: new THREE.Vector2(...fadeNear) },
    uSurfaceY: { value: surfaceY }, uSize: { value: haloSize }, uHalo: { value: haloStrength },
    uLightDir: { value: light?.dir || V3(0, 1, 0) }, uLightColor: { value: light?.color || col('#ffffff') }, uAmbient: { value: light?.ambient || col('#555566') },
  };
  const defines = { ['SWARM_' + motion.toUpperCase()]: '', ['BODY_' + body.toUpperCase()]: '' };
  const group = new THREE.Group();

  const base = BODY_GEOMETRY[body]();
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, base.attributes[k]);
  g.setAttribute('aSpawn', new THREE.InstancedBufferAttribute(spawnA, 3));
  g.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));
  g.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
  g.instanceCount = N;
  const additive = body === 'jelly';
  const mat = new THREE.ShaderMaterial({
    uniforms, defines, side: THREE.DoubleSide,
    transparent: additive, depthWrite: !additive, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: SWARM_MOTION + /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vFogDepth;
      void main(){
        float fade, life; vec3 c = swarmCenter(fade, life);
        float seed = aParams.w;
        vec3 p = position; vec3 n = normal;
#ifdef BODY_PETAL
        float ax = uTime * 1.3 + seed * 10.0; float ay = uTime * 0.9 + seed * 7.0;
        p.yz = rot2(ax) * p.yz; n.yz = rot2(ax) * n.yz;
        p.xz = rot2(ay) * p.xz; n.xz = rot2(ay) * n.xz;
#else
        float a = sin(uTime * 0.9 + seed * 30.0) * 0.12 * uMotion; float b = cos(uTime * 0.7 + seed * 17.0) * 0.10 * uMotion;
        p.xy = rot2(a) * p.xy; n.xy = rot2(a) * n.xy;
        p.zy = rot2(b) * p.zy; n.zy = rot2(b) * n.zy;
#endif
#ifdef BODY_JELLY
        p.xz *= 1.0 + (vPulse - 0.5) * 0.3; p.y *= 1.0 - (vPulse - 0.5) * 0.25;
#endif
        vec3 wp = c + p * aParams.z * fade;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vUv = uv; vN = n; vV = cameraPosition - wp; vFogDepth = -mv.z;
        vFade = fade; vColor = aColor; vSeed = seed;
      }`.replace('varying vec2 vUv;', 'mat2 rot2(float a){ float c = cos(a); float s = sin(a); return mat2(c, s, -s, c); }\nvarying vec2 vUv;'),
    fragmentShader: GLSL_LANTERN_SHADE + /* glsl */`
      uniform float uTime; uniform float uIntensity; uniform float uFogDensity; uniform vec3 uFogColor;
      uniform vec3 uLightDir; uniform vec3 uLightColor; uniform vec3 uAmbient;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vFogDepth; varying float vFade; varying vec3 vColor; varying float vSeed; varying float vPulse;
      void main(){
        float fog = 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0) * 0.75, 2.0));
#if defined(BODY_LANTERN)
        vec3 c = lanternShade(vUv, vColor, vN, vV, vSeed, uTime) * uIntensity * mix(0.4, 1.0, vFade);
        gl_FragColor = vec4(mix(c, uFogColor, fog), 1.0);
#elif defined(BODY_JELLY)
        float fr = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float stripes = 0.85 + 0.15 * sin(vUv.x * 50.0);
        vec3 c = vColor * (0.18 + pow(fr, 1.6) * 1.5 + (1.0 - vUv.y) * 0.25 * vPulse) * stripes * uIntensity;
        gl_FragColor = vec4(c * (1.0 - fog), vFade * 0.9);
#elif defined(BODY_PETAL)
        float l = abs(dot(normalize(vN), normalize(uLightDir)));
        vec3 c = vColor * (uAmbient + uLightColor * l * 0.9) * uIntensity;
        c += vColor * pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0) * 0.25;   // translucency at grazing angles
        gl_FragColor = vec4(mix(c, uFogColor, fog), 1.0);
#else
        float flick = 0.85 + 0.15 * sin(uTime * 4.0 + vSeed * 40.0);
        vec3 c = vColor * (0.7 + 0.5 * abs(dot(normalize(vN), normalize(vV)))) * flick * uIntensity;
        gl_FragColor = vec4(mix(c, uFogColor, fog), 1.0);
#endif
      }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; group.add(mesh);

  let haloPts = null;
  if (halo) {
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    hg.setAttribute('aSpawn', new THREE.BufferAttribute(spawnA, 3));
    hg.setAttribute('aParams', new THREE.BufferAttribute(params, 4));
    hg.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    const hm = new THREE.ShaderMaterial({
      uniforms, defines, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: SWARM_MOTION + /* glsl */`
        uniform float uSize; uniform float uPR; uniform float uFogDensity; varying float vFog;
        void main(){
          float fade, life; vec3 c = swarmCenter(fade, life);
          vec4 mv = viewMatrix * vec4(c, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uSize * aParams.z * fade * uPR * (30.0 / max(-mv.z, 0.5)), 0.0, 200.0);
          vFog = 1.0 - exp(-pow(uFogDensity * max(-mv.z, 0.0) * 0.75, 2.0));
          vFade = fade; vColor = aColor; vSeed = aParams.w;
        }`,
      fragmentShader: /* glsl */`
        uniform float uIntensity; uniform float uHalo; varying float vFog; varying float vFade; varying vec3 vColor; varying float vSeed; varying float vPulse;
        void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float a = exp(-d * d * 4.5) * (1.0 - d);
          gl_FragColor = vec4(vColor * uIntensity * uHalo, a * (1.0 - vFog) * vFade); }`,
    });
    haloPts = new THREE.Points(hg, hm); haloPts.frustumCulled = false; group.add(haloPts);
  }
  return {
    group, uniforms, mesh, halo: haloPts,
    /** call each frame after the camera moved: pointer ray + damped strength */
    setPointer(ray, active, dt) {
      uniforms.uPointerOrigin.value.copy(ray.origin); uniforms.uPointerDir.value.copy(ray.direction);
      uniforms.uPointerStrength.value = damp(uniforms.uPointerStrength.value, active ? 1 : 0, 1.5, dt);
    },
  };
}

/* =============================================================================
   13. Ambient particles (Points): firefly | dust | snow | bubble | marine | smoke
   spawn(i, r) => [x, y, z]  (home position; for snow/marine it's the top, bubbles the bottom)
   uAmount (0..1) = fraction visible (drive from env)
   ============================================================================= */
export function createParticles(U, { kind = 'firefly', count = 300, spawn, color = '#ffdc80', size = 5, range = 30, blending } = {}) {
  const r = makeRng(77 + count), p = new Float32Array(count * 3), a = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { p.set(spawn(i, r), i * 3); a.set([r() * TAU, r.range(.2, .6), r.range(.3, 1.2), r()], i * 4); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('aP', new THREE.BufferAttribute(a, 4));
  const additive = blending ? blending === 'additive' : ['firefly', 'dust', 'bubble'].includes(kind);
  const uniforms = { uTime: U.uTime, uPR: U.uPR, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity, uAmount: { value: 1 }, uSize: { value: size }, uRange: { value: range }, uColor: { value: col(color) } };
  const m = new THREE.ShaderMaterial({
    uniforms, defines: { ['P_' + kind.toUpperCase()]: '' }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */`
      attribute vec4 aP; uniform float uTime; uniform float uPR; uniform float uAmount; uniform float uSize; uniform float uRange; uniform float uFogDensity;
      varying float vA; varying float vFog;
      void main(){
        float t = uTime * aP.y + aP.x; vec3 p = position; float life = fract(aP.w * 7.13 + uTime * aP.y * 0.05);
        float sz = uSize; float alpha = 1.0;
#if defined(P_FIREFLY)
        p += vec3(sin(t) * aP.z, sin(t * 1.7 + aP.w * 10.0) * 0.4, cos(t * 0.8) * aP.z);
        float blink = smoothstep(0.25, 1.0, sin(uTime * (0.8 + aP.w * 1.5) + aP.w * 50.0) * 0.5 + 0.5);
        alpha = blink; sz *= 0.4 + 0.6 * blink;
#elif defined(P_DUST)
        p += vec3(sin(t * 0.3) * aP.z * 2.0, sin(t * 0.21) * aP.z, cos(t * 0.27) * aP.z * 2.0);
        alpha = 0.5 + 0.5 * sin(uTime * 0.7 + aP.w * 30.0);
#elif defined(P_SNOW) || defined(P_MARINE)
        life = fract(aP.w + uTime * aP.y * 0.08);
        p.y -= life * uRange; p.x += sin(t * 0.7) * aP.z; p.z += cos(t * 0.6) * aP.z;
        alpha = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.85, 1.0, life));
#elif defined(P_BUBBLE)
        life = fract(aP.w + uTime * aP.y * 0.12);
        p.y += life * uRange; p.x += sin(t * 2.0) * 0.15; p.z += cos(t * 1.7) * 0.15;
        alpha = smoothstep(0.0, 0.05, life) * (1.0 - smoothstep(0.85, 1.0, life)); sz *= 0.6 + life * 0.6;
#elif defined(P_SMOKE)
        life = fract(uTime * 0.07 + aP.w);
        p += vec3(sin(life * 5.0 + aP.w * 30.0) * 0.25 + life * 1.6, life * 3.6, cos(life * 4.0 + aP.w * 9.0) * 0.2);
        alpha = smoothstep(0.0, 0.12, life) * (1.0 - life); sz *= 1.0 + life * 3.0;
#endif
        float vis = smoothstep(aP.w - 0.1, aP.w, uAmount);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        vA = alpha * vis; vFog = 1.0 - exp(-pow(uFogDensity * max(-mv.z, 0.0), 2.0));
        gl_PointSize = sz * uPR * vis * (30.0 / max(-mv.z, 0.5));
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform vec3 uFogColor; varying float vA; varying float vFog;
      void main(){
        float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
#if defined(P_BUBBLE)
        float a = (smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d)) + smoothstep(0.35, 0.0, length(gl_PointCoord - vec2(0.35))) * 0.8) * vA;
        gl_FragColor = vec4(uColor * a * (1.0 - vFog), a);
#elif defined(P_SMOKE) || defined(P_SNOW) || defined(P_MARINE)
        float a = (1.0 - smoothstep(0.2, 1.0, d)) * vA;
        gl_FragColor = vec4(mix(uColor, uFogColor, vFog * 0.7), a * 0.8);
#else
        float a = exp(-d * d * 6.0) * vA;
        gl_FragColor = vec4(uColor * 1.8 * (1.0 - vFog), a);
#endif
      }`,
  });
  const points = new THREE.Points(g, m); points.frustumCulled = false;
  return { points, uniforms };
}

/* =============================================================================
   14. Silhouette flocks: bird | fish | manta — circling a centre, collapse when uVis < seed
   ============================================================================= */
const FLOCK_SHAPES = {
  bird: [0, 0, .3, -1, 0, -.15, 0, 0, -.15, 0, 0, .3, 0, 0, -.15, 1, 0, -.15],
  fish: [0, 0, .5, 0, .14, 0, 0, 0, -.35, 0, 0, .5, 0, 0, -.35, 0, -.14, 0, 0, 0, -.3, 0, .16, -.62, 0, -.16, -.62],
  manta: [0, 0, .6, -1, 0, -.05, 0, 0, -.35, 0, 0, .6, 0, 0, -.35, 1, 0, -.05, 0, 0, -.35, -.04, 0, -1.2, .04, 0, -1.2],
};
export function createFlock(U, { kind = 'bird', count = 24, center = [0, 24, -15], radius = 70, speed = .035, spread = [7, 2, 9], scale = .55, color = '#2b2238', wave = 5 } = {}) {
  const r = makeRng(99 + count), a = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) a.set([r.jitter(spread[0]), r.jitter(spread[1]), r.jitter(spread[2]), r()], i * 4);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(FLOCK_SHAPES[kind], 3));
  g.setAttribute('aF', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = count;
  const uniforms = { uTime: U.uTime, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity, uVis: { value: 1 }, uColor: { value: col(color) },
    uCenter: { value: V3(...center) }, uRadius: { value: radius }, uSpeed: { value: speed }, uScale: { value: scale }, uWave: { value: wave } };
  const m = new THREE.ShaderMaterial({
    uniforms, defines: { ['F_' + kind.toUpperCase()]: '' }, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec4 aF; uniform float uTime; uniform float uVis; uniform float uFogDensity; uniform vec3 uCenter; uniform float uRadius; uniform float uSpeed; uniform float uScale; uniform float uWave;
      varying float vFog;
      void main(){
        float ph = aF.w * 6.2831; vec3 p = position;
#if defined(F_BIRD)
        float flap = sin(uTime * (uWave + aF.w * 2.0) + ph);
        p.y += abs(p.x) * flap * 0.55; p.x *= 1.0 - abs(flap) * 0.12;
#elif defined(F_FISH)
        p.x += sin(p.z * 6.0 - uTime * uWave * 1.6 + ph) * 0.09 * (0.6 - p.z);
#else
        p.y += sin(uTime * uWave * 0.4 + abs(p.x) * 2.0 + ph) * 0.28 * abs(p.x);
#endif
        p *= uScale;
        float ang = uTime * uSpeed + 0.6;
        vec3 c = vec3(cos(ang) * uRadius, sin(ang * 2.0) * uRadius * 0.07, sin(ang) * uRadius) + uCenter;
        vec3 fwd = normalize(vec3(-sin(ang), 0.0, cos(ang))); vec3 up = vec3(0.0, 1.0, 0.0); vec3 right = normalize(cross(fwd, up));
        vec3 off = aF.xyz; off.y += sin(uTime * 0.7 + ph) * 0.4; off.x += sin(uTime * 0.3 + ph) * 0.8;
        float vis = smoothstep(aF.w - 0.1, aF.w, uVis);
        vec3 wp = c + right * off.x + up * off.y + fwd * off.z + (right * p.x + up * p.y + fwd * p.z) * vis;
        vec4 mv = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mv;
        vFog = 1.0 - exp(-pow(uFogDensity * max(-mv.z, 0.0), 2.0));
      }`,
    fragmentShader: `uniform vec3 uColor; uniform vec3 uFogColor; varying float vFog; void main(){ gl_FragColor = vec4(mix(uColor, uFogColor, vFog * 0.9), 1.0); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/* =============================================================================
   15. Ritual keepsake: the visitor's own object (with their words) + follow-cam support
   ============================================================================= */
export function textTexture(text, { width = 1024, height = 256, copies = 2, font = '"Cormorant Garamond", Georgia, serif', color = 'rgba(70,28,12,1)', wrap = 14, maxWidth = 300 } = {}) {
  const c = document.createElement('canvas'); c.width = width; c.height = height; const x = c.getContext('2d');
  const words = text.split(/\s+/), lines = [''];
  for (const w of words) { const l = lines[lines.length - 1]; if ((l + ' ' + w).trim().length > wrap && l && lines.length < 3) lines.push(w); else lines[lines.length - 1] = (l + ' ' + w).trim(); }
  const size = lines.length > 2 || lines.some(l => l.length > 16) ? 40 : 50;
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `italic 400 ${size}px ${font}`;
  for (let k = 0; k < copies; k++) { const cx = width * (k + .5) / copies; lines.forEach((l, i) => x.fillText(l, cx, height / 2 + (i - (lines.length - 1) / 2) * size * 1.02, maxWidth)); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}
export function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}
/**
 * body: 'lantern' (text lettered on paper) | 'orb'.  The keepsake inflates, lingers, then rises with drift.
 * Pass the camera so the lettering faces the viewer.  Remove when keepsake.done.
 */
export function createKeepsake(U, camera, { text = '', origin, body = 'lantern', color = '#ffb36b', intensity = .9, scale = 1.55, rise = [.7, .035], drift = [.006, -.004], halo = '#ff9f5a' }) {
  let mesh, mat;
  if (body === 'lantern') {
    mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uText: { value: textTexture(text) }, uColor: { value: col(color) }, uIntensity: { value: intensity }, uFogColor: U.uFogColor, uFogDensity: U.uFogDensity },
      side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vFogDepth;
        void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vN = mat3(modelMatrix) * normal; vV = cameraPosition - wp.xyz; vec4 mv = viewMatrix * wp; vFogDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: GLSL_LANTERN_SHADE + `uniform float uTime; uniform sampler2D uText; uniform vec3 uColor; uniform float uIntensity; uniform vec3 uFogColor; uniform float uFogDensity;
        varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vFogDepth;
        void main(){ vec3 c = lanternShade(vUv, uColor, vN, vV, 7.0, uTime) * uIntensity;
          float ink = texture2D(uText, vec2(gl_FrontFacing ? vUv.x : 1.0 - vUv.x, vUv.y)).a;
          c *= 1.0 - ink * (gl_FrontFacing ? 0.78 : 0.35);
          gl_FragColor = vec4(mix(c, uFogColor, 1.0 - exp(-pow(uFogDensity * max(vFogDepth, 0.0) * 0.75, 2.0))), 1.0); }`,
    });
    mesh = new THREE.Mesh(new THREE.CylinderGeometry(.27, .21, .56, 16, 1, true), mat);
  } else {
    mat = new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(intensity * 1.6) });
    mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(.22, 2), mat);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .28 }));
  sprite.scale.setScalar(3.2); mesh.add(sprite); mesh.scale.setScalar(.001);
  const face = Math.atan2(camera.position.x - origin.x, camera.position.z - origin.z) - Math.PI / 2;  // u=.25 faces +x on a cylinder
  const k = { mesh, pos: origin.clone(), age: 0, done: false, inflate: 0,
    update(dt) {
      const a = (k.age += dt), lift = Math.max(a - 1.6, 0);
      k.inflate = smooth(clamp(a / 1.4, 0, 1));
      const sw = smooth(clamp((a - 1.5) / 4, 0, 1));
      k.pos.set(origin.x + Math.sin(a * .6) * .45 * sw + lift * lift * drift[0], origin.y + .3 + .35 * smooth(clamp(a / 1.6, 0, 1)) + lift * rise[0] + lift * lift * rise[1], origin.z + Math.cos(a * .45) * .35 * sw + lift * lift * drift[1]);
      mesh.position.copy(k.pos);
      mesh.rotation.set(Math.cos(a * .7) * .08 * sw, face + Math.sin(a * .21) * .35, Math.sin(a * .9) * .1 * sw);
      mesh.scale.setScalar(scale * k.inflate);
      if (a > 75) { k.done = true; mesh.removeFromParent(); mat.dispose(); mat.uniforms?.uText.value.dispose(); }
    },
  };
  return k;
}

/* =============================================================================
   16. Camera rig: spline path + intro descent + follow + parallax + breath
   ============================================================================= */
export function createCameraRig(camera, { pos, tgt, introPos, introTgt }) {
  const posCurve = new THREE.CatmullRomCurve3(pos.map(a => V3(...a)), false, 'centripetal');
  const tgtCurve = new THREE.CatmullRomCurve3(tgt.map(a => V3(...a)), false, 'centripetal');
  const IP = V3(...(introPos || pos[0])), IT = V3(...(introTgt || tgt[0]));
  const P = V3(), T = V3(), right = V3(), up = V3(), fp = V3(), ft = V3(), fPos = V3(), fTgt = V3();
  let follow = null, fb = 0, init = false;
  return {
    posCurve, tgtCurve,
    get followBlend() { return fb; }, get following() { return !!follow; },
    /** opts: { getPos: () => Vector3, age: () => seconds, hold = 13.5, radius = 7.5, grow = .22, below = 1.2, onEnd } */
    follow(opts) { follow = { hold: 13.5, radius: 7.5, grow: .22, below: 1.2, ...opts }; init = false; follow.ang0 = Math.atan2(camera.position.x - opts.getPos().x, camera.position.z - opts.getPos().z); },
    update(dt, { p, intro = 1, mouse = { x: 0, y: 0 }, reduced = false, time = 0 }) {
      posCurve.getPoint(p, P); tgtCurve.getPoint(p, T);
      if (intro < 1) { const e = easeInOut(intro); P.lerpVectors(IP, P, e); T.lerpVectors(IT, T, e); }
      if (follow) {
        const o = follow.getPos(), age = follow.age(), ang = follow.ang0 + age * .045 * (reduced ? .5 : 1), R = follow.radius + age * follow.grow;
        fp.set(o.x + Math.sin(ang) * R, o.y - follow.below - Math.min(age, 12) * .12, o.z + Math.cos(ang) * R); ft.set(o.x, o.y + .5, o.z);
        if (!init) { fPos.copy(P); fTgt.copy(T); init = true; }
        fPos.set(damp(fPos.x, fp.x, 1.6, dt), damp(fPos.y, fp.y, 1.6, dt), damp(fPos.z, fp.z, 1.6, dt));
        fTgt.set(damp(fTgt.x, ft.x, 2.4, dt), damp(fTgt.y, ft.y, 2.4, dt), damp(fTgt.z, ft.z, 2.4, dt));
        const want = age < follow.hold ? 1 : 0;
        fb = damp(fb, want, want ? 1.1 : .7, dt);
        const f = smooth(clamp(fb, 0, 1)); P.lerp(fPos, f); T.lerp(fTgt, f);
        if (!want && fb < .002) { const cb = follow.onEnd; follow = null; fb = 0; cb?.(); }
      }
      camera.position.copy(P); camera.lookAt(T);
      const pm = reduced ? .3 : 1;
      right.set(1, 0, 0).applyQuaternion(camera.quaternion); up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(right, mouse.x * 1.4 * pm + Math.sin(time * .13) * .18 * pm).addScaledVector(up, mouse.y * .75 * pm + Math.sin(time * .17 + 1) * .12 * pm);
      T.addScaledVector(right, mouse.x * .35 * pm); camera.lookAt(T);
    },
    /** portrait screens get a wider lens */
    resize(w, h) { camera.aspect = w / h; camera.fov = w / h < .8 ? 62 : w / h < 1.2 ? 52 : 45; camera.updateProjectionMatrix(); },
  };
}

/** pointer + touch state with smoothing; .active() = moved recently or touching */
export function createPointer() {
  const s = { x: 0, y: 0, tx: 0, ty: 0, last: -10, touching: false };
  addEventListener('pointermove', e => { s.tx = e.clientX / innerWidth * 2 - 1; s.ty = -(e.clientY / innerHeight * 2 - 1); if (e.pointerType === 'mouse') s.last = performance.now() / 1000; }, { passive: true });
  addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') s.touching = true; }, { passive: true });
  addEventListener('pointerup', () => { s.touching = false; }, { passive: true });
  addEventListener('pointercancel', () => { s.touching = false; }, { passive: true });
  s.update = dt => { s.x = damp(s.x, s.tx, 2.5, dt); s.y = damp(s.y, s.ty, 2.5, dt); };
  s.active = () => performance.now() / 1000 - s.last < 2.5 || s.touching;
  return s;
}

/* =============================================================================
   17. Post-processing: bloom (HDR only) -> ACES/sRGB -> display-space grade
   NOTE: never use an MSAA render target here — it blacked out bloom on real hardware.
   ============================================================================= */
export function createPost(renderer, scene, camera, { pr = 1, bloom = {}, grade = {} } = {}) {
  const B = { strength: .7, radius: .6, threshold: 1.05, ...bloom };
  const G = { grain: .045, vignette: .55, sat: 1.04, curve: .18, shadowTint: [.10, .17, .32], highTint: [1, .7, .45], lift: [.010, .010, .028], ...grade };
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { type: THREE.HalfFloatType, samples: 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), B.strength, B.radius, B.threshold);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  const gradePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uGrain: { value: G.grain }, uVignette: { value: G.vignette },
      uSat: { value: G.sat }, uCurve: { value: G.curve }, uShadowTint: { value: V3(...G.shadowTint) }, uHighTint: { value: V3(...G.highTint) }, uLift: { value: V3(...G.lift) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uGrain; uniform float uVignette; uniform float uSat; uniform float uCurve;
      uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform vec3 uLift; varying vec2 vUv;
      float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c += uShadowTint * (1.0 - smoothstep(0.0, 0.5, l)) * 0.06;
        c += uHighTint * smoothstep(0.5, 1.0, l) * 0.035;
        c = mix(c, c * c * (3.0 - 2.0 * c), uCurve);
        c = c * (1.0 - uLift.b * 1.25) + uLift;
        vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
        c *= mix(1.0, smoothstep(1.1, 0.25, length(q)), uVignette);
        c += (h12(vUv * uRes + fract(uTime * 0.37) * 517.0) - 0.5) * uGrain * (1.0 - l * 0.6);
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
  });
  composer.addPass(gradePass);
  const api = {
    composer, bloom: bloomPass, grade: gradePass,
    setSize(w, h, p) { composer.setPixelRatio(p); composer.setSize(w, h); gradePass.uniforms.uRes.value.set(w * p, h * p); },
    render(dt, time) { gradePass.uniforms.uTime.value = time; composer.render(dt); },
  };
  api.setSize(innerWidth, innerHeight, pr);
  return api;
}

/* =============================================================================
   18. DOM helpers: chapter overlays driven by progress, letter-split titles
   ============================================================================= */
/** items: [{ el, inner }] in order; gates: optional per-chapter multipliers (intro, follow) */
export function driveChapters(items, p, { plateau = .045, fade = .11, drift = 150, gates = [] } = {}) {
  const n = items.length - 1;
  items.forEach(({ el, inner }, i) => {
    const d = p - i / n;
    let o = 1 - smooth(clamp((Math.abs(d) - plateau) / fade, 0, 1));
    if (gates[i] != null) o *= gates[i];
    el.style.opacity = o.toFixed(3); el.style.setProperty('--o', o.toFixed(3));
    if (inner) inner.style.transform = `translate3d(0,${(-d * drift).toFixed(2)}px,0)`;
    el.classList.toggle('is-active', o > .55); el.setAttribute('aria-hidden', o < .05);
  });
  return Math.round(p * n);
}
export function splitLetters(el) {
  let i = 0;
  const wrap = node => {
    if (node.nodeType === 3) {
      const frag = document.createDocumentFragment();
      node.textContent.split(/(\s+)/).forEach(part => {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
        const w = document.createElement('span'); w.className = 'w'; w.setAttribute('aria-hidden', 'true');
        [...part].forEach(ch => { const s = document.createElement('span'); s.className = 'ch'; s.style.setProperty('--i', i++); s.textContent = ch; w.appendChild(s); });
        frag.appendChild(w);
      });
      node.replaceWith(frag);
    } else [...node.childNodes].forEach(wrap);
  };
  [...el.childNodes].forEach(wrap);
}

/* =============================================================================
   19. Generative ambience (Web Audio only). presets: air | underwater | space | garden | winter
   ============================================================================= */
export const AMBIENCE = {
  air:        { noiseLP: 380, noiseGain: .32, drone: [110, 164.81, 246.94], scale: [392, 440, 523.25, 587.33, 659.25, 783.99], every: [5, 13], blip: null },
  underwater: { noiseLP: 220, noiseGain: .45, drone: [73.42, 110, 146.83], scale: [293.66, 329.63, 392, 440, 523.25], every: [6, 14], blip: 'bubble' },
  space:      { noiseLP: 900, noiseGain: .06, drone: [55, 82.41, 164.81], scale: [659.25, 783.99, 987.77, 1174.66], every: [8, 18], blip: null },
  garden:     { noiseLP: 520, noiseGain: .22, drone: [130.81, 196, 261.63], scale: [523.25, 587.33, 659.25, 783.99, 880], every: [4, 10], blip: 'chirp' },
  winter:     { noiseLP: 300, noiseGain: .4, drone: [98, 146.83, 220], scale: [587.33, 659.25, 783.99, 880, 1046.5], every: [6, 14], blip: null },
};
export function createAmbience(preset = AMBIENCE.air) {
  let ctx = null, master = null, verb = null, on = false, timer = null;
  function init() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    const delay = ctx.createDelay(1.5); delay.delayTime.value = .43; const fb = ctx.createGain(); fb.gain.value = .38;
    const damping = ctx.createBiquadFilter(); damping.type = 'lowpass'; damping.frequency.value = 2200; const wet = ctx.createGain(); wet.gain.value = .35;
    delay.connect(damping); damping.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(master); verb = delay;
    const len = ctx.sampleRate * 6, X = 4096, seq = new Float32Array(len + X);
    let last = 0; for (let i = 0; i < seq.length; i++) { last = (last + .02 * (Math.random() * 2 - 1)) / 1.02; seq[i] = last * 3.2; }
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = seq[i + X];
    for (let i = 0; i < X; i++) { const w = i / X; d[len - X + i] = d[len - X + i] * (1 - w) + seq[i] * w; }   // seamless loop
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = preset.noiseLP; wf.Q.value = .7;
    const wg = ctx.createGain(); wg.gain.value = preset.noiseGain;
    const lfo = ctx.createOscillator(); lfo.frequency.value = .06; const lg = ctx.createGain(); lg.gain.value = preset.noiseLP * .4; lfo.connect(lg); lg.connect(wf.frequency);
    src.connect(wf); wf.connect(wg); wg.connect(master); src.start(); lfo.start();
    preset.drone.forEach((f, i) => {
      const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); const g0 = [.03, .022, .011][i] || .01; g.gain.value = g0;
      const t = ctx.createOscillator(); t.frequency.value = .07 + i * .04; const tg = ctx.createGain(); tg.gain.value = g0 * .6;
      t.connect(tg); tg.connect(g.gain); o.connect(g); g.connect(master); o.start(); t.start();
    });
  }
  function bell(freq, vel, when = 0) {
    const t = ctx.currentTime + when;
    [[1, 1], [2.76, .32], [5.4, .1]].forEach(([m, a]) => {
      const o = ctx.createOscillator(); o.frequency.value = freq * m; const g = ctx.createGain();
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vel * a, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + 3.6 / Math.sqrt(m));
      o.connect(g); g.connect(master); g.connect(verb); o.start(t); o.stop(t + 4);
    });
  }
  function blip() {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    const [f0, f1, dur] = preset.blip === 'bubble' ? [300 + Math.random() * 300, 1200, .09] : [2400 + Math.random() * 1200, 3600, .12];
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.03, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(master); g.connect(verb); o.start(t); o.stop(t + dur + .05);
  }
  function loop() {
    if (!on) return;
    if (preset.blip && Math.random() < .5) blip(); else bell(preset.scale[Math.floor(Math.random() * preset.scale.length)], .045);
    timer = setTimeout(loop, (preset.every[0] + Math.random() * (preset.every[1] - preset.every[0])) * 1000);
  }
  return {
    toggle() {
      on = !on; if (!ctx) init();
      const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); clearTimeout(timer);
      if (on) { ctx.resume(); master.gain.linearRampToValueAtTime(.7, t + 2.5); timer = setTimeout(loop, 2500); }
      else { master.gain.linearRampToValueAtTime(0, t + 1.2); timer = setTimeout(() => { if (!on) ctx.suspend(); }, 1400); }
      return on;
    },
    /** the ritual moment: a rising three-note arpeggio */
    ritual() { if (!on || !ctx) return; const s = preset.scale; [s[0], s[Math.min(2, s.length - 1)], s[Math.min(4, s.length - 1)]].forEach((f, i) => bell(f, .07, i * .24)); },
  };
}

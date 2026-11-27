# Ambient Worlds — A General Guide to Procedural 3D Landing Pages

> **For:** an AI coding agent (or developer) asked to build a single-page, scroll-driven, fully procedural 3D website that feels like a quiet interactive art piece — for **any** world: floating islands, space, a reef, a winter forest, a garden, a desert, a tropical lagoon, a cloud kingdom, anything.
>
> This guide is **world-agnostic**. It comes with a tested toolkit and four tested worlds built with it.

## The files

> **In this skill:** the files below live in `templates/` (`index.html` is saved as
> `templates/lantern-archipelago.html`). Instead of serving the folder and testing by hand,
> use the skill's scripts: `build_page.py` (inline the kit, Part 4.3), `qa_render.py`
> (the screenshots of Part 12, in headless Chrome) and `check_page.py` (the URL and
> debug-hook checks of Part 12). SKILL.md says when to run each.

| File | What it is | How to use it |
|---|---|---|
| `ambient-world-guide.md` | This guide: method, colour system, kit reference, pitfalls, QA, recipes | Read Parts 1–3 before coding |
| `ambient-kit.js` | **The engine**: ~20 independent, world-agnostic modules (sky, water, terrain generator, props, swarms, particles, flocks, camera rig, post-processing, audio, UI helpers) | Import while developing; paste inline to ship a single file (Part 4.3) |
| `kit-demo.html` | **Three complete worlds built only from the kit** — `?world=orbit` (space), `?world=reef` (underwater), `?world=pines` (winter night) — sharing one ~80-line runtime | Copy as the starting template for any new world |
| `kit-selftest.html` | Exercises modules the demos don't use (mesa & terrace terrain, swarm floating on water, shallows & foam, dappled light, fireflies) and reports shader errors | Run after changing the kit |
| `index.html` (here `lantern-archipelago.html`) | *The Lantern Archipelago*, the original hand-built piece (floating islands, lanterns, wish ritual) | The polish benchmark: copy, typography, loader, HUD, details |

Serve the folder over HTTP (`python3 -m http.server 5178`) and open `http://localhost:5178/kit-demo.html?world=reef`. Module imports don't work from `file://`.

### What is tested and what is not

| Status | Modules / options |
|---|---|
| **Rendered in a finished world** | sky layers *sun, clouds, stars, moon, aurora, nebula, galaxy, shoot, haze, snell, fullsphere* · water *(sea, ice)* · mist · heightfield · planet · caustics · ring-stack *floatingIsland, asteroid, mound* · props *crooked, palm, snowPine, crystal, kelp, tube, brain, boulder* · rope bridge, bulbs, tether · swarms *rise+orb, orbit+orb, pulse+jelly, fall+petal* (and *rise+lantern* in `index.html`) · particles *dust, marine, bubble, snow, smoke* · flocks *bird, fish, manta* · keepsake *orb* (lantern in `index.html`) · camera rig incl. follow · post · chapters |
| **Compiled and rendered in the self-test, not tuned in a finished world** | ring-stack *mesa, terrace* · props *pine* · water *shallows + foam* · swarm *float + lantern* · particles *firefly* · light pattern *dapple* |
| **Written, not audited by ear** | `createAmbience` presets *underwater, space, garden, winter* (the *air* preset is the one used in `index.html`) |

Everything compiles without errors. Anything you use from the second or third row needs one tuning pass with screenshots.

---

## Contents

1. [The genre: six ingredients](#1-the-genre-six-ingredients)
2. [Designing a world (do this before code)](#2-designing-a-world-do-this-before-code)
3. [The colour system](#3-the-colour-system)
4. [Architecture & the runtime template](#4-architecture--the-runtime-template)
5. [Kit reference](#5-kit-reference)
6. [Extending the kit](#6-extending-the-kit)
7. [Camera & composition](#7-camera--composition)
8. [The DOM layer](#8-the-dom-layer)
9. [Motion, performance, responsiveness, accessibility](#9-motion-performance-responsiveness-accessibility)
10. [Pitfalls (all real)](#10-pitfalls-all-real)
11. [World recipes](#11-world-recipes)
12. [QA procedure](#12-qa-procedure)
13. [Kickoff prompt](#13-kickoff-prompt)

---

## 1. The genre: six ingredients

A **quiet, interactive art piece** that happens to be a website ("Awwwards Site of the Day", not "WebGL demo"). The difference is restraint and cohesion: two colour families, slow eased motion, minimal UI, invented poetic copy, one meaningful interaction.

Every world needs all six:

| # | Ingredient | Role | Lantern Archipelago | Orbit | Reef | Pines |
|---|---|---|---|---|---|---|
| 1 | **Place** | a hero structure the camera travels around | floating islands, lighthouse | asteroid gardens, observatory | coral mounds, sunken arch | snow islands, cabins |
| 2 | **Swarm** | hundreds of small glowing/living things, GPU-animated | rising paper lanterns | orbiting satellites | rising jellyfish | rising lights + falling flakes |
| 3 | **Atmosphere** | sky shader + fog + a ground plane far away | sunset sky, reflective sea | nebula, galaxy, planet | Snell's window, caustics, seabed | aurora sky, frozen lake |
| 4 | **Journey** | scroll → camera spline through 4 chapters **and** a global state that recolours everything | time of day | orbital position | depth | time of day |
| 5 | **Ritual** | one meaningful act in chapter IV; the camera follows its result | release a wish lantern | launch a message | release a pearl | release a light |
| 6 | **Delights** | 5+ small details nobody asked for | meteors in the sea, lettering on your lantern, beam, smoke, birds | space whales, light tethers, meteors | fish school, manta, bubbles from vents | chimney smoke, ravens, meteors |

**Hard constraints** (keep unless told otherwise): one self-contained `index.html`; Three.js r160 from jsDelivr via import map, official addons only; **no external assets** (no images, models, textures, HDRIs, audio files; canvas-drawn textures and Web Audio synthesis are fine); at most two Google Fonts; 60 fps on a laptop; a mobile tier; `prefers-reduced-motion`; correct resize; zero console errors.

---

## 2. Designing a world (do this before code)

### 2.1 World sheet (fill in, keep at the top of the file as a comment)

```
WORLD NAME / PREMISE (one sentence, with a ritual in it):
PLACE (hero + 2–3 landmarks):
CONNECTORS (what links the parts: bridges, tethers, vines, piers):
SWARM (what, motion, body):          AMBIENT PARTICLES:          SILHOUETTES:
GROUND / SURFACE (far below or around):        SKY LAYERS:
STATE AXIS and its 4 states (I warm/wide → II transition → III climax → IV hopeful):
WARM FAMILY (3–4 hex):               COOL FAMILY (3–4 hex):
RITUAL (input → object → where it goes):
DELIGHTS (one rare sky event, one personal trace, two living details, one cursor behaviour, sound):
FONTS (display serif with italics + quiet sans):
```

### 2.2 Choosing the state axis

The state axis is what scroll changes besides the camera. It must **tell a story without words** and end hopeful.

| Axis | I | II | III (climax) | IV | Good for |
|---|---|---|---|---|---|
| Time of day | golden hour | dusk | night (stars, aurora, moon) | before dawn | almost anything outdoors |
| Orbit | dayside | terminator | nightside | sunrise over the limb | space |
| Depth | sunlit shallows | twilight zone | midnight zone (bioluminescence) | first light from above | underwater |
| Season | spring | summer | autumn storm / first snow | winter light | gardens, forests |
| Weather | clear | gathering clouds | storm / rain at night | clearing, rainbow light | landscapes, cities |
| Bloom cycle | buds | open | glowing night bloom | seeds released | gardens, alien flora |
| Tide | low tide | rising | high tide under the moon | slack water at dawn | coasts, lagoons |

Rules: the climax (III) is the darkest/most dramatic and has the most swarm; I is the brightest and sparsest; IV introduces new light.

### 2.3 Chapters & copy

| # | Purpose | Camera | Text position |
|---|---|---|---|
| I | **Arrival**: establish place + title | wide, far, light source in frame (backlight) | bottom-left, huge title |
| II | **The place**: intimacy with details | close, weaving between structures | right, centred vertically |
| III | **The swarm**: awe | low, looking **up** through the swarm at the sky event | top-left |
| IV | **The ritual**: participation | medium, calm, ritual spot in the upper half | bottom-centre with the form |

Copy rules: eyebrow `II — The Islands`; headline 3–6 words with **one italic phrase**; 1–2 sentences, concrete, sensory, slightly melancholic, with one unexpected image; invent lore; chapter IV speaks to the visitor. Examples from the four worlds:

> *Rope bridges sag between them like sentences left unfinished.* (islands)
> *Cables of light hold the stones together, humming a note too low to hear.* (space)
> *Forty fathoms down, the sunlight arrives in pieces. The coral keeps every one.* (reef)
> *Chimney smoke writes the same word, over and over.* (winter)

### 2.4 Ritual patterns

| Pattern | Object (kit) | Motion | Examples |
|---|---|---|---|
| Release upward | `createKeepsake` body `lantern` / `orb` | inflate → linger → rise with drift | wish lantern, pearl, ember, balloon |
| Send outward | keepsake + large `drift` | rise + strong lateral drift into the dark | message satellite, paper bird |
| Float away | swarm `float` style (write a keepsake variant) | spiral outward on the surface | candle boat |
| Grow in place | scale a stem + petals over 3 s, then emit particles | stays, then releases pollen | seed/flower |
| Hang / light | a glow that stays (store in `localStorage`) | none; the camera orbits it | light on a pine, candle in a window |

Always: words typed by the visitor appear **on** the object (canvas text texture) or as a large caption; the camera follows for ~13 s and glides back; the object joins the swarm; a counter or status line acknowledges it; a point light (created at boot) makes it light up the world.

### 2.5 Delight formula

Pick one from each column, then add one cursor behaviour (swarm shies away from the pointer, or ripples where you hover).

| Rare sky/world event | Personal trace | Living detail | Sound |
|---|---|---|---|
| shooting star, comet, green flash, whale passing, aurora surge, lightning far away | your words on the object; your object stays; a remembered count | smoke, birds, fish, bees, sweeping beam, ripples, swaying kelp | wind/hum + drone + chimes tuned to the world (bubbles, chirps) |

### 2.6 The anti-reskin rule

Do **not** take the islands file and recolour it. Design the place for the world: space needs tumbling rocks and tethers, not grass; a reef needs mounds on a seabed, not floating islands; a desert needs banded mesas and dunes. Reuse the **engine**, never the **layout**. Camera keys, landmark designs, copy and palette are always new.

---

## 3. The colour system

This is what makes the result look expensive. It transfers to every world.

### 3.1 Principles

1. **Two families only.** Warm (light sources, the swarm, windows, highlights): amber, peach, apricot, rose, cream. Cool (sky, shadow, fog, ground plane): teal, indigo, violet, plum, slate. Every frame must contain both — even the coldest world keeps a warm accent (windows, lights), even the warmest keeps cool shadows.
2. **No neon, no pure primaries.** Shift every colour toward a neighbour and desaturate a little: red → terracotta `#9c4f40`, green → sage/teal-moss `#6f8f68`, turquoise → `#3fa3a0`, white → cream `#eadbc6` or snow `#e8eef5`.
3. **Shadows are coloured.** Hemisphere ground colour is always a dark purple/indigo; rock ramps go warm grey → violet (`#8a7670 → #635868 → #433c55 → #2e2a42`).
4. **Horizon is the brightest part of the sky; fog ≈ horizon darkened ~15% and slightly desaturated**, so the ground plane fades seamlessly into the sky (the `haze` sky layer makes the sky equal the fog colour at the horizon).
5. **Only emissives exceed 1.0 linear** (swarm, sun, moon, lamps, windows); bloom threshold 1.05 means only they glow.
6. **Rare accents** make generated scenes feel designed: 7% blossom trees, 6% autumn trees, 15% cool-blue satellites among warm ones.
7. **UI uses the same palette**: ink `#f5eadc` (cream, never white), accent `#f1b47e`, italic emphasis `#f3c6a6`, background `#0b1029`. Swap the accent per world only if needed (e.g. pale cyan for an icy world).

### 3.2 Brightness budget (linear values, after `THREE.Color` conversion)

| Element | Target | Why |
|---|---|---|
| Sky horizon at the brightest keyframe | 0.55–0.9 | above ~0.9 the whole frame turns milky |
| Fog | horizon × 0.8 | |
| Ground/sea base colour | 0.03–0.15 | the reflection supplies brightness |
| Swarm intensity (`swarm` key) | 0.7 (day) … 1.25–1.35 (climax) | 2.2 blew out the whole frame |
| Swarm halo strength | 0.3–0.5, size 8–10 | |
| Sun disc | ×6 HDR (built in) | blooms |
| Moon disc | ×1.7 HDR (built in) | 3.0 was a white blob |
| Keepsake intensity | ~0.9 | 2.2 hid the lettering |
| Caustics / light pattern amount | 0.15–0.25 | 0.55 overwhelmed everything |
| Mist opacity | ≤ 0.3 | 0.5 veiled the whole frame |
| Exposure | 0.84–1.0 | lower it for pale/snowy worlds |
| Bloom strength | 0.45–0.85, threshold 1.05 | |

### 3.3 Building the four keyframes (procedure)

1. Pick the **brightest** state. Choose horizon (light, warm), mid (a muted warm→cool bridge, e.g. dusty rose `#c98b7c` or mauve `#7d5d8a`), top (cool, dark-ish: `#3a6587`).
2. `fogColor` = horizon darkened ~15%. `surface` (sea/ice) = a cool tone darker than the fog.
3. `hemiSky` warm and light, `hemiGround` dark purple; `keyColor` = the light source tint; `keyInt` 1.6–2.6 by day, 0.35–0.7 at the climax.
4. For the climax, the top goes near black-blue (`#060a1d`), the horizon stays distinguishable (`#26325e`), and light comes from the swarm, moon, aurora, windows. Raise `swarm`, `population`, `glow`.
5. For the final state, bring back a warm horizon (`#e09a80`) under a still-dark top: "light is coming".
6. Screenshot all four chapters and their midpoints before touching any geometry. Fix washed-out frames by darkening horizon/fog/mist and lowering exposure, not by adding contrast in the grade.

### 3.4 The ENV key schema (names the kit understands)

Keys are plain properties on each keyframe; `createEnv` interpolates them and `syncUniforms(env, …)` copies any key `fooBar` into a uniform named `uFooBar` wherever it exists. Keep these names:

| Key | Type | Read by |
|---|---|---|
| `name` | string | HUD label (state name) |
| `skyTop`, `skyMid`, `skyHorizon` | Color | sky, water reflections |
| `fogColor`, `fogDensity` | Color, number | shared uniforms (every shader) + `scene.fog` (runtime) |
| `sunColor`, `sunDir`, `sunAmt` (disc), `glowAmt` (scatter / Snell window) | Color, Vector3, n, n | sky, water, planet |
| `moonAmt` (+ fixed `uMoonDir`) | number | sky, water |
| `stars`, `aurora`, `cloudAmt`, `cloudLit`, `cloudDark` | n / Color | sky |
| `nebulaA`, `nebulaB`, `nebulaAmt`, `galaxyAmt` | Color / n | sky (space) |
| `rays` | number | sky (underwater light shafts) |
| `surface`, `shallow`, `poolAmt` | Color / n | water |
| `hemiSky`, `hemiGround`, `hemiInt`, `keyColor`, `keyInt` | Color / n | `createLights().apply` |
| `swarm` (or a custom `envKey` per swarm), `population` | number | runtime → swarm `uIntensity`, `uPopulation` |
| `particles`, `silhouettes` | number | runtime → particle `uAmount`, flock `uVis` |
| `glow` | number | runtime → glow registry (windows, lamps, bulbs) |
| `caustics` | number | world update → light pattern amount |
| `exposure`, `bloom` | number | renderer, bloom pass |

Every keyframe must define the **same** keys (a key missing from a neighbour is skipped). Direction vectors (`*Dir`) are re-normalised automatically.

### 3.5 Tested palettes (all four states, copy-ready)

The full tables live in code: Lantern Archipelago → `index.html` section 1 (`KEYS`); Orbit, Reef, Pines → `kit-demo.html` `WORLDS.*.keys`. Summary (sky top / mid / horizon / fog):

| World | I | II | III (climax) | IV |
|---|---|---|---|---|
| Lantern Archipelago (time of day) | `#3a6587 #c98b7c #f2b383 #cf9a80` | `#27315f #7d5d8a #e8907a #9c7189` | `#060a1d #0f1a3e #26325e #1a2348` | `#141c44 #3d3b6c #e09a80 #5d5784` |
| Orbit (orbit) | `#141a3c #2a2550 #4a3358 #2a2550` | `#0d1130 #221c45 #5a2f50 #1f1a40` | `#05071a #0c0f2c #1a1640 #0e1230` | `#10163e #33285a #e0957c #2c2550` |
| Reef (depth) | `#3d9aa6 #1c6a7c #0f4a5e #12495c` | `#245f7a #123f5c #0b2c45 #0d3048` | `#0b1d38 #081530 #060f24 #071328` | `#2a6f88 #174e68 #0e3550 #113a52` |
| Pines (time of day) | `#5f86a8 #c9b3b8 #e6c7b6 #b3afc0` | `#2a3c6a #5a6a94 #c99aa0 #7a7f9e` | `#050a1e #0d1838 #1e2c55 #141e40` | `#1c2a58 #4a5a8a #e8b8a0 #6a6a90` |

Swarm palettes: warm lanterns/lights `#ffb56b #ff9d5c #ffc58a #ff8f6b #ffd3a1 #ffa77a` (×0.85–1.1 each); jellies `#9fe0e0 #b9a6e8 #ffc4a0 #8fd0f0 #e8b0d8`; cool accent satellites `#bfe2ff`.

Terrain palettes (`colors` for `ringStack`): grass `top: ['#a1ab72','#6f8f68','#557a6e']`; moss `['#5f8a7a','#7a9a78','#4f7a7e']`; snow `['#e8eef5','#d5e0ec','#c3d2e2']`; coral `['#d98a7a','#e3a27a','#b87a8c']`; mesa bands `#d98a5a #b86a52 #e0b080 #8a5a5a`; rock ramp `#8a7670 #635868 #433c55 #2e2a42`.

### 3.6 Colour management facts (Three.js r152+)

`new THREE.Color('#hex')` converts sRGB → linear. Vertex and instance colours are treated as linear, so always build them from `THREE.Color` objects. Custom shaders output linear values; `OutputPass` does ACES tone mapping and sRGB; the grade pass after it works in display space.

---

## 4. Architecture & the runtime template

### 4.1 Page skeleton (in order)

```
<head> meta · title · 2 Google Fonts · <style> tokens → canvas/scrim → track → chapters → form → HUD → loader → @media mobile → @media reduced-motion
<body class="is-loading">
  canvas#scene (fixed) · .scrim · #loader · header.hud (brand, sound) · nav (I II III IV) · .clock (state name/in-world time)
  main > 4 × section.chapter.cN > .inner > (.eyebrow, h1/h2, .body [, form, .status])
  .caption (ritual) · .track (4 spacers: 140vh ×3 + 100vh)
  <script type="importmap"> · <script type="module"> imports → kit → WORLD definition → runtime
```

### 4.2 The runtime (world-agnostic — copy from `kit-demo.html`)

```js
const Q = K.detectQuality(), U = K.createShared();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0, .004);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .1, 3000);
const sky = K.createSky(U, Q, W.sky); const dome = K.createSkyDome(sky); scene.add(dome.mesh);
const env = K.createEnv(W.keys), lights = K.createLights(scene), glows = K.createGlows();
const wishLight = new THREE.PointLight('#ffb070', 0, 16, 1.4); scene.add(wishLight);   // every light exists from boot
const world = W.build({ scene, U, Q, sky, glows, camera });   // returns { group, swarms, particles, flocks, water?, release(), update?() }
const post = K.createPost(renderer, scene, camera, { pr: PR });
const rig = K.createCameraRig(camera, W.camera), pointer = K.createPointer();

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min((now - last) / 1000, .05); last = now;
  t += dt * (Q.reduced ? .35 : 1); real += dt; U.uTime.value = t;              // motion-scaled clock
  state.p = K.damp(state.p, clamp(scrollY / maxScroll, 0, 1), Q.reduced ? 6 : 2.2, dt);
  env.compute(state.p);
  K.syncUniforms(env, sky.uniforms, U, world.water?.uniforms);
  scene.fog.color.copy(env.fogColor); scene.fog.density = env.fogDensity;
  lights.apply(env, keyDir);                                                   // sunDir (y≥.15) lerped to moonDir by moonAmt
  world.swarms.forEach(s => { s.uniforms.uIntensity.value = env[s.envKey || 'swarm']; s.uniforms.uPopulation.value = env.population; });
  world.particles.forEach(p => p.uniforms.uAmount.value = env.particles);
  world.flocks.forEach(f => f.uniforms.uVis.value = env.silhouettes);
  glows.update(kind => kind === 'lamp' ? 1.2 + env.glow * 2.5 : .55 + env.glow * 1.25);
  renderer.toneMappingExposure = env.exposure; post.bloom.strength = env.bloom;
  world.update?.(dt, env, t, keyDir);
  /* keepsakes + wish light */
  rig.update(dt, { p: state.p, intro: state.intro, mouse: pointer, reduced: Q.reduced, time: real });
  dome.follow(camera);
  raycaster.setFromCamera(ndc.set(pointer.x, pointer.y), camera);
  world.swarms.forEach(s => s.setPointer(raycaster.ray, pointer.active(), dt));
  K.driveChapters(chapters, state.p, { gates: [introGate, 1, 1, 1 - rig.followBlend * 1.5] });
  post.render(dt, Q.reduced ? 0 : real);
}
```

A **world** is then just data plus one `build(ctx)` function (see the three in `kit-demo.html`; each is ~100 lines).

### 4.3 Shipping as a single file

The kit is plain ES module code. To ship: in the page's `<script type="module">`, keep the page's own imports (three + the 5 post-processing addons), then paste the whole of `ambient-kit.js` **without its import block**. `export` keywords are legal inside an inline module script, so nothing else changes. Then change every `K.foo` to `foo` (or wrap the pasted kit in `const K = (() => { …; return { createSky, … }; })()`). You can delete modules the world doesn't use.

---

## 5. Kit reference

Signatures are exact. `U` = shared uniforms, `Q` = quality tier, `r` = seeded RNG from `makeRng`.

### 5.1 Utilities
`TAU, clamp, lerp, smooth(t), easeInOut(t), damp(a, b, λ, dt), V3(x,y,z), col(hex), nextFrame(), wait(ms), mulberry32(seed), makeRng(seed) → r()` with `r.range(a,b)`, `r.pick(arr)`, `r.jitter(a)`.
Use `damp` for everything that follows a target. Use a seeded RNG so the layout you art-direct is the one visitors see.

### 5.2 Quality & shared uniforms
`detectQuality() → { mobile, reduced, dpr (≤1.5), fbm (5|3), density (1|.37), mist (2|1), reflectDetail (1|0) }` — `reduced` updates live.
`createShared() → { uTime, uFogColor, uFogDensity, uPR }` — pass these objects into many materials; one assignment updates all. Set `U.uPR.value = pixelRatio * innerHeight / 900` on resize (point sizes stay consistent across screens).

### 5.3 State
`createEnv(keys[]) → env` with `env.compute(p)` (eased per segment), `env.name`, `env.segment`, `env.f`. Works with any number of keyframes ≥ 2 (four is the convention).
`syncUniforms(env, ...uniformObjects)` — naming convention `key → uKey`.

### 5.4 Sky — `createSky(U, Q, layers) → { uniforms, defines, glsl }`, `createSkyDome(sky, radius=1000) → { mesh, follow(camera) }`
`glsl` defines `vec3 skyColor(vec3 dir, float detail)`; reuse it in any custom shader that needs reflections.

| Layer | Look | Main uniforms (env keys) | Use for |
|---|---|---|---|
| `fullsphere` | gradient wraps the whole sphere | skyTop/Mid/Horizon | space, abstract voids |
| `haze` | horizon melts into fog; below horizon = fog | fogColor | any world with a ground/sea |
| `sun` | big HDR disc (`uSunSize` rad) + scattering | sunColor, sunDir, sunAmt, glowAmt | outdoors, space |
| `clouds` | 2-layer fbm projected clouds, lit rims | cloudAmt, cloudLit, cloudDark | outdoors |
| `stars` | 3D-hashed twinkling stars (`uStarDensity` .92) | stars | night, space |
| `moon` | big soft disc + halos | moonAmt (`uMoonDir` fixed) | night |
| `aurora` | curtains toward −z | aurora | night, polar |
| `nebula` | domain-warped two-tone clouds + dust lanes | nebulaA, nebulaB, nebulaAmt | space, dreamscapes |
| `galaxy` | milky-way band around `uGalaxyAxis` | galaxyAmt | space, desert nights |
| `snell` | bright rippling window overhead + light shafts | sunColor (window colour), glowAmt, rays | underwater |
| `shoot` | meteor driven by `createShootingStars` | — | any night |

`createShootingStars(sky, { azimuth:[a,b], elevation:[a,b], every:[6,15], duration:.9 }) → update(dt, time, enabled)` — set `azimuth` to the direction the climax camera looks (`atan2(dir.z, dir.x)`); it shows up in water reflections automatically.

### 5.5 Surfaces & atmosphere
- `createWater(sky, U, Q, { y=-45, size=6000, waves=1, detail, shallows=[[x,z,r],…≤8], ice=false, pool:{center,radius} }) → { mesh, uniforms }` — reflects the real sky; fresnel; sun/moon glitter; optional turquoise shallows with foam rings around islands; optional frozen surface with Voronoi cracks; warm pool of swarm light (`poolAmt`). Env keys: `surface`, `shallow`, `poolAmt`. Keep water far below (~45 units) or lower `waves` for close water — glitter gets very busy when near.
- `createMist(sky, U, Q, { heights:[-34,-24], opacity:.28 })` — fbm mist banks between camera and ground.
- `createHeightfield({ size, seg, center:[x,y,z], height:(x,z)=>dy, color:(x,y,z,normalY,outColor)=>void, material }) → { mesh, heightAt(x,z) }` — flat-shaded per-face colour: seabeds, dunes, snowfields, meadows. Colour steep faces (`normalY < .9`) as rock.
- `createPlanet(sky, U, Q, { radius, position, colors:[a,b,c], rim, bands }) → { mesh }` — banded gas giant with terminator following `sunDir` and an atmosphere rim. Place it low and to the side so it peeks into frame.
- `addLightPattern(material, U, Q, { type:'caustics'|'dapple', scale, amount:{value}, color:{value} })` — adds projected light (underwater caustics, sun through leaves) to any `MeshStandardMaterial` incl. instanced props; fades with distance and on vertical faces. Drive `amount` from env (`caustics`).

### 5.6 Lights
`createLights(scene) → { hemi, key, fill, apply(env, keyDir) }`. Key direction is usually `sunDir` with `y ≥ .15`, lerped toward the moon direction by `moonAmt`; underwater use a fixed overhead direction (`W.keyDir`). Create **all** lights at boot (including the ritual's point light at intensity 0); adding lights later recompiles every material.

### 5.7 Terrain — the ring-stack generator
`ringStack(R, seed, profile, colors, { segments }) → { geometry, rf, topY(lx,lz), R }`
`placeLandmass(parent, rs, material, [x,y,z]) → { mesh, R, pos, top(x,z), edge(angle, rn=.88), randomPoint(r, maxRn=.78) }`
`terrainMaterial()` (flat-shaded, vertex colours) · `createOccupancy() → { add(x,z,r), free(x,z,r) }` · `radiusFn(R, seed)`.

A profile is a stack of rings (normalised radius, height × R, colour key, radial jitter, vertical jitter), a centre height, how many rings form the walkable top, and either a `tip` (spike, plus random stalactite `spikes`) or a flat `bottom`. Faces get one colour each (±7% jitter); colour values may be arrays (patchy mix). Winding is auto-corrected.

| Profile | Shape | Worlds |
|---|---|---|
| `floatingIsland` | grassy dome, overhanging lip, rocky underside to a jagged point | sky islands, snow islands, cloud kingdoms |
| `asteroid` | lumpy all round | space, cave ceilings, debris |
| `mesa` | flat top, banded cliffs (`band1..4`) | desert, canyon pillars |
| `mound` | rounded hill on the ground, flat bottom | coral, hills, snow drifts, burial mounds |
| `terrace` | stepped rings (`step` key) on a floating base | gardens, rice terraces, temples |

Placement pattern: `occ.add(...)` every landmark, bridge landing and ritual spot first, then rejection-sample props with `randomPoint` + `free`.

### 5.8 Props (instanced) — `new Props(U)`, `props.add(type, matrix4, color)`, `props.build(parent)`, `plant(props, kind, x, y, z, h, r, pal)`
Kinds: `crooked` (bent trunk + 1–2 foliage blobs, `accent` colours at `accentChance`), `pine`, `snowPine` (tiers lerp to `pal.snow`), `palm` (curved trunk + 7 drooping fronds), `crystal` (glowing cluster), `kelp` (tall, strong sway), `tube` (coral cluster), `brain` (coral), `boulder`.
`pal = { trunk, foliage:[…], accent:[…], accentChance, snow, crystal:[…], coral:[…], stone }`.
`addSway(material, U, amp, { yOffset, speed })` — wind/current sway for instanced meshes; sets a unique `customProgramCacheKey` (see pitfalls).

### 5.9 Landmarks, glows, connectors
- `prim.add(geometry, material, parent, x,y,z, rx,ry,rz)` and `prim.mat(hex)` (cached flat material). Landmarks are 8–20 primitives: lighthouse (stacked tapered bands + lamp + roof + beams), observatory (drum + half-sphere dome + glowing slit + telescope), cabin (box + 4-sided cone roof rotated 45° + glowing windows + chimney), arch (two boxes + lintel + hanging lamp), shrine gate, greenhouse (thin cylinder frame), stilt hut, pier.
- `createGlows() → { material(hex, kind), update(kind => multiplier) }` — every emissive bit registers once; brightness follows `env.glow` (windows light up at dusk with no extra code).
- `ropeBridge(props, parent, a, b, r) → { ropes, bulbs }` — sagging planks (5% missing), posts, 4 tube ropes, hanging bulb positions. `bulbs(parent, positions, glowMaterial)`.
- `tether(U, a, b, { color, sag, radius })` — glowing cable with pulses travelling along it (space, energy, vines of light).

### 5.10 Swarm — `createSwarm(U, opts) → { group, uniforms, mesh, halo, setPointer(ray, active, dt) }`
Hundreds of objects animated **entirely in the vertex shader** (no per-frame JS). Options: `count`, `spawn(i, r) → { x, y, z, speed, scale, color }`, `motion`, `body`, `halo` (additive glow points), `range`, `center`, `surfaceY`, `wind`, `fadeNear:[2.5,8]` (never let one fill the screen), `haloSize`, `haloStrength`, `light:{dir, color, ambient}` (for lit bodies). Set `swarm.envKey = 'flakes'` to drive a second swarm from its own env key.

| motion ↓ / body → | `lantern` (paper, ribs, flame) | `orb` (glowing sphere) | `jelly` (additive translucent bell, pulses) | `petal` (lit tumbling quad) |
|---|---|---|---|---|
| `rise` (loop upward, sway grows with height) | sky lanterns ✓ | embers, wisps ✓ | rising jellies | — |
| `fall` (drift down, spiral) | — | — | — | petals, leaves, big snowflakes ✓ |
| `orbit` (circle a centre, always visible) | — | satellites, seeds ✓ | — | — |
| `float` (spiral outward on a surface) | candle boats ✓(self-test) | floating lights | — | — |
| `pulse` (rise with breathing) | — | — | jellyfish ✓ | — |

`population` (0–1) reveals swarm members progressively (`seed < population`) — use it to make the swarm *accumulate* through the story. The pointer push makes members shy away from the cursor's line of sight.

Spawn distribution that feels alive: ~55% from the place itself (on surfaces), ~28% nearby in the air/water, ~17% far away and larger (depth). Vary speed, scale and colour per member.

### 5.11 Particles — `createParticles(U, { kind, count, spawn(i,r) → [x,y,z], color, size, range }) → { points, uniforms }`
Kinds: `firefly` (orbit + blink, additive), `dust` (slow drift, additive), `snow` / `marine` (fall & loop over `range`), `bubble` (rise, ring sprite), `smoke` (rise & expand, for chimneys/vents/incense). `uniforms.uAmount` (0–1) = visible fraction. Add to the world group if they should bob with it.

### 5.12 Flocks — `createFlock(U, { kind, count, center, radius, speed, spread, scale, color, wave }) → { mesh, uniforms }`
Kinds: `bird` (flapping V), `fish` (body wave, school), `manta` (big wing wave — also space whales at `scale: 7`). Dark colour mixed into fog by distance; `uVis` collapses members progressively (birds leave at night).

### 5.13 Ritual — `createKeepsake(U, camera, { text, origin, body:'lantern'|'orb', color, intensity=.9, scale=1.55, rise:[.7,.035], drift:[x,z], halo }) → { mesh, pos, age, inflate, done, update(dt) }`
Inflates (1.4 s), lingers, then rises with sway and drift; lantern bodies carry the visitor's words (canvas text, turned to face the camera); removed after 75 s. `textTexture(text, opts)` and `glowTexture()` are exported for your own objects. Follow it with `rig.follow({ getPos: () => k.pos, age: () => k.age, onEnd })` and drive the shared point light from `k.pos` / `k.inflate`.

### 5.14 Camera — `createCameraRig(camera, { pos:[7 keys], tgt:[7 keys], introPos, introTgt })`
`rig.update(dt, { p, intro, mouse, reduced, time })` composes: spline position/target (centripetal Catmull-Rom; keys 0/2/4/6 = chapters I–IV) → intro descent (easeInOut) → follow blend (orbit around the ritual object, damped, ~13.5 s, soft return) → pointer parallax (×1.4 / ×.75, ×.3 if reduced) → handheld breath. `rig.followBlend`, `rig.following`, `rig.resize(w,h)` (FOV 45° landscape / 52° square / 62° portrait).
`createPointer() → { x, y, update(dt), active() }` (mouse + touch, smoothed).

### 5.15 Post — `createPost(renderer, scene, camera, { pr, bloom:{strength, radius, threshold}, grade:{grain, vignette, sat, curve, shadowTint, highTint, lift} }) → { composer, bloom, grade, setSize(w,h,pr), render(dt, time) }`
Chain: RenderPass → UnrealBloom (threshold 1.05) → OutputPass (ACES + sRGB) → grade (saturation 1.04, teal-indigo shadows, amber highlights, gentle S-curve, lifted inky blacks, vignette .55, film grain .045). For a cold world you may swap `highTint` to a pale gold and keep shadows indigo; keep the rest.

### 5.16 DOM helpers & audio
`driveChapters(items, p, { plateau:.045, fade:.11, drift:150, gates:[…] })` — opacity plateau around each chapter centre, drift with scroll, `--o` CSS variable for staggered entrances, toggles `.is-active` and `aria-hidden`; returns the current chapter index. `splitLetters(el)` for the letter-by-letter title reveal.
`createAmbience(AMBIENCE.air|underwater|space|garden|winter) → { toggle(), ritual() }` — seamless brown-noise wind through a breathing low-pass, a slow drone, bell chimes on a pentatonic scale through a feedback delay, optional bubble/chirp blips; starts only on a user click.

---

## 6. Extending the kit

When a world needs something new, add it **to the kit** as a module with the same conventions, then add it to `kit-selftest.html`.

- **Shader conventions**: start custom shaders with `glslNoise(Q.fbm)`; apply fog with `fogAmount(uFogDensity, depth)` using `max(depth, 0.0)` (never `pow` a negative); accept `U.uTime` / `U.uFogColor` / `U.uFogDensity` as shared uniform objects; expose tunables as uniform objects whose names follow the env convention (`uFoo` ⇐ `env.foo`).
- **New sky layer**: add an `#ifdef SKY_X … #endif` block in `SKY_GLSL` before the haze step; enable with `layers: { x: true }`. Use direction-based, seam-free coordinates (avoid raw `atan` in noise — it seams at ±π; use `normalize(d.xz)` on a circle or `d.xz / (|d.y| + k)`).
- **New swarm motion or body**: add `#elif defined(SWARM_X)` in `SWARM_MOTION` (set `c`, `life`, optionally `vPulse`) or a body in `BODY_GEOMETRY` + a fragment branch. Keep the fade and `fadeNear` logic.
- **New terrain profile**: add to `PROFILES` (rings outward/downward, set `surface`, `tip` or `bottom`, colour keys) — no code needed.
- **New prop kind**: add a geometry factory in `PROP_GEOMETRY`, a material in `Props`, and a branch in `plant()`.
- **New particle kind / flock shape**: add a `#elif defined(P_X)` branch / a vertex list in `FLOCK_SHAPES`.
- **`onBeforeCompile` injections** must chain the previous hook and set a unique `customProgramCacheKey` (as `addSway` and `addLightPattern` do).

Ideas not yet in the kit, with the technique: rain (stretched `Points` falling fast + ripple rings on water), lightning (one-frame sky flash + bloom), god rays above water (additive stretched cones), heat shimmer (UV wobble near the horizon in the grade pass), Voronoi crystals floor, butterflies (flock with flapping quads and colour), lily pads (instanced flattened discs on water), clouds as a floor (mist planes with high opacity + `fullsphere` sky).

---

## 7. Camera & composition

- 7 keys per curve, spaced uniformly so keys 0/2/4/6 sit exactly on chapters I–IV; keys 1/3/5 shape the transitions (often the most beautiful frames — check them).
- **Frame around the text.** Chapter I text is bottom-left → aim the target left of and below the hero so the hero sits upper-right. Chapter III text is top-left → put the moon/bright event right of centre. Chapter IV → pull back and up so the ritual spot sits in the upper half.
- Chapter III looks **up** through the swarm (target 20+ units higher than the camera): the swarm reads best against sky.
- Backlight chapter I: put the sun/light source in frame behind the hero.
- Check every segment for props passing through the camera; move keys, not props.
- Intro: start 2–3× farther and higher than key 0, ~6.5 s easeInOut, chapter I text fades in during the second half.
- Underwater and space: no horizon to anchor composition — anchor with the light source (Snell's window, sun, planet limb) instead.

## 8. The DOM layer

- **Type**: display serif with italics (Cormorant Garamond 300; alternatives Fraunces, Playfair Display, Italiana, Instrument Serif) + quiet sans (Manrope 300/500; alternatives Inter, Jost, Work Sans). `h1 clamp(54px,8.4vw,140px)`, `h2 clamp(40px,5.2vw,86px)`, line-height .95, `letter-spacing:-.015em`; body 15px/1.85 max 36ch; eyebrows and buttons 10–11px uppercase, `.28–.34em` tracking.
- **Layout**: chapters are fixed overlays (opacity from progress), the scroll distance comes from invisible spacers. Alternate positions (bottom-left, right, top-left, bottom-centre). Corners: brand top-left, sound top-right, state/clock bottom-left, roman-numeral nav bottom-right. Gutter `clamp(20px,6vw,96px)`.
- **Legibility without boxes**: a fixed scrim of soft gradients + a radial blurred backdrop behind each chapter's text (`.inner::before`) and behind the ritual caption.
- **Staggered entrances** from one variable: eyebrow `translateY(calc((1-var(--o))*8px))`, heading `*18px`, body `*30px`, form `*40px`.
- **Loader**: pure CSS while the CDN loads (a small glowing glyph that matches the world), status lines between build stages (`await nextFrame()` between stages), then the letter-by-letter title, a 2.2 s fade, the camera descent. `history.scrollRestoration='manual'` and no scrolling until ready.
- **HUD clock**: show the state name, and for time-based worlds an in-world clock interpolated per keyframe (`18:42 → 19:51 → 00:16 → 05:22`).

## 9. Motion, performance, responsiveness, accessibility

| Thing | Value |
|---|---|
| Scroll smoothing λ | 2.2 (6 reduced) |
| Pointer smoothing λ | 2.5 |
| Swarm rise | 0.35–1.2 units/s over ~110 units (≈2 min loop) |
| Sway / tilt | ±0.7 units / ±0.12 rad |
| World bob | ±0.3 units at 0.22 rad/s |
| Intro | 6.5 s easeInOut |
| Follow | ~13.5 s, blend in λ 1.1, out λ .7 |
| Loader fade | 2.2 s `cubic-bezier(.22,.7,.12,1)` |

If something looks busy, halve its speed before removing it.

Performance: instancing and GPU animation for everything repeated; pixel ratio ≤ 1.5; adaptive drop to 1.0 if the first 150 frames after the intro average > 1/42 s; mobile tier (`Q.density` ≈ .37 for counts, 3 fbm octaves, 1 mist layer, no clouds in reflections); no shadows, no MSAA; constant light count.
Responsive: `rig.resize`, `renderer.setSize`, `post.setSize`, `U.uPR`; mobile CSS stacks all chapters bottom-left at 22px gutters with smaller type.
Reduced motion: time ×0.35, sway ×0.4, parallax ×0.3, no intro descent, no shooting stars, static grain, CSS animations off, faster scroll catch-up.
Accessibility: real headings in the DOM, `aria-hidden` on hidden chapters, buttons with `aria-pressed`, visible focus outlines, a labelled input, `aria-live` status, `<noscript>` line.

## 10. Pitfalls (all real)

1. **Black screen with bloom** → multisampled HalfFloat render target. Use `samples: 0` (the kit does).
2. **Hunting NaN/Inf**: render the scene into a small HalfFloat target, `readRenderTargetPixels` into a `Uint16Array`, count values with exponent bits all 1 (`((v>>10)&31)===31`), hide scene children one by one. Usual causes: `pow(negative, x)`, `normalize(vec3(0))`, `asin` out of range.
3. **Milky veil** → bloom threshold < 1, mist opacity > .3, horizon/fog too light, haze band too wide, exposure too high. Snowy/pale worlds need exposure ≈ .84.
4. **Swarm or moon blows out the climax** → keep the budget in 3.2.
5. **A swarm member on the camera** → `fadeNear`.
6. **Text over the brightest thing** → compose the camera and place sun/moon around the text.
7. **Caustics/light patterns too strong or aliasing far away** → amount .15–.25, smaller cells (`scale` ≈ .55), distance fade (built in).
8. **Props in instanced meshes sharing a cached shader with the wrong sway** → `onBeforeCompile` closures look identical to Three's cache; set `customProgramCacheKey`.
9. **`env` contains derived keys** (`name`, `segment`, `f`, `compute`) — never iterate `env` to interpolate; iterate the keyframe keys (the kit does).
10. **Background tabs**: `requestAnimationFrame` and CSS transitions pause; a loader awaiting rAF hangs. `nextFrame()` resolves on a timeout too. Don't judge performance in a hidden browser pane (~3 fps).
11. **Stale cache** while testing with `python -m http.server` → add `?v=N` to the URL.
12. **Point sizes** must scale with drawing-buffer height (`U.uPR`).
13. **Lights added late** cause a recompile hitch → create all at boot.
14. **Cylinder UVs**: on `CylinderGeometry`, `u = .25` faces +x and `uv.y = 1` is the top (lettering, gradients).
15. **Vertex/instance colours are linear** → build from `THREE.Color`.
16. **Close water glitters too much** → lower `waves`, or keep the water far below.
17. **Large flat ground at the fog limit shows a hard line** → fade patterns with distance, make far terrain rise into walls (reef seabed), or keep fog dense enough that the edge is fully fogged.
18. **Port already in use** when serving → check with `lsof -nP -iTCP:<port> -sTCP:LISTEN`; never kill a server the user started without saying so.

## 11. World recipes

### 11.1 Tested (open them, copy them)

| World | File | Modules |
|---|---|---|
| **The Lantern Archipelago** — floating islands at sunset, wish lanterns | `index.html` | islands, lighthouse, shrine, cottage, bridges, sea, mist, rise+lantern swarm, fireflies, birds, smoke, wish lantern with lettering |
| **The Quiet Orbit** — asteroid gardens around a gas giant | `kit-demo.html?world=orbit` | sky fullsphere+nebula+galaxy+sun+stars+shoot, planet, `floatingIsland` + `asteroid`, observatory, palms, crooked trees, crystals, tethers, orbit+orb swarm, dust, space whales (manta), orb keepsake |
| **The Lantern Reef** — coral garden, rising jellyfish | `kit-demo.html?world=reef` | sky snell+haze, dense fog, heightfield seabed, caustics on terrain & props, `mound` coral, tube/brain coral, kelp, boulders, sunken arch, pulse+jelly swarm, marine snow, bubbles from vents, fish school, mantas, pearl keepsake |
| **Hollow Pines** — snow islands, aurora night | `kit-demo.html?world=pines` | sky sun+clouds+stars+moon+aurora+shoot+haze, frozen lake (ice water), snow islands, snow pines, cabins with smoke, bridges + bulbs, rise+orb lights, fall+petal flakes, fine snow, ravens, lantern keepsake |

### 11.2 Blueprints (assembled only from kit modules; tune with screenshots)

**Hanging Gardens** — terraced garden islands; plant a seed that blooms into light.
`terrace` + `floatingIsland` profiles · crooked trees with blossom accents (`#d99a8c` at 20%), pines, topiary (`foliage` blobs) · `addLightPattern(dapple)` · water at -45 · swarm `fall+petal` (rose `#e8a49a`, apricot `#f0b48a`, cream `#efe2c8`) + `rise+orb` fireflies at night · `firefly` particles · `bird` flock (butterflies: same flock, warm colours, small scale, fast `wave`) · state: morning mist → noon → rain at dusk → glowing night bloom · palette warm apricot/rose/honey vs misty blue `#9fb6c8`, slate `#4a5a6e` · ritual: seed (orb keepsake) that rises after a 3 s bloom you build with `prim` cones · ambience `garden`.

**Glass Dunes (desert)** — mesas over a sea of dunes; caravans leave glass lanterns.
`createHeightfield` dunes (`height = sum of long sines + small ripples`, colours `#d9a77a` lit / `#8a5d6a` shadow) · floating `mesa` profiles (bands `#d98a5a #b86a52 #e0b080 #8a5a5a`) · sky sun+clouds(low cloudAmt)+stars+galaxy+shoot+haze · swarm `rise+lantern` sparse · `dust` particles in the light · camel caravan = `bird` flock shape replaced by a small walking silhouette or simply distant `prim` silhouettes on a ridge · state: noon haze → golden → milky-way night → dawn · cool family must carry the night: dusty indigo `#3b3d6b`, violet `#6a5a8a`.

**Isle of the Last Light (tropical)** — atoll at sunset; candle boats float out to sea.
water with `shallows` around each island + foam, `waves` .6 · low `floatingIsland` islands sitting near the water (y ≈ −1) or `mound` with a sand colour ring · palms · stilt huts and a pier (`prim` + `ropeBridge` without sag) · swarm `float+lantern` (candle boats, `surfaceY` just above water) + later `rise+lantern` · `bird` flock (gulls), dolphins (`fish` flock, large, arcing — add a vertical parabola to the flock path) · state: afternoon → sunset (climax) → blue hour → moonrise · turquoise must be muted (`#3fa3a0`), deep sea `#163e5c`, warm mango `#ffb067`, coral `#f08a6c`.

**Cloud Kingdom** — towers on a sea of clouds; paper birds carry letters.
`fullsphere`-free sky with sun+clouds+stars+moon · no water: 2–3 `createMist` layers at high opacity (.7–.9) as a cloud floor, coloured by `fogColor`/`skyHorizon` · `terrace` and `floatingIsland` with white/cream stone towers (`prim` cylinders + cones) · `tether` as banners/lines between towers · swarm `rise+orb` lanterns + `bird` flock of white paper birds · state: dawn above the clouds → bright noon → storm (dim, dense mist) → starlit calm.

**Autumn Hollow** — a forest island in the rain; leave a lit leaf.
`floatingIsland` with autumn foliage (`#c7864f #d9a066 #b86a52 #8a9a5a`), `crooked` trees dense · swarm `fall+petal` leaves (warm, many) · rain: add a `P_RAIN` particle kind (stretched fast `snow`) · water with ripples (`waves` 1.2) · state: golden afternoon → rain → stormy night with a lantern-lit cottage → clear frosty dawn.

## 12. QA procedure

1. Fresh load (`?v=N`), zero console errors and warnings. If you changed the kit, run `kit-selftest.html`.
2. Loader → title reveal → fade → descent → chapter I appears → scroll unlocks.
3. Screenshot p = 0, 1/6, 1/3, 1/2, 2/3, 5/6, 1 (drive scroll and the smoothed progress directly while testing). For each: text legible and not over the brightest element; composition around the text; nothing blown out; no milky veil; no prop through the camera; both colour families present.
4. Ritual end to end: object appears on its spot, words readable, camera follows and returns, caption fades, status updates, a second release works.
5. Mobile emulation (375×812), reduced motion, window resize across breakpoints.
6. Performance on a real foreground tab (~60 fps on a laptop).
7. `grep` the file: the only URLs are the pinned three.js CDN and Google Fonts. Remove debug hooks (`window.__…`).

Testing tip: temporarily expose `window.__demo = { state, env, rig, go(f) }` (as `kit-demo.html` does) to jump between chapters and toggle passes; if the browser pane is hidden, hide the loader manually and set `state.intro = 1`.

## 13. Kickoff prompt

Give an agent this guide, `ambient-kit.js`, `kit-demo.html` and `index.html`, plus:

```
Build a single-page website for a fictional place called "[WORLD NAME]": [premise with a ritual].
It must feel like a quiet interactive art piece (Awwwards Site of the Day), not a tech demo.

Follow "Ambient Worlds — A General Guide" exactly: design the world sheet and the four keyframes
first (Parts 2–3), then build with ambient-kit.js using the runtime template from kit-demo.html.
Reuse the engine, not a layout: design the place, landmarks, camera keys, palette and copy for this
world (anti-reskin rule). Use index.html as the benchmark for polish (copy, typography, loader, HUD).

HARD CONSTRAINTS: one self-contained index.html (paste the kit inline, Part 4.3); Three.js r160 via
import map, official addons only; no external assets; max two Google Fonts; 60 fps; mobile tier;
prefers-reduced-motion; correct resize; zero console errors; commented code.

WORLD SHEET: [paste the filled sheet from Part 2.1]

Before finishing, run the QA procedure in Part 12 and report what you checked and what you couldn't.
```

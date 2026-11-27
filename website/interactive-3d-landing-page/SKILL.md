---
name: Interactive 3D Landing Page
description: 'Builds a scroll-driven, interactive 3D landing page that feels like a quiet art piece: a hand-designed world (floating islands, a reef, space, a snowy forest, anything) that the camera travels through as you scroll, with glowing swarms, a sky that changes colour, and one interactive moment at the end. Delivered as a single HTML file with a live preview. Just name a brand or a world, like "a 3D landing page for my coffee roastery".'
---

# Interactive 3D Landing Page

Designs and builds a procedural 3D website with Three.js: one place, a swarm of small
living lights, a sky and ground that recolour as the visitor scrolls through four
chapters, and one meaningful interaction (a "ritual", or a brand's call to action) in
the last chapter. Everything is drawn in code: no images, models or sound files. The
result is one self-contained HTML file, tested in a headless browser on desktop, mobile
and reduced motion, and delivered as a live preview the user can download. It never
puts invented facts about a real business on the page.

## When to Use

- "Make an interactive 3D landing page for my coffee roastery."
- "Build a 3D website for our winter festival, something like an art piece."
- "Create an immersive scroll world about the deep sea."
- "Make the reef darker and the jellyfish slower" (revising a page from this chat).

Not for ordinary multi-page business sites, shops or dashboards (use `sites`), or for
3D product viewers of a real model file.

## Start Here

When this skill is open, the user's message starts the build, even if it only names a
subject ("a 3D page for my bakery", "space"). Begin straight away; do not ask whether
they want a 3D page.

- To start you need one thing: **what the page is for** (a brand, product or event, or
  a pure art piece about a subject). If the message names a subject, that is enough.
- For a brand, ask in one `clarify` for whatever is missing of: the name on the page,
  the call to action and its link, and 2–3 facts to say about them. Everything else has
  a default (`references/templates.md` §1).
- Carry on without pausing except at the one **Stop** (the design). It exists because a
  build takes many minutes; never skip it, even if the user says "just build it".
- A user who comes back with changes ("warmer", "fewer jellyfish", "new headline") goes
  straight to step 5 with the existing page.

## Prerequisites

No connected apps. Everything runs in the sandbox with `terminal`, `write_file`,
`read_file`, `patch`, `media_analyze` and `publish_artifact`. `qa_render.py` needs the
sandbox's headless Chrome (installed by default) and network access to the three.js CDN.

## How to Run

Plan with `todo` (one item per step). Work in the hidden folder
`/tmp/.world-<slug>/` (the dot keeps working files from being sent to the user).
The `templates/` files (.html, .js) are not in the skill's file list: open them with
`read_file` at `${COMPUTER_SKILL_DIR}/templates/<file>` or copy them with `terminal`.

Read before step 2: `references/ambient-world-guide.md` Parts 1–3 (the genre, designing
a world, the colour system). Read before step 3: Parts 4–5 and 7–10 (runtime, kit
reference, camera, DOM, motion, pitfalls) and `templates/kit-demo.html`. Use
`templates/lantern-archipelago.html` as the benchmark for polish (copy, typography,
loader, HUD).

## Procedure

### 1. Brief

Work out from the message (and one `clarify` if needed, see Start Here) what the page
is for, the name, the call to action and its facts. For an art piece, pick the world
yourself from the subject; the guide's §11 recipes and blueprints are good starting points.

### 2. Design

Fill the world sheet in `references/templates.md` §2, following guide Part 2 (state
axis, chapters and copy, ritual, delights) and Part 3 (two colour families, brightness
budget, four keyframes built with the §3.3 procedure). Write the four chapters' copy:
eyebrow, a 3–6 word headline with one italic phrase, 1–2 concrete sentences. Design a
new place, palette, camera and copy for this world: never recolour an example (the
anti-reskin rule, guide §2.6).

**Stop.** Show the design summary (`references/templates.md` §3) and wait for "go" or
changes. Apply changes and show it again only if the concept changed.

### 3. Build

1. Copy `${COMPUTER_SKILL_DIR}/templates/ambient-kit.js` into the work folder.
2. Write `world.html` there with `write_file`, starting from the runtime and page
   skeleton in `templates/kit-demo.html` (guide §4.1–4.2): the world sheet as the top
   comment, `import * as K from './ambient-kit.js';`, a `WORLD` object (keys, sky
   layers, camera keys, `build(ctx)`), the four chapters, loader, HUD and ritual.
3. Add the QA hook from `references/templates.md` §4 near the end of the module script.
4. Use only kit modules from the guide's "rendered in a finished world" row where you
   can; anything from the other rows needs a tuning pass with screenshots. If a world
   needs something the kit lacks, write it with the guide's Part 6 conventions inside
   `world.html`.

For a brand page, the call to action is real: the chapter IV form or button goes to the
user's link (`<a href>` or a form `action`), and any email field says what it is for.

### 4. Test and tune

```bash
cd /tmp/.world-<slug>
python3 "${COMPUTER_SKILL_DIR}/scripts/build_page.py" world.html qa.html --kit ambient-kit.js
python3 "${COMPUTER_SKILL_DIR}/scripts/qa_render.py" qa.html shots
```

`build_page.py` inlines the kit into one file. `qa_render.py` renders it in headless
Chrome and saves `shots/desktop_<p>.png` at the seven scroll points, `mobile_*` at
375×812 and one reduced-motion frame, and reports console and page errors.

- Fix every error first (`page_errors`, `console_errors`, `webgl: false`), then review
  every screenshot with `media_analyze` using the questions in
  `references/templates.md` §5. Fix with the guide's numbers (§3.2, §10), never by
  guesswork, then rebuild and re-render.
- Do at most three tune rounds, then deliver and say what you would still improve.
- A screenshot is the only proof of how a frame looks. Never describe a frame you did
  not render.

### 5. Ship

```bash
python3 "${COMPUTER_SKILL_DIR}/scripts/build_page.py" world.html index.html --kit ambient-kit.js --ship
python3 "${COMPUTER_SKILL_DIR}/scripts/check_page.py" index.html
```

`--ship` removes the QA hook. `check_page.py` must print `"ok": true` (only the three.js
CDN and Google Fonts, no local files or assets, no debug handles, reduced motion and
viewport present). Then `publish_artifact` the file with `kind: "html_preview"` and a
descriptive filename (`<world-name>.html`), and reply with the delivery message in
`references/templates.md` §6. Do not publish the screenshots or `qa.html`.

For revisions: `patch` `world.html`, then run steps 4 and 5 again and publish the new
version.

## Automation

None. This skill builds on request; there is nothing to schedule.

## Guardrails

- No external assets: no images, models, textures, HDRIs or audio files, and no
  libraries beyond three.js r160 and its official addons. Canvas-drawn textures and
  Web Audio are fine. `check_page.py` enforces it.
- A real brand's page carries only facts the user gave. No invented claims, prices,
  awards, testimonials or customer numbers. No other company's logo or trademark.
- Sound starts only when the visitor clicks the sound button.
- The page respects `prefers-reduced-motion`, works on mobile, and keeps real headings,
  labelled inputs and visible focus (guide §9).
- Never say the page runs at 60 fps or that the sound is tuned: the sandbox cannot
  measure either. Say what was checked and what was not.

## Pitfalls

- A recoloured copy of an example world. Design the place, camera and copy for this
  subject; reuse only the engine.
- A washed-out, milky frame. Darken horizon, fog and mist and lower exposure (guide
  §3.2, §10.3), not more contrast.
- The swarm or moon blowing out the climax, or one swarm member filling the screen.
  Keep the brightness budget and `fadeNear`.
- Text over the brightest thing. Move the camera keys, not the text (guide §7).
- Shipping with the QA hook or the kit as a separate file. Always build with `--ship`
  and run `check_page.py`.
- Judging motion or speed from screenshots. Headless rendering is software WebGL: slow,
  but the frames are right.

## Verification

- `qa_render.py` reports `"ok": true`: WebGL on, no page or console errors.
- Every chapter, the mobile frames and the reduced-motion frame were reviewed with
  `media_analyze`, and the text is legible in each.
- `check_page.py` on the shipped file reports `"ok": true`.
- The user has a live preview and the single HTML file.

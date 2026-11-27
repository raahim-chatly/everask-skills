# Templates

Fill every <placeholder> from the user's brief or your own design. For a real brand or
product, every fact on the page (names, claims, prices, dates, links) comes from the user;
if one is missing, leave it out. Never make one up. Invented lore is only for fictional
worlds and for the poetic layer of a brand page.

## 1. Brief: what to ask, and defaults

| Item | Ask? | Default |
|---|---|---|
| What the page is for: a brand/product/event, or a pure art piece | Yes, if unclear | Art piece for the subject the user named |
| Name on the page (brand or world name) | Only for a brand | You invent the world name |
| The one action at the end (chapter IV): join the waitlist, book, buy, visit, or a ritual | Only for a brand | A ritual that fits the world |
| The link the action goes to | Only for a brand with a real action | No link; the ritual is the action |
| Mood or world idea ("calm underwater", "neon night city") | No | You pick from the subject (guide §2, §11) |
| Facts for the copy (what they sell, 3 key points) | Only for a brand | None |
| Fonts, colours | No | Guide §3 and §8; a brand's colours become the warm accent only |

## 2. World sheet (fill in, then keep it as the comment at the top of the page)

```
WORLD SHEET
WORLD NAME / PREMISE (one sentence, with a ritual in it):
FOR: <brand/product/event, or "art piece">     CALL TO ACTION (chapter IV): <action + link, or the ritual>
PLACE (hero + 2–3 landmarks):
CONNECTORS (bridges, tethers, vines, piers):
SWARM (what, motion, body):          AMBIENT PARTICLES:          SILHOUETTES:
GROUND / SURFACE:                    SKY LAYERS:
STATE AXIS and its 4 states (I warm/wide → II transition → III climax → IV hopeful):
WARM FAMILY (3–4 hex):               COOL FAMILY (3–4 hex):
RITUAL (input → object → where it goes):
DELIGHTS (one rare sky event, one personal trace, two living details, one cursor behaviour, sound):
FONTS (display serif with italics + quiet sans):
CHAPTER COPY:
  I   eyebrow / headline (one italic phrase) / 1–2 sentences
  II  …
  III …
  IV  … + form label + button text
```

For a brand page: the world is a metaphor for what the brand does (a coffee roaster →
a dawn harbour of warm lanterns; a meditation app → a slow reef; a winter festival →
snow islands). Chapters I–III carry the brand's real points as poetic copy; chapter IV
is the real call to action (the ritual input can be the email field; releasing the
object is the "submit" moment).

## 3. Design summary shown at the Stop (keep it short)

```
**<World name>**: <premise in one sentence>
- Place: <hero and landmarks>   - Swarm: <what>   - Sky/ground: <layers>
- Journey (scroll): I <state> → II <state> → III <state> → IV <state>
- Palette: warm <hex hex hex> · cool <hex hex hex>
- Ritual / call to action: <what the visitor does>
- Delights: <list>
Chapter headlines: I "…" · II "…" · III "…" · IV "…"
Reply "go" to build it, or tell me what to change.
```

## 4. The QA hook (paste near the end of the page's module script)

`qa_render.py` drives the page through it; `build_page.py --ship` deletes it. Adapt the
names to your runtime (`state`, the loader id), keeping the markers exactly.

```js
/* QA-HOOK:START — test hook for qa_render.py; build_page.py --ship removes it */
window.__qa = {
  go(p) {
    document.getElementById('loader')?.classList.add('is-done');
    document.body.classList.remove('is-loading');
    state.ready = true; state.introOn = true; state.intro = 1;
    const m = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    scrollTo(0, p * m); state.p = p;
  }
};
/* QA-HOOK:END */
```

## 5. Screenshot review (for each frame `qa_render.py` saved)

Answer for every frame, with `media_analyze` on the PNG:

1. Is the chapter's text legible and not on top of the brightest thing?
2. Is the hero composed around the text (guide §7)?
3. Anything blown out (swarm, moon, sun) or a milky veil over the frame (guide §10.3)?
4. A prop or swarm member filling the screen?
5. Are both colour families present?
6. Mobile: does the text fit at 375 px; is the button reachable?

Fix with the guide's numbers (§3.2 brightness budget, §10 pitfalls), rebuild, re-render.

## 6. Delivery message

```
Here is **<World name>**, your interactive 3D landing page: <preview card>.
Scroll to travel through it: <one line per chapter>. <The ritual/call to action> at the end.

What I checked: renders with no errors; every chapter on desktop, mobile and
reduced motion; only the three.js CDN and Google Fonts are loaded.
Not checked here: frame rate on a real graphics card and the sound by ear; try it in a
browser on your laptop and phone.

It's one HTML file: you can host it anywhere (any static host, or your site builder's
"custom HTML" page). Tell me what to change: colours, copy, the world itself.
```

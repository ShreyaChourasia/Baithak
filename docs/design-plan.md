# Design plan: Baithak

Following `premium-web-design`: plan → build (Impeccable, Operate mode) → anti-slop review → phone + reduced-motion checks.

**Visual thesis (revised 19 Dec, owner's call: light and festive):** a printed floor plan on warm paper, the way a wedding planner would pin it up. Heaters throw soft saffron pools; draughty corners are a cool slate tint; guests are small rani and peacock points. One festive ornament only: a toran strip of marigold and rani blossoms along the top edge. The earlier night-tent look was dropped as too dark and heavy on video.

**Mode:** the planner is **Operate** (a tool: restraint, density, 150–250 ms motion, familiar controls). The start screen and seat finder get a little more character but stay task-first. No landing-page sections, no testimonials, no card grids.

Note: the UI UX Pro Max search suggested a pink "romantic wedding" system with a script font. Rejected: it reads as an invitation template, has no Devanagari, and fights the brief's winter-night direction.

## Fonts

| Role | Font | Why |
|---|---|---|
| Display (start screen title, table numbers on print cards, seat-finder answer "Table 7") | **Tiro Devanagari Hindi** | Serif with real Latin + Devanagari drawn as one family; feels like printed wedding stationery without being a script |
| UI and body (everything else: labels, buttons, rules, data) | **Mukta** 400 / 500 / 600 | Clean humanist sans with full Devanagari; Hindi and English names line up at the same x-height. Tabular numbers for scores |

Self-hosted through `@fontsource` (no runtime Google call; works on venue Wi-Fi). Fixed rem scale, ratio 1.2, base 15 px in the planner, 17 px on the phone finder.

## Colours

| Token | Hex | Role |
|---|---|---|
| `bg` | `#FBF6EC` | Page: warm paper |
| `paper` / `surface` | `#FFFDF8` | Tent floor, panels, cards |
| `ink` / `ink-2` / `ink-3` | `#2A1E1A` / `#5E4F45` / `#7F6E60` | Text: 15:1, 7.6:1, 4.8:1 on `bg` |
| `marigold` | `#F2A33A` | Warmth, heater glow, the one primary button, focus ring; `#9A5200` when used as text |
| `rani` | `#D6336C` | Bride's side dots |
| `peacock` | `#12897B` | Groom's side dots, ramp path, "Kept" |
| `cold` | `#4F7391` | Draughty zones (tint + hatch) and entrances: the only blue |
| `danger` | `#A8243A` on `#FCEDEF` | Conflict card and errors |

Focus on the map: when a table, a guest or a re-plan change is selected, everything else steps back to 16–40% opacity so the story is visible at a glance (and on video).

## Screens

**1. Start.** Full-bleed night with a dim, static top-down sketch of the demo tent (real SVG of the seed venue, not stock art). Title in Tiro: "Seat everyone warm." One sentence under it. Two actions only: **Try the demo wedding** (primary, marigold) and "Upload your guest list" (secondary). Nothing else.

**2. Planner workspace (the hero).**
- Left ~70%: the SVG venue map. Tables = rings of 10 seat dots; dot colour = side; empty seat = hollow. Heaters = soft radial marigold glow (the heat map is literally the light). Entrances show a frost hatch fan. Stage, speakers, buffet, ramp drawn as thin ivory line icons with labels. Zoom/pan; click a table to see its guests.
- Right ~30% panel (`#211E25`), top to bottom: rule input box ("Type a rule in Hindi, English or Hinglish…") → confirmation cards stack → confirmed rules list (plain sentences) → "What matters most" goal sliders (Warmth for elders, Keep sides mixed ↔ separate, Friends together, Near the stage for parents) → sticky footer with the single **Plan seating** button and "Rules kept 14/14".
- Top bar: wedding name, guest count, "RSVP change" button, versions/undo.
- Loading: the Plan button expands into the Step Functions steps (Checking list → Reading rules → Finding seats → Explaining → Saved) with the live step marked. No spinner over the map.
- Empty: map shows the venue with hollow seats and one line: "Add guests, then Plan seating."

**3. Guest detail / "Why here?"** Popover anchored to the dot (portal, never clipped). Name in Mukta 600 with relation, table number, then 2–4 deterministic reasons as a short list with tiny warmth/ramp/apart glyphs, then the optional Bedrock one-liner in italic, labelled as a summary. "Move" and "Lock seat" actions.

**4. RSVP change → diff → Flip.** Compact dialog: "Who changed?" (search household or add new) + "+ / −" party size. On confirm, the same progress steps run, then a diff strip slides under the top bar: **5 added · 3 moved · 0 rules broken**, each number clickable to highlight those dots.

**5. Conflict card.** Replaces the diff strip in maroon: "These 2 rules can't both be true:" then the two rules as sentences, then one-click fixes ("Make 'Dadi at Table 1' a preference", "Open Table 1 to everyone"). Each fix re-plans.

**6. Guest seat finder (phone first).** Ivory paper surface (outdoors, bright phone). Language toggle हिंदी / English top-right. One input: "Your name". Typo-tolerant matches as large tap rows (name + family, no phone numbers). Answer: "Table 7" huge in Tiro, then a simplified map with only the entrance, the guest's table highlighted, and a dotted walking path. Nothing else of other guests is shown.

## The one special moment

**The 6 PM re-plan.** After "Kapoor family +5", the whole map holds perfectly still; the 5 new dots fade in at their seats and only the 3 moved dots glide along short arcs to their new seats (GSAP Flip, ~600 ms, ease-out, 40 ms stagger), each leaving a brief marigold trail. Then the diff strip counts in. Stillness of the other 395 dots is the point: it shows "minimal disruption" without a word.

Reduced motion: dots swap instantly; moved and added dots get a 2 s marigold ring highlight; diff strip appears without animation.

Everything else animates only for state (popover in 160 ms, panel changes 200 ms). No page-load choreography, no confetti, no gradients except the heater light itself.

## Checks before each screenshot

- Anti-slop gates (`library/no-ai-design-slop/GUIDE.md`), Impeccable `audit.md` + `polish.md`
- 1440 px and 390 px widths, keyboard path through Plan + Why here + RSVP, `prefers-reduced-motion`, Hindi names render without clipping


## Motion (revised 19 Dec, from UI_UPGRADE_PROMPT.md)

Library split: Motion (`motion/react`) for panel UI, GSAP for the SVG map only. Map motion runs on `transform`/`opacity`; ambient loops pause when the tab is hidden; reduced motion turns every move into an instant change with highlight rings and stops all loops (checked: 0 infinite animations running).

| Moment | What moves | Timing |
|---|---|---|
| Re-plan (signature) | moved guests glide on an arc, 30 ms apart, with a fading trail; new guests walk in from the main entrance; others step back to 35%; diff chip springs in; couple hops with petals | measured 1.3 s, ~54 fps with 393 guests (headless Chrome) |
| First plan | tables pop in from the stage outwards; guests stream in from the main entrance family by family | measured 1.9 s, ~55 fps |
| Planning | Plan button shows the real workflow step and a bar of all steps | per step |
| Numbers | count-up, spring-filled goal bars, story lines one after another | ~1 s |
| Ambient | toran sway, fairy-light twinkle, heater glow, wind at entrances, snow outside the tent, couple idle | 3–6 s cycles |

The stage is a mandap with the couple (`components/BrideGroom.tsx`, artwork unchanged). Table rings show warmth, amber to slate; special guests carry a mark on their dot; hovering a table shows its card; hovering a guest draws threads to their family and a dashed "kept N tables apart" line for keep-apart rules. Phone: the panel is a bottom sheet over the map.

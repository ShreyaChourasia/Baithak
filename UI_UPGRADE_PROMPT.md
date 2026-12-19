# UI and animation upgrade prompt for Baithak

> 1. Install the new skills first (commands in "Step 0"), then restart Claude Code.
> 2. Copy `BrideGroom.tsx` and `BrideGroom.css` into `frontend/src/components/`.
> 3. Paste everything below the line into Claude Code.

---

The planner screen works, but it looks static and too simple for a winning demo. Upgrade the UI and the motion so the 3-minute video feels alive and premium, without breaking anything that works now. Use the `premium-web-design` skill, plus the newly installed `design-taste-frontend` (Taste), `impeccable`, `motion` and motion-design skills.

**Before coding:** take screenshots of the current planner at desktop and phone width. Write a short motion and design plan: what moves, when, how long, which easing, and what stays still. Show it to me and wait for my OK.

## Step 0: skills (I ran these in the terminal before pasting this; confirm you can see them, and tell me if any is missing)

```
npx skills add Leonxlnx/taste-skill --skill design-taste-frontend
npx impeccable install
npx skills add jezweb/claude-skills --skill motion
npx skills add LottieFiles/motion-design-skill
npx skills add https://github.com/dylantarre/animation-principles --skill frontend-developer
```

## Rules for all motion

- **Library split:** use Motion (`motion/react`) for React UI (panels, dialogs, cards, tabs, counters, layout changes). Use GSAP (already in `premium-web-design`) only for the SVG venue map choreography and the Flip seat moves. Don't add a third animation library.
- Animate only `transform` and `opacity`, and keep 60 fps with 400 guests (test with the seed wedding).
- Pause ambient loops when the tab is hidden.
- `prefers-reduced-motion`: every animation becomes an instant change plus a short highlight. Ambient loops turn off.
- Nothing loops in a way that distracts from the planner. Ambient motion is slow and subtle.

## 1. Bride and groom figurine

`BrideGroom.tsx` is ready. Put it **on the stage** in the venue map (about 110 px wide, sitting on the stage), and a smaller one (about 44 px) next to "Priya weds Arjun" in the header on phone widths only. Pass `celebrate={planVersion}`, so they hop and a marigold petal shower falls every time a new plan finishes. Don't change its artwork.

## 2. Make the map feel like a real winter wedding tent

- **Marigold toran:** replace the dotted line under the header with an SVG marigold-and-mango-leaf garland that sways very slightly.
- **Tent frame:** soft fabric edge on the tent border, plus a string of warm fairy lights along the top that twinkle slowly (stagger the twinkle).
- **Heaters:** a real heater icon with a gently breathing warm glow. The warmth heat map should spread out from heaters when the plan loads.
- **Cold:** faint wind lines drift in at the main and side entrances. Very light snowfall happens **outside** the tent border only. This sells the winter story in one glance.
- **Stage:** turn the plain box into a small mandap (four pillars and a draped top) with the couple on it.

## 3. Make the guests tell the story

- Special guests get a tiny symbol inside or on their dot: elder (shawl ring), infant, wheelchair, hearing support. Add these to the legend.
- Each table's outer ring shows its warmth colour (warm amber to cool blue-grey), so warm and cold tables read without the heat map.
- **Hover a table:** it lifts slightly. A card shows the table's families, guest names, warmth score and the "why" summary.
- **Hover or click a guest:** that guest's whole family lights up across tables, connected by thin threads. If they have a "keep apart" rule, draw a dashed line to the other person with a small "kept 4 tables apart" label.
- **Zoom and pan** on the map (wheel, pinch, buttons), with a "fit to screen" button.

## 4. The motion moments (in order of importance)

1. **Re-plan, the signature moment.** When "RSVP change" adds a family, only the moved and new guests glide to their seats along a soft curve (GSAP Flip), staggered by 30 ms. New guests walk in from the main entrance. Everyone else stays still and dims slightly for the moment. Then the diff chip "5 added · 3 moved · 0 rules broken" springs in. Total under 1.6 s.
2. **First plan reveal.** Tables pop in from the stage outward, then guests stream in from the main entrance family by family. Total under 2 s. Play it on the first plan only.
3. **Plan progress.** While solving, show the real workflow steps ("Reading rules → Finding seats → Checking warmth → Saving") as a small animated stepper on the Plan button and panel.
4. **Numbers.** The "388 guests seated" count rolls up, and the goal bars fill with a spring when a plan finishes.
5. **Micro-interactions.** Buttons press to scale 0.97; the tab indicator slides between "Family rules" and "What matters most"; cards and dialogs enter with a short fade and rise.

## 5. Fill the empty right panel

- **Rules empty state:** show 3 example rules as tappable chips ("Dadi heater ke paas", "Rakesh chacha aur Vinod mama alag", "Kids with their parents"). Tapping one fills the input.
- **Confirmed rules:** a list of rule cards (hard or soft badge, edit, delete). When a new rule is confirmed, its card animates in.
- **"Story of this plan" card** under the scores. Example: "All 12 elders are within 3 tables of a heater · Rakesh and Vinod are 4 tables apart · 3 wheelchair guests are on the ramp path." Use real solver output only; never invent numbers.

## 6. Checks before you finish

- Run the Impeccable audit and polish, and the no-AI-slop checks. Fix what they find.
- Screenshots at 1440 px and 390 px. The phone view must be usable (map pans, the panel becomes a bottom sheet).
- Turn on reduce motion and confirm everything still works.
- Measure fps during the re-plan animation with 400 guests. If it drops, simplify.
- Commit after each section with a clear message, and tell me what changed.

# Plan

Deadline: Sunday night. Demo story (brief §8) is the acceptance test. If a milestone slips, cut P1 first, never P0.

## M0: Plans (now)
- [x] Install `premium-web-design` skill into `.claude/skills/`
- [x] `CLAUDE.md`, `PLAN.md`, `docs/design-plan.md`
- [x] Owner OK on plans

## M1: Solver first
- [x] `data/generate_seed.py` → `seed_wedding.csv` (~400 guests, ~120 households, 12 elders 75+, 6 infants, 3 wheelchair, 2 hearing-impaired, feud Rakesh Sharma / Vinod Verma) and `seed_venue.json` (40×10 tables, 4 heaters, 2 entrances, stage + 2 speakers, buffet, ramp)
- [x] Table scores: warmth, noise, accessibility, stage view, adjacency
- [x] CP-SAT model: hard constraints with assumption literals, soft goals, stability term, household split across adjacent tables
- [x] Seat order inside tables; reason codes; soft-goal scores; "rules satisfied X/Y"
- [x] Infeasibility → smallest conflicting rule set in plain language
- [x] pytest: capacity, each hard rule type, infeasibility explanation, stability (+5 guests moves ≤ handful), 400-guest perf < 20 s
- [x] CLI prints the seed plan

## M3: Data in, plan out (local)
- [x] CSV/Excel import with per-row errors, household grouping
- [x] Venue editor (place tables and features on a grid) + demo venue
- [x] Warmth heat map on the SVG map
- [x] "Plan" workflow steps (validate → read rules → solve → explain → save) run locally with live progress in the UI
- [x] Same steps as solver container Lambda + Step Functions (moved to M2)
- [x] Plan → map shows seated dots, table detail on click

## M4: Plain-language rules
- [x] Bedrock tool-use parser with strict JSON schema (tested with a stubbed client; live call needs AWS, see M2)
- [x] Fuzzy guest matcher (name + relation, Hindi spelling variants, Devanagari relation words), ambiguity chips
- [x] Confirmation card (Confirm / Edit), manual rule builder
- [x] Fallback pattern parser + "AI offline" badge

## M5: The signature moment
- [x] "Why here?" popover (deterministic reasons; Bedrock rephrase guarded: no new numbers, else no line)
- [x] RSVP change dialog → stability re-solve → diff strip ("5 added · 3 moved · 0 rules broken"), numbers highlight dots
- [x] GSAP: only moved dots glide along arcs with a trail, newcomers pop in; reduced motion = instant swap + highlight rings
- [x] Conflict card with one-click relaxations (names the smallest clashing set)

## M2: AWS deploy (moved after M5, owner's call: build locally first; deploy by Saturday)
- [x] Install SAM CLI + AWS CLI, configure credentials (owner)
- [x] `template.yaml`: HTTP API, one Lambda, DynamoDB table, S3 bucket
- [x] "Hello" frontend on Amplify Hosting
- [ ] Bedrock Nova 2 Lite in ap-south-1: profile exists; live calls blocked until the new account is verified
- [x] `docs/deploy.md` with every console step

## M6: P1 extras
- [x] Guest seat finder (mobile, Hindi/English, typo-tolerant, path from entrance, event token)
- [x] Seating chart (print to PDF) and caterer CSV
- [x] QR poster, table cards
- [x] Drag to reseat, live rule check, lock
- [x] First-time guide (three steps, dismissable)
- [x] Plan history list (Plans tab)
- [ ] Plan compare + restore
- [ ] Cognito behind a flag

## Clarity pass (judge review, 19 Dec)
- [x] A: map lenses, feature badges, four type sizes, amber = warmth only, per-lens legend, real snowflakes
- [x] B: ramp kept clear (validation, editor push-off, seed fix, tests); details in the panel; names once
- [x] C: true 1-3 reasons per guest; rule ✓/✗ with proof; scores with targets and status
- [x] D: washroom walk, elders' stage view, buffet calm (tests); held seats for late RSVPs (option, off in demo)
- [x] E: Rules · Guests · Plans tabs, guest search with `/`, 'Add rule', plan history, chart + CSV exports
- [ ] E: live 'best plan so far' scores during solving (streaming CP-SAT solutions)
- [~] F: How it works view (local, honest); AWS timings + footer once deployed

## M7: Polish and demo
- [ ] premium-web-design review (Impeccable audit + anti-slop)
- [ ] Phone widths, reduce-motion, keyboard, 4.5:1 contrast
- [x] "Play demo" button replays §8 steps 1-4, same plan every run
- [x] `docs/architecture.md` Mermaid diagram
- [ ] README final

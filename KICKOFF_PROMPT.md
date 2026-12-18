# Kickoff prompt for Claude Code: Shaadi Seating Solver

> Paste everything below the line into Claude Code, opened in the root of the new repo.
> Before pasting, unzip `premium-web-design.skill` so this file exists:
> `.claude/skills/premium-web-design/SKILL.md`. Then restart Claude Code.

---

You are the lead engineer and design lead on our hackathon team. We are building **Baithak** (working name), a winter wedding seating planner, for the AWS winter hackathon ("Build for winter, run it on AWS"). We have until Sunday night. Judges see only a 3-minute recorded video, so every feature must work for real and look excellent on screen.

Read this whole brief before doing anything. Then follow the "How we work" section exactly.

## 1. The problem (why judges will care)

Indian winter weddings (the Nov to Feb shaadi season) seat 300 to 1,000 guests, often in tents and lawns where the cold comes in through open sides and doors. There are only a few heaters, and everyone wants the warm tables. Someone in the family, usually a tired cousin with a 400-row Excel sheet, has to seat everyone by hand while following unwritten rules:

- Dadi, Nana and the babies must be warm, near a heater and away from the draughty entrance.
- Wheelchair users need tables on the ramp path with space for the chair.
- Families sit together, and kids sit with a parent.
- "Those two uncles" must never be at the same table, or even next to each other.
- Bride's side and groom's side should mix, or stay separate, depending on the family.
- Then at 6 PM on the day, a family of 5 confirms who never RSVP'd, and the whole chart breaks.

Our persona: **Ananya, 24, the bride's cousin.** She has two nights, a guest list in Excel, and a WhatsApp group full of opinions.

## 2. What we're building (the product)

A web app that turns a guest list plus plain-language family rules into a seating plan that is warm, fair and conflict-free. It explains every decision and re-plans in seconds with minimal disruption when RSVPs change.

### Core features (P0, must work end to end)

1. **Guest import.** Upload CSV or Excel (columns: name, household/family, side, age, relation, phone optional, needs/tags, dietary, language, RSVP, party size). Auto-group by household. Show clear errors for bad rows. Ship a realistic seed file (see section 7).
2. **Venue layout.** A simple editor: place round tables (default 10 seats) on a grid, and drop venue features: heaters, entrance/doors (draught), stage, speakers, buffet, ramp/accessible path, washrooms. Ship a ready-made demo venue so nobody has to draw one.
3. **Derived table scores (the winter part).** For each table, compute from feature distances: **warmth** (heaters raise it, doors and open sides lower it), noise (speakers), accessibility (distance along the ramp path), and stage view. Draw warmth as a soft warm glow on the map (a heat map), so it reads at a glance.
4. **Rules in plain language (Hindi, English or Hinglish).** Ananya types things like "Sharma chacha aur Verma mama ko alag rakhna", "Dadi heater ke paas", or "keep all the college friends together". Amazon Bedrock (Amazon Nova 2 Lite) turns each sentence into a structured rule, using tool use with a strict JSON schema. It matches names to guests with fuzzy matching on name plus relation. **The model never writes rules directly.** The UI shows a confirmation card: "Here's what I understood: Rakesh Sharma (chacha) and Vinod Verma (mama) must not sit at the same table or at neighbouring tables. Hard rule. [Confirm] [Edit]". If a name is ambiguous, it shows chips to pick the right person. There is also a manual rule builder for every rule type.
5. **The solver.** Use Google OR-Tools CP-SAT in Python. Exact model in section 4.
6. **"Why here?"** Click any guest to see the deterministic reasons for their seat, built from which constraints and soft goals their placement satisfies. Example: "Table 7: warmth 9/10 (82 years old), on the ramp path, 3 tables away from Verma mama per your rule, with her family." Bedrock may only rephrase these facts into a warm one-liner. It never adds new facts.
7. **Last-minute RSVP, the signature moment.** "Kapoor family +5 just confirmed" (or a cancellation). Re-solve with a **stability objective** (move as few existing guests as possible). Show a diff panel: "5 added · 3 moved · 0 rules broken". On the map, **only the affected guests glide to their new seats** while everyone else stays still (GSAP Flip). This is the ONE special moment of the product, so design for it.
8. **Conflicting rules explained.** If hard rules can't all be satisfied, don't just fail. Name the smallest set of conflicting rules in plain language (for example: "These 2 rules can't both be true: Dadi at Table 1, and Table 1 kept for the groom's family only") and offer one-click relaxations.

### Strong extras (P1, build after P0 works and is deployed)

9. **Guest seat finder.** A public, mobile-first page reached through a QR code at the venue entrance. Guests type their name (typo-tolerant, handles Hindi/English spellings) and see their table on the venue map, with the walking path from the entrance, in English or Hindi. Show only that guest's own table: no full guest list, no phone numbers.
10. **Exports.** A printable table-card PDF, a seating chart CSV for the caterer and decorator, and a QR poster.
11. **Manual override.** Drag a guest to another seat. It instantly shows any rules broken, and the guest can be locked so the solver respects the lock.
12. **Plan versions with undo.**

### Not in scope (don't build)

Payments, invitations, chat, multi-event management, native apps.

## 3. Architecture (AWS)

Keep it simple, real and clear enough to draw in the video.

- **Frontend:** React + TypeScript + Vite, hosted on **AWS Amplify Hosting**. The venue map is drawn in **SVG** (crisp, accessible, easy to animate), with **GSAP** for motion.
- **API:** **Amazon API Gateway (HTTP API)** in front of **AWS Lambda** (Python 3.12) for events, guests, venue, rules, plans and the guest finder.
- **Solver:** its own Lambda packaged as a **container image** (OR-Tools is large) with about 4 GB of memory, so it gets more vCPUs. Time limit: 20 s per solve.
- **Orchestration:** an **AWS Step Functions** Express workflow named "Plan" with these steps: validate input → (if there's new rule text) parse with Bedrock → solve → build explanations and diff → save plan version. Show this workflow in the video.
- **AI:** **Amazon Bedrock**, Amazon Nova 2 Lite. Look up the current model ID or inference profile for our region (we're in India; check ap-south-1 availability, and use a cross-region inference profile if needed). Never hardcode secrets.
- **Data:** **Amazon DynamoDB** on-demand (single-table design: event, guests, tables, features, rules, plan versions). Uploads and exports go to **Amazon S3**.
- **Auth:** **Amazon Cognito** for planners (P1, behind a flag). Guest finder pages use an unguessable event token.
- **Infrastructure as code:** **AWS SAM** (`template.yaml`), so `sam build && sam deploy` sets everything up. Everything must run locally too (`sam local` or a plain FastAPI dev server), so we can work before AWS is ready.
- **Resilience:** if Bedrock is unavailable or throttled (new accounts can start with zero Bedrock quota), the rule parser falls back to a small deterministic pattern parser, and the UI shows a visible "AI offline, using basic parser" badge. Never fail silently.

Write `docs/architecture.md` with a Mermaid diagram of all of this. We'll use it in the video.

## 4. The solver model (get this exactly right; it's our core)

**Units.** Seat **households** (party groups), not individuals, for speed. 400 guests is about 120 units across 40 tables. A household larger than one table is split across **adjacent** tables, with kids always in the same split as at least one guardian.

**Variables.** `x[u, t]` is a boolean: unit u sits at table t. Also add helper booleans for table adjacency and for conflicts.

**Hard constraints:**
- Every confirmed unit is seated exactly once.
- Table capacity is respected. A wheelchair user uses 2 seats' worth of space.
- Wheelchair users only sit at tables on the accessible path.
- "Never together" pairs are not at the same table. If marked "strict", not at adjacent tables either.
- Locked guests stay where they are.
- Kids sit with a guardian.
- Every hard rule the user creates gets its own **assumption literal**. If the model is infeasible, use CP-SAT's `sufficient_assumptions_for_infeasibility()` to name the conflicting rules in plain language.

**Soft goals** (weighted sum; the UI shows them as plain-language sliders, not raw numbers):
- Warmth priority: infants, guests aged 70+, and guests tagged "unwell" go to the warmest tables. Score each one by their priority × the table's warmth.
- Warmth fairness: no high-priority guest is left in a cold zone while a low-priority guest sits in a warm one.
- Elders and hearing-impaired guests stay away from speakers; hearing-impaired guests get a good stage view.
- Friend groups and same-language clusters sit together.
- Side mixing: an event-level slider from "keep sides separate" to "mix to help families bond".
- VIPs (parents, grandparents of the couple) sit near the stage.
- Soft "keep apart" pairs: reward distance.
- Re-solves only: a **stability** penalty for every guest moved from the previous plan. It should be heavily weighted, so a re-plan moves as few people as possible.

**Output:** the assignment, seat order inside each table (family members next to each other; strict-apart pairs never adjacent), each soft goal's score, "rules satisfied: X/Y", and per-guest reason codes. "Why here?" and the diff panel are built from these.

Put the solver in a pure Python package (`solver/`) with **pytest tests**: capacity, every hard rule type, infeasibility explanation, the stability re-solve (adding 5 guests moves at most a handful of others), and a 400-guest performance test that must finish under 20 s.

## 5. UI and UX (this has to look hand-made and premium)

**Use the `premium-web-design` skill for all frontend work.** Follow its workflow: design plan first, then build, then review with the Impeccable audit and the no-AI-slop rules, then check phone widths and reduce motion.

**Direction (let the skill refine it):** a winter wedding night. Warm lamp light against a cool night; marigold, deep maroon or rani pink accents on ivory and charcoal; generous space. It should be festive without being kitsch: **no purple gradients, no rows of identical cards, no emoji confetti.** Fonts must support **Devanagari** (Hindi names), for example a Noto Sans Devanagari or Mukta family for UI text, paired with a characterful display face.

**Key screens:**
1. **Start:** a clear, single next step ("Upload your guest list" or "Try the demo wedding"). The demo is one click.
2. **Planner workspace:** the big venue map is the hero. Tables are rings of seats; guests are small initial dots coloured by side. Heater glow shows warmth. A side panel has the rules (with the plain-language input box at the top) and goal sliders. There is one primary button: "Plan seating".
3. **Guest detail and "Why here?"** popover.
4. **RSVP change** dialog → diff panel → the signature Flip animation.
5. **Conflict card** with relaxation options.
6. **Guest seat finder** (mobile-first, Hindi/English toggle, path from entrance).

**Usability bar:** someone who has never seen it should seat the demo wedding in under 60 seconds without help (a judging criterion). Use plain words everywhere ("Keep apart", not "constraint"). Every state is designed: empty, loading (a solve takes seconds, so show the steps of the Step Functions workflow as progress), error and success. The app is keyboard accessible, has 4.5:1 contrast, and respects `prefers-reduced-motion` (the Flip animation becomes an instant swap with a highlight).

## 6. How we work (follow this order)

1. **Read, then plan. Don't code yet.** Write `CLAUDE.md` (project rules, stack, commands, conventions) and `PLAN.md` (milestones, below, with checkboxes). Write the **design plan** from the premium-web-design skill: fonts, 4 to 6 colours, layout of each screen, and the one special moment. Then **stop and show me both plans. Wait for my OK.**
2. **M1, solver first:** the `solver/` package, the seed data generator and all tests passing. Plus a CLI that prints a plan for the seed wedding.
3. **M2, walking skeleton on AWS early:** SAM template, one Lambda, DynamoDB, API Gateway and a "hello" frontend on Amplify. Deploy it now, so AWS surprises happen on day 1, not Sunday night. Write down every manual AWS console step in `docs/deploy.md`.
4. **M3:** import, venue editor, demo venue, warmth heat map, Plan → Step Functions → solver → map.
5. **M4:** plain-language rules with Bedrock, the confirmation card, the fallback parser.
6. **M5:** "Why here?", the RSVP re-solve, the diff panel and the Flip animation (the signature moment), and conflict explanations.
7. **M6 (P1):** guest seat finder, QR codes, exports, manual drag with locks.
8. **M7, polish:** the premium-web-design review, phone checks, reduce-motion check, and a **"Demo mode"** button that loads the seed wedding and replays the exact story in section 8 reliably.

After each milestone: run the tests, run the app, take screenshots at desktop and phone width, commit with a clear message, tick `PLAN.md`, and tell me what works and what doesn't. **One feature that truly works beats five that almost work.** If a milestone is at risk, cut scope and tell me; don't fake it.

**Rules:**
- No real personal data anywhere. The seed is synthetic.
- Never invent claims, numbers or testimonials in the UI.
- Never commit AWS keys or `.env` files.
- Keep the README current: what it is, architecture, how to run it locally, how to deploy it.

## 7. Seed data (make it feel real)

Generate `data/seed_wedding.csv`: **Priya Sharma (bride, Jaipur) weds Arjun Verma (groom, Lucknow).** About 400 guests in about 120 households, with realistic Indian names, ages from infants to 90, relations (chacha, mama, bua, mausi, college friends, office colleagues, neighbours), 12 elders aged 75+, 6 infants, 3 wheelchair users, 2 hearing-impaired guests, Hindi/English/Marwari/Awadhi speakers, veg/Jain/non-veg diets, and **the feud: Rakesh Sharma (bride's chacha) and Vinod Verma (groom's mama).** Also generate `data/seed_venue.json`: a tented lawn with 40 tables of 10, 4 heaters, 2 open entrances (draught), a stage with speakers on both sides, a buffet and a ramp path.

## 8. The 3-minute demo story (build so this works perfectly)

1. Ananya loads 400 guests and the tent venue. The cold zones near the entrances are visible.
2. She types three rules in Hinglish. Each one appears as a confirmation card; she confirms them.
3. She clicks Plan. The Step Functions progress shows, and in seconds every elder and infant is in the warm glow, the uncles are apart, and the wheelchair guests are on the ramp. "Why here?" on Dadi shows the reasons.
4. 6 PM twist: "Kapoor family +5". Re-plan → "5 added · 3 moved · 0 rules broken", and only those dots glide.
5. A guest scans the QR code at the entrance and finds their table in Hindi on a phone.
6. The architecture diagram: Amplify, API Gateway, Lambda, Step Functions, Bedrock, DynamoDB, S3.

Start with step 1 of "How we work" now.

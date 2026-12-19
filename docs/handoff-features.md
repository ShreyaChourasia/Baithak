# Handoff: feature work (paste everything below the line into Claude Code)

---

You are working on **Baithak**, a winter wedding seating planner for the AWS winter hackathon (brief: "Shaadi Seating Solver"). Deadline: **Sunday night**. Judges see only a 3-minute video. Read `CLAUDE.md`, `KICKOFF_PROMPT.md` (§2 features, §5 UI, §8 demo story), `PLAN.md` and `docs/design-plan.md` first. Follow every rule in `CLAUDE.md` (no fake features, synthetic data only, plain words in the UI, `premium-web-design` skill for frontend, every state designed: empty / loading / error / success, 390 px phone width, reduced motion).

## Already done (don't rebuild)
CP-SAT solver, seed wedding (400 guests), import, venue editor, heat map, Hinglish rules + confirmation cards + AI-offline fallback, "Why here?", RSVP re-plan with diff + gliding dots, conflict card, plan history, "How it works" steps.

## Who owns what (avoid merge conflicts)
The app is **already deployed on AWS** from `main` (SAM: API Gateway → Lambda running the same FastAPI app → Step Functions "Plan" → S3 + DynamoDB; frontend on Amplify). Another teammate owns that. **Do not touch:**
- `template.yaml`, `statemachine/`, `samconfig.toml`, any `Dockerfile`, `docs/deploy.md`, `docs/architecture.md`
- `backend/workflow.py` function signatures (`run_plan`, `validate`, `read_rules`, `solve_step`, `explain`, `save`)
- `backend/storage.py`, `backend/lambda_api.py`, `backend/lambda_steps.py`, `scripts/deploy_frontend.py`
- the `store()` / `load()` functions in `backend/dev_server.py` (they write to S3 + DynamoDB on AWS). **Always read and write events only through `load(event_id)` and `store(ev)`**, never through the `events` dict or `.data/` directly. Requests may hit different Lambda containers, so keep no state in module globals.
- the `API_BASE` / `fetch` lines in `frontend/src/api.ts`. Add new calls to the `api` object using the existing `call()` helper.

New backend routes go in `backend/dev_server.py` as normal FastAPI routes under `/api/...`. They will run unchanged on Lambda.

## Build these, in order (cut from the bottom if time runs out; tell the user what you cut)

### 1. Guest seat finder + QR poster (P0, demo story step 5)
- Public phone page at hash route `#/find/<token>` (add to `frontend/src/App.tsx`; each event already has an unguessable `token`).
- Backend: `GET /api/find/{token}?q=<name>`. Typo-tolerant search that handles Hindi and English spellings. Reuse the matching helpers in `backend/rules.py` (`norm`, `phon`, `match`). Return **only** matching guests' display name, family surname and table number from the latest plan. Never return phone numbers, other guests or the full list. Cap results at about 5. Look up the event with `db.event_by_token(token)` (already in `backend/storage.py`; raises `NotFound`). It works locally and on AWS.
- UI: one input ("Your name" / "आपका नाम"), a हिंदी / English toggle, large tap rows, then the answer: "Table 7" in big Tiro Devanagari, plus a simplified venue map with only the entrance, their table highlighted and a dotted walking path. States: no plan yet, no match, loading, error.
- Planner: a "Guest finder / QR" button opens a printable poster page with a QR code for the finder link (any small MIT-licensed QR library, e.g. `qrcode`, credited in README).

### 2. Play demo button (P0 for recording the video)
A "Play demo" action on the Start screen. It runs the exact story in `KICKOFF_PROMPT.md` §8 steps 1–4 by calling the real API, with clear pauses: load the seed wedding → add 3 Hinglish rules (feud uncles apart, Dadi near the heater, college friends together) through the real parser + confirm → Plan → open "Why here?" on Dadi → "Kapoor family +5" re-plan. It must give the same result every run and stop cleanly if any step fails. No faked results.

### 3. Exports (P1)
- Caterer CSV: table, guest name, diet, language, needs (`GET /api/events/{id}/export.csv`).
- Printable table cards: a print-CSS page, one card per table, table number + guest names. Use the browser's print to PDF; no PDF library needed.

### 4. Drag to reseat + lock (P1)
Drag a guest dot or row to another table → instant check of the hard rules it breaks (show which rule in plain words) → "Keep here" locks it (`ev["locks"]`, which the solver already honours) and the next plan respects it.

### 5. First-time help (P1)
A three-step guide on an empty or new planner (Add guests → Type a rule → Plan seating) so a newcomer seats the demo wedding in under 60 s. It can be dismissed and doesn't come back.

## Git (strict)
- Work on a new branch: `git checkout -b feat/finder-demo-exports` from the latest `main`.
- **At most 2 commits in total.** Suggested: commit 1 = finder + QR + Play demo; commit 2 = exports + drag/lock + first-time help + README/PLAN updates. Subject line only, no body, imperative, conventional prefix, e.g. `feat: guest seat finder with QR poster and play-demo button`.
- Push the branch (`git push -u origin feat/finder-demo-exports`). **Do not push to or merge into `main`.** Don't open a PR unless asked.
- Before each commit: `pytest -q` green, `cd frontend && npm run build && npm test` green, the app run end to end, screenshots at desktop and 390 px saved in `docs/screenshots/`.
- Tick the matching boxes in `PLAN.md` (M6/M7) and update `README.md` in the last commit.

## Run locally
```sh
python -m venv .venv && .venv/Scripts/python -m pip install -e ".[dev,api]"   # Windows; on mac/linux use .venv/bin/
.venv/Scripts/uvicorn backend.dev_server:app --reload --port 8000
cd frontend && npm install && npm run dev      # http://localhost:5173 (proxies /api to :8000)
```

## When done
Report: what works, what was cut and why, the branch name and both commit hashes, and any change that touched a shared file (`dev_server.py`, `api.ts`, `App.tsx`) so the AWS teammate can merge cleanly.

# Baithak: winter wedding seating planner

Hackathon project (AWS winter hackathon, deadline Sunday night). Judges see only a 3-minute video. Full brief: `KICKOFF_PROMPT.md`. Milestones: `PLAN.md`. Design: `docs/design-plan.md`.

## Rules

- One feature that truly works beats five that almost work. Never fake a feature; cut scope and say so.
- No real personal data. All seed data is synthetic.
- Never invent claims, numbers or testimonials in the UI.
- Never commit AWS keys, `.env` files or `samconfig.toml` secrets. Config comes from env vars / SSM.
- The LLM never writes rules directly: Bedrock output goes through a strict JSON schema, then a confirmation card, then the user confirms.
- "Why here?" reasons are deterministic, built from solver reason codes. Bedrock may only rephrase them, never add facts.
- Bedrock failure is never silent: fall back to the pattern parser and show the "AI offline, using basic parser" badge.
- Plain words in the UI: "Keep apart", not "constraint". Every state designed: empty, loading, error, success.
- All frontend work follows `.claude/skills/premium-web-design/SKILL.md` (plan, build, anti-slop review, phone width, reduced motion).
- After each milestone: tests, run the app, screenshots (desktop + 390 px phone), commit, tick `PLAN.md`, report what works and what doesn't.
- Keep `README.md` current.

## Stack

| Part | Choice |
|---|---|
| Solver | Python 3.12, Google OR-Tools CP-SAT, pure package in `solver/`, pytest |
| API | AWS Lambda (Python 3.12) behind API Gateway HTTP API; same handlers served locally by FastAPI |
| Lambdas | One container image for API + Plan steps; steps at 3008 MB (new-account cap) |
| Orchestration | Step Functions Standard workflow "Plan": validate → read rules → solve → explain + diff → save (Bedrock parses typed rules in the API Lambda) |
| AI | Amazon Bedrock, Nova 2 Lite via tool use. Model id from env `BEDROCK_MODEL_ID` (default `global.amazon.nova-2-lite-v1:0`; verify with `aws bedrock list-inference-profiles --region ap-south-1`) |
| Data | S3 for event documents (too big for a DynamoDB item); DynamoDB `pk/sk` for event index, finder tokens, plan runs |
| Frontend | React + TypeScript + Vite, SVG venue map, GSAP (Flip), hosted on Amplify Hosting |
| IaC | AWS SAM `template.yaml` |
| Region | ap-south-1 |

## Layout

```
solver/            pure Python package: model, scores, explain, diff (no AWS imports)
solver/tests/      pytest
backend/           Lambda handlers + local FastAPI app (backend/dev_server.py)
backend/rules/     Bedrock parser + fallback pattern parser + fuzzy name matcher
statemachine/      plan.asl.json
frontend/          Vite app
data/              seed_wedding.csv, seed_venue.json, generator script
docs/              architecture.md, deploy.md, design-plan.md
template.yaml      SAM
```

## Commands

```sh
# solver
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev,api]"
pytest -q                                                    # ~15 s, includes the 400-guest solve + API smoke test
python -m solver.cli data/seed_wedding.csv data/seed_venue.json --rules data/seed_rules.json

# seed data
python data/generate_seed.py          # deterministic (fixed random seed)

# local backend (no AWS needed; Bedrock off → fallback parser)
uvicorn backend.dev_server:app --reload --port 8000

# frontend
cd frontend && npm install && npm run dev

# AWS
sam build && sam deploy               # see docs/deploy.md
python scripts/deploy_frontend.py    # frontend → Amplify
```

## Conventions

- Solver units are households (party groups). Guests carry `household_id`.
- Rule types (shared by solver, parser, UI): `keep_apart` (strict flag = also not adjacent), `keep_together`, `near_heater`, `away_from_speakers`, `near_stage`, `at_table`, `table_reserved_for`, `accessible`. Each rule: `{id, type, guests[], tables[], hard, strict, source_text}`.
- Reason codes are short enums (`WARM_PRIORITY`, `ON_RAMP`, `APART_FROM`, `WITH_FAMILY`, ...) with params; text is rendered in the frontend in English or Hindi.
- Python: type hints, dataclasses, no framework inside `solver/`. TypeScript: strict mode.
- Commits: small, imperative subject, one milestone or feature each.

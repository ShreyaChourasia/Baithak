# Baithak

A winter wedding seating planner. It turns a guest list and plain-language family rules ("Dadi heater ke paas") into a seating plan that is warm, fair and conflict-free, explains every seat, and re-plans in seconds when RSVPs change. Built for the AWS winter hackathon.

Status: **M3 done locally**: import, venue editor, warmth heat map, Plan with live progress. AWS deploy comes after M5. See `PLAN.md`.

## Run locally

```sh
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev,api]"
pytest -q

# app: two terminals
uvicorn backend.dev_server:app --port 8000
cd frontend && npm install && npm run dev      # http://localhost:5173

# or just the solver
python -m solver.cli data/seed_wedding.csv data/seed_venue.json --rules data/seed_rules.json
```

Screenshots per milestone live in `docs/screenshots/`.

`python data/generate_seed.py` regenerates the synthetic demo wedding (Priya Sharma weds Arjun Verma; every person is fictional).

## How the solver works

- Seats households, not individuals (~140 units on 40 tables). Households bigger than a table are split across neighbouring tables, with each child beside a guardian.
- Google OR-Tools CP-SAT. Hard rules: everyone seated once, table capacity (a wheelchair takes 2 seats), wheelchair users on the ramp path, locks, and every rule you add. Each hard rule has its own switch, so when rules clash the app names the smallest set that can't all be true and offers one-click fixes.
- Soft goals (sliders): warmth for elders, babies and unwell guests, warmth fairness, quiet for elders, stage view for VIPs and hearing-impaired guests, friend groups and languages together, side mixing.
- Re-plans add a heavy penalty for every guest moved, so a late RSVP moves as few people as possible.
- Table warmth, noise, stage view and ramp access come from distances to heaters, doors, open sides, speakers, the stage and the ramp.

## Architecture and deploy

Coming in M2: AWS SAM (API Gateway, Lambda, Step Functions, Bedrock, DynamoDB, S3, Amplify). See `docs/`.

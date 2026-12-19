# Baithak

A winter wedding seating planner. It turns a guest list and plain-language family rules ("Dadi heater ke paas") into a seating plan that is warm, fair and conflict-free, explains every seat, and re-plans in seconds when RSVPs change. Built for the AWS winter hackathon.

Status: **M5 done locally, plus the clarity pass**: map lenses (Warmth · Sides · Needs · Rules), venue features as labelled badges, ramp kept clear, details in the side panel, rule ✓/✗ with proof, scores against targets, guest search (`/`), plan history, washroom / pheras / buffet goals, optional held seats for late RSVPs, How it works view, printed seating chart and caterer CSV. Deployed on AWS (M2).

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

## Rules in plain language

Type "Sharma chacha aur Verma mama ko alag rakhna" and a card shows what was understood, with chips when a name could mean more than one guest ("Which Dadi?"). Nothing is saved until you confirm. Amazon Bedrock (Nova 2 Lite, tool use with a strict JSON schema) reads the sentence when AWS is reachable; otherwise a small pattern parser does, and the panel says "AI offline, using basic parser". Either way the model only proposes; names are matched to guests in code and you confirm.

Set `BEDROCK_MODEL_ID` to override the default `global.amazon.nova-2-lite-v1:0`, or `BEDROCK_DISABLED=1` to force the basic parser.

## Architecture and deploy

Runs on AWS in `ap-south-1`: Amplify Hosting (frontend) → API Gateway → Lambda (FastAPI) → Step Functions "Plan" workflow (validate → read rules → solve → explain → save) on a container-image Lambda with OR-Tools, Amazon Bedrock for typed rules, S3 for event documents and DynamoDB for the index and live plan runs. One `sam deploy` sets it all up. Diagram and design notes: `docs/architecture.md`. Steps: `docs/deploy.md`.

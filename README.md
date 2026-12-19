# Baithak

A winter wedding seating planner. It turns a guest list and plain-language family rules ("Dadi heater ke paas") into a seating plan that is warm, fair and conflict-free, explains every seat, and re-plans in seconds when RSVPs change. Built for the AWS winter hackathon.

Status: **M5 done locally, plus the clarity pass and M6 extras**: guest seat finder with a QR poster, Play demo, drag to reseat with a live rule check and locks, table cards / seating chart / caterer CSV, and a first-time guide. AWS deploy (M2) is in progress on `main`. Deployed on AWS (M2).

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

## Guest seat finder

Each wedding has an unguessable link, `#/find/<token>`. "Guest finder QR" in the Plans tab prints a poster with its QR code for the entrance. A guest types their name in Hindi or English (typos and spellings like Raakesh / राकेश both work) and sees only their own table, big, on a simple map with a dotted path from the main entrance. The API (`GET /api/find/{token}`) returns only the matching guests' name, family name and table: no phone numbers, no list.

## Play demo

"▶ Play demo" on the start page runs the demo story against the real API: three Hinglish rules through the real parser and confirmation, a plan, "Why here?" on Dadi, then the Kapoor family's late RSVP and a stable re-plan. The demo wedding uses a fixed amount of solver work instead of a time limit, and the model is built in a fixed order, so every run gives the same plan (`solver/tests/test_determinism.py` checks it across processes). If a step fails, the demo stops and says where.

## Moving a guest by hand

Drag a guest's dot onto another table. The server checks the hard rules for that move at once (`POST /api/events/{id}/check-move`) and names any rule it breaks. "Keep here" locks the guest (and their family) to that table and plans again, moving as few people as it can; a conflict card offers "Unlock" if the rules can't all hold.

## Exports

Plans tab: print the seating chart or one card per table (the browser's "Save as PDF" works), and download the caterer CSV (`GET /api/events/{id}/export.csv`: table, guest, diet, language, needs).

## Credits

QR codes: [`qrcode`](https://github.com/soldair/node-qrcode) (MIT).

## Architecture and deploy

Runs on AWS in `ap-south-1`: Amplify Hosting (frontend) → API Gateway → Lambda (FastAPI) → Step Functions "Plan" workflow (validate → read rules → solve → explain → save) on a container-image Lambda with OR-Tools, Amazon Bedrock for typed rules, S3 for event documents and DynamoDB for the index and live plan runs. One `sam deploy` sets it all up. Diagram and design notes: `docs/architecture.md`. Steps: `docs/deploy.md`.

CI/CD: GitHub Actions runs the tests on every PR and deploys `main` to AWS over OIDC, then smoke-tests the live site (`docs/deploy.md`, CI/CD).

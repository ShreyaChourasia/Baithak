"""Local API: uvicorn backend.dev_server:app --reload --port 8000

Same routes the AWS API Gateway will expose. Events live in memory and in .data/ as JSON.
"""
from __future__ import annotations

import json
import secrets
import threading
import uuid
from dataclasses import asdict
from pathlib import Path

from fastapi import FastAPI, HTTPException, UploadFile
from pydantic import BaseModel

from solver import Weights

from .importer import parse_guests
from .workflow import STEPS, PlanError, derived, run_plan

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / ".data"
DATA.mkdir(exist_ok=True)
app = FastAPI(title="Baithak")
events: dict[str, dict] = {}
runs: dict[str, dict] = {}
lock = threading.Lock()  # ponytail: one global lock; fine for one planner on a laptop


def store(ev):
    events[ev["id"]] = ev
    (DATA / f"{ev['id']}.json").write_text(json.dumps(ev))


def load(event_id) -> dict:
    if event_id not in events:
        p = DATA / f"{event_id}.json"
        if not p.exists() or "/" in event_id:
            raise HTTPException(404, "No such wedding.")
        events[event_id] = json.loads(p.read_text())
    return events[event_id]


def public(ev) -> dict:
    """What the planner UI gets: no phone numbers, plus derived table scores and the heat grid."""
    return {**{k: v for k, v in ev.items() if k != "guests"},
            "guests": [{k: v for k, v in g.items() if k != "phone"} for g in ev["guests"]],
            "derived": derived(ev["venue"]), "steps": [dict(id=i, label=l) for i, l in STEPS]}


def new_event(name, guests, venue) -> dict:
    return dict(id=uuid.uuid4().hex[:12], token=secrets.token_urlsafe(9), name=name, guests=guests, venue=venue,
                rules=[], weights=asdict(Weights()), locks={}, plans=[])


@app.post("/api/events/demo")
def create_demo():
    with open(ROOT / "data/seed_wedding.csv", encoding="utf-8") as f:
        guests = parse_guests("seed.csv", f.read().encode())["guests"]
    venue = json.loads((ROOT / "data/seed_venue.json").read_text())
    ev = new_event("Priya weds Arjun", guests, venue)
    store(ev)
    return public(ev)


@app.post("/api/events")
async def create_from_upload(file: UploadFile):
    out = parse_guests(file.filename or "", await file.read())
    if not out["guests"]:
        return dict(event=None, **out)
    venue = json.loads((ROOT / "data/seed_venue.json").read_text())
    ev = new_event("Our wedding", out["guests"], venue)
    store(ev)
    return dict(event=public(ev), **out)


@app.get("/api/events/{event_id}")
def get_event(event_id: str):
    return public(load(event_id))


class VenueIn(BaseModel):
    venue: dict


@app.put("/api/events/{event_id}/venue")
def put_venue(event_id: str, body: VenueIn):
    ev = load(event_id)
    v = body.venue
    if not isinstance(v.get("tables"), list) or not isinstance(v.get("features"), list):
        raise HTTPException(400, "Venue needs tables and features.")
    ev["venue"] = v
    store(ev)
    return dict(venue=v, derived=derived(v))


@app.put("/api/events/{event_id}/weights")
def put_weights(event_id: str, body: dict):
    ev = load(event_id)
    allowed = asdict(Weights())
    ev["weights"] = {k: max(-10, min(10, int(body.get(k, ev["weights"].get(k, d))))) for k, d in allowed.items()}
    store(ev)
    return ev["weights"]


class PlanIn(BaseModel):
    stable: bool = False


@app.post("/api/events/{event_id}/plan")
def start_plan(event_id: str, body: PlanIn = PlanIn()):
    ev = load(event_id)
    run_id = uuid.uuid4().hex[:10]
    runs[run_id] = dict(id=run_id, event_id=event_id, step="validate", status="running", error=None, plan=None)

    def work():
        run = runs[run_id]
        try:
            with lock:
                plan = run_plan(ev, stable=body.stable, on_step=lambda s: run.update(step=s))
                store(ev)
            run.update(status="done", plan=plan)
        except PlanError as e:
            run.update(status="error", error=str(e))
        except Exception as e:  # never fail silently
            run.update(status="error", error=f"Something went wrong while planning: {e}")

    threading.Thread(target=work, daemon=True).start()
    return runs[run_id]


@app.get("/api/runs/{run_id}")
def get_run(run_id: str):
    if run_id not in runs:
        raise HTTPException(404, "No such run.")
    return runs[run_id]


@app.get("/api/demo-venue")
def demo_venue():
    venue = json.loads((ROOT / "data/seed_venue.json").read_text())
    return dict(venue=venue, derived=derived(venue))

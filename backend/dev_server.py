"""Local API: uvicorn backend.dev_server:app --reload --port 8000

Same app runs on AWS Lambda behind API Gateway (backend/lambda_api.py). Storage: backend/storage.py.
"""
from __future__ import annotations

import csv
import io
import json
import os
import secrets
import threading
import time
import uuid
from dataclasses import asdict
from pathlib import Path

from fastapi import FastAPI, HTTPException, Response, UploadFile
from pydantic import BaseModel

from solver import Rule, Weights, check_rules, describe_rule, venue_from_dict
from solver.scores import table_scores
from solver.scores import clear_ramp

from . import rules as rule_reader
from .importer import parse_guests
from .storage import ON_AWS, NotFound, get_store
from .workflow import STEPS, PlanError, derived, guests_of, read_rules, run_plan

ROOT = Path(__file__).resolve().parents[1]
app = FastAPI(title="Baithak")
db = get_store(ROOT)
events: dict[str, dict] = getattr(db, "events", {})   # local only; tests poke at it
lock = threading.Lock()  # ponytail: one global lock; fine for one planner on a laptop

@app.middleware("http")
async def no_store(request, call_next):
    resp = await call_next(request)
    resp.headers["Cache-Control"] = "no-store"   # the Amplify CDN proxies /api: never cache run progress
    return resp


def store(ev):
    db.put_event(ev)


def load(event_id) -> dict:
    try:
        return db.get_event(event_id)
    except NotFound:
        raise HTTPException(404, "No such wedding.")


def rule_texts(ev) -> list[dict]:
    by_id = {g.id: g for g in guests_of(ev)}
    venue = venue_from_dict(ev["venue"])
    keys = set(Rule.__dataclass_fields__)
    return [{**r, "text": describe_rule(Rule(**{k: v for k, v in r.items() if k in keys}), by_id, venue)}
            for r in ev["rules"]]


def public(ev) -> dict:
    """What the planner UI gets: no phone numbers, plus derived table scores and the heat grid."""
    return {**{k: v for k, v in ev.items() if k not in ("guests", "rules")}, "rules": rule_texts(ev),
            "guests": [{k: v for k, v in g.items() if k != "phone"} for g in ev["guests"]],
            "weights": {**asdict(Weights()), **ev.get("weights", {})},   # older events get new goals' defaults
            "derived": derived(ev["venue"]), "steps": [dict(id=i, label=l) for i, l in STEPS]}


def latest_plan(ev):
    return next((p for p in reversed(ev["plans"]) if p["status"] == "ok"), None)


def new_event(name, guests, venue) -> dict:
    return dict(id=uuid.uuid4().hex[:12], token=secrets.token_urlsafe(9), name=name, guests=guests, venue=venue,
                rules=[], weights=asdict(Weights()), locks={}, plans=[])


@app.post("/api/events/demo")
def create_demo(play: bool = False):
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
    shaped = venue_from_dict(v)
    moved = clear_ramp(shaped)
    for fd, f in zip(v["features"], shaped.features):
        if f.label in moved:
            fd["x"], fd["y"] = f.x, f.y
    ev["venue"] = v
    store(ev)
    notice = f"Keep the ramp clear for wheelchairs: moved {', '.join(moved)} off the ramp path." if moved else None
    return dict(venue=v, derived=derived(v), notice=notice)


@app.put("/api/events/{event_id}/hold-late")
def put_hold_late(event_id: str, body: dict):
    ev = load(event_id)
    ev["hold_late"] = bool(body.get("on"))
    store(ev)
    return dict(on=ev["hold_late"])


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
    run = dict(id=run_id, event_id=event_id, step="validate", status="running", error=None, plan=None,
               timings={})   # real milliseconds per workflow step, for the "How it works" view
    db.put_run(run)
    if ON_AWS:   # the Plan workflow runs as Step Functions; each step Lambda writes progress to the run
        import boto3
        exe = boto3.client("stepfunctions").start_execution(
            stateMachineArn=os.environ["PLAN_STATE_MACHINE_ARN"], name=f"plan-{run_id}",
            input=json.dumps(dict(event_id=event_id, run_id=run_id, stable=body.stable)))
        db.update_run(run_id, execution_arn=exe["executionArn"])
        return db.get_run(run_id)

    def work():
        clock = dict(step="validate", t=time.perf_counter())

        def on_step(step):
            now = time.perf_counter()
            if step != clock["step"]:
                run["timings"][clock["step"]] = round((now - clock["t"]) * 1000)
                clock.update(step=step, t=now)
            run.update(step=step)
        try:
            with lock:
                plan = run_plan(ev, stable=body.stable, on_step=on_step)
                store(ev)
            run["timings"][clock["step"]] = round((time.perf_counter() - clock["t"]) * 1000)
            run.update(status="done", plan=plan)
        except PlanError as e:
            run.update(status="error", error=str(e))
        except Exception as e:  # never fail silently
            run.update(status="error", error=f"Something went wrong while planning: {e}")

    threading.Thread(target=work, daemon=True).start()
    return run


_bedrock_probe = dict(ok=None, at=0.0)


@app.get("/api/runtime")
def runtime():
    """Where this API really runs, so the UI never claims AWS or Bedrock when they aren't working."""
    if time.time() - _bedrock_probe["at"] > 600:   # a 1-token call, at most every 10 min per container
        try:
            rule_reader.bedrock_client().converse(
                modelId=os.environ.get("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0"),
                messages=[{"role": "user", "content": [{"text": "ok"}]}], inferenceConfig={"maxTokens": 1})
            _bedrock_probe.update(ok=True)
        except Exception:
            _bedrock_probe.update(ok=False)
        _bedrock_probe["at"] = time.time()
    return dict(where="aws" if ON_AWS else "local", bedrock=_bedrock_probe["ok"], region=os.environ.get("AWS_REGION"))


@app.get("/api/runs/{run_id}")
def get_run(run_id: str):
    try:
        run = db.get_run(run_id)
    except NotFound:
        raise HTTPException(404, "No such run.")
    if run["status"] == "done" and run.get("plan") is None and run.get("plan_version"):
        run["plan"] = load(run["event_id"])["plans"][run["plan_version"] - 1]   # too big for the DynamoDB run item
    return run


@app.get("/api/demo-venue")
def demo_venue():
    venue = json.loads((ROOT / "data/seed_venue.json").read_text())
    return dict(venue=venue, derived=derived(venue))


class TextIn(BaseModel):
    text: str


class DraftIn(BaseModel):
    draft: dict


@app.post("/api/events/{event_id}/rules/parse")
def parse_rule(event_id: str, body: TextIn):
    text = body.text.strip()[:300]
    if not text:
        raise HTTPException(400, "Type a rule first.")
    return rule_reader.parse(load(event_id), text)


@app.post("/api/events/{event_id}/rules/preview")
def preview_rule(event_id: str, body: DraftIn):
    try:
        return rule_reader.summarize(load(event_id), body.draft)
    except (KeyError, ValueError, TypeError) as e:
        raise HTTPException(400, f"That rule isn't complete yet ({e}).")


@app.post("/api/events/{event_id}/rules")
def add_rule(event_id: str, body: DraftIn):
    ev = load(event_id)
    try:
        check = rule_reader.summarize(ev, body.draft)
        rule = rule_reader.rule_from_draft(body.draft)
    except (KeyError, ValueError, TypeError) as e:
        raise HTTPException(400, f"That rule isn't complete yet ({e}).")
    if check["missing"]:
        raise HTTPException(400, check["missing"][0])
    ids = {g["id"] for g in ev["guests"]}
    if any(g not in ids for g in rule.guests):
        raise HTTPException(400, "That rule mentions someone who isn't on the guest list.")
    rule.id = f"R{max([int(r['id'][1:]) for r in ev['rules']] + [0]) + 1}"
    ev["rules"].append(asdict(rule))
    store(ev)
    return rule_texts(ev)


@app.patch("/api/events/{event_id}/rules/{rule_id}")
def change_rule(event_id: str, rule_id: str, body: dict):
    ev = load(event_id)
    r = next((r for r in ev["rules"] if r["id"] == rule_id), None)
    if not r:
        raise HTTPException(404, "No such rule.")
    for k in ("hard", "strict"):
        if k in body:
            r[k] = bool(body[k])
    store(ev)
    return rule_texts(ev)


@app.delete("/api/events/{event_id}/rules/{rule_id}")
def delete_rule(event_id: str, rule_id: str):
    ev = load(event_id)
    ev["rules"] = [r for r in ev["rules"] if r["id"] != rule_id]
    store(ev)
    return rule_texts(ev)


class RsvpIn(BaseModel):
    guest_ids: list[str]
    rsvp: str


@app.post("/api/events/{event_id}/rsvp")
def change_rsvp(event_id: str, body: RsvpIn):
    """The 6 PM moment: some guests confirm or cancel. The client then asks for a stable re-plan."""
    if body.rsvp not in ("yes", "no", "pending"):
        raise HTTPException(400, "RSVP must be yes, no or pending.")
    ev = load(event_id)
    ids = set(body.guest_ids)
    changed = [g for g in ev["guests"] if g["id"] in ids and g["rsvp"] != body.rsvp]
    for g in changed:
        g["rsvp"] = body.rsvp
    store(ev)
    return dict(changed=len(changed), guests=public(ev)["guests"])


SEARCH_NOISE = {"where", "kahan", "kaha", "baitha", "baithe", "baithi", "find", "seat", "table", "sits", "sitting"}


@app.get("/api/events/{event_id}/search")
def search_guests(event_id: str, q: str = ""):
    """'Where is Sharma uncle?': typo-tolerant name search, Hindi and English spellings, via the rule matcher."""
    ev = load(event_id)
    words = [w for w in rule_reader.norm(q).split() if w not in SEARCH_NOISE]
    if not words:
        return []
    slot = rule_reader.match(" ".join(words), guests_of(ev))
    if slot["kind"] != "guest":
        return []
    plan = next((p for p in reversed(ev["plans"]) if p["status"] == "ok"), None)
    labels = {t["id"]: t.get("label") or t["id"] for t in ev["venue"]["tables"]}
    seat = (plan or {}).get("table_of", {})
    return [dict(id=c["id"], name=c["label"], detail=c["detail"],
                 table=labels.get(seat.get(c["id"])) if c["id"] in seat else None) for c in slot["candidates"]]


@app.get("/api/events/{event_id}/why/{guest_id}")
def why_here(event_id: str, guest_id: str):
    ev = load(event_id)
    plan = next((p for p in reversed(ev["plans"]) if p["status"] == "ok"), None)
    if not plan or guest_id not in plan["reasons"]:
        raise HTTPException(404, "This guest isn't seated in the current plan.")
    g = next(g for g in ev["guests"] if g["id"] == guest_id)
    facts = [r["text"] for r in plan["reasons"][guest_id]]
    return dict(line=rule_reader.rephrase(g["name"], facts))


# ---------- public guest finder (QR at the entrance) ----------

@app.get("/api/find/{token}")
def find_seat(token: str, q: str = ""):
    """Only the matching guests' own name, family name and table. No phones, no list, no other guests."""
    try:
        ev = db.event_by_token(token)
    except NotFound:
        raise HTTPException(404, "This finder link isn't valid. Please ask the family for the QR code.")
    plan = latest_plan(ev)
    v = ev["venue"]
    out = dict(wedding=ev["name"], ready=bool(plan), matches=[],
               venue=dict(width=v["width"], height=v["height"],
                          tables=[dict(id=t["id"], label=t.get("label") or t["id"], x=t["x"], y=t["y"]) for t in v["tables"]],
                          features=[f for f in v["features"] if f["kind"] in ("entrance", "stage", "ramp")]))
    words = [w for w in rule_reader.norm(q).split() if w not in SEARCH_NOISE]
    if not plan or len("".join(words)) < 3:
        return out
    slot = rule_reader.match(" ".join(words), guests_of(ev))
    seat = plan["table_of"]
    labels = {t["id"]: t.get("label") or t["id"] for t in v["tables"]}
    if slot["kind"] == "guest":
        out["matches"] = [dict(name=c["label"], family=c["label"].split()[-1], table=labels[seat[c["id"]]], table_id=seat[c["id"]])
                          for c in slot["candidates"] if c["id"] in seat][:5]
    return out


# ---------- exports ----------

@app.get("/api/events/{event_id}/export.csv")
def export_csv(event_id: str):
    """Caterer and decorator sheet: table, guest, diet, language, needs."""
    ev = load(event_id)
    plan = latest_plan(ev)
    if not plan:
        raise HTTPException(409, "Plan seating first.")
    by_id = {g["id"]: g for g in ev["guests"]}
    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_ALL)
    w.writerow(["Table", "Guest", "Diet", "Language", "Needs"])
    for t in ev["venue"]["tables"]:
        for gid in plan["tables"].get(t["id"], []):
            g = by_id[gid]
            needs = [x for x in g.get("tags", []) if x in ("wheelchair", "hearing", "infant")]
            if (g.get("age") or 0) >= 75:
                needs.insert(0, "elder 75+")
            w.writerow([t.get("label") or t["id"], g["name"], g.get("dietary") or "not given", g.get("language") or "", "; ".join(needs)])
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{ev["name"]} - caterer.csv"'})


# ---------- drag to reseat ----------

class MoveIn(BaseModel):
    guest_id: str
    table: str


@app.post("/api/events/{event_id}/check-move")
def check_move(event_id: str, body: MoveIn):
    """Would moving this guest to that table break a hard rule? Nothing is saved."""
    ev = load(event_id)
    plan = latest_plan(ev)
    if not plan or body.guest_id not in plan["table_of"]:
        raise HTTPException(409, "This guest isn't seated in the current plan.")
    venue = venue_from_dict(ev["venue"])
    if body.table not in {t.id for t in venue.tables}:
        raise HTTPException(404, "No such table.")
    table_of = {**plan["table_of"], body.guest_id: body.table}
    by_id = {g.id: g for g in guests_of(ev)}
    g = by_id[body.guest_id]
    label = next(t.label or t.id for t in venue.tables if t.id == body.table)
    broken = []
    if g.wheelchair and not table_scores(venue)[body.table].accessible:
        broken.append(f"{g.name} uses a wheelchair, and Table {label} is off the ramp path.")
    hard = [r for r in read_rules(ev) if r.hard]
    texts = {r["id"]: r["text"] for r in rule_texts(ev)}
    ok = check_rules(hard, table_of, venue, by_id)
    broken += [texts.get(r.id, r.source_text) for r in hard if not ok[r.id]]
    full = sum(1 for t in table_of.values() if t == body.table) > next(t.capacity for t in venue.tables if t.id == body.table)
    return dict(broken=broken, full=full, table=label, guest=g.name)


class LockIn(BaseModel):
    guest_id: str
    table: str | None = None   # None unlocks


@app.put("/api/events/{event_id}/locks")
def set_lock(event_id: str, body: LockIn):
    """'Keep here': the solver keeps this guest (and their family unit) at this table in every next plan."""
    ev = load(event_id)
    locks = ev.setdefault("locks", {})
    if body.table:
        if body.table not in {t["id"] for t in ev["venue"]["tables"]}:
            raise HTTPException(404, "No such table.")
        locks[body.guest_id] = body.table
    else:
        locks.pop(body.guest_id, None)
    store(ev)
    return dict(locks=locks)

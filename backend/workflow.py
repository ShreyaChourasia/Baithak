"""The "Plan" workflow: validate -> read rules -> solve -> explain -> save.

Each step is a plain function on the event dict, so Step Functions can call the same code
from Lambda later. Locally, run_plan() runs them in order and reports progress.
"""
from __future__ import annotations

import math
import time
from dataclasses import asdict

import solver
from solver import Guest, Rule, Weights, venue_from_dict
from solver.scores import ramp_blockers, warmth_at

STEPS = [
    ("validate", "Checking the guest list"),
    ("read_rules", "Reading your rules"),
    ("solve", "Finding warm seats"),
    ("explain", "Explaining each seat"),
    ("save", "Saving the plan"),
]


class PlanError(Exception):
    pass


def guests_of(event) -> list[Guest]:
    return [Guest(**{**g, "tags": set(g.get("tags", []))}) for g in event["guests"]]


def derived(venue_dict: dict) -> dict:
    """Table scores and a 1 m warmth grid for the heat map: the map glows from the same numbers the solver uses."""
    venue = venue_from_dict(venue_dict)
    sc = solver.table_scores(venue)
    cols, rows = int(venue.width), int(venue.height)
    heat = [warmth_at(venue, c + 0.5, r + 0.5) for r in range(rows) for c in range(cols)]
    zones = solver.rule_zones(venue, sc)
    return dict(
        tables={t: {**asdict(s), "warm": t in zones["near_heater"], "cold": t in zones["cold"]} for t, s in sc.items()},
        adjacency={k: sorted(v) for k, v in solver.adjacency(venue).items()},
        heat=dict(cols=cols, rows=rows, values=heat),
    )


def validate(event, **_):
    confirmed = [g for g in event["guests"] if g["rsvp"] == "yes"]
    if not confirmed:
        raise PlanError("No confirmed guests yet. Upload a guest list or mark some guests as coming.")
    if not event["venue"]["tables"]:
        raise PlanError("The venue has no tables. Add tables in the venue editor.")
    blocked = ramp_blockers(venue_from_dict(event["venue"]))
    if blocked:
        raise PlanError(f"Keep the ramp clear for wheelchairs: move {', '.join(f.label or f.kind for f in blocked)} "
                        f"at least 1.5 m away from the ramp path.")
    ids = {g["id"] for g in event["guests"]}
    for r in event.get("rules", []):
        missing = [gid for gid in r.get("guests", []) if gid not in ids]
        if missing:
            raise PlanError(f"A rule mentions guests who are no longer on the list ({', '.join(missing)}). "
                            f"Edit or remove that rule.")


def read_rules(event, **_):
    # M4: new free-text rules are parsed here (Bedrock, else the basic parser). Until then, rules are already structured.
    keys = set(Rule.__dataclass_fields__)
    return [Rule(**{k: v for k, v in r.items() if k in keys}) for r in event.get("rules", []) if r.get("confirmed", True)]


def held_seats(event) -> dict[str, int]:
    """Option 'hold seats for late RSVPs': the guests who haven't replied plus 10%, never more than the free
    seats, kept together at the tables nearest the main entrance, so a late family moves nobody."""
    if not event.get("hold_late"):
        return {}
    guests = guests_of(event)
    tables = event["venue"]["tables"]
    pending = sum(g.party_size for g in guests if g.rsvp == "pending")
    free = sum(t["capacity"] for t in tables) - sum(g.seats for g in guests if g.confirmed)
    want = min(free, math.ceil(pending * 1.1))
    doors = [f for f in event["venue"]["features"] if f["kind"] == "entrance"]
    door = next((f for f in doors if "main" in (f.get("label") or "").lower()), doors[0] if doors else None)
    if want <= 0 or not door:
        return {}
    held = {}
    for t in sorted(tables, key=lambda t: math.hypot(t["x"] - door["x"], t["y"] - door["y"])):
        if want <= 0:
            break
        held[t["id"]] = n = min(t["capacity"], want)
        want -= n
    return held


def solve_step(event, rules, stable: bool, held: dict[str, int] | None = None, **_):
    last_ok = next((p for p in reversed(event["plans"]) if p["status"] == "ok"), None)
    previous = last_ok["table_of"] if stable and last_ok else None
    venue = venue_from_dict(event["venue"])
    for t in venue.tables:
        t.capacity -= (held or {}).get(t.id, 0)
    return solver.solve(guests_of(event), venue, rules,
                        Weights(**event.get("weights", {})), previous=previous, locks=event.get("locks", {}),
                        time_limit=event.get("time_limit", 10), work_limit=event.get("work_limit"))


def explain(event, result, **_):
    last = next((p for p in reversed(event["plans"]) if p["status"] == "ok"), None)
    d = solver.diff(last["table_of"], result.table_of) if last and result.status == "ok" else None
    if d:
        d["rules_broken"] = result.rules_satisfied[1] - result.rules_satisfied[0]
    return d


def story(event, table_of: dict) -> list[str]:
    """Plain facts about a finished plan, every number counted from the seating itself. Never invented."""
    venue = venue_from_dict(event["venue"])
    sc = solver.table_scores(venue)
    zones = solver.rule_zones(venue, sc)
    adj = solver.adjacency(venue)
    seated = [g for g in event["guests"] if g["id"] in table_of]
    warm = lambda g: table_of[g["id"]] in zones["near_heater"]
    out = []

    def share(items, test, what, where):
        if not items:
            return
        n = sum(1 for g in items if test(g))
        out.append(f"{'All ' if n == len(items) else f'{n} of '}{len(items)} {what} {where}")

    share([g for g in seated if g.get("age") is not None and g["age"] >= 75], warm, "elders (75+)", "sit right by a heater")
    share([g for g in seated if g.get("age") is not None and g["age"] <= 1], warm, "babies", "sit right by a heater")
    share([g for g in seated if "wheelchair" in g.get("tags", [])], lambda g: sc[table_of[g["id"]]].accessible,
          "wheelchair guests", "are on the ramp path")
    names = {g["id"]: g["name"].split()[0] for g in seated}
    for r in event["rules"]:
        ids = [i for i in r["guests"] if i in table_of]
        if r["type"] == "keep_apart" and len(ids) == 2:
            n = solver.scores.hops(adj, table_of[ids[0]]).get(table_of[ids[1]])
            if n:
                out.append(f"{names[ids[0]]} and {names[ids[1]]} are {n} {'table' if n == 1 else 'tables'} apart")
        elif r["type"] == "keep_together" and len(ids) > 3:
            t = len({table_of[i] for i in ids})
            out.append(f"The {len(ids)} guests you asked to keep together share {t} {'table' if t == 1 else 'neighbouring tables'}")
    return out


def rule_proofs(event, table_of: dict) -> dict[str, str]:
    venue = venue_from_dict(event["venue"])
    by_id = {g.id: g for g in guests_of(event)}
    keys = Rule.__dataclass_fields__.keys()
    return {r["id"]: solver.rule_proof(Rule(**{k: v for k, v in r.items() if k in keys}), table_of, venue, by_id)
            for r in event["rules"]}


def save(event, result, diff, kind, held: dict[str, int] | None = None, **_):
    plan = dict(
        version=len(event["plans"]) + 1, created_at=time.time(), kind=kind, status=result.status,
        message=result.message, table_of=result.table_of, seats={g: list(v) for g, v in result.seats.items()},
        tables=result.tables, scores=result.scores,
        reasons={g: [{**r, "text": solver.reason_text(r)} for r in rs] for g, rs in result.reasons.items()},
        rules_satisfied=list(result.rules_satisfied), rule_status=result.rule_status,
        conflicts=result.conflicts, solve_ms=result.solve_ms, diff=diff,
        story=story(event, result.table_of) if result.status == "ok" else [],
        held=held or {},
        rule_proof=rule_proofs(event, result.table_of) if result.status == "ok" else {},
    )
    event["plans"].append(plan)
    return plan


def run_plan(event, stable=False, on_step=lambda step: None) -> dict:
    """Runs the workflow on the event (mutating it). Returns the saved plan; raises PlanError on bad input."""
    on_step("validate")
    validate(event)
    on_step("read_rules")
    rules = read_rules(event)
    on_step("solve")
    held = held_seats(event)
    result = solve_step(event, rules, stable, held)
    on_step("explain")
    d = explain(event, result)
    on_step("save")
    return save(event, result, d, "replan" if stable else "plan", held)

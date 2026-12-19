"""One Lambda per Plan workflow step (statemachine/plan.asl.json). State carries ids only; the event lives in S3."""
from __future__ import annotations

import json
import time

from solver import Rule

from . import workflow
from .storage import get_store

db = get_store()


def _rules(state):
    return [Rule(**r) for r in state["rules"]]


def validate(state):
    workflow.validate(db.get_event(state["event_id"]))
    return state


def read_rules(state):
    return {**state, "rules": [r.__dict__ for r in workflow.read_rules(db.get_event(state["event_id"]))]}


def solve(state):
    ev = db.get_event(state["event_id"])
    held = workflow.held_seats(ev)
    result = workflow.solve_step(ev, _rules(state), state["stable"], held)
    key = f"runs/{state['run_id']}/result.pkl"
    db.put_blob(key, result)
    return {**state, "held": held, "result_key": key, "solve_status": result.status}


def explain(state):
    ev = db.get_event(state["event_id"])
    return {**state, "diff": workflow.explain(ev, db.get_blob(state["result_key"]))}


def save(state):
    ev = db.get_event(state["event_id"])
    result = db.get_blob(state["result_key"])
    plan = workflow.save(ev, result, state["diff"], "replan" if state["stable"] else "plan", state["held"])
    db.put_event(ev)
    return {k: state[k] for k in ("event_id", "run_id")} | {"plan_version": plan["version"], "status": plan["status"]}


def failed(state):
    """Catch-all: turn the step's error into the plain message the UI shows. Never fail silently."""
    err = state.get("error", {})
    try:
        cause = json.loads(err.get("Cause") or "{}")
    except ValueError:
        cause = {}
    msg = cause.get("errorMessage") or err.get("Error") or "unknown error"
    if cause.get("errorType") != "PlanError":
        msg = f"Something went wrong while planning: {msg}"
    db.update_run(state["run_id"], status="error", error=msg)
    return {"run_id": state["run_id"], "error": msg}


STEPS = dict(validate=validate, read_rules=read_rules, solve=solve, explain=explain, save=save, failed=failed)


def handler(event, _context):
    if event.get("warm"):   # EventBridge keep-warm ping
        return "warm"
    step = event["step"]
    state = event["state"]
    if step != "failed":
        db.update_run(state["run_id"], step=step)
    t = time.perf_counter()
    out = STEPS[step](state)
    if step != "failed":
        done = dict(status="done", plan_version=out["plan_version"]) if step == "save" else {}
        db.update_run(state["run_id"], timings={step: round((time.perf_counter() - t) * 1000)}, **done)
    return out

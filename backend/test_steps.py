"""The Plan workflow as Step Functions runs it: one handler call per state, JSON in and out."""
import json

from fastapi.testclient import TestClient

from backend import dev_server, lambda_steps

client = TestClient(dev_server.app)


def run_chain(state):
    for step in ("validate", "read_rules", "solve", "explain", "save"):
        try:
            state = json.loads(json.dumps(lambda_steps.handler({"step": step, "state": state}, None)))
        except Exception as e:
            cause = json.dumps({"errorType": type(e).__name__, "errorMessage": str(e)})
            return lambda_steps.handler({"step": "failed", "state": {**state, "error": {"Cause": cause}}}, None)
    return state


def test_step_chain_saves_plan_and_reports_progress():
    ev = client.post("/api/events/demo").json()
    dev_server.events[ev["id"]]["time_limit"] = 3
    run = dict(id="t1", event_id=ev["id"], step="validate", status="running", error=None, plan=None, timings={})
    dev_server.db.put_run(run)
    out = run_chain(dict(event_id=ev["id"], run_id="t1", stable=False))
    assert out["status"] == "ok"
    got = client.get("/api/runs/t1").json()
    assert got["status"] == "done" and set(got["timings"]) == {"validate", "read_rules", "solve", "explain", "save"}


def test_step_chain_turns_bad_input_into_plain_error():
    ev = client.post("/api/events/demo").json()
    for g in dev_server.events[ev["id"]]["guests"]:
        g["rsvp"] = "no"
    dev_server.db.put_run(dict(id="t2", event_id=ev["id"], step="validate", status="running", timings={}))
    run_chain(dict(event_id=ev["id"], run_id="t2", stable=False))
    got = client.get("/api/runs/t2").json()
    assert got["status"] == "error" and got["error"].startswith("No confirmed guests")

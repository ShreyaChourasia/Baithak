"""Smoke test: demo wedding -> Plan workflow -> saved plan, and a bad upload names its rows."""
import time

from fastapi.testclient import TestClient

from backend import dev_server
from backend.importer import parse_guests

client = TestClient(dev_server.app)


def test_demo_plan_runs_all_steps():
    ev = client.post("/api/events/demo").json()
    assert len(ev["derived"]["heat"]["values"]) == ev["venue"]["width"] * ev["venue"]["height"]
    assert all("phone" not in g for g in ev["guests"])
    dev_server.events[ev["id"]]["time_limit"] = 3
    run = client.post(f"/api/events/{ev['id']}/plan", json={}).json()
    while run["status"] == "running":
        time.sleep(0.2)
        run = client.get(f"/api/runs/{run['id']}").json()
    assert run["status"] == "done", run["error"]
    plan = client.get(f"/api/events/{ev['id']}").json()["plans"][-1]
    assert plan["status"] == "ok" and len(plan["seats"]) == sum(g["rsvp"] == "yes" for g in ev["guests"])


def test_upload_reports_bad_rows():
    out = parse_guests("g.csv", b"Name,Family,Age\nA,F,abc\nB,F,40\n,F,3\n")
    assert [g["name"] for g in out["guests"]] == ["B"]
    assert [e["row"] for e in out["errors"]] == [2, 4]

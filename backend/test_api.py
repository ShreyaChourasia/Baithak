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


def test_rule_parse_confirm_and_plan_keeps_it(monkeypatch):
    monkeypatch.setenv("BEDROCK_DISABLED", "1")
    ev = client.post("/api/events/demo").json()
    out = client.post(f"/api/events/{ev['id']}/rules/parse", json={"text": "Dadi heater ke paas"}).json()
    assert out["ai"] is False and out["missing"] == ["Which Dadi?"]
    draft = out["draft"]
    assert client.post(f"/api/events/{ev['id']}/rules", json={"draft": draft}).status_code == 400  # not picked yet
    draft["slots"][0]["selected"] = [draft["slots"][0]["candidates"][0]["id"]]
    rules = client.post(f"/api/events/{ev['id']}/rules", json={"draft": draft}).json()
    assert rules[0]["id"] == "R1" and "warmest tables" in rules[0]["text"]
    rules = client.patch(f"/api/events/{ev['id']}/rules/R1", json={"hard": False}).json()
    assert rules[0]["hard"] is False
    assert client.delete(f"/api/events/{ev['id']}/rules/R1").json() == []
    # The manual builder sends people it already picked, with no candidate list
    built = dict(type="at_table", hard=True, strict=False, side=None, tables=["T3"], source_text="",
                 slots=[dict(mention="chosen guests", kind="guest", candidates=[], selected=[ev["guests"][0]["id"]])])
    assert "Table 3" in client.post(f"/api/events/{ev['id']}/rules", json={"draft": built}).json()[0]["text"]



def test_plan_story_is_counted_from_the_seating():
    from backend import workflow
    ev = client.post("/api/events/demo").json()
    event = dev_server.events[ev["id"]]
    assert workflow.story(event, {}) == []
    wheel = [g for g in event["guests"] if "wheelchair" in g["tags"]]
    ramp = next(t for t, s in ev["derived"]["tables"].items() if s["accessible"])
    cold = next(t for t, s in ev["derived"]["tables"].items() if not s["accessible"])
    seated = {g["id"]: ramp for g in wheel}
    assert f"All {len(wheel)} wheelchair guests are on the ramp path" in workflow.story(event, seated)
    seated[wheel[0]["id"]] = cold
    assert f"{len(wheel) - 1} of {len(wheel)} wheelchair guests are on the ramp path" in workflow.story(event, seated)


def test_venue_save_pushes_features_off_the_ramp():
    ev = client.post("/api/events/demo").json()
    venue = ev["venue"]
    heater = next(f for f in venue["features"] if f["kind"] == "heater")
    heater["x"], heater["y"] = 30, 20                       # dropped right on the ramp
    out = client.put(f"/api/events/{ev['id']}/venue", json={"venue": venue}).json()
    assert "Keep the ramp clear" in out["notice"] and heater["label"] in out["notice"]
    moved = next(f for f in out["venue"]["features"] if f["label"] == heater["label"])
    assert abs(moved["x"] - 30) >= 1.5


def test_guest_search_tolerates_typos_and_question_words():
    ev = client.post("/api/events/demo").json()
    hits = client.get(f"/api/events/{ev['id']}/search", params={"q": "Where is Raakesh Sharmaa?"}).json()
    assert hits and hits[0]["name"] == "Rakesh Sharma"
    assert hits[0]["table"] is None                     # not planned yet
    assert client.get(f"/api/events/{ev['id']}/search", params={"q": "kahan"}).json() == []


def test_held_seats_sit_together_by_the_main_entrance_and_stay_empty():
    from backend import workflow
    ev = client.post("/api/events/demo").json()
    event = dev_server.events[ev["id"]]
    assert workflow.held_seats(event) == {}                      # off unless asked
    client.put(f"/api/events/{ev['id']}/hold-late", json={"on": True})
    held = workflow.held_seats(event)
    guests = workflow.guests_of(event)
    free = sum(t["capacity"] for t in event["venue"]["tables"]) - sum(g.seats for g in guests if g.confirmed)
    assert 0 < sum(held.values()) <= free and len(held) <= 2
    event["time_limit"] = 3
    plan = workflow.run_plan(event)
    for t, n in held.items():
        cap = next(x["capacity"] for x in event["venue"]["tables"] if x["id"] == t)
        used = sum(next(g.seats for g in guests if g.id == gid) for gid in plan["tables"].get(t, []))
        assert used <= cap - n
    assert plan["held"] == held
    for g in event["guests"]:                                   # the Kapoors reply late: they take held seats
        if "Kapoor" in g["name"]:
            g["rsvp"] = "yes"
    again = workflow.run_plan(event, stable=True)
    assert len(again["diff"]["added"]) == 5 and len(again["diff"]["moved"]) <= 2


def test_runtime_is_honest_and_runs_report_step_timings():
    assert client.get("/api/runtime").json()["where"] == "local"
    ev = client.post("/api/events/demo").json()
    dev_server.events[ev["id"]]["time_limit"] = 2
    run = client.post(f"/api/events/{ev['id']}/plan", json={}).json()
    while run["status"] == "running":
        time.sleep(0.2)
        run = client.get(f"/api/runs/{run['id']}").json()
    assert set(run["timings"]) == {"validate", "read_rules", "solve", "explain", "save"}
    assert run["timings"]["solve"] >= 1000          # the solver really ran

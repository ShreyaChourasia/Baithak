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
    assert "basic_plan" in plan   # stored so the UI can warn; may be True on this short test budget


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
    assert run["timings"]["solve"] > 0 and run["plan"]["status"] == "ok"   # the solver really ran


def fast_demo():
    """The Play demo event with a smaller solver budget so tests stay quick (still the same plan every run)."""
    ev = client.post("/api/events/demo?play=true").json()
    dev_server.events[ev["id"]]["time_limit"] = 4
    return ev


def plan_now(eid, stable=False):
    run = client.post(f"/api/events/{eid}/plan", json={"stable": stable}).json()
    while run["status"] == "running":
        time.sleep(0.2)
        run = client.get(f"/api/runs/{run['id']}").json()
    assert run["status"] == "done", run["error"]
    return run["plan"]


def test_guest_finder_shows_only_the_guests_own_table():
    ev = fast_demo()
    tok = ev["token"]
    assert client.get(f"/api/find/{tok}?q=Rakesh").json()["ready"] is False        # no plan yet
    plan_now(ev["id"])
    for q in ["Raakesh Sharmaa", "राकेश शर्मा"]:                                     # typo and Hindi
        out = client.get(f"/api/find/{tok}", params={"q": q}).json()
        assert out["matches"][0]["name"] == "Rakesh Sharma" and out["matches"][0]["family"] == "Sharma"
        assert set(out["matches"][0]) == {"name", "family", "table", "table_id"}   # nothing else about anyone
        assert len(out["matches"]) <= 5 and "guests" not in out and "phone" not in str(out)
    assert client.get(f"/api/find/{tok}?q=zz").json()["matches"] == []
    assert client.get("/api/find/not-a-token?q=Rakesh").status_code == 404


def test_play_demo_gives_the_same_plan_every_run():
    plans = []
    for _ in range(2):
        ev = fast_demo()
        plans.append(plan_now(ev["id"])["table_of"])
    assert plans[0] == plans[1]


def test_caterer_csv_drag_check_and_lock():
    ev = fast_demo()
    eid = ev["id"]
    assert client.get(f"/api/events/{eid}/export.csv").status_code == 409
    gid = {g["name"]: g["id"] for g in ev["guests"]}
    a, b = gid["Rakesh Sharma"], gid["Vinod Verma"]
    client.post(f"/api/events/{eid}/rules", json={"draft": dict(
        type="keep_apart", hard=True, strict=False, side=None, tables=[], source_text="",
        slots=[dict(mention="a", kind="guest", candidates=[], selected=[a]),
               dict(mention="b", kind="guest", candidates=[], selected=[b])])})
    plan = plan_now(eid)
    rows = client.get(f"/api/events/{eid}/export.csv").text.strip().splitlines()
    assert rows[0] == '"Table","Guest","Diet","Language","Needs"' and len(rows) == len(plan["seats"]) + 1
    other = plan["table_of"][b]
    check = client.post(f"/api/events/{eid}/check-move", json={"guest_id": a, "table": other}).json()
    assert len(check["broken"]) == 1 and "Rakesh Sharma" in check["broken"][0]
    free = next(t["id"] for t in ev["venue"]["tables"] if t["id"] not in (other, plan["table_of"][a]))
    assert client.put(f"/api/events/{eid}/locks", json={"guest_id": "G003", "table": free}).json()["locks"] == {"G003": free}
    assert plan_now(eid, stable=True)["table_of"]["G003"] == free                 # the next plan respects it
    assert client.put(f"/api/events/{eid}/locks", json={"guest_id": "G003"}).json()["locks"] == {}

"""Deployed API: 3 sequential plans (same seating?), a stable re-plan, 5 concurrent plans, GET latency. Usage: python -m scripts.bench.aws_stress <ApiUrl> [--seed-rules | --play-demo]"""
import json, sys, time, statistics, urllib.request
from concurrent.futures import ThreadPoolExecutor
API = sys.argv[1]
def call(path, body=None, method=None):
    req = urllib.request.Request(API + "/api" + path, method=method or ("POST" if body is not None else "GET"),
                                 data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    t = time.perf_counter()
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r), time.perf_counter() - t
def plan(ev_id, stable=False):
    t0 = time.perf_counter()
    run, _ = call(f"/events/{ev_id}/plan", {"stable": stable})
    while (r := call(f"/runs/{run['id']}")[0])["status"] == "running":
        time.sleep(0.5)
    return r, time.perf_counter() - t0
def one(i):
    ev, _ = call("/events/demo", {})
    if "--seed-rules" in sys.argv[2:] or "--play-demo" in sys.argv[2:]:
        from dataclasses import asdict
        from solver import load_rules_json

        rules = load_rules_json("data/seed_rules.json")
        if "--play-demo" in sys.argv[2:]:
            from solver import load_guests_csv
            guests = load_guests_csv("data/seed_wedding.csv")
            rules[2].guests = [g.id for g in guests if g.confirmed and
                               any(group.endswith("college") for group in g.groups)]
        for rule in rules:
            slots = [{"kind": "guest", "mention": gid, "selected": [gid],
                      "candidates": [{"id": gid}]} for gid in rule.guests]
            draft = {**asdict(rule), "slots": slots}
            call(f"/events/{ev['id']}/rules", {"draft": draft})
    r, wall = plan(ev["id"])
    return ev, r, wall
# 1. three sequential plans: same seating?
seq = [one(i) for i in range(3)]
for ev, r, wall in seq:
    p = r["plan"]; print(f"seq plan: click-to-done {wall:.1f}s, solve {p['solve_ms']/1000:.1f}s, steps {r['timings']} | {p['scores']} | {p['story'][:2]}")
print("identical seating across 3 runs:", len({json.dumps(r['plan']['table_of'], sort_keys=True) for _, r, _ in seq}) == 1)
# 2. the 6 PM moment: one pending family confirms, stable re-plan
ev = seq[0][0]
fam = next(g["household"] for g in ev["guests"] if g["rsvp"] == "pending")
ids = [g["id"] for g in ev["guests"] if g["household"] == fam]
call(f"/events/{ev['id']}/rsvp", {"guest_ids": ids, "rsvp": "yes"})
r, wall = plan(ev["id"], stable=True); d = r["plan"]["diff"]
print(f"re-plan (+{len(ids)}): click-to-done {wall:.1f}s, added {len(d['added'])}, moved {len(d['moved'])}, rules broken {d['rules_broken']}")
# 3. five planners at once (separate weddings)
with ThreadPoolExecutor(5) as ex:
    par = list(ex.map(one, range(5)))
walls = [w for _, _, w in par]
print(f"5 concurrent plans: click-to-done min {min(walls):.1f}s, median {statistics.median(walls):.1f}s, max {max(walls):.1f}s; all ok: {all(r['plan']['status']=='ok' for _, r, _ in par)}")
print("concurrent seatings identical to sequential:", all(json.dumps(r['plan']['table_of'], sort_keys=True) == json.dumps(seq[0][1]['plan']['table_of'], sort_keys=True) for _, r, _ in par))
# 4. everyday API latency
lat = [call(f"/events/{ev['id']}")[1] for _ in range(5)]
print(f"GET wedding (400 guests + plans): median {statistics.median(lat)*1000:.0f} ms")

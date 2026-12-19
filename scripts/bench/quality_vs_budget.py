"""Plan quality and time at several solver budgets, plus a one-family re-plan. Usage: python scripts/bench/quality_vs_budget.py 0.5 1 2"""
import sys, time
import solver, importlib; S = importlib.import_module("solver.solve")
from solver import Weights, load_guests_csv, load_rules_json, load_venue_json, diff
guests = load_guests_csv("data/seed_wedding.csv"); venue = load_venue_json("data/seed_venue.json"); rules = load_rules_json("data/seed_rules.json")
zones = solver.rule_zones(venue, solver.table_scores(venue))
late = [g for g in guests if g.rsvp == "pending"]
fam = late[0].household
for det in map(float, sys.argv[1:]):
    S.DET_PER_SECOND = det
    t = time.perf_counter(); r = S.solve(guests, venue, rules, Weights(), time_limit=10); w1 = time.perf_counter() - t
    seated = [g for g in guests if g.id in r.table_of]
    el = [g for g in seated if g.age is not None and g.age >= 75]; ba = [g for g in seated if g.age is not None and g.age <= 1]
    warm = lambda g: r.table_of[g.id] in zones["near_heater"]
    # 6 PM: one late family confirms -> stable re-plan
    for g in guests:
        if g.household == fam: g.rsvp = "yes"
    t = time.perf_counter(); r2 = S.solve(guests, venue, rules, Weights(), previous=r.table_of, time_limit=10); w2 = time.perf_counter() - t
    for g in guests:
        if g.household == fam: g.rsvp = "pending"
    d = diff(r.table_of, r2.table_of)
    print(f"DET={det}: plan {w1:.1f}s rules {r.rules_satisfied} elders {sum(map(warm,el))}/{len(el)} babies {sum(map(warm,ba))}/{len(ba)} scores {r.scores}")
    print(f"        replan {w2:.1f}s added {len(d['added'])} moved {len(d['moved'])} rules {r2.rules_satisfied}")

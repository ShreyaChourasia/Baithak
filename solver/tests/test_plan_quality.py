from pathlib import Path

import pytest

from solver import Guest, Rule, Table, Venue, load_guests_csv, load_rules_json, load_venue_json, solve


DATA = Path(__file__).resolve().parents[2] / "data"


@pytest.mark.parametrize("scenario", ["empty", "seed", "play-demo"])
def test_quiet_seating_and_late_household(scenario):
    guests = load_guests_csv(DATA / "seed_wedding.csv")
    venue = load_venue_json(DATA / "seed_venue.json")
    rules = load_rules_json(DATA / "seed_rules.json") if scenario != "empty" else []
    if scenario == "play-demo":
        rules[2].guests = [g.id for g in guests if g.confirmed and
                           any(group.endswith("college") for group in g.groups)]
    first = solve(guests, venue, rules)
    assert first.status == "ok"
    assert first.scores["quiet"] >= 50
    assert first.scores["warmth"] >= 99
    assert first.scores["side_mix"] >= 50
    assert first.scores["vip_stage"] == 100

    late = [g for g in guests if g.household == "Sanjay Kapoor family"]
    assert len(late) == 5
    for guest in late:
        guest.rsvp = "yes"
    before = first.table_of
    result = solve(guests, venue, rules, previous=before)
    assert result.status == "ok"
    after = result.table_of
    assert after.keys() - before.keys() == {g.id for g in late}
    assert sum(after[key] != table for key, table in before.items()) <= 4
    assert result.rules_satisfied == (len(rules), len(rules))


def test_budget_exhaustion_keeps_every_hard_rule(seed, monkeypatch):
    from ortools.sat.python import cp_model

    guests, venue, rules = seed
    college = [g.id for g in guests if g.confirmed and any(k.endswith("college") for k in g.groups)]
    demo = [*rules[:2], Rule("R3", "keep_together", college)]
    original = cp_model.CpSolver.Solve
    attempts = []

    def exhaust_optimization(self, model):
        attempts.append(model.HasObjective())
        if model.HasObjective():
            return cp_model.UNKNOWN
        return original(self, model)

    monkeypatch.setattr(cp_model.CpSolver, "Solve", exhaust_optimization)
    plan = solve(guests, venue, demo)
    assert attempts[0] and not attempts[-1]
    assert plan.status == "ok"
    assert plan.rules_satisfied == (3, 3)


def test_oversized_group_cannot_use_distant_locked_tables():
    venue = Venue([Table(str(i), 5 * i, 10, 2) for i in range(8)], [])
    guests = [Guest(key, key, key) for key in ("x", "y", "z")]
    group = Rule("group", "keep_together", ["x", "y", "z"])
    plan = solve(guests, venue, [group], locks={"x": "0", "y": "7"})
    assert plan.status == "conflict"
    assert plan.conflicts

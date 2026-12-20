from pathlib import Path

import pytest
from ortools.sat.python import cp_model

from solver import Guest, Rule, Table, Venue, load_guests_csv, load_rules_json, load_venue_json, solve


DATA = Path(__file__).resolve().parents[2] / "data"


@pytest.mark.parametrize("scenario", ["empty", "seed", "play-demo"])
def test_seating_and_late_household(scenario):
    guests = load_guests_csv(DATA / "seed_wedding.csv")
    venue = load_venue_json(DATA / "seed_venue.json")
    rules = load_rules_json(DATA / "seed_rules.json") if scenario != "empty" else []
    if scenario == "play-demo":
        rules[2].guests = [g.id for g in guests if g.confirmed and
                           any(group.endswith("college") for group in g.groups)]
    first = solve(guests, venue, rules)
    assert first.status == "ok"
    assert not first.basic_plan
    assert set(first.table_of) == {g.id for g in guests if g.confirmed}
    assert first.rules_satisfied == (len(rules), len(rules))

    late = [g for g in guests if g.household == "Sanjay Kapoor family"]
    assert len(late) == 5
    for guest in late:
        guest.rsvp = "yes"
    before = first.table_of
    result = solve(guests, venue, rules, previous=before)
    assert result.status == "ok"
    assert not result.basic_plan
    after = result.table_of
    assert set(after) == {g.id for g in guests if g.confirmed}
    assert after.keys() - before.keys() == {g.id for g in late}
    # The long reference solve moved four guests for this family.
    assert sum(after[key] != table for key, table in before.items()) <= 4
    assert result.rules_satisfied == (len(rules), len(rules))


def exhaust_objectives(monkeypatch):
    original = cp_model.CpSolver.Solve
    attempts = []

    def exhaust_optimization(self, model):
        attempts.append((model.HasObjective(), bool(self.parameters.subsolver_params)))
        if model.HasObjective():
            return cp_model.UNKNOWN
        return original(self, model)

    monkeypatch.setattr(cp_model.CpSolver, "Solve", exhaust_optimization)
    return attempts


def test_budget_exhaustion_keeps_every_hard_rule(seed, monkeypatch):
    exhausted_search = exhaust_objectives(monkeypatch)
    guests, venue, rules = seed
    college = [g.id for g in guests if g.confirmed and any(k.endswith("college") for k in g.groups)]
    demo = [*rules[:2], Rule("R3", "keep_together", college)]
    plan = solve(guests, venue, demo)
    assert exhausted_search[:-1] == [(True, True), (True, True)]
    assert not exhausted_search[-1][0]
    assert plan.basic_plan and plan.message
    assert plan.status == "ok"
    assert plan.rules_satisfied == (3, 3)


def test_oversized_group_cannot_use_distant_locked_tables():
    venue = Venue([Table(str(i), 5 * i, 10, 2) for i in range(8)], [])
    guests = [Guest(key, key, key) for key in ("x", "y", "z")]
    group = Rule("group", "keep_together", ["x", "y", "z"])
    plan = solve(guests, venue, [group], locks={"x": "0", "y": "7"})
    assert plan.status == "conflict"
    assert plan.conflicts


def test_basic_replan_protects_existing_guests(seed, monkeypatch):
    guests, venue, rules = seed
    before = solve(guests, venue, rules).table_of
    assert before
    for guest in guests:
        if guest.household == "Sanjay Kapoor family":
            monkeypatch.setattr(guest, "rsvp", "yes")

    exhaust_objectives(monkeypatch)
    plan = solve(guests, venue, rules, previous=before)
    assert plan.status == "ok" and plan.basic_plan and plan.message
    assert plan.rules_satisfied == (len(rules), len(rules))
    after = plan.table_of
    assert set(after) == {g.id for g in guests if g.confirmed}
    assert sum(after[key] != table for key, table in before.items()) <= 4


def test_no_stable_fallback_is_not_a_rule_conflict(monkeypatch):
    exhaust_objectives(monkeypatch)
    venue = Venue([Table("a", 5, 5, 1), Table("b", 10, 5, 1)], [])
    guests = [Guest(key, key, key) for key in ("x", "y")]
    result = solve(guests, venue, previous={"x": "a", "y": "b"}, locks={"x": "b"})
    assert result.status == "timeout"
    assert not result.table_of
    assert not result.conflicts


def test_removed_tables_count_as_moves_in_basic_replan(monkeypatch):
    exhaust_objectives(monkeypatch)
    venue = Venue([Table("new", 5, 5, 4)], [])
    guests = [Guest(key, key, key) for key in ("x", "y", "z")]
    result = solve(guests, venue, previous={"x": "old", "y": "old"})
    assert result.status == "timeout"
    assert not result.table_of

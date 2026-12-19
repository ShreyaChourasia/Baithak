"""The demo wedding end to end: counts, a 400-guest solve under 20 s, and the 6 PM re-plan."""
import time

import pytest

from solver import Rule, diff, rule_zones, solve, table_scores


def test_seed_counts(seed):
    guests, venue, _ = seed
    assert 380 <= len(guests) <= 430
    assert sum(g.age >= 75 for g in guests) == 12
    assert sum(g.infant for g in guests) == 6
    assert sum(g.wheelchair for g in guests) == 3
    assert sum(g.hearing for g in guests) == 2
    assert {g.name for g in guests} >= {"Rakesh Sharma", "Vinod Verma", "Kamla Devi Sharma"}
    assert len(venue.tables) == 40 and len(venue.of("heater")) == 5 and len(venue.of("entrance")) == 2


@pytest.fixture(scope="module")
def first_plan(seed):
    guests, venue, rules = seed
    t0 = time.perf_counter()
    res = solve(guests, venue, rules)
    return res, time.perf_counter() - t0


def test_400_guests_plan_under_20s(first_plan):
    res, elapsed = first_plan
    assert res.status == "ok"
    assert elapsed < 20
    assert res.rules_satisfied == (3, 3)


def test_seed_plan_keeps_the_story(seed, first_plan):
    guests, venue, _ = seed
    res, _ = first_plan
    sc = table_scores(venue)
    median = sorted(s.warmth for s in sc.values())[len(sc) // 2]
    for g in guests:
        if g.confirmed and (g.infant or (g.age or 0) >= 75):
            assert sc[res.table_of[g.id]].warmth >= median, g.name   # elders and babies in the warm glow
        if g.confirmed and g.wheelchair:
            assert res.table_of[g.id] in rule_zones(venue)["accessible"], g.name
    dadi = next(g for g in guests if g.name == "Kamla Devi Sharma")
    codes = [r["code"] for r in res.reasons[dadi.id]]
    assert "WARM_PRIORITY" in codes and "WITH_FAMILY" in codes


def test_six_pm_replan_moves_only_a_handful(seed, first_plan):
    guests, venue, rules = seed
    res, _ = first_plan
    kapoors = [g for g in guests if g.household == "Sanjay Kapoor family"]
    assert len(kapoors) == 5 and all(g.rsvp == "pending" for g in kapoors)
    for g in kapoors:
        g.rsvp = "yes"
    try:
        res2 = solve(guests, venue, rules, previous=res.table_of)
    finally:
        for g in kapoors:
            g.rsvp = "pending"
    assert res2.status == "ok"
    d = diff(res.table_of, res2.table_of)
    assert sorted(d["added"]) == sorted(g.id for g in kapoors)
    assert len(d["moved"]) <= 8, d["moved"]
    assert res2.rules_satisfied == (3, 3)


def test_same_input_same_plan(seed):
    guests, venue, rules = seed
    a = solve(guests, venue, rules, time_limit=3)
    b = solve(guests, venue, rules, time_limit=3)
    assert a.status == b.status == "ok"
    assert a.table_of == b.table_of


def test_play_demo_rules_find_a_plan(seed):
    """Play demo types "keep all the college friends together", which picks both sides' 16 college friends."""
    guests, venue, rules = seed
    college = [g.id for g in guests if g.confirmed and any(x.endswith("college") for x in g.groups)]
    assert len(college) == 16
    demo = [*rules[:2], Rule("R3", "keep_together", college, source_text="keep all the college friends together")]
    res = solve(guests, venue, demo)
    assert res.status == "ok" and res.rules_satisfied == (3, 3)

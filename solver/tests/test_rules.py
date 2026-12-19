from collections import Counter

import pytest

from solver import Guest, Rule, adjacency, build_units, rule_zones, solve, table_scores
from solver.tests.conftest import household, small_venue

FAST = dict(time_limit=5)


def many_households(n=10, size=3):
    return [g for i in range(n) for g in household(f"H{i}", size, side="bride" if i % 2 else "groom")]


def test_every_confirmed_guest_seated_once_and_capacity_kept():
    guests = many_households(10, 3) + [Guest("W", "Wheel", "W", tags={"wheelchair"}, age=60),
                                       Guest("N", "Declined", "N", rsvp="no"), Guest("P", "Pending", "P", rsvp="pending")]
    res = solve(guests, small_venue(), **FAST)
    assert res.status == "ok"
    assert set(res.seats) == {g.id for g in guests if g.confirmed}
    by_id = {g.id: g for g in guests}
    for t, gids in res.tables.items():
        assert sum(by_id[g].seats for g in gids) <= 10, t
    assert by_id["W"].seats == 2


def test_wheelchair_users_sit_on_ramp():
    v = small_venue()
    guests = many_households(6, 3) + [Guest("W", "Wheel", "W", tags={"wheelchair"}, age=80)]
    res = solve(guests, v, **FAST)
    assert res.table_of["W"] in rule_zones(v)["accessible"]


@pytest.mark.parametrize("strict", [False, True])
def test_keep_apart(strict):
    v = small_venue(cols=6, rows=1)
    guests = household("A", 2) + household("B", 2) + many_households(6, 3)
    # Without the rule they'd happily share: same group, both pulled to the heater
    for g in guests[:4]:
        g.tags.add("group:x")
    rule = Rule("R1", "keep_apart", guests=["A0", "B0"], strict=strict)
    res = solve(guests, v, [rule], **FAST)
    a, b = res.table_of["A0"], res.table_of["B0"]
    assert a != b
    if strict:
        assert b not in adjacency(v)[a]
    assert res.rule_status["R1"]


def test_keep_together():
    v = small_venue(cols=6, rows=1)
    guests = many_households(8, 3)
    rule = Rule("R1", "keep_together", guests=["H00", "H50", "H70"])
    res = solve(guests, v, [rule], **FAST)
    ts = {res.table_of[g] for g in rule.guests}
    adj = adjacency(v)
    assert all(a == b or b in adj[a] for a in ts for b in ts)
    assert res.rule_status["R1"]


@pytest.mark.parametrize("kind", ["near_heater", "away_from_speakers", "near_stage", "accessible"])
def test_zone_rules(kind):
    v = small_venue()
    guests = many_households(8, 3)
    rule = Rule("R1", kind, guests=["H70"])
    res = solve(guests, v, [rule], **FAST)
    assert res.table_of["H70"] in rule_zones(v)[kind]
    assert res.rule_status["R1"]


def test_at_table_and_reserved_table():
    v = small_venue()
    guests = many_households(8, 3)
    rules = [Rule("R1", "at_table", guests=["H10"], tables=["T8"]),
             Rule("R2", "table_reserved_for", tables=["T1"], side="groom")]
    res = solve(guests, v, rules, **FAST)
    assert res.table_of["H10"] == "T8"
    by_id = {g.id: g for g in guests}
    assert all(by_id[g].side == "groom" for g in res.tables["T1"])
    assert res.rules_satisfied == (2, 2)


def test_locks_are_respected():
    guests = many_households(8, 3)
    res = solve(guests, small_venue(), locks={"H30": "T7"}, **FAST)
    assert res.table_of["H30"] == "T7"
    assert res.reasons["H30"][1]["code"] == "LOCKED"


def test_big_household_splits_with_kids_beside_a_guardian():
    v = small_venue(cols=4, rows=2)
    big = [Guest(f"J{i}", f"J {i}", "Joint", side="bride", age=9 if i >= 10 else 40) for i in range(14)]
    units = build_units(big, 10)
    assert len(units) == 2
    for u in units:
        assert u.seats <= 10
        if any(g.child for g in u.guests):
            assert any(not g.child for g in u.guests)
    res = solve(big + many_households(4, 3), v, **FAST)
    ts = {res.table_of[g.id] for g in big}
    assert len(ts) == 2
    a, b = ts
    assert b in adjacency(v)[a]


def test_conflict_names_the_smallest_set_of_rules():
    guests = many_households(8, 3) + [Guest("D", "Dadi", "D-family", side="bride", age=84, relation="dadi")]
    rules = [Rule("R1", "at_table", guests=["D"], tables=["T1"]),
             Rule("R2", "table_reserved_for", tables=["T1"], side="groom"),
             Rule("R3", "near_heater", guests=["H00"])]  # innocent bystander
    res = solve(guests, small_venue(), rules, **FAST)
    assert res.status == "conflict"
    assert {c["key"] for c in res.conflicts} == {"R1", "R2"}
    assert "Dadi (dadi)" in res.conflicts[0]["text"] + res.conflicts[1]["text"]
    assert any(x["action"] == "make_soft" for c in res.conflicts for x in c["relax"])
    # The offered fix works
    rules[1].hard = False
    assert solve(guests, small_venue(), rules, **FAST).status == "ok"


def test_keep_apart_inside_one_family_is_a_named_conflict():
    guests = household("A", 3)
    res = solve(guests, small_venue(), [Rule("R1", "keep_apart", guests=["A0", "A1"])], **FAST)
    assert res.status == "conflict"
    assert [c["key"] for c in res.conflicts] == ["R1"]


def test_not_enough_seats():
    res = solve(many_households(30, 3), small_venue(cols=2, rows=1), **FAST)
    assert res.status == "no_seats"
    assert "Add" in res.message


def test_preference_rule_never_blocks_a_plan():
    guests = many_households(8, 3) + [Guest("D", "Dadi", "D", side="bride", age=84)]
    rules = [Rule("R1", "at_table", guests=["D"], tables=["T1"]),
             Rule("R2", "table_reserved_for", tables=["T1"], side="groom", hard=False)]
    assert solve(guests, small_venue(), rules, **FAST).status == "ok"


def test_warmth_scores_follow_heaters_and_doors():
    v = small_venue()
    sc = table_scores(v)
    assert sc["T1"].warmth > sc["T4"].warmth  # T1 by the heater, T4 by the door
    assert sc["T1"].accessible and not sc["T2"].accessible
    adj = adjacency(v)
    assert all(a in adj[b] for a in adj for b in adj[a])
    assert Counter(len(n) for n in adj.values())  # non-empty


def test_rule_proof_states_where_people_really_sit(seed):
    from solver import Rule, rule_proof
    guests, venue, _ = seed
    by_id = {g.id: g for g in guests}
    a, b = guests[0], guests[1]
    t1, t8 = "T1", "T8"
    apart = Rule("R1", "keep_apart", guests=[a.id, b.id])
    proof = rule_proof(apart, {a.id: t1, b.id: t8}, venue, by_id)
    assert "(T1)" in proof and "(T8)" in proof and "tables apart" in proof
    assert "same table" in rule_proof(apart, {a.id: t1, b.id: t1}, venue, by_id)
    together = Rule("R2", "keep_together", guests=[a.id, b.id])
    assert rule_proof(together, {a.id: t1, b.id: "T2"}, venue, by_id) == "2 guests at Tables 1, 2"
    assert rule_proof(together, {}, venue, by_id) == "Nobody from this rule is seated yet."

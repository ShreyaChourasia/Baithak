"""Dadi's real needs as soft goals: each one alone decides between two otherwise equal tables."""
from solver import Feature, Guest, Table, Venue, Weights, solve

OFF = dict(warmth=0, quiet=0, groups=0, side_mix=0, vip_stage=0, keep_apart=0, washroom=0, elder_stage=0, buffet_calm=0)


def two_tables(*features, near=(6, 20), far=(44, 20)):
    return Venue([Table("T1", *near, capacity=4, label="1"), Table("T2", *far, capacity=4, label="2")],
                 list(features), width=50, height=30, ramp_reach=1.0)


def guests(*special):
    """Two special guests in one family, plus two ordinary families to fill the other table."""
    return [*special, Guest("A1", "Asha", "A", age=30), Guest("A2", "Amit", "A", age=32),
            Guest("B1", "Bela", "B", age=40), Guest("B2", "Bhanu", "B", age=41)]


def table_of(gid, venue, g, **w):
    res = solve(g, venue, weights=Weights(**{**OFF, **w}), time_limit=5)
    assert res.status == "ok"
    return res.table_of[gid]


def test_elders_and_a_babys_parents_get_a_short_walk_to_the_washrooms():
    v = two_tables(Feature("washroom", x=0, y=18, w=2, h=4, label="Washrooms"))
    assert table_of("D", v, guests(Guest("D", "Dadi", "S", age=84), Guest("D2", "Dada", "S", age=86)), washroom=10) == "T1"
    baby = guests(Guest("M", "Maa", "K", age=29), Guest("K", "Kid", "K", age=1))
    assert table_of("M", v, baby, washroom=10) == "T1"


def test_elders_get_the_front_rows_to_see_the_pheras():
    v = two_tables(Feature("stage", x=10, y=0, w=30, h=3, label="Stage"), near=(25, 8), far=(25, 26))
    assert table_of("D", v, guests(Guest("D", "Dadi", "S", age=84), Guest("D2", "Dada", "S", age=86)), elder_stage=10) == "T1"


def test_elders_babies_and_hearing_support_stay_away_from_the_buffet_queue():
    v = two_tables(Feature("buffet", x=0, y=16, w=3, h=8, label="Buffet"))
    assert table_of("D", v, guests(Guest("D", "Dadi", "S", age=84, tags={"hearing_impaired"}),
                                   Guest("D2", "Dada", "S", age=86)), buffet_calm=10) == "T2"

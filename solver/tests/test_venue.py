from solver import venue_from_dict
from solver.scores import RAMP_CLEARANCE, clear_ramp, ramp_blockers, ramp_gap


def venue(*features):
    return venue_from_dict(dict(width=20, height=20, tables=[], features=[
        dict(kind="ramp", label="Ramp path", points=[[10, 20], [10, 2]]), *features]))


def test_seed_venue_keeps_the_ramp_clear(seed):
    assert ramp_blockers(seed[1]) == []


def test_features_on_the_ramp_are_pushed_clear():
    v = venue(dict(kind="heater", label="Heater", x=10, y=10),
              dict(kind="speaker", label="Speaker", x=10.8, y=5),
              dict(kind="buffet", label="Buffet", x=9, y=12, w=3, h=4),
              dict(kind="heater", label="Far heater", x=2, y=2))
    assert {f.label for f in ramp_blockers(v)} == {"Heater", "Speaker", "Buffet"}
    assert sorted(clear_ramp(v)) == ["Buffet", "Heater", "Speaker"]
    assert ramp_blockers(v) == []
    assert all(ramp_gap(v, f) >= RAMP_CLEARANCE for f in v.features if f.kind != "ramp")
    assert next(f for f in v.features if f.label == "Far heater").x == 2

from pathlib import Path

import pytest

from solver import Feature, Guest, Table, Venue, load_guests_csv, load_rules_json, load_venue_json

DATA = Path(__file__).resolve().parents[2] / "data"


def small_venue(cols=4, rows=2, cap=10) -> Venue:
    """A row-by-row tent: heater at the west end, door at the east end, ramp down column 0."""
    tables = [Table(f"T{r * cols + c + 1}", x=5 + c * 6, y=8 + r * 6, capacity=cap, label=str(r * cols + c + 1))
              for r in range(rows) for c in range(cols)]
    w = 10 + (cols - 1) * 6
    return Venue(tables, [
        Feature("heater", x=5, y=11), Feature("entrance", x=w, y=11),
        Feature("stage", x=0, y=0, w=w, h=3), Feature("speaker", x=w - 2, y=3),
        Feature("ramp", points=[[5, 30], [5, 0]]),
    ], width=w, height=8 + rows * 6, ramp_reach=1.0)


def household(name, n, side="bride", start=0, **kw) -> list[Guest]:
    return [Guest(f"{name}{i}", f"{name} {i}", name, side=side, age=40, **kw) for i in range(start, start + n)]


@pytest.fixture(scope="session")
def seed():
    return (load_guests_csv(DATA / "seed_wedding.csv"), load_venue_json(DATA / "seed_venue.json"),
            load_rules_json(DATA / "seed_rules.json"))

"""Plain data types shared by the solver, the API and the UI contract."""
from __future__ import annotations

import csv
import json
from dataclasses import dataclass, field
from pathlib import Path

RULE_TYPES = {"keep_apart", "keep_together", "near_heater", "away_from_speakers", "near_stage",
              "at_table", "table_reserved_for", "accessible"}


@dataclass
class Guest:
    id: str
    name: str
    household: str
    side: str = ""            # "bride" | "groom" | ""
    age: int | None = None
    relation: str = ""
    phone: str = ""
    tags: set[str] = field(default_factory=set)
    dietary: str = ""
    language: str = ""
    rsvp: str = "yes"         # "yes" | "pending" | "no"
    party_size: int = 1

    @property
    def confirmed(self) -> bool:
        return self.rsvp == "yes"

    @property
    def wheelchair(self) -> bool:
        return "wheelchair" in self.tags

    @property
    def hearing(self) -> bool:
        return "hearing_impaired" in self.tags

    @property
    def vip(self) -> bool:
        return "vip" in self.tags

    @property
    def infant(self) -> bool:
        return self.age is not None and self.age <= 1

    @property
    def child(self) -> bool:
        return self.age is not None and self.age < 18

    @property
    def elder(self) -> bool:
        return self.age is not None and self.age >= 70

    @property
    def seats(self) -> int:
        """Seats' worth of space: a wheelchair takes two."""
        return self.party_size + (1 if self.wheelchair else 0)

    @property
    def warmth_priority(self) -> int:
        if self.infant or "unwell" in self.tags or (self.age is not None and self.age >= 75):
            return 3
        if self.elder:
            return 2
        if self.age is not None and (self.age < 6 or self.age >= 60):
            return 1
        return 0

    @property
    def groups(self) -> list[str]:
        return sorted(t[6:] for t in self.tags if t.startswith("group:"))


@dataclass
class Table:
    id: str
    x: float
    y: float
    capacity: int = 10
    label: str = ""


@dataclass
class Feature:
    kind: str                 # heater | entrance | stage | speaker | buffet | ramp | washroom
    x: float = 0
    y: float = 0
    w: float = 0
    h: float = 0
    label: str = ""
    points: list[list[float]] | None = None


@dataclass
class Venue:
    tables: list[Table]
    features: list[Feature]
    width: float = 60
    height: float = 40
    name: str = ""
    ramp_reach: float = 3.5   # metres from the ramp path that still counts as "on the ramp"

    def of(self, kind: str) -> list[Feature]:
        return [f for f in self.features if f.kind == kind]


@dataclass
class Rule:
    id: str
    type: str
    guests: list[str] = field(default_factory=list)
    tables: list[str] = field(default_factory=list)
    hard: bool = True
    strict: bool = False      # keep_apart: also not at neighbouring tables
    side: str | None = None   # table_reserved_for: "bride" | "groom"
    source_text: str = ""

    def __post_init__(self):
        if self.type not in RULE_TYPES:
            raise ValueError(f"unknown rule type {self.type!r}")


@dataclass
class Weights:
    """Plain-language sliders, 0..10 (side_mix: -10 keep separate .. +10 mix)."""
    warmth: int = 6
    quiet: int = 4
    groups: int = 5
    side_mix: int = 0
    vip_stage: int = 5
    keep_apart: int = 5
    washroom: int = 1       # elders, wheelchair users, parents of babies: a short walk to the washrooms
    elder_stage: int = 0    # elders in the front rows, to see the pheras (off by default: the front rows are by the speakers)
    buffet_calm: int = 5    # elders, babies, hearing support: not by the buffet queue


def load_guests_csv(path: str | Path) -> list[Guest]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        return [guest_from_row(r) for r in csv.DictReader(f)]


def guest_from_row(r: dict) -> Guest:
    age = (r.get("age") or "").strip()
    return Guest(
        id=r["guest_id"].strip(), name=r["name"].strip(), household=(r.get("household") or r["name"]).strip(),
        side=(r.get("side") or "").strip().lower(), age=int(age) if age else None,
        relation=(r.get("relation") or "").strip(), phone=(r.get("phone") or "").strip(),
        tags={t.strip() for t in (r.get("tags") or "").split(";") if t.strip()},
        dietary=(r.get("dietary") or "").strip(), language=(r.get("language") or "").strip(),
        rsvp=(r.get("rsvp") or "yes").strip().lower(), party_size=int(r.get("party_size") or 1),
    )


def load_venue_json(path: str | Path) -> Venue:
    return venue_from_dict(json.loads(Path(path).read_text()))


def venue_from_dict(d: dict) -> Venue:
    return Venue(
        tables=[Table(**t) for t in d["tables"]],
        features=[Feature(**f) for f in d["features"]],
        width=d.get("width", 60), height=d.get("height", 40), name=d.get("name", ""),
        ramp_reach=d.get("ramp_reach", 3.5),
    )


def load_rules_json(path: str | Path) -> list[Rule]:
    return [Rule(**r) for r in json.loads(Path(path).read_text())]

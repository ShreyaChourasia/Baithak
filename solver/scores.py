"""Derived table scores (0..10) from distances to venue features."""
from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass

from .models import Feature, Venue


@dataclass
class TableScore:
    warmth: float        # heaters raise it; entrances and open tent sides lower it
    noise: float         # speakers
    accessible: bool     # within ramp_reach of the ramp path
    access: float        # 10 = on the ramp
    stage_view: float    # 10 = front row
    washroom: float = 0.0     # metres to the nearest washroom (0 if the venue has none)
    busy: bool = False        # by the buffet queue: people brushing past all evening


BUSY_REACH = 5.0   # table centre within ~3 m of the buffet plus the table's own radius


def _gauss(d: float, sigma: float) -> float:
    return math.exp(-d * d / (2 * sigma * sigma))


def _dist_to_rect(px, py, f: Feature) -> float:
    dx = max(f.x - px, 0, px - (f.x + f.w))
    dy = max(f.y - py, 0, py - (f.y + f.h))
    return math.hypot(dx, dy)


def _dist_to_polyline(px, py, pts) -> float:
    best = math.inf
    for (ax, ay), (bx, by) in zip(pts, pts[1:]):
        vx, vy = bx - ax, by - ay
        L = vx * vx + vy * vy
        t = 0 if L == 0 else max(0, min(1, ((px - ax) * vx + (py - ay) * vy) / L))
        best = min(best, math.hypot(px - (ax + t * vx), py - (ay + t * vy)))
    return best


def warmth_at(venue: Venue, x: float, y: float) -> float:
    w = 3.5
    w += sum(5.5 * _gauss(math.hypot(x - h.x, y - h.y), 6.5) for h in venue.of("heater"))
    w -= sum(4.5 * _gauss(math.hypot(x - e.x, y - e.y), 9.0) for e in venue.of("entrance"))
    edge = min(x, y, venue.width - x, venue.height - y)  # open tent sides
    w -= 2.0 * math.exp(-edge / 4.0)
    return round(max(0.0, min(10.0, w)), 1)


def table_scores(venue: Venue) -> dict[str, TableScore]:
    stages = venue.of("stage")
    ramps = [f.points for f in venue.of("ramp") if f.points]
    stage_d = {t.id: min((_dist_to_rect(t.x, t.y, s) for s in stages), default=0) for t in venue.tables}
    lo, hi = min(stage_d.values()), max(stage_d.values())
    out = {}
    for t in venue.tables:
        noise = sum(10.0 * _gauss(math.hypot(t.x - s.x, t.y - s.y), 8.0) for s in venue.of("speaker"))
        rd = min((_dist_to_polyline(t.x, t.y, p) for p in ramps), default=math.inf)
        view = 10.0 if hi == lo else 10.0 * (hi - stage_d[t.id]) / (hi - lo)
        out[t.id] = TableScore(
            warmth=warmth_at(venue, t.x, t.y),
            noise=round(min(10.0, noise), 1),
            accessible=rd <= venue.ramp_reach,
            access=round(max(0.0, 10.0 - rd), 1) if rd != math.inf else 0.0,
            stage_view=round(view, 1),
            washroom=round(min((_dist_to_rect(t.x, t.y, w) for w in venue.of("washroom")), default=0.0), 1),
            busy=any(_dist_to_rect(t.x, t.y, b) <= BUSY_REACH for b in venue.of("buffet")),
        )
    return out


def adjacency(venue: Venue, factor: float = 1.5) -> dict[str, set[str]]:
    """Neighbouring tables: centres within `factor` x the typical nearest-neighbour spacing."""
    ts = venue.tables
    if len(ts) < 2:
        return {t.id: set() for t in ts}
    nn = sorted(min(math.hypot(a.x - b.x, a.y - b.y) for b in ts if b is not a) for a in ts)
    limit = nn[len(nn) // 2] * factor
    return {a.id: {b.id for b in ts if b is not a and math.hypot(a.x - b.x, a.y - b.y) <= limit} for a in ts}


def hops(adj: dict[str, set[str]], src: str) -> dict[str, int]:
    """Tables away from src, walking neighbour to neighbour."""
    dist = {src: 0}
    q = deque([src])
    while q:
        a = q.popleft()
        for b in adj[a]:
            if b not in dist:
                dist[b] = dist[a] + 1
                q.append(b)
    return dist


def quantile(values, q: float) -> float:
    v = sorted(values)
    return v[min(len(v) - 1, int(q * len(v)))]


def rule_zones(venue: Venue, sc: dict[str, TableScore] | None = None) -> dict[str, set[str]]:
    """Tables that count as warm / quiet / near the stage / on the ramp, for rules and reasons."""
    sc = sc or table_scores(venue)
    T = list(sc)
    warm = quantile([sc[t].warmth for t in T], 0.75)
    cold = quantile([sc[t].warmth for t in T], 0.25)
    quiet = quantile([sc[t].noise for t in T], 0.5)
    stage = quantile([sc[t].stage_view for t in T], 0.75)
    return {
        "near_heater": {t for t in T if sc[t].warmth >= warm},
        "cold": {t for t in T if sc[t].warmth < cold},
        "away_from_speakers": {t for t in T if sc[t].noise <= quiet},
        "near_stage": {t for t in T if sc[t].stage_view >= stage},
        "accessible": {t for t in T if sc[t].accessible},
    }


RAMP_CLEARANCE = 1.5   # metres kept free on each side of the ramp path
_OBSTACLES = ("heater", "speaker", "buffet")


def _ramp_samples(venue: Venue, step: float = 0.25) -> list[tuple[float, float]]:
    pts = []
    for f in venue.of("ramp"):
        for (ax, ay), (bx, by) in zip(f.points or [], (f.points or [])[1:]):
            n = max(1, int(math.hypot(bx - ax, by - ay) / step))
            pts += [(ax + (bx - ax) * i / n, ay + (by - ay) * i / n) for i in range(n + 1)]
    return pts


def ramp_gap(venue: Venue, f: Feature) -> float:
    """How far a feature is from the ramp path (inf if there's no ramp)."""
    samples = _ramp_samples(venue)
    if f.w or f.h:
        return min((_dist_to_rect(x, y, f) for x, y in samples), default=math.inf)
    return min((math.hypot(f.x - x, f.y - y) for x, y in samples), default=math.inf)


def ramp_blockers(venue: Venue) -> list[Feature]:
    return [f for f in venue.features if f.kind in _OBSTACLES and ramp_gap(venue, f) < RAMP_CLEARANCE]


def clear_ramp(venue: Venue) -> list[str]:
    """Push every heater, speaker or buffet off the ramp path (in place). Returns the labels it moved."""
    moved = []
    for f in ramp_blockers(venue):
        cx, cy = f.x + f.w / 2, f.y + f.h / 2
        (nx, ny) = min(_ramp_samples(venue), key=lambda p: math.hypot(cx - p[0], cy - p[1]))
        dx, dy = cx - nx, cy - ny
        if math.hypot(dx, dy) < 1e-6:              # dead on the ramp: step sideways to it
            dx, dy = 1.0, 0.0
        L = math.hypot(dx, dy)
        x0, y0 = f.x, f.y
        for k in range(1, 80):                     # nearest clear spot first, either side
            for sign in (1, -1):
                f.x = round((x0 + sign * dx / L * k * 0.5) * 2) / 2
                f.y = round((y0 + sign * dy / L * k * 0.5) * 2) / 2
                inside = 0 <= f.x <= venue.width - f.w and 0 <= f.y <= venue.height - f.h
                if inside and ramp_gap(venue, f) >= RAMP_CLEARANCE:
                    break
            else:
                continue
            moved.append(f.label or f.kind)
            break
        else:
            f.x, f.y = x0, y0
    return moved

"""Deterministic explanations: rule sentences, rule checks, per-guest reasons, plan scores, diffs."""
from __future__ import annotations

import itertools
from collections import defaultdict

from .models import Guest, Rule, Venue, Weights
from .scores import TableScore, adjacency, hops, rule_zones, table_scores


def _person(g: Guest | None, gid: str) -> str:
    if g is None:
        return gid
    return f"{g.name} ({g.relation})" if g.relation else g.name


def _people(r: Rule, by_id: dict[str, Guest]) -> str:
    gs = [by_id.get(gid) for gid in r.guests]
    rels = {g.relation for g in gs if g}
    if len(gs) > 3 and len(rels) == 1 and all(gs):
        return f"All {len(gs)} {rels.pop()}s"
    names = [_person(g, gid) for g, gid in zip(gs, r.guests)]
    if len(names) > 3:
        return f"{names[0]}, {names[1]} and {len(names) - 2} others"
    return " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else (names[0] if names else "Someone")


def _tables(r: Rule, venue: Venue) -> str:
    labels = {t.id: t.label or t.id for t in venue.tables}
    ts = [f"Table {labels.get(t, t)}" for t in r.tables]
    return " or ".join(ts) if ts else "a table"


def describe_rule(r: Rule, by_id: dict[str, Guest], venue: Venue) -> str:
    who = _people(r, by_id)
    if r.type == "keep_apart":
        where = "the same table or at neighbouring tables" if r.strict else "the same table"
        return f"{who} must not sit at {where}."
    if r.type == "keep_together":
        return f"{who} sit together, at the same or neighbouring tables."
    if r.type == "near_heater":
        return f"{who} sit{'s' if len(r.guests) <= 1 else ''} at one of the warmest tables, near a heater."
    if r.type == "away_from_speakers":
        return f"{who} sit{'s' if len(r.guests) <= 1 else ''} away from the speakers."
    if r.type == "near_stage":
        return f"{who} sit{'s' if len(r.guests) <= 1 else ''} near the stage."
    if r.type == "accessible":
        return f"{who} sit{'s' if len(r.guests) <= 1 else ''} on the ramp path."
    if r.type == "at_table":
        return f"{who} sit{'s' if len(r.guests) <= 1 else ''} at {_tables(r, venue)}."
    if r.type == "table_reserved_for":
        for_whom = []
        if r.side:
            for_whom.append(f"the {r.side}'s family")
        if r.guests:
            for_whom.append(who)
        return f"{_tables(r, venue)} is kept for {' and '.join(for_whom) or 'nobody'} only."
    return r.type


def check_rules(rules: list[Rule], table_of: dict[str, str], venue: Venue,
                by_id: dict[str, Guest]) -> dict[str, bool]:
    """Is each rule kept by this seating? Guests who are not seated are ignored."""
    zones = rule_zones(venue)
    adj = adjacency(venue)
    out = {}
    for r in rules:
        seated = [g for g in r.guests if g in table_of]
        ts = [table_of[g] for g in seated]
        if r.type in zones:
            ok = all(t in zones[r.type] for t in ts)
        elif r.type == "at_table":
            ok = all(t in r.tables for t in ts)
        elif r.type == "table_reserved_for":
            keep = set(r.guests)
            ok = all(gid in keep or (r.side and by_id[gid].side == r.side)
                     for gid, t in table_of.items() if t in r.tables)
        elif r.type == "keep_apart":
            ok = all(a != b and (not r.strict or b not in adj[a]) for a, b in itertools.combinations(ts, 2))
        elif r.type == "keep_together":
            ok = all(a == b or b in adj[a] for a, b in itertools.combinations(ts, 2))
        else:
            ok = True
        out[r.id] = bool(ok)
    return out


def plan_scores(seated: list[Guest], table_of: dict[str, str], sc: dict[str, TableScore],
                adj, w: Weights) -> dict[str, int]:
    """Each soft goal as 0..100, for the sliders panel."""
    def pct(hits, total):
        return round(100 * hits / total) if total else 100

    T = list(sc)
    med_w = sorted(sc[t].warmth for t in T)[len(T) // 2]
    med_n = sorted(sc[t].noise for t in T)[len(T) // 2]
    pri = [g for g in seated if g.warmth_priority >= 2]
    quiet = [g for g in seated if g.elder or g.hearing]
    vips = [g for g in seated if g.vip]
    by_table = defaultdict(list)
    for g in seated:
        by_table[table_of[g.id]].append(g)
    grouped = [g for g in seated if g.groups]
    with_friend = [g for g in grouped if any(o is not g and set(o.groups) & set(g.groups)
                                             for o in by_table[table_of[g.id]])]
    used = [t for t in by_table if by_table[t]]
    mixed = [t for t in used if {g.side for g in by_table[t]} >= {"bride", "groom"}]
    return {
        "warmth": round(sum(sc[table_of[g.id]].warmth for g in pri) * 10 / len(pri)) if pri else 100,
        "fairness": pct(sum(sc[table_of[g.id]].warmth >= med_w for g in pri), len(pri)),
        "quiet": pct(sum(sc[table_of[g.id]].noise <= med_n for g in quiet), len(quiet)),
        "groups": pct(len(with_friend), len(grouped)),
        "side_mix": pct(len(mixed), len(used)),
        "vip_stage": round(sum(sc[table_of[g.id]].stage_view for g in vips) * 10 / len(vips)) if vips else 100,
    }


def guest_reasons(seated: list[Guest], table_of: dict[str, str], venue: Venue, rules: list[Rule],
                  rule_status: dict[str, bool], locks: dict[str, str] | None = None,
                  previous: dict[str, str] | None = None) -> dict[str, list[dict]]:
    """Reason codes per guest, most important first. The UI renders them in English or Hindi."""
    sc = table_scores(venue)
    zones = rule_zones(venue, sc)
    adj = adjacency(venue)
    labels = {t.id: t.label or t.id for t in venue.tables}
    by_id = {g.id: g for g in seated}
    locks, previous = locks or {}, previous or {}
    at_table = defaultdict(list)
    for g in seated:
        at_table[table_of[g.id]].append(g)
    out = {}
    for g in seated:
        t = table_of[g.id]
        s = sc[t]
        rs: list[dict] = []
        if g.id in locks:
            rs.append(dict(code="LOCKED"))
        if g.warmth_priority:
            why = "infant" if g.infant else "unwell" if "unwell" in g.tags else "age" if g.age and g.age >= 60 else "child"
            rs.append(dict(code="WARM_PRIORITY", warmth=s.warmth, why=why, age=g.age))
        if g.wheelchair:
            rs.append(dict(code="ON_RAMP"))
        for r in rules:
            if g.id not in r.guests or not rule_status.get(r.id):
                continue
            if r.type == "keep_apart":
                for o in r.guests:
                    if o != g.id and o in table_of:
                        rs.append(dict(code="APART_FROM", rule=r.id, other=o, other_name=by_id[o].name,
                                       other_relation=by_id[o].relation,
                                       tables_away=hops(adj, t).get(table_of[o], 99)))
            else:
                rs.append(dict(code="RULE", rule=r.id, type=r.type, text=describe_rule(r, by_id, venue)))
        family = [o for o in at_table[t] if o.household == g.household and o is not g]
        if family:
            rs.append(dict(code="WITH_FAMILY", household=g.household, count=len(family)))
        for grp in g.groups:
            mates = [o for o in at_table[t] if o is not g and grp in o.groups]
            if mates:
                rs.append(dict(code="WITH_GROUP", group=grp, count=len(mates), friend=mates[0].name.split()[0]))
        if (g.elder or g.hearing) and t in zones["away_from_speakers"]:
            rs.append(dict(code="QUIET", noise=s.noise))
        if (g.vip or g.hearing or g.elder) and t in zones["near_stage"]:
            rs.append(dict(code="STAGE_VIEW", stage_view=s.stage_view))
        family_has_baby = any(o.infant for o in at_table[t] if o.household == g.household)
        if (g.elder or g.wheelchair or (family_has_baby and not g.child)) and s.washroom and s.washroom <= 15:
            rs.append(dict(code="NEAR_WASHROOM", metres=s.washroom))
        if g.id in previous:
            rs.append(dict(code="STAYED") if previous[g.id] == t else
                      dict(code="MOVED", previous=previous[g.id], previous_label=labels.get(previous[g.id])))
        rs.insert(0, dict(code="TABLE", table=t, label=labels[t], warmth=s.warmth))
        out[g.id] = rs
    return out


def reason_text(r: dict) -> str:
    """English rendering used by the CLI and as input for Bedrock rephrasing."""
    c = r["code"]
    if c == "TABLE":
        return f"Table {r['label']}, warmth {r['warmth']:.0f}/10"
    if c == "LOCKED":
        return "Seat locked by you"
    if c == "WARM_PRIORITY":
        who = {"infant": "Baby", "unwell": "Unwell", "age": f"{r['age']} yrs", "child": "Small child"}[r["why"]]
        return f"{who}, so a warm table ({r['warmth']:.0f}/10)"
    if c == "ON_RAMP":
        return "On the ramp path, with room for the wheelchair"
    if c == "APART_FROM":
        away = r["tables_away"]
        return (f"Rule: kept apart from {r['other_name'].split()[0]} ({r['other_relation']}), "
                f"{away} table{'s' if away != 1 else ''} away")
    if c == "RULE":
        return f"Rule: {r['text'].rstrip('.')}"
    if c == "WITH_FAMILY":
        surname = r["household"].split(" family")[0].split()[-1]
        return f"With family ({surname}, {r['count'] + 1} at this table)"
    if c == "WITH_GROUP":
        kind = r["group"].split("-")[-1].capitalize()
        more = f" and {r['count'] - 1} more" if r["count"] > 1 else ""
        return f"{kind} friend of {r['friend']}{more}" if r.get("friend") else f"With {r['count']} {kind.lower()} friends"
    if c == "QUIET":
        return "Away from the speakers"
    if c == "STAGE_VIEW":
        return "Good view of the stage"
    if c == "NEAR_WASHROOM":
        return f"Short walk to the washrooms ({r['metres']:.0f} m)"
    if c == "STAYED":
        return "Same seat as before"
    if c == "MOVED":
        return f"Moved from Table {r['previous_label']} to make room"
    return c


def diff(previous: dict[str, str], current: dict[str, str]) -> dict:
    """What changed between two plans (guest -> table maps)."""
    return dict(
        added=sorted(g for g in current if g not in previous),
        removed=sorted(g for g in previous if g not in current),
        moved=sorted((g, previous[g], current[g]) for g in current if g in previous and previous[g] != current[g]),
    )


def rule_proof(r: Rule, table_of: dict[str, str], venue: Venue, by_id: dict[str, Guest]) -> str:
    """Where the rule's people actually sit: the evidence behind 'kept' or 'not kept'. Facts only."""
    labels = {t.id: t.label or t.id for t in venue.tables}
    seated = [g for g in r.guests if g in table_of and g in by_id]
    if not seated:
        return "Nobody from this rule is seated yet."
    def who(gid: str) -> str:
        g = by_id[gid]
        return f"{g.name.split()[0]} {g.relation}".strip() if g.relation and len(g.relation) <= 8 else g.name
    at = lambda gid: f"T{labels[table_of[gid]]}"
    if r.type == "keep_apart" and len(seated) == 2:
        a, b = seated
        n = hops(adjacency(venue), table_of[a]).get(table_of[b], 99)
        gap = "at the same table" if n == 0 else f"{n} table{'s' if n != 1 else ''} apart"
        return f"{who(a)} ({at(a)}) and {who(b)} ({at(b)}) are {gap}"
    if r.type == "keep_together":
        ts = sorted({labels[table_of[g]] for g in seated}, key=lambda x: (len(x), x))
        return f"{len(seated)} guests at {'Table' if len(ts) == 1 else 'Tables'} {', '.join(ts)}"
    if r.type == "near_heater":
        sc = table_scores(venue)
        return "; ".join(f"{who(g)} at {at(g)}, warmth {sc[table_of[g]].warmth:.0f}/10" for g in seated[:3])
    if r.type == "table_reserved_for":
        ids = [g for g, t in table_of.items() if t in r.tables and g in by_id]
        sides = sorted({by_id[g].side or "no side" for g in ids})
        return f"{', '.join('T' + labels[t] for t in r.tables)}: {len(ids)} guests, {' and '.join(sides) or 'nobody'}'s side"
    shown = "; ".join(f"{who(g)} at {at(g)}" for g in seated[:3])
    return shown + (f" and {len(seated) - 3} more" if len(seated) > 3 else "")

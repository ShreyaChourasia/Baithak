"""CP-SAT seating model. Seats households (units), not individuals."""
from __future__ import annotations

import itertools
import math
import time
from collections import defaultdict
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from .explain import check_rules, describe_rule, guest_reasons, plan_scores
from .models import Guest, Rule, Venue, Weights
from .scores import adjacency, rule_zones, table_scores

STABILITY = 10_000      # per guest moved from the previous plan; dwarfs every other goal
SOFT_RULE = 2_000       # per unit, for a rule marked "preference"


@dataclass
class Unit:
    id: str
    household: str
    guests: list[Guest]

    @property
    def seats(self) -> int:
        return sum(g.seats for g in self.guests)

    @property
    def side(self) -> str:
        return self.guests[0].side

    @property
    def priority(self) -> int:
        return sum(g.warmth_priority for g in self.guests)

    def count(self, pred) -> int:
        return sum(1 for g in self.guests if pred(g))


@dataclass
class Assumption:
    key: str            # rule id, or "wheelchair:G012", "lock:G044"
    text: str
    relax: list[dict]   # one-click fixes offered when this is in a conflict


@dataclass
class Result:
    status: str                          # ok | conflict | no_seats | timeout
    seats: dict[str, tuple[str, int]] = field(default_factory=dict)   # guest -> (table, seat index)
    tables: dict[str, list[str]] = field(default_factory=dict)        # table -> guest ids in seat order
    reasons: dict[str, list[dict]] = field(default_factory=dict)
    scores: dict[str, int] = field(default_factory=dict)
    rules_satisfied: tuple[int, int] = (0, 0)
    rule_status: dict[str, bool] = field(default_factory=dict)
    conflicts: list[dict] = field(default_factory=list)
    message: str = ""
    solve_ms: int = 0
    basic_plan: bool = False

    @property
    def table_of(self) -> dict[str, str]:
        return {g: t for g, (t, _) in self.seats.items()}


def build_units(guests: list[Guest], capacity: int) -> list[Unit]:
    """One unit per household; households bigger than a table are split so kids stay with an adult."""
    by_hh: dict[str, list[Guest]] = defaultdict(list)
    for g in guests:
        by_hh[g.household].append(g)
    units = []
    for hh, members in by_hh.items():
        total = sum(g.seats for g in members)
        if total <= capacity:
            units.append(Unit(f"U:{hh}", hh, members))
            continue
        k = math.ceil(total / capacity)
        while True:  # smallest k where every part fits and every child has a guardian in their part
            chunks = _split(members, k)
            if all(sum(g.seats for g in c) <= capacity for c in chunks) or k >= len(members):
                break
            k += 1
        units += [Unit(f"U:{hh}#{i + 1}", hh, c) for i, c in enumerate(chunks) if c]
    return units


def _split(members: list[Guest], k: int) -> list[list[Guest]]:
    adults = [g for g in members if not g.child]
    kids = [g for g in members if g.child]
    chunks: list[list[Guest]] = [[] for _ in range(max(1, min(k, len(adults))))]
    for i, a in enumerate(adults):
        chunks[i % len(chunks)].append(a)
    for kid in kids:
        min(chunks, key=lambda c: sum(g.seats for g in c)).append(kid)
    return chunks


DET_PER_SECOND = 0.2
# Stop the focused search within 4.5%. Allow a 5% original-score bound for
# the quiet proposal, whose upper bound includes its nonnegative bonus.
FOCUSED_GAP = 0.045
PROPOSAL_GAP = 0.05
# Let these strategies propagate bounds at the root. Spend the search budget on
# reduced costs and the symmetry-aware LP, keeping CP-SAT's portfolio order.
_ROOT_ONLY = ("quick_restart", "quick_restart_no_lp", "default_lp", "pseudo_costs",
              "no_lp", "max_lp", "core")


def solve(guests: list[Guest], venue: Venue, rules: list[Rule] = (), weights: Weights = Weights(),
          previous: dict[str, str] | None = None, locks: dict[str, str] | None = None,
          time_limit: float = 10.0, workers: int = 2) -> Result:
    t0 = time.perf_counter()
    rules, locks, previous = list(rules), dict(locks or {}), dict(previous or {})
    seated = sorted((g for g in guests if g.confirmed), key=lambda g: g.id)
    by_id = {g.id: g for g in guests}
    cap = max(t.capacity for t in venue.tables)   # split a household only if it fits no table at all
    units = build_units(seated, cap)
    T = [t.id for t in venue.tables]
    capacity = {t.id: t.capacity for t in venue.tables}
    sc = table_scores(venue)
    adj = adjacency(venue)
    unit_of = {g.id: u for u in units for g in u.guests}

    def done(res: Result) -> Result:
        res.solve_ms = int((time.perf_counter() - t0) * 1000)
        return res

    need, have = sum(u.seats for u in units), sum(capacity.values())
    if need > have:
        return done(Result("no_seats", message=f"{need} seats needed but the venue has {have}. Add {need - have} seats "
                                                 f"or tables."))

    m = cp_model.CpModel()
    x = {(u.id, t): m.NewBoolVar(f"x[{u.id},{t}]") for u in units for t in T}
    for u in units:
        m.AddExactlyOne(x[u.id, t] for t in T)
    for t in T:
        m.Add(sum(u.seats * x[u.id, t] for u in units) <= capacity[t])

    assumptions: dict[int, Assumption] = {}

    def literal(key, text, relax):
        lit = m.NewBoolVar(f"a[{key}]")
        assumptions[lit.Index()] = Assumption(key, text, relax)
        return lit

    def forbid(u: Unit, tables, lit):
        for t in tables:
            m.Add(x[u.id, t] == 0).OnlyEnforceIf(lit)

    def same_or_next(u: Unit, v: Unit, lit=None):
        for t in T:
            when = [x[u.id, t]] + ([lit] if lit is not None else [])
            m.Add(sum(x[v.id, s] for s in sorted(adj[t] | {t})) >= 1).OnlyEnforceIf(when)

    # Built-in hard rules
    for u in units:
        for g in u.guests:
            if g.wheelchair:
                forbid(u, [t for t in T if not sc[t].accessible],
                       literal(f"wheelchair:{g.id}", f"{g.name} uses a wheelchair, so sits on the ramp path", []))
    for gid, t in locks.items():
        if gid in unit_of and t in capacity:
            u = unit_of[gid]
            m.Add(x[u.id, t] == 1).OnlyEnforceIf(
                literal(f"lock:{gid}", f"{by_id[gid].name} is locked to Table {_label(venue, t)}",
                        [{"action": "unlock", "guest": gid, "label": f"Unlock {by_id[gid].name}"}]))
    by_hh = defaultdict(list)
    for u in units:
        by_hh[u.household].append(u)
    for parts in by_hh.values():  # split households sit at the same or neighbouring tables
        for a, b in itertools.permutations(parts, 2):
            same_or_next(a, b)

    zones = rule_zones(venue, sc)
    allowed = {k: zones[k] for k in ("near_heater", "away_from_speakers", "near_stage", "accessible")}

    obj = []
    pairwise_together = False
    for r in rules:
        us = _units_for(r, unit_of)
        relax = ([{"action": "make_soft", "rule": r.id, "label": "Make it a preference instead"}] if r.hard else []) + \
                [{"action": "remove", "rule": r.id, "label": "Remove this rule"}]
        lit = literal(r.id, describe_rule(r, by_id, venue), relax) if r.hard else None
        if r.type in allowed or r.type == "at_table":
            ok = allowed[r.type] if r.type in allowed else set(r.tables) & set(T)
            for u in us:
                if lit is not None:
                    forbid(u, [t for t in T if t not in ok], lit)
                else:
                    obj += [SOFT_RULE * x[u.id, t] for t in T if t in ok]
        elif r.type == "table_reserved_for":
            keep = set(r.guests)
            outsiders = [u for u in units if not any(g.id in keep for g in u.guests)
                         and (r.side is None or u.side != r.side)]
            for u in outsiders:
                if lit is not None:
                    forbid(u, [t for t in r.tables if t in capacity], lit)
                else:
                    obj += [-SOFT_RULE * x[u.id, t] for t in r.tables if t in capacity]
        elif r.type == "keep_apart":
            for a, b in itertools.combinations(us, 2):
                pairs = [(t, t) for t in T] + ([(t, s) for t in T for s in sorted(adj[t])] if r.strict else [])
                for t, s in pairs:
                    if lit is not None:
                        m.AddBoolOr([x[a.id, t].Not(), x[b.id, s].Not()]).OnlyEnforceIf(lit)
                    else:
                        both = m.NewBoolVar("")
                        m.Add(both >= x[a.id, t] + x[b.id, s] - 1)
                        obj.append(-SOFT_RULE * both)
            if len(us) < 2 and len(set(r.guests) & set(unit_of)) >= 2 and lit is not None:
                m.Add(lit == 0)  # same family: cannot be apart
        elif r.type == "keep_together":
            if len(us) < 2:
                continue
            if lit is None:
                obj += _tables_used_penalty(m, x, us, T, SOFT_RULE // 4)
            elif sum(u.seats for u in us) <= cap:
                pairwise_together = True
                for a, b in itertools.permutations(us, 2):
                    same_or_next(a, b, lit)
            else:
                # A group spanning tables must occupy a clique in the adjacency graph.
                # Forbid non-neighbouring table pairs once, independent of group size.
                used = {t: m.NewBoolVar("") for t in T}
                for t in T:
                    m.Add(sum(x[u.id, t] for u in us) <= len(us) * used[t])
                for t, other in itertools.combinations(T, 2):
                    if other not in adj[t]:
                        m.AddBoolOr([used[t].Not(), used[other].Not()]).OnlyEnforceIf(lit)

    # Soft goals
    quiet_terms = []
    w = weights

    def walkers(u) -> int:
        """Guests for whom the walk to the washrooms matters: elders, wheelchair users, a baby's parents."""
        parents = sum(1 for g in u.guests if not g.child) if any(g.infant for g in u.guests) else 0
        return u.count(lambda g: g.elder or g.wheelchair) + parents
    for u in units:
        sensitive = u.count(lambda g: g.elder or g.hearing)
        for t in T:
            s = sc[t]
            coef = w.warmth * u.priority * int(s.warmth * 10)
            if u.priority and t in zones["cold"]:
                coef -= w.warmth * 60 * u.priority                       # fairness: no priority guest in the cold
            coef -= w.quiet * sensitive * int(s.noise * 10)
            coef += w.quiet * u.count(lambda g: g.hearing) * int(s.stage_view * 10)
            coef += w.vip_stage * u.count(lambda g: g.vip) * int(s.stage_view * 10)
            coef += w.elder_stage * u.count(lambda g: g.elder) * int(s.stage_view * 10)
            coef -= w.washroom * walkers(u) * int(min(s.washroom, 40) * 2.5)
            if s.busy:
                coef -= w.buffet_calm * u.count(lambda g: g.elder or g.infant or g.hearing) * 100
            if w.quiet > 0 and sensitive and t in zones["away_from_speakers"]:
                quiet_terms.append(10 * w.quiet * sensitive * x[u.id, t])
            if coef:
                obj.append(coef * x[u.id, t])
    groups = defaultdict(list)
    langs = defaultdict(list)
    for u in units:
        for grp in dict.fromkeys(gr for g in u.guests for gr in g.groups):
            groups[grp].append(u)
        lang = max((g.language for g in u.guests), key=[g.language for g in u.guests].count)
        if lang:
            langs[lang].append(u)
    for us in groups.values():
        if len(us) > 1:
            obj += _tables_used_penalty(m, x, us, T, w.groups * 120)
    if w.groups:
        for us in langs.values():
            obj += _tables_used_penalty(m, x, us, T, w.groups * 15)
    if w.side_mix:
        brides = [u for u in units if u.side == "bride"]
        grooms = [u for u in units if u.side == "groom"]
        for t in T:
            pb, pg, mixed = m.NewBoolVar(""), m.NewBoolVar(""), m.NewBoolVar("")
            if w.side_mix < 0:   # keep separate: penalise tables with both sides
                for u in brides:
                    m.Add(pb >= x[u.id, t])
                for u in grooms:
                    m.Add(pg >= x[u.id, t])
                m.Add(mixed >= pb + pg - 1)
                obj.append(w.side_mix * 300 * mixed)
            else:                # mix: reward tables with both sides
                m.Add(pb <= sum(x[u.id, t] for u in brides))
                m.Add(pg <= sum(x[u.id, t] for u in grooms))
                m.Add(mixed <= pb)
                m.Add(mixed <= pg)
                obj.append(w.side_mix * 300 * mixed)
    # Stability: every guest who keeps their previous table is worth a lot
    hinted = {}
    moves = []
    for u in units:
        prev_tables = [previous.get(g.id) for g in u.guests if previous.get(g.id) in capacity]
        for t in sorted(set(prev_tables)):
            count = prev_tables.count(t)
            obj.append(STABILITY * count * x[u.id, t])
            moves.append(count * x[u.id, t].Not())
        if prev_tables:
            best = max(sorted(set(prev_tables)), key=prev_tables.count)
            hinted[u.id] = best
            for t in T:
                m.AddHint(x[u.id, t], t == best)
    m.Maximize(sum(obj))

    lits = [m.GetBoolVarFromProtoIndex(i) for i in assumptions]
    # Solve a copy with every hard rule switched on: assumptions would force CP-SAT onto one worker.
    run = m.Clone()
    for lit in lits:
        run.Add(run.GetBoolVarFromProtoIndex(lit.Index()) == 1)
    # For a late household, try rearranging only the tables with the most room.
    # Keep the unrestricted model for retries and infeasibility explanations.
    local = None
    if previous and len(units) - len(hinted) == 1 and len(T) > 8:
        space = capacity.copy()
        for u in units:
            if u.id in hinted:
                space[hinted[u.id]] -= u.seats
        open_tables = set(sorted(T, key=space.get, reverse=True)[:8])
        # A guest needing extra seats may free more room per move than a guest at a sparse table.
        open_tables.update(hinted[u.id] for u in units if u.id in hinted and u.seats > len(u.guests))
        local = run.Clone()
        for uid, t in hinted.items():
            if t not in open_tables:
                local.Add(x[uid, t] == 1)

    focused = not previous and workers > 1 and len(x) >= 1000
    budget = time_limit * DET_PER_SECOND

    def search(model, count, limit, root_only=False):
        solver = cp_model.CpSolver()
        params = solver.parameters
        params.random_seed = 7
        if model is local:
            # Keep small repairs on integer search to avoid platform-dependent LP ties.
            params.linearization_level = 0
        params.interleave_search = count > 1
        params.num_workers = count
        params.relative_gap_limit = FOCUSED_GAP if root_only and model is run else 0.002
        params.max_deterministic_time = limit
        params.max_time_in_seconds = max(0, 45 - (time.perf_counter() - t0))
        if root_only:
            for name in _ROOT_ONLY:
                strategy = type(params)()
                strategy.name = name
                strategy.max_number_of_conflicts = 0
                params.subsolver_params.append(strategy)
        status = solver.Solve(model)
        # Never publish an incumbent cut short by the Lambda safety deadline.
        if time.perf_counter() - t0 >= 45:
            status = cp_model.UNKNOWN
        return solver, status

    feasible = (cp_model.OPTIMAL, cp_model.FEASIBLE)

    def first_plan():
        # Give the original objective one continuous focused search. Easy inputs
        # stop on the gap, while harder ones keep their learned bounds and cuts.
        best = None
        objective = sum(obj)
        if quiet_terms and not pairwise_together:
            quiet = run.Clone()
            quiet.Maximize(objective + sum(quiet_terms))
            candidate, state = search(quiet, workers, budget, True)
            if state == cp_model.INFEASIBLE:
                return candidate, state
            if state in feasible:
                best = candidate
                score = best.Value(objective)
                # The nonnegative bonus bounds the original score from above.
                if best.BestObjectiveBound() - score <= PROPOSAL_GAP * max(1, abs(score)):
                    return best, cp_model.FEASIBLE

        retry, result = search(run, workers, time_limit, True)
        if best is not None and (result not in feasible or best.Value(objective) >= retry.ObjectiveValue()):
            return best, cp_model.FEASIBLE
        return retry, result

    if focused:
        solver, status = first_plan()
    else:
        status = cp_model.UNKNOWN
        if local is not None:
            solver, status = search(local, 1, min(0.15, budget))
        if status not in feasible:
            solver, status = search(run, workers, budget)

    basic = status == cp_model.UNKNOWN
    if basic:
        # Without an objective, protect stability with a hard move limit.
        # Never interpret an infeasible move limit as a conflict in the user's rules.
        placement = run.Clone()
        placement.ClearObjective()
        if previous:
            added = sum(g.id not in previous for g in seated)
            displaced = sum(g.id in previous and previous[g.id] not in capacity for g in seated)
            for limit in range(displaced, min(added, cap) + 1):
                if time.perf_counter() - t0 >= 45:
                    break
                limited = placement.Clone()
                limited.Add(sum(moves) + displaced <= limit)
                solver, state = search(limited, 1, time_limit)
                if state in feasible:
                    status = state
                    break
                if state != cp_model.INFEASIBLE:
                    break
        elif time.perf_counter() - t0 < 45:
            solver, status = search(placement, 1, time_limit)
    if status == cp_model.INFEASIBLE:
        return done(_explain_conflict(m, lits, assumptions))
    if status not in feasible:
        if basic and previous:
            return done(Result("timeout", message="No stable plan found in time. Your previous plan is unchanged."))
        return done(Result("timeout", message="No plan found in time. Try fewer hard rules or more tables."))

    at = {u.id: next(t for t in T if solver.Value(run.GetBoolVarFromProtoIndex(x[u.id, t].Index()))) for u in units}
    table_units = defaultdict(list)
    for u in units:
        table_units[at[u.id]].append(u)
    res = Result("ok", basic_plan=basic)
    if basic:
        res.message = "Basic plan. All hard rules are met. Seating preferences were not optimized."
    soft_apart = [r for r in rules if r.type == "keep_apart"]
    for t in T:
        order = _seat_order(table_units[t], soft_apart)
        res.tables[t] = [g.id for g in order]
        i = 0
        for g in order:
            res.seats[g.id] = (t, i)
            i += g.seats
    table_of = res.table_of
    res.rule_status = check_rules(rules, table_of, venue, by_id)
    res.rules_satisfied = (sum(res.rule_status.values()), len(rules))
    res.scores = plan_scores(seated, table_of, sc, adj, w)
    res.reasons = guest_reasons(seated, table_of, venue, rules, res.rule_status, locks, previous)
    return done(res)


def _label(venue: Venue, t: str) -> str:
    return next((tb.label or tb.id for tb in venue.tables if tb.id == t), t)


def _units_for(r: Rule, unit_of) -> list[Unit]:
    seen, out = set(), []
    for gid in r.guests:
        u = unit_of.get(gid)
        if u and u.id not in seen:
            seen.add(u.id)
            out.append(u)
    return out


def _tables_used_penalty(m, x, us, T, weight):
    terms = []
    for t in T:
        p = m.NewBoolVar("")
        for u in us:
            m.Add(p >= x[u.id, t])
        terms.append(-weight * p)
    return terms


def _seat_order(units: list[Unit], apart_rules: list[Rule]) -> list[Guest]:
    """Families sit side by side; people asked to be kept apart are not neighbours if avoidable."""
    def members(u):  # each child right after an adult
        adults = [g for g in u.guests if not g.child]
        kids = [g for g in u.guests if g.child]
        out = []
        for i, a in enumerate(adults):
            out.append(a)
            if i == 0:
                out += kids
        return out or kids

    bad = {frozenset(p) for r in apart_rules for p in itertools.combinations(r.guests, 2)}
    units = sorted(units, key=lambda u: u.id)
    if not bad or len(units) > 6:
        return [g for u in units for g in members(u)]

    def cost(order):
        ring = [g for u in order for g in members(u)]
        return sum(frozenset((ring[i].id, ring[(i + 1) % len(ring)].id)) in bad for i in range(len(ring)))

    return [g for u in min(itertools.permutations(units), key=cost) for g in members(u)]


def _explain_conflict(m: cp_model.CpModel, lits, assumptions: dict[int, Assumption]) -> Result:
    """Smallest set of hard rules that cannot all be true together."""
    m.ClearObjective()
    m.ClearHints()

    def infeasible(subset) -> tuple[bool, list]:
        m.ClearAssumptions()
        m.AddAssumptions(subset)
        s = cp_model.CpSolver()
        s.parameters.num_workers = 1
        s.parameters.max_time_in_seconds = 5
        st = s.Solve(m)
        return st == cp_model.INFEASIBLE, list(s.SufficientAssumptionsForInfeasibility())

    bad, core = infeasible(lits)
    core_lits = [m.GetBoolVarFromProtoIndex(i) for i in core] if core else list(lits)
    # Deletion pass: drop each rule whose removal keeps the set infeasible
    i = 0
    while i < len(core_lits):
        trial = core_lits[:i] + core_lits[i + 1:]
        if trial and infeasible(trial)[0]:
            core_lits = trial
        else:
            i += 1
    if not core_lits or not infeasible(core_lits)[0]:
        return Result("conflict", message="These guests can't be seated as the venue is laid out. Try adding tables.")
    conflicts = [dict(key=a.key, text=a.text, relax=a.relax)
                 for a in (assumptions[l.Index()] for l in core_lits)]
    n = len(conflicts)
    head = "This rule can't be met" if n == 1 else "These 2 rules can't both be true" if n == 2 else \
        f"These {n} rules can't all be true together"
    return Result("conflict", conflicts=conflicts, message=head)

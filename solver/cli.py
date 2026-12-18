"""Print a seating plan: python -m solver.cli data/seed_wedding.csv data/seed_venue.json [--rules data/seed_rules.json]"""
import argparse

from . import describe_rule, load_guests_csv, load_rules_json, load_venue_json, reason_text, solve


def main():
    p = argparse.ArgumentParser()
    p.add_argument("guests")
    p.add_argument("venue")
    p.add_argument("--rules")
    p.add_argument("--why", default="Kamla Devi Sharma", help="guest name to explain")
    p.add_argument("--time-limit", type=float, default=10)
    a = p.parse_args()
    guests, venue = load_guests_csv(a.guests), load_venue_json(a.venue)
    rules = load_rules_json(a.rules) if a.rules else []
    by_id = {g.id: g for g in guests}
    res = solve(guests, venue, rules, time_limit=a.time_limit)
    print(f"{res.status} in {res.solve_ms} ms. {res.message}")
    if res.status == "conflict":
        for c in res.conflicts:
            print(f"  - {c['text']}  [{', '.join(x['label'] for x in c['relax'])}]")
        return
    if res.status != "ok":
        return
    labels = {t.id: t.label for t in venue.tables}
    for t, gids in res.tables.items():
        names = ", ".join(by_id[g].name.split()[0] + ("*" if by_id[g].wheelchair else "") for g in gids)
        print(f"Table {labels[t]:>2} ({sum(by_id[g].seats for g in gids):>2}/10): {names}")
    print(f"\nRules kept {res.rules_satisfied[0]}/{res.rules_satisfied[1]}")
    for r in rules:
        print(f"  {'ok ' if res.rule_status[r.id] else 'NO '} {describe_rule(r, by_id, venue)}")
    print("Goals:", ", ".join(f"{k} {v}" for k, v in res.scores.items()))
    who = next((g for g in guests if g.name == a.why and g.id in res.seats), None)
    if who:
        print(f"\nWhy here? {who.name}")
        for r in res.reasons[who.id]:
            print("  -", reason_text(r))


if __name__ == "__main__":
    main()

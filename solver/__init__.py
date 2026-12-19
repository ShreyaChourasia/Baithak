"""Baithak seating solver: pure Python + OR-Tools CP-SAT, no AWS imports."""
from .explain import check_rules, describe_rule, diff, guest_reasons, reason_text, rule_proof
from .models import (Feature, Guest, Rule, Table, Venue, Weights, load_guests_csv, load_rules_json, load_venue_json,
                     venue_from_dict)
from .scores import adjacency, rule_zones, table_scores
from .solve import Result, build_units, solve

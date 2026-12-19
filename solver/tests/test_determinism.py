"""Play demo needs the same plan on every run, also across processes (Lambda cold starts, server restarts).
Python randomises set order per process, so the model must never be built in set order."""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = """
from solver import Rule, Weights, load_guests_csv, load_venue_json, solve
g = load_guests_csv("data/seed_wedding.csv"); v = load_venue_json("data/seed_venue.json")
friends = [x.id for x in g if x.groups and x.confirmed][:12]
by_name = {x.name: x.id for x in g}
rules = [Rule(id="R1", type="keep_together", guests=friends, tables=[], hard=True, strict=False, source_text=""),
         Rule(id="R2", type="keep_apart", guests=[by_name["Rakesh Sharma"], by_name["Vinod Verma"]], tables=[],
              hard=True, strict=True, source_text="")]   # strict: walks the neighbouring tables, a set
prev = solve(g, v, rules, Weights(), work_limit=4).table_of
r = solve(g, v, rules, Weights(), previous=prev, work_limit=4)
print(sorted(r.table_of.items()))
"""


def run(seed: str) -> str:
    env = {**os.environ, "PYTHONHASHSEED": seed, "PYTHONPATH": str(ROOT)}
    return subprocess.run([sys.executable, "-c", SCRIPT], cwd=ROOT, env=env, capture_output=True, text=True, check=True).stdout


def test_same_plan_whatever_the_hash_seed():
    assert run("1") == run("2")

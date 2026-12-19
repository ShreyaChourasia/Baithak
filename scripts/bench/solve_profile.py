"""Solver wall vs deterministic time, objective and bound. Usage: python scripts/bench/solve_profile.py [budget...]; in the Lambda image: docker run --cpus=2 ..."""
import importlib, os, sys, time
from ortools.sat.python import cp_model
S = importlib.import_module("solver.solve")
from solver import Weights, load_guests_csv, load_rules_json, load_venue_json
class Spy(cp_model.CpSolver):
    def Solve(self, m, *a, **k):
        t = time.perf_counter(); st = super().Solve(m, *a, **k)
        print(f"  Solve: wall {time.perf_counter()-t:.2f}s det {self.response_proto.deterministic_time:.2f} status {self.StatusName(st)} "
              f"obj {self.ObjectiveValue():.0f} bound {self.BestObjectiveBound():.0f} workers {self.parameters.num_workers} cpus {os.cpu_count()}")
        return st
S.cp_model.CpSolver = Spy
g = load_guests_csv("data/seed_wedding.csv"); v = load_venue_json("data/seed_venue.json"); r = load_rules_json("data/seed_rules.json")
for det in map(float, (sys.argv[1:] or ["1.0"])):
    S.DET_PER_SECOND = det; t = time.perf_counter()
    res = S.solve(g, v, r, Weights(), time_limit=10)
    print(f"DET {det}: total {time.perf_counter()-t:.2f}s solve_ms {res.solve_ms}")

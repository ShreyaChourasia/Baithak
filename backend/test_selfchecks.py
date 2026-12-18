"""Run the modules' own assert-based self-checks under pytest."""
import runpy


def test_rule_reader_selfcheck(monkeypatch):
    monkeypatch.setenv("BEDROCK_DISABLED", "1")
    runpy.run_module("backend.rules", run_name="__main__")


def test_importer_selfcheck():
    runpy.run_module("backend.importer", run_name="__main__")

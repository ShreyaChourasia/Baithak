"""Smoke-test a deployed Baithak: runtime is AWS, the demo event plans end to end. Stdlib only.

Usage: python scripts/smoke_live.py https://baithak.parthg.me   (creates one demo event and one plan run)
"""
import json
import sys
import time
import urllib.error
import urllib.request

TIMEOUT_S = 90


def fail(msg: str) -> None:
    print(f"SMOKE FAIL: {msg}", file=sys.stderr)
    sys.exit(1)


def call(base: str, method: str, path: str, body: dict | None = None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, method=method,
                                 headers={"Content-Type": "application/json", "User-Agent": "baithak-smoke"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return json.loads(raw) if r.headers.get_content_type() == "application/json" else raw.decode()
    except urllib.error.HTTPError as e:
        fail(f"{method} {path} -> HTTP {e.code}: {e.read()[:300]!r}")
    except (urllib.error.URLError, TimeoutError) as e:
        fail(f"{method} {path} -> {e}")


def main(base: str) -> None:
    base = base.rstrip("/")
    page = call(base, "GET", "/")
    if not isinstance(page, str) or "<div id=\"root\"" not in page:
        fail("home page did not return the app's HTML")
    print("ok  home page")

    rt = call(base, "GET", "/api/runtime")
    if not isinstance(rt, dict) or rt.get("where") != "aws":
        fail(f"/api/runtime says {rt!r}, expected where=aws")
    print(f"ok  runtime where=aws region={rt.get('region')} bedrock={rt.get('bedrock')}")

    ev = call(base, "POST", "/api/events/demo")
    if not isinstance(ev, dict) or not ev.get("id"):
        fail(f"demo event not created: {str(ev)[:300]}")
    print(f"ok  demo event {ev['id']} ({len(ev.get('guests', []))} guests)")

    run = call(base, "POST", f"/api/events/{ev['id']}/plan", {})
    if not isinstance(run, dict) or not run.get("id"):
        fail(f"plan not started: {str(run)[:300]}")
    start = time.monotonic()
    while run.get("status") == "running":
        if time.monotonic() - start > TIMEOUT_S:
            fail(f"plan run {run['id']} still running after {TIMEOUT_S}s (step {run.get('step')})")
        time.sleep(2)
        run = call(base, "GET", f"/api/runs/{run['id']}")
    if run.get("status") != "done":
        fail(f"plan run {run.get('id')} ended {run.get('status')}: {run.get('error')}")
    plan = run.get("plan") or {}
    if plan.get("status") != "ok":
        fail(f"plan status {plan.get('status')!r}, expected 'ok'")
    print(f"ok  plan run {run['id']} in {time.monotonic() - start:.0f}s, {len(plan.get('seats', []))} seated, "
          f"timings {run.get('timings')}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])

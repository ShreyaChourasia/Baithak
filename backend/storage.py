"""Where events and plan runs live: memory + .data/ on a laptop, S3 + DynamoDB on AWS (env EVENTS_BUCKET, TABLE_NAME).

The event document goes to S3 because a 400-guest event with plan history outgrows DynamoDB's 400 KB item limit.
DynamoDB holds the event index (id, name, guest-finder token) and live plan runs.
"""
from __future__ import annotations

import json
import os
import pickle
import time
from pathlib import Path

BUCKET = os.environ.get("EVENTS_BUCKET")
TABLE = os.environ.get("TABLE_NAME")
ON_AWS = bool(BUCKET and TABLE)


class NotFound(Exception):
    pass


class Local:
    def __init__(self, root: Path):
        self.dir = root / ".data"
        self.dir.mkdir(exist_ok=True)
        self.events: dict[str, dict] = {}
        self.runs: dict[str, dict] = {}
        self.blobs: dict[str, bytes] = {}

    def put_event(self, ev):
        self.events[ev["id"]] = ev
        (self.dir / f"{ev['id']}.json").write_text(json.dumps(ev))

    def get_event(self, event_id) -> dict:
        if event_id not in self.events:
            p = self.dir / f"{event_id}.json"
            if "/" in event_id or "\\" in event_id or not p.exists():
                raise NotFound(event_id)
            self.events[event_id] = json.loads(p.read_text())
        return self.events[event_id]

    def event_by_token(self, token) -> dict:
        for p in self.dir.glob("*.json"):
            ev = self.get_event(p.stem)
            if ev.get("token") == token:
                return ev
        raise NotFound(token)

    def put_run(self, run):
        self.runs[run["id"]] = run

    def update_run(self, run_id, **fields):
        run = self.runs[run_id]
        run.setdefault("timings", {}).update(fields.pop("timings", {}))
        run.update(fields)

    def get_run(self, run_id) -> dict:
        if run_id not in self.runs:
            raise NotFound(run_id)
        return self.runs[run_id]

    def put_blob(self, key, obj):
        self.blobs[key] = pickle.dumps(obj)

    def get_blob(self, key):
        return pickle.loads(self.blobs[key])


class Aws:
    """No caching: the API and the Plan workflow run in different Lambdas, so every read goes to the source."""

    def __init__(self):
        import boto3
        self.s3 = boto3.client("s3")
        self.table = boto3.resource("dynamodb").Table(TABLE)

    def put_event(self, ev):
        self.s3.put_object(Bucket=BUCKET, Key=f"events/{ev['id']}.json", Body=json.dumps(ev).encode(),
                           ContentType="application/json")
        now = int(time.time())
        self.table.put_item(Item=dict(pk=f"EVENT#{ev['id']}", sk="META", name=ev.get("name", ""),
                                      token=ev.get("token", ""), guests=len(ev.get("guests", [])),
                                      plans=len(ev.get("plans", [])), updated_at=now))
        if ev.get("token"):
            self.table.put_item(Item=dict(pk=f"TOKEN#{ev['token']}", sk="META", event_id=ev["id"]))

    def get_event(self, event_id) -> dict:
        try:
            body = self.s3.get_object(Bucket=BUCKET, Key=f"events/{event_id}.json")["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            raise NotFound(event_id)
        return json.loads(body)

    def event_by_token(self, token) -> dict:
        item = self.table.get_item(Key=dict(pk=f"TOKEN#{token}", sk="META")).get("Item")
        if not item:
            raise NotFound(token)
        return self.get_event(item["event_id"])

    def put_run(self, run):
        self.table.put_item(Item=dict(pk=f"RUN#{run['id']}", sk="META", ttl=int(time.time()) + 86400,
                                      body=json.dumps(run)))

    def update_run(self, run_id, **fields):
        run = self.get_run(run_id)
        for k, v in fields.items():
            if k == "timings":
                run.setdefault("timings", {}).update(v)
            else:
                run[k] = v
        self.put_run(run)

    def get_run(self, run_id) -> dict:
        item = self.table.get_item(Key=dict(pk=f"RUN#{run_id}", sk="META"), ConsistentRead=True).get("Item")
        if not item:
            raise NotFound(run_id)
        return json.loads(item["body"])

    def put_blob(self, key, obj):
        self.s3.put_object(Bucket=BUCKET, Key=key, Body=pickle.dumps(obj))

    def get_blob(self, key):
        return pickle.loads(self.s3.get_object(Bucket=BUCKET, Key=key)["Body"].read())


_store = None


def get_store(root: Path | None = None):
    global _store
    if _store is None:
        _store = Aws() if ON_AWS else Local(root or Path(__file__).resolve().parents[1])
    return _store

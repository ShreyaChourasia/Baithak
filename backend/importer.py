"""Guest list import from CSV or Excel, with plain-language errors per row."""
from __future__ import annotations

import csv
import io
import re

HEADERS = {  # accepted header spellings -> our field
    "guest_id": ["guest_id", "id", "guest id"],
    "name": ["name", "guest", "guest name", "full name"],
    "household": ["household", "family", "household/family", "group", "party"],
    "side": ["side", "bride/groom", "from"],
    "age": ["age"],
    "relation": ["relation", "relationship"],
    "phone": ["phone", "mobile", "phone number"],
    "tags": ["tags", "needs", "needs/tags", "special needs"],
    "dietary": ["dietary", "diet", "food"],
    "language": ["language", "languages"],
    "rsvp": ["rsvp", "rsvp status", "attending", "status"],
    "party_size": ["party_size", "party size", "seats", "count"],
}
ALIAS = {a: f for f, names in HEADERS.items() for a in names}
YES = {"yes", "y", "confirmed", "attending", "coming", "haan", "ha", "1", "true"}
NO = {"no", "n", "declined", "not coming", "nahi", "0", "false"}
SIDES = {"bride": "bride", "girl": "bride", "ladkiwale": "bride", "groom": "groom", "boy": "groom",
         "ladkewale": "groom", "both": "", "": ""}
TAG_ALIASES = {"wheelchair user": "wheelchair", "hearing impaired": "hearing_impaired", "deaf": "hearing_impaired",
               "hard of hearing": "hearing_impaired", "sick": "unwell", "ill": "unwell"}


def read_rows(filename: str, data: bytes) -> list[dict]:
    if filename.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        ws = load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            return []
        head = [str(h or "").strip() for h in rows[0]]
        return [{head[i]: ("" if v is None else str(v)) for i, v in enumerate(r) if i < len(head)}
                for r in rows[1:] if any(v not in (None, "") for v in r)]
    text = data.decode("utf-8-sig", errors="replace")
    return [r for r in csv.DictReader(io.StringIO(text)) if any((v or "").strip() for v in r.values())]


def parse_guests(filename: str, data: bytes) -> dict:
    """Returns {guests, errors, warnings}. Rows with errors are left out; warnings are fixed up and kept."""
    try:
        raw = read_rows(filename, data)
    except Exception:
        return dict(guests=[], errors=[dict(row=0, message="We couldn't read this file. Save it as .csv or .xlsx "
                                                           "and try again.")], warnings=[])
    if not raw:
        return dict(guests=[], errors=[dict(row=0, message="The file has no guest rows.")], warnings=[])
    mapping = {k: ALIAS.get(k.strip().lower()) for k in raw[0].keys() if k}
    if "name" not in mapping.values():
        return dict(guests=[], errors=[dict(row=1, message="No 'name' column found. The first row should be headers "
                                                           "like name, family, side, age.")], warnings=[])
    guests, errors, warnings, seen = [], [], [], set()
    for n, r in enumerate(raw, start=2):  # row 1 is the header
        row = {mapping[k]: str(v or "").strip() for k, v in r.items() if k and mapping.get(k)}
        name = row.get("name", "")
        if not name:
            errors.append(dict(row=n, message="Name is missing."))
            continue
        age = None
        if row.get("age"):
            try:
                age = int(float(row["age"]))
                assert 0 <= age <= 110
            except (ValueError, AssertionError):
                errors.append(dict(row=n, name=name, message=f"Age '{row['age']}' isn't a number between 0 and 110."))
                continue
        try:
            party = int(float(row.get("party_size") or 1))
            assert 1 <= party <= 20
        except (ValueError, AssertionError):
            errors.append(dict(row=n, name=name, message=f"Party size '{row.get('party_size')}' should be 1 to 20."))
            continue
        side_raw = row.get("side", "").lower()
        side = SIDES.get(side_raw)
        if side is None:
            warnings.append(dict(row=n, name=name, message=f"Side '{row['side']}' not recognised; left blank."))
            side = ""
        rsvp_raw = row.get("rsvp", "yes").lower()
        rsvp = "yes" if rsvp_raw in YES else "no" if rsvp_raw in NO else "pending"
        household = row.get("household") or name
        if not row.get("household"):
            warnings.append(dict(row=n, name=name, message="No family given; seated as their own party."))
        tags = sorted({TAG_ALIASES.get(t.strip().lower(), t.strip().lower().replace(" ", "_") if ":" not in t else t.strip())
                       for t in re.split(r"[;,]", row.get("tags", "")) if t.strip()})
        gid = row.get("guest_id") or f"G{n - 1:03d}"
        if gid in seen:
            gid = f"{gid}-{n}"
        seen.add(gid)
        guests.append(dict(id=gid, name=name, household=household, side=side, age=age,
                           relation=row.get("relation", ""), phone=row.get("phone", ""), tags=tags,
                           dietary=row.get("dietary", ""), language=row.get("language", ""), rsvp=rsvp,
                           party_size=party))
    return dict(guests=guests, errors=errors, warnings=warnings)


if __name__ == "__main__":  # self-check
    bad = b"Name,Family,Side,Age,RSVP,Needs\nDadi,Sharma,ladkiwale,84,haan,wheelchair user\n,X,bride,3,yes,\n" \
          b"Bunty,Verma,groom,abc,yes,\nTinku,,boy,7,maybe,deaf\n"
    out = parse_guests("x.csv", bad)
    assert [g["name"] for g in out["guests"]] == ["Dadi", "Tinku"]
    assert out["guests"][0]["side"] == "bride" and out["guests"][0]["rsvp"] == "yes"
    assert out["guests"][0]["tags"] == ["wheelchair"] and out["guests"][1]["tags"] == ["hearing_impaired"]
    assert out["guests"][1]["rsvp"] == "pending" and out["guests"][1]["household"] == "Tinku"
    assert [e["row"] for e in out["errors"]] == [3, 4]
    print("importer ok")

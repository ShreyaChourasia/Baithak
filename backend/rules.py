"""Plain-language rules -> a draft rule for the confirmation card.

Two readers produce the same intermediate {type, people, tables, hard, strict, side}:
  - Amazon Bedrock (Nova 2 Lite) via tool use with a strict JSON schema, when AWS is reachable
  - a small deterministic pattern parser otherwise (the UI shows "AI offline, using basic parser")
Neither writes rules: names are matched to guests here, and the planner confirms the card.
"""
from __future__ import annotations

import difflib
import json
import os
import re
import unicodedata

from solver import Rule, describe_rule, venue_from_dict
from solver.models import RULE_TYPES

from .workflow import guests_of

# ---------- shared vocabulary ----------
DEVANAGARI = {"दादी": "dadi", "दादा": "dada", "दादाजी": "dadaji", "नानी": "nani", "नाना": "nana", "चाचा": "chacha",
              "चाची": "chachi", "मामा": "mama", "मामी": "mami", "बुआ": "bua", "मौसी": "mausi", "ताऊ": "tau",
              "अलग": "alag", "साथ": "saath", "हीटर": "heater", "पास": "paas", "दूर": "door", "स्टेज": "stage",
              "रखना": "rakhna", "और": "aur", "को": "ko", "के": "ke", "की": "ki", "गरम": "garam"}
RELATIONS = {  # canonical relation -> words people type
    "dadi": ["dadi", "daadi", "dadima"], "dadaji": ["dadaji", "dada", "dadu", "daddaji"], "nani": ["nani", "naani", "nanima"],
    "nana": ["nana", "nanaji", "nanu"], "chacha": ["chacha", "chachaji", "chachu", "kaka"], "chachi": ["chachi", "kaki"],
    "mama": ["mama", "mamaji", "mamu"], "mami": ["mami", "mamiji"], "bua": ["bua", "buaji", "phuphi"],
    "fufa": ["fufa", "fufaji", "phupha"], "mausi": ["mausi", "masi", "mausiji"], "mausa": ["mausa", "mausaji"],
    "tau": ["tau", "tauji"], "tai": ["tai", "taiji"], "cousin": ["cousin", "cousins"],
    "neighbour": ["neighbour", "neighbor", "neighbours", "padosi"], "family friend": ["family friend"],
}
WORD_REL = {w: r for r, ws in RELATIONS.items() for w in ws}
BRIDE_HINTS = {"bride", "brides", "ladki", "ladkiwale", "dulhan", "priya", "priyas", "girls"}
GROOM_HINTS = {"groom", "grooms", "ladke", "ladkewale", "dulha", "arjun", "arjuns", "boys"}
GROUP_WORDS = {"college", "office", "colleague", "colleagues", "friends", "friend", "school", "batch"}

TYPE_KEYWORDS = [  # checked in order; first hit wins
    ("table_reserved_for", r"\b(only|sirf|keval|reserved|reserve)\b.*\btable\b|\btable\s*\d+\b.*\b(only|sirf|keval|reserved|for the)\b"),
    ("keep_apart", r"\b(alag|apart|separate|separately|never|door|dur|not together|na baith|mat bitha|away from each other|fight|feud)\b"),
    ("near_heater", r"\b(heater|heaters|warm|garam|garmi|aag|angeethi|thand|cold)\b"),
    ("away_from_speakers", r"\b(speaker|speakers|shor|noise|loud|quiet|dj)\b"),
    ("near_stage", r"\b(stage|mandap|front|aage|saamne)\b"),
    ("accessible", r"\b(ramp|wheelchair|accessible)\b"),
    ("at_table", r"\btable\s*(no\.?\s*)?\d+\b"),
    ("keep_together", r"\b(saath|together|same table|ek saath|group)\b"),
]
SOFT = r"\b(try|if possible|ho sake|preferably|prefer|koshish|agar ho|ideally|should be nice)\b"
LOOSE_APART = r"\b(same table|ek table)\b"
STOP = set("""ko ke ki ka se paas pass rakhna rakho rakhiye rakhe bithao bithana bithaye baithna baithe baithao please pls keep
sit seat seated seating should must never near the all at a an to of in on with from be is are they them their
alag apart separate separately together saath heater heaters warm garam garmi aag stage front aage speaker speakers
quiet shor noise loud ramp wheelchair table same only sirf keval reserved for each other hi hai hain dena dijiye zaroor
try possible ho sake preferably koshish ek door dur mat na nahi not away tables neighbouring neighboring bilkul also bhi
wale wali vale vali family side who that this""".split())


_CONS = dict(zip("कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहक़ख़ग़ज़ड़ढ़फ़",
                 "k kh g gh n ch chh j jh n t th d dh n t th d dh n p f b bh m y r l v sh sh s h k kh g z r rh f".split()))
_VOWEL = dict(zip("अआइईउऊऋएऐओऔ", "a aa i ee u oo ri e ai o au".split()))
_MATRA = dict(zip("ािीुूृेैोौ", "aa i ee u oo ri e ai o au".split()))


def translit(s: str) -> str:
    """Devanagari names to Latin, close enough for phon(): राकेश शर्मा -> rakesh sharmaa."""
    out, pending = [], False          # pending: the consonant's inherent 'a' not yet decided
    for ch in s:
        if ch in _MATRA or ch == "्":
            out.append(_MATRA.get(ch, "")); pending = False; continue
        if pending and (ch in _CONS or ch in "ंँ"):
            out.append("a")
        pending = False
        if ch in _CONS:
            out.append(_CONS[ch]); pending = True
            continue
        if ch in "ंँ":
            out.append("n")
        else:
            out.append(_VOWEL.get(ch, "" if "\u0900" <= ch <= "\u097f" else ch))
    return "".join(out)                # a word's final consonant drops its 'a': शर्मा keeps aa, राकेश ends in sh


def norm(s: str) -> str:
    s = " ".join(DEVANAGARI.get(w, w) for w in s.split())   # whole words only: के must not match inside राकेश
    s = translit(s)
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"'s\b", "s", s)
    return re.sub(r"[^a-z0-9 ]+", " ", s).strip()


def phon(tok: str) -> str:
    """Fold common Hindi-in-Latin spelling variants: Sharmaa/Sharma, Varma/Verma, Sreevastav/Srivastava."""
    t = tok.replace("ee", "i").replace("oo", "u").replace("aa", "a").replace("w", "v").replace("ph", "f").replace("sh", "s")
    return re.sub(r"(.)\1+", r"\1", t).rstrip("a") or t


# ---------- readers ----------
def pattern_parse(text: str) -> dict | None:
    t = norm(text)
    kind = next((k for k, rx in TYPE_KEYWORDS if re.search(rx, t)), None)
    if not kind:
        return None
    tables = re.findall(r"\btable\s*(?:no\s*)?(\d+)", t)
    side = "groom" if set(t.split()) & GROOM_HINTS else "bride" if set(t.split()) & BRIDE_HINTS else None
    words = [w for w in t.split() if w not in STOP and not w.isdigit()]
    if kind == "table_reserved_for":
        words = [w for w in words if w not in BRIDE_HINTS | GROOM_HINTS]
    chunks = re.split(r"\b(?:aur|and|or|ya|tatha|evam)\b|,|&", " ".join(words))
    people = [c.strip() for c in chunks if c.strip()]
    return dict(type=kind, people=people, tables=tables, hard=not re.search(SOFT, t),
                strict=kind == "keep_apart" and not re.search(LOOSE_APART, t), side=side)


TOOL = {
    "name": "add_seating_rule",
    "description": "Record one seating rule the wedding planner asked for. Copy people exactly as the planner wrote them.",
    "inputSchema": {"json": {
        "type": "object", "additionalProperties": False,
        "required": ["type", "people", "tables", "hard", "strict", "side"],
        "properties": {
            "type": {"type": "string", "enum": sorted(RULE_TYPES),
                     "description": "keep_apart: must not sit together. keep_together: same or neighbouring tables. "
                                    "near_heater: a warm table. away_from_speakers. near_stage. accessible: on the "
                                    "ramp path. at_table: a specific table. table_reserved_for: a table kept for one "
                                    "side or for named people only."},
            "people": {"type": "array", "items": {"type": "string"},
                       "description": "Each person or group as written, with relation words, e.g. 'Sharma chacha', "
                                      "'Dadi', 'college friends'. Never invent or translate names."},
            "tables": {"type": "array", "items": {"type": "string"}, "description": "Table numbers mentioned."},
            "hard": {"type": "boolean", "description": "false if the planner said 'try', 'if possible', 'ho sake'."},
            "strict": {"type": "boolean", "description": "keep_apart only: also not at neighbouring tables. "
                                                         "Default true unless they only said 'not the same table'."},
            "side": {"type": ["string", "null"], "enum": ["bride", "groom", None],
                     "description": "For table_reserved_for: which side the table is kept for."},
        },
    }},
}
SYSTEM = ("You turn one sentence from an Indian wedding planner (Hindi, English or Hinglish, maybe in Devanagari) "
          "into exactly one add_seating_rule call. Relation words: chacha, mama, bua, mausi, dadi, nana, nani etc. "
          "Keep people as the planner wrote them; do not guess full names.")


class AIUnavailable(Exception):
    pass


def bedrock_client():
    import boto3
    session = boto3.Session()
    if os.environ.get("BEDROCK_DISABLED") or session.get_credentials() is None:
        raise AIUnavailable("no AWS credentials")
    from botocore.config import Config
    return session.client("bedrock-runtime", region_name=os.environ.get("AWS_REGION", "ap-south-1"),
                          config=Config(connect_timeout=3, read_timeout=8, retries={"max_attempts": 1}))


def rephrase(name: str, facts: list[str], client=None) -> str | None:
    """One warm sentence from the reason facts. Only rewording: any number not in the facts voids it."""
    model = os.environ.get("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0")
    try:
        client = client or bedrock_client()
        resp = client.converse(
            modelId=model,
            system=[{"text": "Rewrite the facts as one short, warm sentence for a wedding planner. Use only these facts. "
                             "Add nothing: no new reasons, names, numbers or feelings."}],
            messages=[{"role": "user", "content": [{"text": f"Guest: {name}\nFacts:\n" + "\n".join(f"- {f}" for f in facts)}]}],
            inferenceConfig={"temperature": 0, "maxTokens": 120},
        )
        line = " ".join(c.get("text", "") for c in resp["output"]["message"]["content"]).strip()
    except Exception:
        return None
    allowed = set(re.findall(r"\d+", " ".join(facts)))
    if not line or len(line) > 240 or not set(re.findall(r"\d+", line)) <= allowed:
        return None
    return line


def bedrock_parse(text: str, client=None) -> dict:
    """Nova 2 Lite via the Converse API with tool use. Raises AIUnavailable on any problem."""
    model = os.environ.get("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0")
    try:
        client = client or bedrock_client()
        resp = client.converse(
            modelId=model, system=[{"text": SYSTEM}],
            messages=[{"role": "user", "content": [{"text": text}]}],
            toolConfig={"tools": [{"toolSpec": TOOL}], "toolChoice": {"tool": {"name": TOOL["name"]}}},
            inferenceConfig={"temperature": 0, "maxTokens": 400},
        )
        call = next(c["toolUse"]["input"] for c in resp["output"]["message"]["content"] if "toolUse" in c)
    except AIUnavailable:
        raise
    except Exception as e:  # throttling, no quota, no access, network: all mean "use the basic parser"
        raise AIUnavailable(type(e).__name__) from e
    return validate_call(call)


def validate_call(call) -> dict:
    """The model's output is data: check it against the schema before using any of it."""
    if not isinstance(call, dict) or call.get("type") not in RULE_TYPES:
        raise AIUnavailable("bad tool output")
    people = [p for p in call.get("people", []) if isinstance(p, str) and p.strip()][:20]
    tables = [str(t) for t in call.get("tables", []) if str(t).strip().isdigit()][:10]
    side = call.get("side") if call.get("side") in ("bride", "groom") else None
    return dict(type=call["type"], people=people, tables=tables, hard=bool(call.get("hard", True)),
                strict=bool(call.get("strict", call["type"] == "keep_apart")), side=side)


# ---------- matching people ----------
def _group_label(g: str) -> str:
    side, _, what = g.partition("-")
    nice = {"college": "college friends", "office": "office colleagues"}.get(what, what.replace("-", " "))
    return f"{'Bride' if side == 'bride' else 'Groom' if side == 'groom' else side.title()}'s {nice}"


def match(mention: str, guests) -> dict:
    """One mention -> a slot with ranked candidates (guests or friend groups)."""
    toks = norm(mention).split()
    rel = next((WORD_REL[t] for t in toks if t in WORD_REL), None)
    side = "groom" if set(toks) & GROOM_HINTS else "bride" if set(toks) & BRIDE_HINTS else None
    name_toks = [t for t in toks if t not in WORD_REL and t not in BRIDE_HINTS | GROOM_HINTS and t not in STOP]

    if set(toks) & GROUP_WORDS and not rel:
        groups = sorted({gr for g in guests for gr in g.groups})
        cands = []
        for gr in groups:
            words = set(gr.split("-"))
            if "college" in gr or "school" in gr:
                words |= {"friends", "friend"}
            if "office" in gr:
                words |= {"colleagues", "colleague"}
            hit = len(set(name_toks) & words)
            if hit and (not side or gr.startswith(side)):
                members = [g.id for g in guests if gr in g.groups and g.confirmed]
                cands.append(dict(id=f"group:{gr}", label=_group_label(gr), detail=f"{len(members)} people",
                                  members=members, score=hit))
        cands.sort(key=lambda c: -c["score"])
        return dict(mention=mention, kind="group", candidates=cands, selected=[c["id"] for c in cands])

    cands = []
    for g in guests:
        gname = [phon(t) for t in norm(g.name).split()]
        score = 0.0
        for t in name_toks:
            best = max((difflib.SequenceMatcher(None, phon(t), n).ratio() for n in gname), default=0)
            if best >= 0.75:
                score += best
            elif len(name_toks) == 1 and not rel:
                score -= 0.5
        grel = norm(g.relation)
        if rel:
            score += 2 if grel == rel or WORD_REL.get(grel) == rel else 0.6 if rel in grel.split() else -1.5
        if side and g.side and g.side != side:
            score -= 2
        if score >= 1.0:
            cands.append(dict(id=g.id, label=g.name, detail=", ".join(x for x in [
                g.relation, f"{g.side}'s side" if g.side else "", f"{g.age}" if g.age is not None else ""] if x),
                score=round(score, 2)))
    cands.sort(key=lambda c: -c["score"])
    if cands:
        top = cands[0]["score"]
        cands = [c for c in cands if c["score"] >= top * 0.6][:6]
    sure = len(cands) == 1 or (len(cands) > 1 and cands[1]["score"] < cands[0]["score"] * 0.75)
    return dict(mention=mention, kind="guest", candidates=cands, selected=[cands[0]["id"]] if cands and sure else [])


def parse(event: dict, text: str, client=None) -> dict:
    """Free text -> draft rule for the confirmation card. Never saved here."""
    ai, note = True, None
    try:
        call = bedrock_parse(text, client)
    except AIUnavailable as e:
        ai, note = False, str(e)
        call = pattern_parse(text)
    if not call:
        return dict(error="I couldn't tell what kind of rule this is. Try words like 'alag', 'saath', 'heater ke "
                          "paas' or 'near the stage', or add it yourself with the rule builder.", ai=ai, ai_note=note)
    guests = guests_of(event)
    labels = {t["label"]: t["id"] for t in event["venue"]["tables"]}
    slots = [match(p, guests) for p in call["people"]]
    draft = dict(type=call["type"], hard=call["hard"], strict=call["strict"], side=call["side"],
                 tables=[labels[t] for t in call["tables"] if t in labels], slots=slots, source_text=text)
    return dict(draft=draft, ai=ai, ai_note=note, **summarize(event, draft))


def rule_from_draft(draft: dict) -> Rule:
    guests = []
    for s in draft.get("slots", []):
        for sid in s.get("selected", []):
            if sid.startswith("group:"):
                guests += next((c["members"] for c in s["candidates"] if c["id"] == sid), [])
            else:
                guests.append(sid)
    return Rule(id=draft.get("id", "draft"), type=draft["type"], guests=list(dict.fromkeys(guests)),
                tables=draft.get("tables", []), hard=draft.get("hard", True), strict=draft.get("strict", False),
                side=draft.get("side"), source_text=draft.get("source_text", ""))


def summarize(event: dict, draft: dict) -> dict:
    """The sentence on the card, plus what is still missing before it can be confirmed."""
    r = rule_from_draft(draft)
    by_id = {g.id: g for g in guests_of(event)}
    missing = []
    for s in draft["slots"]:
        if s["selected"]:
            continue
        if not s["candidates"]:
            missing.append(f"No guest matches '{s['mention']}'. Check the spelling or pick people in the rule builder.")
        else:
            missing.append(f"Which {s['mention'].title()}?")
    need_people = r.type != "table_reserved_for" or not r.side
    if need_people and not r.guests and not missing:
        missing.append("Who is this rule about? Name at least one guest.")
    if r.type == "keep_apart" and len(r.guests) < 2 and not missing:
        missing.append("Name two people to keep apart.")
    if r.type in ("at_table", "table_reserved_for") and not r.tables:
        missing.append("Which table? Add a table number.")
    return dict(summary=describe_rule(r, by_id, venue_from_dict(event["venue"])), missing=missing)


if __name__ == "__main__":  # self-check against the seed wedding
    assert [phon(t) for t in norm("राकेश शर्मा").split()] == [phon("rakesh"), phon("sharma")], norm("राकेश शर्मा")
    assert norm("दादी हीटर के पास") == "dadi heater ke paas"
    import csv
    from pathlib import Path

    from .importer import parse_guests
    root = Path(__file__).resolve().parents[1]
    ev = dict(guests=parse_guests("s.csv", (root / "data/seed_wedding.csv").read_bytes())["guests"],
              venue=json.loads((root / "data/seed_venue.json").read_text()))
    os.environ["BEDROCK_DISABLED"] = "1"
    by_name = {g["id"]: g["name"] for g in ev["guests"]}

    out = parse(ev, "Sharma chacha aur Verma mama ko alag rakhna")
    d = out["draft"]
    assert not out["ai"] and d["type"] == "keep_apart" and d["hard"] and d["strict"], out
    assert [by_name[s["selected"][0]] for s in d["slots"]] == ["Rakesh Sharma", "Vinod Verma"], d["slots"]
    out = parse(ev, "Dadi heater ke paas")
    assert out["draft"]["type"] == "near_heater" and out["missing"] == ["Which Dadi?"], out
    assert {c["label"] for c in out["draft"]["slots"][0]["candidates"]} == {"Kamla Devi Sharma", "Savitri Verma"}
    out = parse(ev, "keep all the college friends together")
    assert out["draft"]["type"] == "keep_together" and len(out["draft"]["slots"][0]["selected"]) == 2, out
    out = parse(ev, "Table 1 sirf ladkewale ke liye")
    assert out["draft"]["type"] == "table_reserved_for" and out["draft"]["side"] == "groom" and out["draft"]["tables"] == ["T1"]
    assert parse(ev, "दादी को हीटर के पास")["draft"]["type"] == "near_heater"
    assert parse(ev, "Sharmaa chacha ko stage ke aage, ho sake to")["draft"]["hard"] is False
    assert "error" in parse(ev, "hello there")
    # Bedrock path with a stubbed client: output is validated, then matched the same way
    class Fake:
        def converse(self, **kw):
            assert kw["toolConfig"]["tools"][0]["toolSpec"]["name"] == "add_seating_rule"
            return {"output": {"message": {"content": [{"toolUse": {"input": {
                "type": "keep_apart", "people": ["Rakesh chacha", "Vinod mama"], "tables": [], "hard": True,
                "strict": True, "side": None}}}]}}}
    out = parse(ev, "anything", client=Fake())
    assert out["ai"] and [by_name[s["selected"][0]] for s in out["draft"]["slots"]] == ["Rakesh Sharma", "Vinod Verma"]
    class Broken:
        def converse(self, **kw):
            return {"output": {"message": {"content": [{"toolUse": {"input": {"type": "delete_everyone"}}}]}}}
    assert parse(ev, "Dadi heater ke paas", client=Broken())["ai"] is False
    class Says:
        def __init__(self, line): self.line = line
        def converse(self, **kw):
            return {"output": {"message": {"content": [{"text": self.line}]}}}
    facts = ["Table 3, warmth 8/10", "Warm table (8/10) because they are 84 years old"]
    assert rephrase("Dadi", facts, Says("Dadi, 84, sits warm at Table 3.")) == "Dadi, 84, sits warm at Table 3."
    assert rephrase("Dadi", facts, Says("Dadi sits at Table 5, 2 steps from the heater.")) is None  # invented numbers
    assert rephrase("Dadi", facts) is None  # no AWS: no line, never a made-up one
    print("rules ok")

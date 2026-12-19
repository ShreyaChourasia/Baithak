"""Generate the synthetic demo wedding: Priya Sharma (Jaipur) weds Arjun Verma (Lucknow).

All people are fictional. Deterministic: same output every run.
Writes data/seed_wedding.csv, data/seed_venue.json, data/seed_rules.json.
"""
import csv
import json
import random
from pathlib import Path

OUT = Path(__file__).parent
rng = random.Random(2026)

COLUMNS = ["guest_id", "name", "household", "side", "age", "relation", "phone",
           "tags", "dietary", "language", "rsvp", "party_size"]

MALE = ["Rajesh", "Sunil", "Anil", "Manoj", "Vikas", "Amit", "Sanjay", "Deepak", "Ashok", "Pankaj",
        "Rahul", "Nitin", "Gaurav", "Vivek", "Saurabh", "Ankit", "Harsh", "Kunal", "Mohit", "Yash",
        "Dinesh", "Mahesh", "Naresh", "Pradeep", "Ravi", "Tarun", "Varun", "Abhishek", "Rohit", "Ajay"]
FEMALE = ["Sunita", "Anita", "Rekha", "Seema", "Neelam", "Pooja", "Neha", "Shweta", "Ritu", "Kavya",
          "Anjali", "Pallavi", "Swati", "Megha", "Nidhi", "Shalini", "Geeta", "Usha", "Manju", "Preeti",
          "Komal", "Divya", "Isha", "Tanvi", "Aarti", "Sapna", "Rashmi", "Vandana", "Kiran", "Jyoti"]
KID_M = ["Aarav", "Vihaan", "Reyansh", "Ayaan", "Krish", "Dhruv", "Kabir", "Arnav", "Ishaan", "Atharv"]
KID_F = ["Aadhya", "Saanvi", "Anika", "Myra", "Kiara", "Pari", "Navya", "Avni", "Riya", "Siya"]
BRIDE_SURNAMES = ["Agarwal", "Jain", "Khandelwal", "Maheshwari", "Mathur", "Rathore",
                  "Joshi", "Gupta", "Bansal", "Mittal", "Goyal"]
GROOM_SURNAMES = ["Srivastava", "Mishra", "Shukla", "Tandon", "Rastogi", "Awasthi",
                  "Tripathi", "Bajpai", "Nigam", "Dixit", "Pandey"]
FRIEND_SURNAMES = ["Iyer", "Reddy", "Singh", "Kaur", "Banerjee", "D'Souza", "Khan", "Menon",
                   "Patel", "Chatterjee", "Nair", "Ahmed", "Gill", "Bose", "Kulkarni"]
SPOUSE = {"chacha": "chachi", "tau": "tai", "mama": "mami", "mausa": "mausi", "fufa": "bua"}

households: list[dict] = []  # {name, side, members: [(name, age, relation, tags)], rsvp, language, diet, special}


def add(name, side, members, rsvp="yes", language=None, diet=None, special=True):
    households.append(dict(name=name, side=side, members=members, rsvp=rsvp,
                           language=language, diet=diet, special=special))


# ---- Hand-written families: every special guest lives here so counts are exact ----
# Bride side (Jaipur)
add("Suresh Sharma family", "bride", [
    ("Suresh Sharma", 56, "father of the bride", "vip"),
    ("Kavita Sharma", 52, "mother of the bride", "vip"),
    ("Rohan Sharma", 27, "brother of the bride", "vip"),
    ("Kamla Devi Sharma", 84, "dadi", "vip"),
], language="Marwari", diet="veg")
add("Rakesh Sharma family", "bride", [
    ("Rakesh Sharma", 52, "chacha", ""),
    ("Sunita Sharma", 49, "chachi", ""),
    ("Mayank Sharma", 24, "cousin", ""),
    ("Riya Sharma", 19, "cousin", ""),
], language="Marwari", diet="veg")
add("Ramesh Agarwal family", "bride", [
    ("Ramesh Agarwal", 88, "nana", "vip;hearing_impaired"),
    ("Shanti Agarwal", 81, "nani", "vip"),
], language="Marwari", diet="veg")
# Joint family bigger than one table: exercises the split across adjacent tables
add("Pawan Agarwal joint family", "bride", [
    ("Pawan Agarwal", 58, "mama", ""), ("Lata Agarwal", 54, "mami", ""),
    ("Girish Agarwal", 55, "mama", ""), ("Hema Agarwal", 51, "mami", ""),
    ("Nikhil Agarwal", 31, "cousin", ""), ("Shruti Agarwal", 29, "cousin's wife", ""),
    ("Aadhya Agarwal", 1, "cousin's daughter", ""),
    ("Tanmay Agarwal", 26, "cousin", ""), ("Ishita Agarwal", 23, "cousin", ""),
    ("Pari Agarwal", 6, "cousin's daughter", ""), ("Krish Agarwal", 9, "cousin's son", ""),
    ("Vaibhav Agarwal", 34, "cousin", ""), ("Monika Agarwal", 32, "cousin's wife", ""),
], language="Marwari", diet="veg")
add("Bhanwar Lal Jain family", "bride", [
    ("Bhanwar Lal Jain", 77, "neighbour", "wheelchair"),
    ("Sushila Jain", 72, "neighbour", ""),
], language="Marwari", diet="jain")
add("Gita Devi Mathur family", "bride", [
    ("Gita Devi Mathur", 79, "bua dadi", ""),
    ("Alok Mathur", 50, "fufa", ""),
    ("Seema Mathur", 47, "bua", ""),
], language="Hindi", diet="veg")
add("Mohini Khandelwal family", "bride", [
    ("Mohini Khandelwal", 76, "family elder", "unwell"),
    ("Dinesh Khandelwal", 48, "mausa", ""),
    ("Rekha Khandelwal", 45, "mausi", ""),
    ("Anika Khandelwal", 14, "cousin", ""),
], language="Hindi", diet="veg")
add("Neha Joshi family", "bride", [
    ("Neha Joshi", 30, "cousin", ""), ("Varun Joshi", 33, "cousin's husband", ""),
    ("Myra Joshi", 0, "cousin's daughter", ""),
], language="Hindi", diet="veg")
add("Ankit Gupta family", "bride", [
    ("Ankit Gupta", 32, "cousin", ""), ("Pallavi Gupta", 29, "cousin's wife", ""),
    ("Vihaan Gupta", 1, "cousin's son", ""), ("Saanvi Gupta", 4, "cousin's daughter", ""),
], language="Hindi", diet="non-veg")
add("Meera Bansal family", "bride", [
    ("Meera Bansal", 28, "cousin", ""), ("Harsh Bansal", 31, "cousin's husband", ""),
    ("Avni Bansal", 0, "cousin's daughter", ""),
], language="English", diet="veg")

# Groom side (Lucknow)
add("Alok Verma family", "groom", [
    ("Alok Verma", 58, "father of the groom", "vip"),
    ("Meena Verma", 54, "mother of the groom", "vip"),
    ("Shiv Narayan Verma", 90, "dadaji", "vip;wheelchair"),
    ("Savitri Verma", 83, "dadi", "vip"),
], language="Hindi", diet="non-veg")
add("Vinod Verma family", "groom", [
    ("Vinod Verma", 55, "mama", ""), ("Asha Verma", 51, "mami", ""),
    ("Kunal Verma", 25, "cousin", ""),
], language="Awadhi", diet="non-veg")
add("Ram Prakash Srivastava family", "groom", [
    ("Ram Prakash Srivastava", 86, "nana", "vip;hearing_impaired"),
    ("Kaushalya Srivastava", 78, "nani", "vip"),
    ("Manoj Srivastava", 52, "mama", ""),
], language="Awadhi", diet="veg")
add("Hari Shankar Tandon family", "groom", [
    ("Hari Shankar Tandon", 80, "family elder", ""),
    ("Sanjay Tandon", 50, "chacha", ""), ("Neelam Tandon", 47, "chachi", ""),
], language="Hindi", diet="non-veg")
add("Pushpa Rastogi family", "groom", [
    ("Pushpa Rastogi", 75, "bua dadi", ""), ("Vivek Rastogi", 45, "fufa", ""),
    ("Shweta Rastogi", 42, "bua", ""), ("Dhruv Rastogi", 12, "cousin", ""),
], language="Awadhi", diet="veg")
add("Aditya Mishra family", "groom", [
    ("Aditya Mishra", 34, "cousin", "wheelchair"), ("Divya Mishra", 32, "cousin's wife", ""),
    ("Ayaan Mishra", 1, "cousin's son", ""),
], language="Hindi", diet="non-veg")
add("Saurabh Shukla family", "groom", [
    ("Saurabh Shukla", 29, "cousin", ""), ("Tanvi Shukla", 27, "cousin's wife", ""),
    ("Kiara Shukla", 0, "cousin's daughter", ""),
], language="Hindi", diet="veg")
# The 6 PM twist: RSVP pending, confirms on the day
add("Sanjay Kapoor family", "groom", [
    ("Sanjay Kapoor", 55, "family friend", ""), ("Ritu Kapoor", 52, "family friend", ""),
    ("Kabir Kapoor", 26, "family friend", ""), ("Tara Kapoor", 22, "family friend", ""),
    ("Dolly Kapoor", 72, "family friend", ""),
], rsvp="pending", language="Hindi", diet="non-veg")


# ---- Friend groups: each friend is their own household ----
def friends(side, group, relation, n, plus_ones=0):
    for i in range(n):
        male = rng.random() < 0.5
        first = rng.choice(MALE if male else FEMALE)
        name = f"{first} {rng.choice(FRIEND_SURNAMES)}"
        tags = f"group:{group}"
        party = 2 if i < plus_ones else 1
        add(f"{name} ({relation})", side, [(name, rng.randint(25, 32) if 'college' in group else rng.randint(26, 45),
                                           relation, tags, party)],
            language="English", diet=rng.choice(["veg", "non-veg"]), special=False)


friends("bride", "bride-college", "college friend", 9)
friends("groom", "groom-college", "college friend", 7)
friends("groom", "groom-office", "office colleague", 9, plus_ones=2)
friends("bride", "bride-office", "office colleague", 6)


# ---- Generic relatives, neighbours, family friends to reach ~400 rows ----
def generic(side):
    surnames = BRIDE_SURNAMES if side == "bride" else GROOM_SURNAMES
    surname = rng.choice(surnames)
    kind = rng.choices(["relative", "family friend", "neighbour", "father's colleague"], [6, 2, 2, 1])[0]
    head_rel = rng.choice(list(SPOUSE)) if kind == "relative" else kind
    head_age = rng.randint(40, 68)
    first = rng.choice(MALE)
    members = [(f"{first} {surname}", head_age, head_rel, "")]
    size = rng.choices([1, 2, 3, 4, 5, 6], [1, 3, 3, 4, 2, 1])[0]
    if size >= 2:
        members.append((f"{rng.choice(FEMALE)} {surname}", head_age - rng.randint(2, 6),
                        SPOUSE.get(head_rel, head_rel), ""))
    child_rel = "cousin" if kind == "relative" else kind
    for _ in range(size - 2):
        if rng.random() < 0.15 and head_age < 60:
            members.append((f"{rng.choice(MALE + FEMALE)} {surname}", rng.randint(66, 74), "family elder", ""))
        else:
            boy = rng.random() < 0.5
            members.append((f"{rng.choice(KID_M if boy else KID_F)} {surname}", rng.randint(2, 24), child_rel, ""))
    if side == "bride":
        lang = rng.choices(["Hindi", "Marwari", "English"], [5, 4, 1])[0]
        diet = "jain" if surname == "Jain" else rng.choices(["veg", "non-veg"], [7, 3])[0]
    else:
        lang = rng.choices(["Hindi", "Awadhi", "English"], [11, 6, 3])[0]
        diet = rng.choices(["veg", "non-veg"], [4, 6])[0]
    rsvp = rng.choices(["yes", "pending", "no"], [90, 6, 4])[0]
    add(f"{first} {surname} family", side, members, rsvp, lang, diet, special=False)


def row_count():
    return sum(len(h["members"]) for h in households)


i = 0
while row_count() < 420:
    generic("bride" if i % 2 == 0 else "groom")
    i += 1


def seats(h):
    return sum((m[4] if len(m) > 4 else 1) + ("wheelchair" in m[3]) for m in h["members"])


# A nearly full tent (98%), so a late family of 5 really forces a few moves.
SEAT_BUDGET = 393
confirmed = lambda: sum(seats(x) for x in households if x["rsvp"] == "yes")
for h in reversed(households):          # too many coming: decline from the end
    if confirmed() <= SEAT_BUDGET:
        break
    if not h["special"] and h["rsvp"] == "yes":
        h["rsvp"] = "no"
for h in households:                    # too few: some who declined are coming after all
    if not h["special"] and h["rsvp"] == "no" and confirmed() + seats(h) <= SEAT_BUDGET:
        h["rsvp"] = "yes"

# Unique household names
seen: dict[str, int] = {}
for h in households:
    seen[h["name"]] = seen.get(h["name"], 0) + 1
    if seen[h["name"]] > 1:
        h["name"] += f" ({seen[h['name']]})"

rows = []
for h in households:
    for m in h["members"]:
        name, age, rel, tags = m[:4]
        party = m[4] if len(m) > 4 else 1
        rows.append(dict(guest_id=f"G{len(rows) + 1:03d}", name=name, household=h["name"], side=h["side"],
                         age=age, relation=rel, phone="", tags=tags, dietary=h["diet"],
                         language=h["language"], rsvp=h["rsvp"], party_size=party))

with open(OUT / "seed_wedding.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, COLUMNS)
    w.writeheader()
    w.writerows(rows)

# ---- Venue: tented lawn 60 m x 40 m, stage at the north end ----
tables = []
for r in range(5):
    for c in range(8):
        tables.append(dict(id=f"T{len(tables) + 1}", label=str(len(tables) + 1),
                           x=round(8 + c * 6.3, 1), y=round(12 + r * 6.0, 1), capacity=10))
venue = dict(
    name="Shamiana lawn, winter tent", width=60, height=44, ramp_reach=3.5,
    tables=tables,
    features=[
        dict(kind="stage", label="Stage", x=22, y=1, w=16, h=5),
        dict(kind="speaker", label="Speaker", x=19, y=3),
        dict(kind="speaker", label="Speaker", x=41, y=3),
        dict(kind="heater", label="Heater 1", x=17.5, y=15),
        dict(kind="heater", label="Heater 2", x=42.5, y=15),
        dict(kind="heater", label="Heater 3", x=36.5, y=27),
        dict(kind="heater", label="Heater 4", x=11.2, y=27),
        dict(kind="heater", label="Heater 5", x=23.75, y=9),   # front rows: warm and close to the pheras
        dict(kind="entrance", label="Main entrance", x=30, y=44),
        dict(kind="entrance", label="Side entrance", x=60, y=36),
        dict(kind="buffet", label="Buffet", x=2, y=24, w=3, h=14),
        dict(kind="washroom", label="Washrooms", x=53, y=2, w=6, h=3),
        dict(kind="ramp", label="Ramp path", points=[[30, 44], [30, 8]]),
    ],
)
(OUT / "seed_venue.json").write_text(json.dumps(venue, indent=2) + "\n")

# ---- The three demo rules, already structured (what the parser should produce) ----
by_name = {r["name"]: r["guest_id"] for r in rows}
college = [r["guest_id"] for r in rows if "group:bride-college" in r["tags"]]
demo_rules = [
    dict(id="R1", type="keep_apart", guests=[by_name["Rakesh Sharma"], by_name["Vinod Verma"]], hard=True,
         strict=True, source_text="Sharma chacha aur Verma mama ko alag rakhna"),
    dict(id="R2", type="near_heater", guests=[by_name["Kamla Devi Sharma"]], hard=True,
         source_text="Dadi heater ke paas"),
    dict(id="R3", type="keep_together", guests=college, hard=True,
         source_text="keep all the college friends together"),
]
(OUT / "seed_rules.json").write_text(json.dumps(demo_rules, indent=2) + "\n")

if __name__ == "__main__":
    conf = [r for r in rows if r["rsvp"] == "yes"]
    tags = lambda t: sum(t in r["tags"].split(";") for r in rows)
    print(f"{len(rows)} guests, {len(households)} households, {len(conf)} confirmed, "
          f"{sum(int(r['party_size']) + ('wheelchair' in r['tags']) for r in conf)} seats needed of 400")
    print(f"elders 75+: {sum(r['age'] >= 75 for r in rows)}, infants: {sum(r['age'] <= 1 for r in rows)}, "
          f"wheelchair: {tags('wheelchair')}, hearing: {tags('hearing_impaired')}")

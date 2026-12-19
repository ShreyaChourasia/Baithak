from solver import Guest, Table, Venue, solve


def test_late_guest_lock_can_displace_a_frozen_household():
    venue = Venue([Table(str(i), 5 * i, 10, capacity=1) for i in range(9)], [])
    guests = [Guest(key, key, key) for key in ("original", "late")]

    # The only occupied table is outside the eight with the most space.
    plan = solve(guests, venue, previous={"original": "8"}, locks={"late": "8"})

    assert plan.status == "ok"
    assert plan.table_of["late"] == "8"
    assert plan.table_of["original"] != "8"

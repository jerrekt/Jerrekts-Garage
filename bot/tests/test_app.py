import json
import os
import sys
import time
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from nacl.signing import SigningKey

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

ADMIN, JASON, STRANGER = "111", "222", "333"


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    key = SigningKey.generate()
    monkeypatch.setenv("GARAGE_DB", str(tmp_path / "g.db"))
    monkeypatch.setenv("DISCORD_PUBLIC_KEY", key.verify_key.encode().hex())
    monkeypatch.setenv("DISCORD_USERS", f"{ADMIN}:Branden,{JASON}:Jason")
    monkeypatch.setenv("GARAGE_ADMIN_ID", ADMIN)
    monkeypatch.setenv("GARAGE_SITE_TOKEN", "tok")
    monkeypatch.setenv("GARAGE_KITS_PATH", str(Path(__file__).resolve().parents[2] / "data" / "kits.json"))
    monkeypatch.setenv("DISCORD_WEBHOOK_URL", "")
    cars = tmp_path / "cars.json"
    cars.write_text(json.dumps({"cars": {"e36": {"year": 1997, "model": "M3"}, "e46": {"year": 2001, "model": "330Ci", "tag": "drift"}}}))
    monkeypatch.setenv("GARAGE_CARS_PATH", str(cars))
    monkeypatch.setenv("GARAGE_ALLOWED_ORIGIN", "http://testserver")
    monkeypatch.setenv("DISCORD_CLIENT_ID", "app123")
    monkeypatch.setenv("DISCORD_CLIENT_SECRET", "shh")
    import app as mod
    mod.LIMITS.reset()
    mod._kits.update(data=None, at=0)
    mod._cars.update(data=None, at=0)
    yield mod, key


def signed(client, key, payload):
    body = json.dumps(payload).encode()
    ts = str(int(time.time()))
    sig = key.sign(ts.encode() + body).signature.hex()
    return client.post("/discord/interactions", content=body,
                       headers={"x-signature-ed25519": sig, "x-signature-timestamp": ts, "content-type": "application/json"})


def cmd(client, key, uid, sub, **opts):
    payload = {"type": 2, "member": {"user": {"id": uid}},
               "data": {"name": "garage", "options": [{"type": 1, "name": sub,
                        "options": [{"name": k, "value": v} for k, v in opts.items()]}]}}
    r = signed(client, key, payload)
    assert r.status_code == 200, r.text
    return r.json()["data"]["content"]


def test_signature_required(env):
    mod, key = env
    c = TestClient(mod.app)
    r = c.post("/discord/interactions", content=b"{}", headers={"x-signature-ed25519": "00", "x-signature-timestamp": "1"})
    assert r.status_code == 401
    assert signed(c, key, {"type": 1}).json() == {"type": 1}


def test_stranger_is_refused(env):
    mod, key = env
    c = TestClient(mod.app)
    assert "not on the garage list" in cmd(c, key, STRANGER, "cars")


def test_admin_car_is_active_and_friend_car_pending(env):
    mod, key = env
    c = TestClient(mod.app)
    out = cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", year=1997, miles=193500)
    assert "Added `e36`" in out and "pending" not in out
    out = cmd(c, key, JASON, "addcar", name="2008 Civic Si", chassis="civic", miles=112000)
    assert "pending" in out
    assert "civic" in cmd(c, key, JASON, "cars")
    assert "pending" in cmd(c, key, ADMIN, "cars")
    assert "now active" in cmd(c, key, ADMIN, "approve", car="civic")
    assert "Only" in cmd(c, key, JASON, "approve", car="civic")


def test_friend_cannot_see_or_touch_other_cars(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", miles=193500)
    assert "No car called e36" in cmd(c, key, JASON, "odo", car="e36", miles=1)
    assert "No car called e36" in cmd(c, key, JASON, "due", car="e36")
    assert "No car called e36" in cmd(c, key, JASON, "remove", car="e36")
    assert "e36" not in cmd(c, key, JASON, "cars")


def test_log_and_due(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", miles=193500)
    out = cmd(c, key, ADMIN, "log", car="e36", job="Oil change 5W-40", miles=193500, date="2025-07-01")
    assert "Logged Oil change 5W-40" in out and "engine" in out
    due = cmd(c, key, ADMIN, "due", car="e36")
    assert "Oil change" in due and ("Overdue" in due or "Due soon" in due or "OK" in due)
    assert "Brake fluid" in due and "No record" in due
    # time rule: 12 months from 2025-07 is overdue by now
    with mod.db() as con:
        items = {d["job"]: d for d in mod.due_list(con, "e36", today=date(2026, 11, 5))}
    assert items["Oil change"]["status"] == "overdue"
    assert "mi left" in items["Oil change"]["text"]
    assert items["Brake fluid"]["status"] == "unknown"


def test_odometer_lower_is_kept_but_flagged(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="E90", chassis="e90", miles=163500)
    out = cmd(c, key, ADMIN, "odo", car="e90", miles=160000)
    assert "Lower than the last reading" in out


def test_parts_kit(env):
    mod, key = env
    c = TestClient(mod.app)
    out = cmd(c, key, JASON, "parts", job="valve-cover")
    assert "11120034108KT" in out and "fcpeuro.com" in out
    assert "No kit called" in cmd(c, key, JASON, "parts", job="nope")


def test_public_export_hides_everything_not_public(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", miles=193500)
    cmd(c, key, JASON, "addcar", name="2008 Civic Si", chassis="civic", miles=112000)
    cmd(c, key, ADMIN, "approve", car="civic")
    assert c.get("/api/public").json()["cars"] == []
    cmd(c, key, ADMIN, "public", car="e36", show=True)
    pub = c.get("/api/public").json()["cars"]
    assert [x["id"] for x in pub] == ["e36"]
    assert "owner" not in pub[0]
    assert "Only" in cmd(c, key, JASON, "public", car="civic", show=True)


def signin(c, mod, uid, name):
    c.cookies.set(mod.SESSION_COOKIE, mod._sign({"uid": uid, "name": name}, 3600))


def act(c, **o):
    return c.post("/api/act", json=o, headers={"x-garage-web": "1", "origin": "http://testserver"})


def test_site_needs_sign_in_and_scopes_by_user(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36")
    cmd(c, key, JASON, "addcar", name="Civic", chassis="civic")
    assert c.get("/api/me").json() == {"signed_in": False, "login": True}
    assert act(c, action="log", car="e36", job="x").status_code == 401
    signin(c, mod, JASON, "jason")
    mine = c.get("/api/me").json()
    assert mine["known"] and [x["id"] for x in mine["cars"]] == ["civic"] and mine["admin"] is False
    assert act(c, action="log", car="e36", job="Oil change").status_code == 404
    assert act(c, action="approve", car="civic").status_code == 403
    signin(c, mod, ADMIN, "whatever")
    all_ = c.get("/api/me").json()
    assert sorted(x["id"] for x in all_["cars"]) == ["civic", "e36"] and all_["admin"] is True and all_["user"]["name"] == "Branden"
    assert act(c, action="approve", car="civic").json()["car"]["status"] == "active"
    assert act(c, action="log", car="e36", job="Oil change 5W-40", miles=193600).json()["system"] == "engine"
    assert act(c, action="public", car="e36", show=True).json()["public"] is True
    assert c.get("/api/public").json()["cars"][0]["id"] == "e36"


def test_site_writes_need_our_header_and_origin(env):
    mod, key = env
    c = TestClient(mod.app)
    signin(c, mod, ADMIN, "b")
    assert c.post("/api/act", json={"action": "addcar", "name": "x"}).status_code == 403
    assert c.post("/api/act", json={"action": "addcar", "name": "x"}, headers={"x-garage-web": "1", "origin": "https://evil.example"}).status_code == 403
    bad = mod._sign({"uid": ADMIN, "name": "b"}, 3600)[:-2] + "zz"
    c.cookies.set(mod.SESSION_COOKIE, bad)
    assert c.get("/api/me").json()["signed_in"] is False


def test_stranger_may_add_one_car_then_is_known(env):
    mod, key = env
    c = TestClient(mod.app)
    signin(c, mod, STRANGER, "newguy")
    me = c.get("/api/me").json()
    assert me["signed_in"] and me["known"] is False and me["user"]["name"] == "newguy"
    assert act(c, action="log", car="e36", job="x").status_code == 403
    r = act(c, action="addcar", name="2008 Civic Si", chassis="civic", miles=112000)
    assert r.status_code == 200 and r.json()["car"]["status"] == "pending"
    assert act(c, action="addcar", name="Another").status_code == 403
    me = c.get("/api/me").json()
    assert me["known"] and me["cars"][0]["id"] == "civic" and me["user"]["name"] == "newguy"
    # now the slash commands work for them too, on their own car only
    assert "civic" in cmd(c, key, STRANGER, "cars")
    assert "No car called e36" in cmd(c, key, STRANGER, "due", car="e36")
    assert "not on the garage list" in cmd(c, key, "444", "cars")


def test_oauth_login_redirect_and_bad_callback(env):
    mod, key = env
    c = TestClient(mod.app, follow_redirects=False)
    r = c.get("/auth/login")
    assert r.status_code == 302 and "discord.com/oauth2/authorize" in r.headers["location"] and "scope=identify" in r.headers["location"]
    assert mod.STATE_COOKIE in r.cookies
    r = c.get("/auth/callback?code=abc&state=wrong")
    assert r.status_code == 302 and r.headers["location"].endswith("signin=failed")
    r = c.post("/auth/logout", headers={"x-garage-web": "1"})
    assert r.status_code == 200


def test_remove_deletes_log(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, JASON, "addcar", name="Civic", chassis="civic", miles=1000)
    cmd(c, key, JASON, "log", car="civic", job="Oil change", miles=1000)
    assert "Removed `civic`" in cmd(c, key, JASON, "remove", car="civic")
    with mod.db() as con:
        assert con.execute("SELECT count(*) FROM visits").fetchone()[0] == 0
        assert con.execute("SELECT count(*) FROM jobs").fetchone()[0] == 0


# ---------- cars.json (year, model, tag of the admin's own cars) ----------

def test_admin_car_gets_model_tag_and_year_fallback(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="E36")           # no year in the database
    cmd(c, key, ADMIN, "addcar", name="BMW E46", chassis="e46", year=2002)    # the database year wins
    cmd(c, key, ADMIN, "addcar", name="Truck", chassis="truck")               # not in the file
    for cid in ("e36", "e46", "truck"):
        cmd(c, key, ADMIN, "public", car=cid, show=True)
    pub = {x["id"]: x for x in c.get("/api/public").json()["cars"]}
    assert (pub["e36"]["year"], pub["e36"]["model"]) == (1997, "M3") and "tag" not in pub["e36"]
    assert (pub["e46"]["year"], pub["e46"]["model"], pub["e46"]["tag"]) == (2002, "330Ci", "drift")
    assert pub["truck"]["year"] is None and "model" not in pub["truck"] and "tag" not in pub["truck"]
    assert all("owner" not in x for x in pub.values())
    signin(c, mod, ADMIN, "b")
    me = {x["id"]: x for x in c.get("/api/me").json()["cars"]}
    assert me["e36"]["model"] == "M3" and me["e36"]["year"] == 1997 and me["e46"]["tag"] == "drift"


def test_friend_car_with_same_chassis_gets_no_facts(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, JASON, "addcar", name="My E46", chassis="e46")
    cmd(c, key, ADMIN, "approve", car="e46")
    cmd(c, key, ADMIN, "public", car="e46", show=True)
    pub = c.get("/api/public").json()["cars"][0]
    assert pub["id"] == "e46" and pub["year"] is None and "model" not in pub and "tag" not in pub
    for uid in (JASON, ADMIN):   # not in the owner's view, and not in the admin's view of a friend's car
        signin(c, mod, uid, "x")
        car = c.get("/api/me").json()["cars"][0]
        assert car["year"] is None and "model" not in car and "tag" not in car


@pytest.mark.parametrize("content", [None, "{not json", "[]", '{"cars": []}', '{"cars": {"e36": "M3", "e46": {"year": "2001", "model": 5}}}'])
def test_missing_or_broken_cars_file_is_fine(env, tmp_path, monkeypatch, content):
    mod, key = env
    path = tmp_path / "other.json"
    if content is not None:
        path.write_text(content)
    monkeypatch.setenv("GARAGE_CARS_PATH", str(path))
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36")
    cmd(c, key, ADMIN, "addcar", name="BMW E46", chassis="e46")
    cmd(c, key, ADMIN, "public", car="e36", show=True)
    r = c.get("/api/public")
    assert r.status_code == 200
    car = r.json()["cars"][0]
    assert car["year"] is None and "model" not in car and "tag" not in car
    signin(c, mod, ADMIN, "b")
    assert c.get("/api/me").status_code == 200


def test_default_cars_path_is_the_repo_file(env, monkeypatch):
    mod, key = env
    monkeypatch.delenv("GARAGE_CARS_PATH")
    want = json.loads((Path(__file__).resolve().parents[2] / "data" / "cars.json").read_text())["cars"]
    assert mod.load_cars() == want


# ---------- bugs fixed ----------

def test_state_cookie_is_not_a_session(env):
    """Anyone gets a signed state cookie from /auth/login; it must not count as signed in."""
    mod, key = env
    c = TestClient(mod.app, follow_redirects=False)
    state = c.get("/auth/login").cookies[mod.STATE_COOKIE]
    c.cookies.clear()
    c.cookies.set(mod.SESSION_COOKIE, state)
    assert c.get("/api/me").json() == {"signed_in": False, "login": True}
    assert act(c, action="addcar", name="Ghost").status_code == 401
    with mod.db() as con:
        assert con.execute("SELECT count(*) FROM cars").fetchone()[0] == 0


def test_callback_needs_a_real_state(env):
    mod, key = env
    c = TestClient(mod.app, follow_redirects=False)
    # a session token has no state in it: an empty state must not match it
    c.cookies.set(mod.STATE_COOKIE, mod._sign({"uid": JASON, "name": "j"}, 600))
    r = c.get("/auth/callback?code=abc&state=")
    assert r.status_code == 302 and r.headers["location"].endswith("signin=failed")
    # a non-ASCII state is a failed sign-in, not a server error
    c.cookies.set(mod.STATE_COOKIE, mod._sign({"s": "abc"}, 600))
    r = c.get("/auth/callback?code=abc&state=%C3%A9")
    assert r.status_code == 302 and r.headers["location"].endswith("signin=failed")


def test_bad_year_is_refused_not_a_crash(env):
    mod, key = env
    c = TestClient(mod.app)
    signin(c, mod, ADMIN, "b")
    for bad in ("abc", [1], 99999, 10 ** 30, 1.5):
        assert act(c, action="addcar", name="X", year=bad).status_code == 400, bad
    r = act(c, action="addcar", name="Y", year="2008")
    assert r.status_code == 200 and r.json()["car"]["year"] == 2008
    assert act(c, action="addcar", name="Z", year="").json()["car"]["year"] is None
    assert act(c, action="addcar", name="Blank chassis", chassis="   ").json()["car"]["id"] == "blank-chassis"


def test_dates_are_normalised_and_not_in_the_future(env):
    mod, key = env
    assert mod.parse_date("2025-7") == "2025-07"
    assert mod.parse_date("2025-7-4") == "2025-07-04"
    assert mod.parse_date("") == date.today().isoformat()
    for bad in ("9999-12-31", "2999-01", "07/04/2025", "2025-13"):
        with pytest.raises(mod.HTTPException):
            mod.parse_date(bad)
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", miles=1000)
    assert "future" in cmd(c, key, ADMIN, "log", car="e36", job="Brake fluid", date="9999-12-31")
    assert "future" in cmd(c, key, ADMIN, "odo", car="e36", miles=2000, date="9999-12-31")


def test_far_future_date_in_the_database_does_not_break_the_api(env):
    """A date like that used to overflow the due math and take /api/me and /api/public down."""
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", miles=1000)
    cmd(c, key, ADMIN, "public", car="e36", show=True)
    with mod.db() as con:
        cur = con.execute("INSERT INTO visits(car_id, on_date, miles, raw, created_by, via, at) VALUES('e36','9999-12-31',1000,'x','x','import',0)")
        con.execute("INSERT INTO jobs(visit_id, name) VALUES(?, 'Brake fluid flush')", (cur.lastrowid,))
    r = c.get("/api/public")
    assert r.status_code == 200
    assert {d["job"]: d for d in r.json()["cars"][0]["due"]}["Brake fluid"]["status"] == "ok"


def test_year_only_date_counts_for_the_time_rule(env):
    mod, key = env
    assert mod._d("2019") == date(2019, 1, 1) and mod._d("2019-06") == date(2019, 6, 1) and mod._d("2019-06-15") == date(2019, 6, 15)
    assert mod._d("") is None and mod._d(None) is None and mod._d("soon") is None


def test_next_due_names_the_right_plan(env):
    """'Brake pads' used to report the Brake fluid plan (first word 'brake'), and jobs like
    'Air filter' found nothing."""
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36", miles=100000)
    cmd(c, key, ADMIN, "log", car="e36", job="Brake fluid flush", miles=90000, date="2020-01-01")   # long overdue
    out = cmd(c, key, ADMIN, "log", car="e36", job="Brake pads front", miles=100000)
    assert "Next: 30,000 mi left" in out and "months over" not in out
    assert "Next: 15,000 mi left" in cmd(c, key, ADMIN, "log", car="e36", job="Engine air filter", miles=100000)
    assert "Next:" not in cmd(c, key, ADMIN, "log", car="e36", job="Brake caliper rebuild", miles=100000)


def test_backdated_work_without_miles_does_not_take_todays_mileage(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36")
    cmd(c, key, ADMIN, "odo", car="e36", miles=90000, date="2024-01-10")
    cmd(c, key, ADMIN, "odo", car="e36", miles=100000, date="2025-06-01")
    # done between the two readings: the mileage known then, not today's
    assert "at 90,000 mi" in cmd(c, key, ADMIN, "log", car="e36", job="Spark plugs", date="2024-03-01")
    # before any reading: unknown
    assert "no mileage" in cmd(c, key, ADMIN, "log", car="e36", job="Alignment", date="2023-05")
    # dated today: the current reading, as before
    assert "at 100,000 mi" in cmd(c, key, ADMIN, "log", car="e36", job="Oil change")
    with mod.db() as con:
        # none of these was a reading: the odometer history is still just the two
        assert [r[0] for r in con.execute("SELECT miles FROM odometer ORDER BY miles")] == [90000, 100000]
        assert mod.current_miles(con, "e36") == (100000, "2025-06-01")
        items = {d["job"]: d for d in mod.due_list(con, "e36")}
    assert "20,000 mi left" in items["Spark plugs"]["text"]


def test_visit_without_miles_is_ordered_by_its_date(env):
    """A recent visit with no mileage used to sort below everything, so the due list kept
    counting from an older visit and the log showed it at the bottom."""
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36")
    cmd(c, key, ADMIN, "log", car="e36", job="Coolant flush", miles=50000, date="2020-01-01")
    cmd(c, key, ADMIN, "log", car="e36", job="Tires", miles=80000, date="2024-01-01")
    with mod.db() as con:   # as the importer writes a visit that has a date but no mileage
        cur = con.execute("INSERT INTO visits(car_id, on_date, miles, raw, created_by, via, at) VALUES('e36','2025-02',NULL,'x','x','import',0)")
        con.execute("INSERT INTO jobs(visit_id, name) VALUES(?, 'Coolant flush')", (cur.lastrowid,))
        cur = con.execute("INSERT INTO visits(car_id, on_date, miles, raw, created_by, via, at) VALUES('e36',NULL,NULL,'y','x','import',0)")
        con.execute("INSERT INTO jobs(visit_id, name) VALUES(?, 'Radiator')", (cur.lastrowid,))
        items = {d["job"]: d for d in mod.due_list(con, "e36", today=date(2025, 6, 1))}
        full = mod.car_full(con, con.execute("SELECT * FROM cars WHERE id='e36'").fetchone())
    assert items["Coolant"]["last"] == {"date": "2025-02", "miles": None}
    assert items["Coolant"]["status"] == "ok"   # 24 months from 2025-02, not from 2020
    assert [(v["date"], v["miles"]) for v in full["visits"]] == [("2025-02", None), ("2024-01-01", 80000), ("2020-01-01", 50000), (None, None)]


def test_pace_uses_the_later_date_when_miles_repeat(env):
    mod, key = env
    c = TestClient(mod.app)
    cmd(c, key, ADMIN, "addcar", name="BMW E36 M3", chassis="e36")
    cmd(c, key, ADMIN, "odo", car="e36", miles=10000, date="2025-01-01")
    cmd(c, key, ADMIN, "odo", car="e36", miles=13650, date="2025-07-01")
    cmd(c, key, ADMIN, "odo", car="e36", miles=13650, date="2026-01-01")   # the car sat: same miles, later date
    with mod.db() as con:
        pc = mod.pace(con, "e36", today=date(2026, 1, 11))
    assert pc == {"miles_per_day": 10.0, "from": "2025-01-01", "to": "2026-01-01", "stale_days": 10}

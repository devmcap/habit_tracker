import datetime as dt
from contextlib import contextmanager

from app import models
from app.db import get_db
from app.main import app
from app.security import hash_password
from tests.conftest import PASSWORD, register

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 64


def upload(client, data: bytes, content_type: str = "image/png", name: str = "a.png"):
    return client.put("/me/avatar", files={"file": (name, data, content_type)})


# ---------- Profile ----------


def test_update_profile(client):
    response = client.patch(
        "/me",
        json={
            "display_name": " Ana B ",
            "username": "@Ana_B",
            "bio": "Learning one habit at a time",
            "timezone": "America/New_York",
            "reminder_enabled": True,
            "reminder_time": "21:30",
            "week_starts_on": 6,
        },
    )
    assert response.status_code == 200, response.text
    me = response.json()
    assert me["display_name"] == "Ana B"
    assert me["username"] == "ana_b"
    assert me["timezone"] == "America/New_York"
    assert me["reminder_enabled"] is True and me["reminder_time"] == "21:30:00"
    assert me["week_starts_on"] == 6

    cleared = client.patch("/me", json={"username": ""}).json()
    assert cleared["username"] is None


def test_profile_validation(client, make_client):
    for body in [
        {"timezone": "Mars/Olympus"},
        {"timezone": "../../etc"},
        {"week_starts_on": 3},
        {"username": "no spaces"},
        {"username": "ab"},
        {"display_name": ""},
        {"display_name": None},
        {"bio": "x" * 161},
    ]:
        assert client.patch("/me", json=body).status_code == 422, body

    client.patch("/me", json={"username": "taken"})
    other = make_client()
    register(other, "bob@example.com")
    assert other.patch("/me", json={"username": "TAKEN"}).status_code == 409


def test_today_follows_user_timezone(client):
    # Kiritimati is UTC+14 and Pago Pago UTC-11 (25 h apart): their dates always differ.
    ahead = client.patch("/me", json={"timezone": "Pacific/Kiritimati"})
    assert ahead.status_code == 200
    ahead_day = dt.date.fromisoformat(client.get("/today").json()["date"])
    client.patch("/me", json={"timezone": "Pacific/Pago_Pago"})
    behind_day = dt.date.fromisoformat(client.get("/today").json()["date"])
    assert (ahead_day - behind_day).days in (1, 2)


# ---------- Avatar ----------


def test_avatar_upload_validation(client, upload_dir):
    # Content-type says PNG but the bytes are a GIF: rejected by magic bytes.
    assert upload(client, b"GIF89a" + b"\x00" * 64).status_code == 415
    assert upload(client, b"<svg></svg>", "image/svg+xml", "a.svg").status_code == 415
    too_big = b"\x89PNG\r\n\x1a\n" + b"\x00" * (2 * 1024 * 1024)
    assert upload(client, too_big).status_code == 413
    assert client.get("/me").json()["avatar_url"] is None

    for data in (JPEG, WEBP, PNG):
        response = upload(client, data, "application/octet-stream", "blob")
        assert response.status_code == 200, response.text
    url = client.get("/me").json()["avatar_url"]
    assert url.startswith("/uploads/avatars/") and url.endswith(".png")

    # Only the latest file is kept on disk.
    assert len(list((upload_dir / "avatars").iterdir())) == 1

    served = client.get(url)
    assert served.status_code == 200
    assert served.headers["content-type"] == "image/png"
    assert served.content == PNG

    removed = client.delete("/me/avatar")
    assert removed.status_code == 200 and removed.json()["avatar_url"] is None
    assert list((upload_dir / "avatars").iterdir()) == []
    assert client.get(url).status_code == 404


def test_avatar_path_traversal_is_404(client):
    assert client.get("/uploads/avatars/..%2F..%2Fapp%2Fmain.py").status_code == 404
    assert client.get("/uploads/avatars/nope.png").status_code == 404


# ---------- Credentials and sessions ----------


def test_change_email(client, make_client):
    other = make_client()
    register(other, "bob@example.com")

    bad = client.post("/me/email", json={"new_email": "new@example.com", "current_password": "wrong-pass"})
    assert bad.status_code == 400
    taken = client.post("/me/email", json={"new_email": "BOB@example.com", "current_password": PASSWORD})
    assert taken.status_code == 409
    ok = client.post("/me/email", json={"new_email": "New@Example.com", "current_password": PASSWORD})
    assert ok.status_code == 200 and ok.json()["email"] == "new@example.com"

    fresh = make_client()
    assert fresh.post("/auth/login", json={"email": "new@example.com", "password": PASSWORD}).status_code == 200


def test_password_change_invalidates_other_sessions(client, make_client):
    legacy_password = "old-pass"
    with contextmanager(app.dependency_overrides[get_db])() as db:
        user = db.query(models.User).filter_by(email="ana@example.com").one()
        user.password_hash = hash_password(legacy_password)
        db.commit()

    laptop = make_client()
    assert laptop.post("/auth/login", json={"email": "ana@example.com", "password": legacy_password}).status_code == 200
    sessions = client.get("/me/sessions").json()
    assert len(sessions) == 2 and sum(s["current"] for s in sessions) == 1

    wrong = client.post("/me/password", json={"current_password": "wrong-pass", "new_password": "new-password-1"})
    assert wrong.status_code == 400
    short = client.post("/me/password", json={"current_password": legacy_password, "new_password": "a" * 11})
    assert short.status_code == 422

    changed = client.post("/me/password", json={"current_password": legacy_password, "new_password": "new-password"})
    assert changed.status_code == 204
    assert client.get("/me").status_code == 200  # this session survives
    assert laptop.get("/me").status_code == 401  # the other one is gone
    assert len(client.get("/me/sessions").json()) == 1

    fresh = make_client()
    assert fresh.post("/auth/login", json={"email": "ana@example.com", "password": legacy_password}).status_code == 401
    assert fresh.post("/auth/login", json={"email": "ana@example.com", "password": "new-password"}).status_code == 200


def test_revoke_sessions(client, make_client):
    phone = make_client()
    phone.post("/auth/login", json={"email": "ana@example.com", "password": PASSWORD})
    tablet = make_client()
    tablet.post("/auth/login", json={"email": "ana@example.com", "password": PASSWORD})

    other_user = make_client()
    register(other_user, "bob@example.com")

    sessions = client.get("/me/sessions").json()
    assert len(sessions) == 3
    phone_id = next(s["id"] for s in phone.get("/me/sessions").json() if s["current"])

    # Someone else's session id is not found.
    assert other_user.delete(f"/me/sessions/{phone_id}").status_code == 404
    assert client.delete(f"/me/sessions/{phone_id}").status_code == 204
    assert phone.get("/me").status_code == 401

    assert client.post("/me/sessions/revoke-others").status_code == 204
    assert tablet.get("/me").status_code == 401
    assert client.get("/me").status_code == 200
    assert other_user.get("/me").status_code == 200


def test_expired_session_is_rejected(client):
    session_factory = app.dependency_overrides[get_db]
    db = next(session_factory())
    for s in db.query(models.UserSession):
        s.expires_at = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)
    db.commit()
    assert client.get("/me").status_code == 401


# ---------- Stats and export ----------


def test_stats(client):
    habit = client.post("/habits", json={"name": "Read", "weekdays": [0, 1, 2, 3, 4, 5, 6], "difficulty": "easy"}).json()
    client.post("/habits", json={"name": "Old", "weekdays": [0], "difficulty": "easy"})
    old_id = client.get("/habits").json()[1]["id"]
    client.delete(f"/habits/{old_id}")
    today = dt.date.fromisoformat(client.get("/today").json()["date"])
    yesterday = today - dt.timedelta(days=1)
    for day in (yesterday, today):
        client.post(f"/habits/{habit['id']}/completions", json={"date": day.isoformat()})
    task = client.post("/tasks", json={"name": "Call", "difficulty": "medium"}).json()
    client.patch(f"/tasks/{task['id']}", json={"done": True})

    stats = client.get("/me/stats").json()
    assert stats["habits_active"] == 1 and stats["habits_archived"] == 1
    assert stats["tasks_done"] == 1
    assert stats["total_completions"] == 2
    assert stats["best_streak_ever"] == {"habit_name": "Read", "length": 2}
    assert stats["perfect_days"] >= 1
    assert stats["total_points"] == client.get("/today").json()["total_points"]
    activity = stats["activity"]
    assert len(activity) == 365
    assert activity[-1]["date"] == today.isoformat()
    assert activity[-1]["count"] == 2  # habit + task
    assert activity[-2] == {"date": yesterday.isoformat(), "count": 1}


def test_stats_empty_account(client):
    stats = client.get("/me/stats").json()
    assert stats["best_streak_ever"] is None
    assert stats["total_points"] == 0 and stats["perfect_days"] == 0
    assert all(day["count"] == 0 for day in stats["activity"])


def test_monthly_activity_counts_local_dates_and_habit_points(client, make_client):
    other = make_client()
    other_user = register(other, "other@example.com")
    user_id = client.get("/me").json()["id"]
    with contextmanager(app.dependency_overrides[get_db])() as db:
        db.get(models.User, user_id).timezone = "America/Los_Angeles"
        active_from = dt.datetime(2024, 1, 1, tzinfo=dt.timezone.utc)
        archived_at = dt.datetime(2024, 3, 5, tzinfo=dt.timezone.utc)
        read = models.Habit(
            user_id=user_id, name="Read", weekdays=list(range(7)), difficulty="easy",
            created_at=active_from, archived_at=archived_at,
        )
        run = models.Habit(
            user_id=user_id, name="Run", weekdays=list(range(7)), difficulty="hard", created_at=active_from,
        )
        foreign = models.Habit(user_id=other_user["id"], name="Foreign", weekdays=[3], difficulty="hard")
        db.add_all([read, run, foreign])
        db.flush()
        db.add_all([
            models.Completion(habit_id=read.id, completed_on=dt.date(2024, 1, 31)),
            models.Completion(habit_id=read.id, completed_on=dt.date(2024, 2, 1)),
            models.Completion(habit_id=read.id, completed_on=dt.date(2024, 2, 29)),
            models.Completion(
                habit_id=run.id, completed_on=dt.date(2024, 2, 29),
                created_at=dt.datetime(2024, 3, 1, 3, tzinfo=dt.timezone.utc),
            ),
            models.Completion(habit_id=run.id, completed_on=dt.date(2024, 3, 1)),
            models.Completion(habit_id=foreign.id, completed_on=dt.date(2024, 2, 29)),
            models.Completion(habit_id=foreign.id, completed_on=dt.date(2023, 12, 31)),
            models.Task(
                user_id=user_id, name="Call", difficulty="hard",
                completed_at=dt.datetime(2024, 2, 29, 20, tzinfo=dt.timezone.utc),
            ),
        ])
        read_id, run_id = read.id, run.id
        db.commit()

    response = client.get("/me/activity/monthly", params={"month": "2024-02"})
    assert response.status_code == 200
    result = response.json()
    assert result["month"] == "2024-02"
    assert result["first_month"] == "2024-01"
    habits = sorted(result["habits"], key=lambda h: h["id"])
    assert [{key: value for key, value in habit.items() if key != "daily_points"} for habit in habits] == [
        {"id": read_id, "name": "Read", "count": 2, "points": 10},
        {"id": run_id, "name": "Run", "count": 1, "points": 20},
    ]
    dates = [f"2024-02-{day:02d}" for day in range(1, 30)]
    for habit, points in zip(habits, [[5] * 28 + [10], [0] * 28 + [20]], strict=True):
        assert habit["daily_points"] == [
            {"date": date, "points": total} for date, total in zip(dates, points, strict=True)
        ]


def test_monthly_activity_stops_at_local_today(client, monkeypatch):
    monkeypatch.setattr("app.routers.me.user_today", lambda user: dt.date(2024, 2, 2))
    user_id = client.get("/me").json()["id"]
    with contextmanager(app.dependency_overrides[get_db])() as db:
        habit = models.Habit(user_id=user_id, name="Read", weekdays=list(range(7)), difficulty="easy")
        db.add(habit)
        db.flush()
        db.add_all([
            models.Completion(habit_id=habit.id, completed_on=dt.date(2024, 2, 2)),
            models.Completion(habit_id=habit.id, completed_on=dt.date(2024, 2, 3)),
            models.Completion(habit_id=habit.id, completed_on=dt.date(2024, 3, 1)),
        ])
        db.commit()
        habit_id = habit.id

    path = "/me/activity/monthly"
    response = client.get(path)
    assert response.status_code == 200
    result = response.json()
    assert result["month"] == result["last_month"] == "2024-02"
    assert result["habits"] == [{
        "id": habit_id, "name": "Read", "count": 1, "points": 5,
        "daily_points": [
            {"date": "2024-02-01", "points": 0},
            {"date": "2024-02-02", "points": 5},
        ],
    }]
    assert client.get(path, params={"month": "2024-03"}).json()["habits"] == []


def test_monthly_activity_default_empty_validation_and_auth(client, anon_client):
    path = "/me/activity/monthly"
    assert anon_client.get(path).status_code == 401
    today = client.get("/today").json()["date"]
    response = client.get(path)
    assert response.status_code == 200
    assert response.json()["month"] == today[:7]
    assert response.json()["habits"] == []
    for month in ("2024-13", "2024-2", "0000-01", "2024-02-01"):
        assert client.get(path, params={"month": month}).status_code == 422


def test_export(client):
    habit = client.post("/habits", json={"name": "Read", "weekdays": [1], "difficulty": "hard"}).json()
    client.post("/tasks", json={"name": "Call", "difficulty": "easy"})
    today = client.get("/today").json()["date"]
    client.post(f"/habits/{habit['id']}/completions", json={"date": today})

    response = client.get("/me/export")
    assert response.status_code == 200
    assert response.headers["content-disposition"].startswith('attachment; filename="habit-tracker-export-')
    data = response.json()
    assert data["profile"]["email"] == "ana@example.com"
    assert "password_hash" not in data["profile"]
    assert data["habits"][0]["completions"] == [today]
    assert data["tasks"][0]["name"] == "Call"


# ---------- Deletion ----------


def test_delete_account(client, make_client, upload_dir):
    other = make_client()
    register(other, "bob@example.com")
    other.post("/habits", json={"name": "Bob's", "weekdays": [0], "difficulty": "easy"})

    habit = client.post("/habits", json={"name": "Read", "weekdays": [0, 1, 2, 3, 4, 5, 6], "difficulty": "easy"}).json()
    today = client.get("/today").json()["date"]
    client.post(f"/habits/{habit['id']}/completions", json={"date": today})
    client.post("/tasks", json={"name": "Call", "difficulty": "easy"})
    upload(client, PNG)
    assert len(list((upload_dir / "avatars").iterdir())) == 1

    assert client.request("DELETE", "/me", json={"password": "wrong-pass"}).status_code == 400
    assert client.request("DELETE", "/me", json={"password": PASSWORD}).status_code == 204
    assert client.get("/me").status_code == 401
    assert list((upload_dir / "avatars").iterdir()) == []

    db = next(app.dependency_overrides[get_db]())
    assert db.query(models.User).count() == 1
    assert db.query(models.Habit).count() == 1  # only Bob's
    assert db.query(models.Completion).count() == 0
    assert db.query(models.Task).count() == 0
    assert db.query(models.UserSession).count() == 1

    login = make_client().post("/auth/login", json={"email": "ana@example.com", "password": PASSWORD})
    assert login.status_code == 401
    # The email can be registered again.
    register(make_client(), "ana@example.com")

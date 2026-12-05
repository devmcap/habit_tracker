import datetime as dt
from zoneinfo import ZoneInfo

TODAY = dt.date(2026, 12, 9)  # Wednesday
YESTERDAY = TODAY - dt.timedelta(days=1)


def madrid_today() -> dt.date:
    """New users default to Europe/Madrid, so that is what "today" means for them."""
    return dt.datetime.now(ZoneInfo("Europe/Madrid")).date()


def create_habit(client, **overrides):
    body = {"name": "Read", "weekdays": [0, 1, 2, 3, 4, 5, 6], "difficulty": "medium"} | overrides
    response = client.post("/habits", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_create_and_list_habit(client):
    habit = create_habit(client, weekdays=[4, 0, 0], difficulty="hard")
    assert habit["weekdays"] == [0, 4]
    assert habit["points"] == 20
    assert habit["archived"] is False
    assert habit["current_streak"] == 0 and habit["best_streak"] == 0
    assert set(habit) == {
        "id", "name", "weekdays", "difficulty", "points", "archived",
        "created_at", "current_streak", "best_streak",
    }
    assert client.get("/habits").json() == [habit]


def test_habit_validation(client):
    for body in [
        {"name": "  ", "weekdays": [0], "difficulty": "easy"},
        {"name": "x", "weekdays": [], "difficulty": "easy"},
        {"name": "x", "weekdays": [7], "difficulty": "easy"},
        {"name": "x", "weekdays": [0], "difficulty": "extreme"},
    ]:
        assert client.post("/habits", json=body).status_code == 422


def test_patch_and_archive_habit(client):
    habit = create_habit(client)
    patched = client.patch(f"/habits/{habit['id']}", json={"name": "Read more", "weekdays": [1]})
    assert patched.status_code == 200
    assert patched.json()["name"] == "Read more" and patched.json()["weekdays"] == [1]

    assert client.delete(f"/habits/{habit['id']}").status_code == 204
    assert client.get("/habits").json() == []
    archived = client.get("/habits", params={"include_archived": True}).json()
    assert archived[0]["archived"] is True

    restored = client.patch(f"/habits/{habit['id']}", json={"archived": False}).json()
    assert restored["archived"] is False


def test_unknown_habit_is_404(client):
    assert client.patch("/habits/999", json={"name": "x"}).status_code == 404
    assert client.delete("/habits/999").status_code == 404
    response = client.post("/habits/999/completions", json={"date": TODAY.isoformat()})
    assert response.status_code == 404
    assert response.json() == {"detail": "Habit not found"}


def test_completions_rules(client):
    habit = create_habit(client)
    url = f"/habits/{habit['id']}/completions"
    params = {"today": TODAY.isoformat()}

    created = client.post(url, json={"date": TODAY.isoformat()}, params=params)
    assert created.status_code == 201
    assert created.json() == {"habit_id": habit["id"], "completed_on": TODAY.isoformat()}

    assert client.post(url, json={"date": TODAY.isoformat()}, params=params).status_code == 409
    assert client.post(url, json={"date": YESTERDAY.isoformat()}, params=params).status_code == 201

    two_days_ago = (TODAY - dt.timedelta(days=2)).isoformat()
    assert client.post(url, json={"date": two_days_ago}, params=params).status_code == 400
    tomorrow = (TODAY + dt.timedelta(days=1)).isoformat()
    assert client.post(url, json={"date": tomorrow}, params=params).status_code == 400

    listed = client.get("/habits", params=params).json()[0]
    assert listed["current_streak"] == 2 and listed["best_streak"] == 2

    assert client.delete(f"{url}/{TODAY.isoformat()}", params=params).status_code == 204
    listed = client.get("/habits", params=params).json()[0]
    assert listed["current_streak"] == 1  # today not done yet, yesterday still counts


def test_completion_defaults_to_user_timezone_date(client):
    habit = create_habit(client)
    today = madrid_today().isoformat()
    response = client.post(f"/habits/{habit['id']}/completions", json={"date": today})
    assert response.status_code == 201


def test_tasks_crud_and_filters(client):
    response = client.post("/tasks", json={"name": "Call mom", "difficulty": "easy"})
    assert response.status_code == 201
    task = response.json()
    assert task == {
        "id": task["id"], "name": "Call mom", "due_date": None, "difficulty": "easy",
        "points": 5, "done": False, "completed_at": None, "overdue": False,
    }

    old = client.post(
        "/tasks", json={"name": "Taxes", "due_date": "2020-01-01", "difficulty": "hard"}
    ).json()
    assert old["overdue"] is True

    done = client.patch(f"/tasks/{task['id']}", json={"done": True}).json()
    assert done["done"] is True and done["completed_at"] is not None

    assert [t["id"] for t in client.get("/tasks", params={"status": "done"}).json()] == [task["id"]]
    assert [t["id"] for t in client.get("/tasks", params={"status": "pending"}).json()] == [old["id"]]
    assert len(client.get("/tasks").json()) == 2
    assert client.get("/tasks", params={"status": "nope"}).status_code == 422

    undone = client.patch(f"/tasks/{task['id']}", json={"done": False}).json()
    assert undone["done"] is False and undone["completed_at"] is None

    cleared = client.patch(f"/tasks/{old['id']}", json={"due_date": None}).json()
    assert cleared["due_date"] is None and cleared["overdue"] is False

    assert client.delete(f"/tasks/{task['id']}").status_code == 204
    assert client.delete(f"/tasks/{task['id']}").status_code == 404
    assert client.post("/tasks", json={"name": "", "difficulty": "easy"}).status_code == 422


def test_today_view(client):
    today = madrid_today()
    wd = today.weekday()
    scheduled = create_habit(client, name="Scheduled", weekdays=[wd], difficulty="easy")
    create_habit(client, name="Other day", weekdays=[(wd + 1) % 7])

    client.post("/tasks", json={"name": "No date", "difficulty": "easy"})
    client.post("/tasks", json={"name": "Future", "difficulty": "easy",
                                "due_date": (today + dt.timedelta(days=3)).isoformat()})
    done_task = client.post("/tasks", json={"name": "Done", "difficulty": "medium"}).json()
    client.patch(f"/tasks/{done_task['id']}", json={"done": True})

    view = client.get("/today", params={"date": today.isoformat()}).json()
    assert view["date"] == today.isoformat()
    assert [h["name"] for h in view["habits"]] == ["Scheduled"]
    assert view["habits"][0]["done_today"] is False
    assert view["habits"][0]["done_yesterday"] is False
    assert sorted(t["name"] for t in view["tasks"]) == ["Done", "No date"]
    assert view["total_points"] == 10
    assert view["perfect_day"] is False

    client.post(f"/habits/{scheduled['id']}/completions", json={"date": today.isoformat()})
    view = client.get("/today", params={"date": today.isoformat()}).json()
    assert view["habits"][0]["done_today"] is True
    assert view["habits"][0]["current_streak"] == 1
    assert view["perfect_day"] is True
    # 10 (task) + 5 (habit) + 10 (perfect-day bonus)
    assert view["total_points"] == 25

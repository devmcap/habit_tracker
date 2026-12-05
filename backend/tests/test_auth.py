from app import config
from tests.conftest import PASSWORD, register


def test_register_sets_cookie_and_me_works(anon_client):
    user = register(anon_client, "  Bea@Example.COM ", display_name="Bea")
    assert user["email"] == "bea@example.com"
    assert user["display_name"] == "Bea"
    assert user["timezone"] == "Europe/Madrid"
    assert user["reminder_enabled"] is False and user["reminder_time"] == "08:00:00"
    assert user["week_starts_on"] == 0
    assert user["avatar_url"] is None and user["username"] is None
    assert "password_hash" not in user
    assert config.SESSION_COOKIE_NAME in anon_client.cookies

    me = anon_client.get("/me")
    assert me.status_code == 200
    assert me.json() == user


def test_register_validation_and_duplicates(anon_client):
    register(anon_client, "bea@example.com")
    dup = anon_client.post(
        "/auth/register", json={"email": "BEA@example.com", "password": PASSWORD, "display_name": "B"}
    )
    assert dup.status_code == 409
    for body in [
        {"email": "not-an-email", "password": PASSWORD, "display_name": "B"},
        {"email": "c@example.com", "password": "short", "display_name": "B"},
        {"email": "c@example.com", "password": PASSWORD, "display_name": "  "},
    ]:
        assert anon_client.post("/auth/register", json=body).status_code == 422


def test_login_logout(make_client):
    first = make_client()
    register(first, "bea@example.com")

    browser = make_client()
    assert browser.get("/me").status_code == 401
    response = browser.post("/auth/login", json={"email": "BEA@example.com ", "password": PASSWORD})
    assert response.status_code == 200
    assert response.json()["email"] == "bea@example.com"
    assert browser.get("/me").status_code == 200

    assert browser.post("/auth/logout").status_code == 204
    assert browser.get("/me").status_code == 401
    # The other session is untouched.
    assert first.get("/me").status_code == 200
    # Logging out again is harmless.
    assert browser.post("/auth/logout").status_code == 204


def test_registration_password_minimum(anon_client):
    registration = {"email": "bea@example.com", "display_name": "Bea"}
    short = anon_client.post("/auth/register", json={**registration, "password": "🐴" * 11})
    assert short.status_code == 422
    issue, = short.json()["detail"]
    assert issue["loc"] == ["body", "password"]
    assert issue["ctx"]["min_length"] == 12

    register(anon_client, password="🐴" * 12, **registration)


def test_wrong_password_and_unknown_email_get_same_error(make_client):
    register(make_client(), "bea@example.com")
    browser = make_client()
    wrong = browser.post("/auth/login", json={"email": "bea@example.com", "password": "nope-nope"})
    unknown = browser.post("/auth/login", json={"email": "who@example.com", "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"detail": "Incorrect email or password"}
    assert config.SESSION_COOKIE_NAME not in browser.cookies


def test_endpoints_require_auth(anon_client):
    for method, path in [
        ("GET", "/habits"),
        ("POST", "/habits"),
        ("GET", "/tasks"),
        ("GET", "/today"),
        ("GET", "/me"),
        ("GET", "/me/stats"),
        ("GET", "/me/export"),
    ]:
        assert anon_client.request(method, path).status_code == 401, path
    assert anon_client.get("/health").status_code == 200


def test_forged_cookie_is_rejected(anon_client):
    anon_client.cookies.set(config.SESSION_COOKIE_NAME, "forged-token")
    assert anon_client.get("/me").status_code == 401


def test_users_are_isolated(make_client):
    ana = make_client()
    register(ana, "ana@example.com")
    bob = make_client()
    register(bob, "bob@example.com")

    habit = ana.post("/habits", json={"name": "Read", "weekdays": [0, 1, 2, 3, 4, 5, 6], "difficulty": "easy"}).json()
    task = ana.post("/tasks", json={"name": "Taxes", "difficulty": "hard"}).json()
    today = ana.get("/today").json()["date"]
    assert ana.post(f"/habits/{habit['id']}/completions", json={"date": today}).status_code == 201

    # Lists do not leak.
    assert bob.get("/habits", params={"include_archived": True}).json() == []
    assert bob.get("/tasks").json() == []
    bob_today = bob.get("/today").json()
    assert bob_today["habits"] == [] and bob_today["tasks"] == [] and bob_today["total_points"] == 0

    # Direct access by id looks like "not found".
    assert bob.patch(f"/habits/{habit['id']}", json={"name": "Hacked"}).status_code == 404
    assert bob.delete(f"/habits/{habit['id']}").status_code == 404
    assert bob.post(f"/habits/{habit['id']}/completions", json={"date": today}).status_code == 404
    assert bob.delete(f"/habits/{habit['id']}/completions/{today}").status_code == 404
    assert bob.patch(f"/tasks/{task['id']}", json={"done": True}).status_code == 404
    assert bob.delete(f"/tasks/{task['id']}").status_code == 404

    # Ana's data is untouched.
    assert ana.get("/habits").json()[0]["name"] == "Read"
    assert ana.get("/tasks").json()[0]["done"] is False
    assert ana.get("/me/stats").json()["total_completions"] == 1
    assert bob.get("/me/stats").json()["total_completions"] == 0

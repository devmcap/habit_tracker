"""Welcome form: country / language / goals fields and POST /me/onboarding."""

import pytest

from app.countries import COUNTRY_CODES
from tests.conftest import PASSWORD, register

ONBOARDING = {
    "display_name": "Ana",
    "country": "ES",
    "language": "es",
    "timezone": "Europe/Madrid",
    "goals": ["fitness", "health"],
}


def test_country_list_is_complete():
    assert len(COUNTRY_CODES) == 249
    assert {"ES", "US", "GB", "MX", "AR", "SS", "XK"} - COUNTRY_CODES == {"XK"}  # XK is user-assigned


def test_new_user_is_not_onboarded(client):
    me = client.get("/me").json()
    assert me["onboarded"] is False
    assert me["country"] is None and me["language"] is None and me["goals"] == []


def test_email_registration_collects_name_during_onboarding(anon_client):
    registration = anon_client.post(
        "/auth/register", json={"email": "bea@example.com", "password": PASSWORD}
    )
    assert registration.status_code == 201, registration.text
    assert registration.json()["display_name"] == ""
    assert registration.json()["onboarded"] is False
    assert anon_client.get("/me").json() == registration.json()

    missing_name = {"language": "en", "timezone": "UTC"}
    assert anon_client.post("/me/onboarding", json=missing_name).status_code == 422

    onboarding = anon_client.post("/me/onboarding", json=missing_name | {"display_name": "  Beatriz  "})
    assert onboarding.status_code == 200, onboarding.text
    assert onboarding.json()["display_name"] == "Beatriz"
    assert onboarding.json()["onboarded"] is True
    assert anon_client.get("/me").json() == onboarding.json()


def test_onboarding_saves_profile_and_starter_habits(client):
    body = ONBOARDING | {
        "display_name": "  Ana María ",
        "language": "es-ES",
        "country": "es",
        "timezone": "America/Mexico_City",
        "goals": ["health", "fitness", "health"],
        "starter_habits": [
            {"name": "Drink water", "weekdays": [6, 0, 1, 2, 3, 4, 5], "difficulty": "easy"},
            {"name": "Work out", "weekdays": [4, 0, 2], "difficulty": "hard"},
        ],
    }
    response = client.post("/me/onboarding", json=body)
    assert response.status_code == 200, response.text
    me = response.json()
    assert me["onboarded"] is True
    assert me["display_name"] == "Ana María"
    assert me["country"] == "ES"
    assert me["language"] == "es"
    assert me["timezone"] == "America/Mexico_City"
    assert me["goals"] == ["health", "fitness"]  # unique, fixed order
    assert client.get("/me").json() == me

    habits = client.get("/habits").json()
    assert [(h["name"], h["weekdays"], h["difficulty"]) for h in habits] == [
        ("Drink water", [0, 1, 2, 3, 4, 5, 6], "easy"),
        ("Work out", [0, 2, 4], "hard"),
    ]


@pytest.mark.parametrize(("country", "week_start"), [("US", 6), ("EG", 5), ("MV", 4)])
def test_onboarding_persists_regional_week_start(client, country, week_start):
    response = client.post(
        "/me/onboarding", json=ONBOARDING | {"country": country, "week_starts_on": week_start}
    )
    assert response.status_code == 200
    assert client.get("/me").json()["week_starts_on"] == week_start


def test_onboarding_minimal_and_only_once(client):
    body = {"display_name": "Ana", "language": "en", "timezone": "UTC"}
    me = client.post("/me/onboarding", json=body).json()
    assert me["onboarded"] is True and me["country"] is None and me["goals"] == []
    assert client.get("/habits").json() == []

    starter = [{"name": "Read", "weekdays": [0], "difficulty": "easy"}]
    again = client.post("/me/onboarding", json=ONBOARDING | {"starter_habits": starter})
    assert again.status_code == 409
    assert client.get("/habits").json() == []


@pytest.mark.parametrize(
    "override",
    [
        {"country": "XX"},
        {"country": "ESP"},
        {"country": "UK"},  # not ISO: the code for the United Kingdom is GB
        {"language": "ja"},
        {"language": ""},
        {"language": None},
        {"timezone": "Mars/Olympus"},
        {"goals": ["wealth"]},
        {"display_name": "   "},
        {"starter_habits": [{"name": "Read", "weekdays": [], "difficulty": "easy"}]},
        {"starter_habits": [{"name": "Read", "weekdays": [0], "difficulty": "extreme"}]},
        {"starter_habits": [{"name": f"H{i}", "weekdays": [0], "difficulty": "easy"} for i in range(9)]},
    ],
)
def test_onboarding_validation(client, override):
    body = ONBOARDING | override
    assert client.post("/me/onboarding", json=body).status_code == 422, override
    assert client.get("/me").json()["onboarded"] is False


def test_onboarding_requires_login(anon_client):
    assert anon_client.post("/me/onboarding", json=ONBOARDING).status_code == 401


def test_patch_country_language_goals(client):
    me = client.patch("/me", json={"country": "mx", "language": "EN", "goals": ["other", "learning"]}).json()
    assert (me["country"], me["language"], me["goals"]) == ("MX", "en", ["learning", "other"])

    # Clearing: country and language accept null/empty, goals an empty list.
    me = client.patch("/me", json={"country": "", "language": None, "goals": []}).json()
    assert (me["country"], me["language"], me["goals"]) == (None, None, [])

    # PATCH never marks the user as onboarded.
    assert me["onboarded"] is False


def test_patch_validation(client):
    for body in [
        {"country": "ZZ"},
        {"country": "E"},
        {"language": "ja"},
        {"goals": ["health", "sleep"]},
        {"goals": None},
        {"goals": "health"},
    ]:
        assert client.patch("/me", json=body).status_code == 422, body


def test_onboarding_is_per_user(client, make_client):
    client.post("/me/onboarding", json=ONBOARDING)
    other = make_client()
    register(other, "bob@example.com")
    assert other.get("/me").json()["onboarded"] is False


@pytest.mark.parametrize(
    ("language", "tag"),
    [("de", "de-DE"), ("fr", "fr-CA"), ("it", "it-IT"), ("nl", "nl-BE"), ("pl", "pl-PL"), ("pt", "pt-BR")],
)
def test_added_languages_persist_through_onboarding_and_profile(client, language, tag):
    onboarding = client.post("/me/onboarding", json=ONBOARDING | {"language": tag})
    assert onboarding.status_code == 200, onboarding.text
    assert onboarding.json()["language"] == language

    client.patch("/me", json={"language": None}).raise_for_status()
    assert client.get("/me").json()["language"] is None

    profile = client.patch("/me", json={"language": tag.upper().replace("-", "_")})
    assert profile.status_code == 200, profile.text
    assert profile.json()["language"] == language
    assert client.get("/me").json()["language"] == language

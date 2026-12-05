"""Social sign-in: the full redirect/callback flow through the dev provider, linking rules,
state/nonce/PKCE checks, connected accounts, and ID token verification for real providers."""

import time
from urllib.parse import parse_qsl, urlsplit

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

from app import config, social
from app.routers.oauth import FLOW_COOKIE
from tests.conftest import PASSWORD, register

API_BASE = "http://localhost:5173/api"
FRONTEND = "http://localhost:5173"


@pytest.fixture(autouse=True)
def social_config(monkeypatch):
    monkeypatch.setattr(config, "PUBLIC_BASE_URL", API_BASE)
    monkeypatch.setattr(config, "FRONTEND_URL", FRONTEND)
    monkeypatch.setattr(config, "AUTH_DEV_PROVIDER", True)
    for name in (
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "APPLE_CLIENT_ID",
        "APPLE_TEAM_ID",
        "APPLE_KEY_ID",
        "APPLE_PRIVATE_KEY_PATH",
        "FACEBOOK_APP_ID",
        "FACEBOOK_APP_SECRET",
    ):
        monkeypatch.setattr(config, name, "")


def api_path(url: str) -> str:
    """Absolute URL through the dev proxy -> path the TestClient can call."""
    parts = urlsplit(url)
    assert parts.netloc == "localhost:5173" and parts.path.startswith("/api/"), url
    return parts.path.removeprefix("/api") + (f"?{parts.query}" if parts.query else "")


def frontend_target(response) -> tuple[str, dict[str, str]]:
    assert response.status_code == 303, response.text
    parts = urlsplit(response.headers["location"])
    assert f"{parts.scheme}://{parts.netloc}" == FRONTEND
    return parts.path, dict(parse_qsl(parts.query))


def go_to_provider(client, start):
    """Follow the app's redirect to the dev provider's consent page; returns its query params."""
    assert start.status_code in (200, 303), start.text
    url = start.headers["location"] if start.status_code == 303 else start.json()["authorization_url"]
    params = dict(parse_qsl(urlsplit(url).query))
    page = client.get(api_path(url))
    assert page.status_code == 200 and "Local development only" in page.text
    return params


def consent(client, params, *, email="dev@example.com", name="Dev Person", verified=True, subject="",
            action="allow", tamper=None):
    """Submit the consent form, return the provider's redirect back to our callback."""
    form = {k: params.get(k, "") for k in ("client_id", "redirect_uri", "state", "nonce", "code_challenge",
                                            "code_challenge_method")}
    form.update(email=email, name=name, subject=subject, action=action)
    if verified:
        form["email_verified"] = "1"
    form.update(tamper or {})
    back = client.post("/auth/dev-provider/authorize", data=form, follow_redirects=False)
    assert back.status_code == 303
    return back.headers["location"]


def dev_sign_in(client, next_path="/", **kwargs):
    start = client.get("/auth/oauth/dev/start", params={"next": next_path}, follow_redirects=False)
    callback = consent(client, go_to_provider(client, start), **kwargs)
    return client.get(api_path(callback), follow_redirects=False)


# ---------- Providers list / configuration ----------


def test_providers_only_lists_configured_ones(anon_client, monkeypatch):
    monkeypatch.setattr(config, "AUTH_DEV_PROVIDER", False)
    assert anon_client.get("/auth/providers").json() == []

    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "gid")
    monkeypatch.setattr(config, "GOOGLE_CLIENT_SECRET", "gsecret")
    monkeypatch.setattr(config, "FACEBOOK_APP_ID", "fbid")
    monkeypatch.setattr(config, "FACEBOOK_APP_SECRET", "fbsecret")
    assert [p["id"] for p in anon_client.get("/auth/providers").json()] == ["google", "facebook"]


def test_dev_provider_needs_flag_and_localhost(anon_client, monkeypatch):
    assert [p["id"] for p in anon_client.get("/auth/providers").json()] == ["dev"]

    monkeypatch.setattr(config, "PUBLIC_BASE_URL", "https://habits.example.com/api")
    assert anon_client.get("/auth/providers").json() == []
    assert anon_client.get("/auth/dev-provider/authorize").status_code == 404
    path, query = frontend_target(anon_client.get("/auth/oauth/dev/start", follow_redirects=False))
    assert (path, query["error"]) == ("/login", "not_configured")

    monkeypatch.setattr(config, "PUBLIC_BASE_URL", API_BASE)
    monkeypatch.setattr(config, "AUTH_DEV_PROVIDER", False)
    assert anon_client.get("/auth/dev-provider/authorize").status_code == 404


def test_authorization_request_carries_state_nonce_and_pkce(anon_client, monkeypatch):
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "gid")
    monkeypatch.setattr(config, "GOOGLE_CLIENT_SECRET", "gsecret")
    start = anon_client.get("/auth/oauth/google/start", follow_redirects=False)
    assert start.status_code == 303 and FLOW_COOKIE in anon_client.cookies
    url = urlsplit(start.headers["location"])
    assert url.netloc == "accounts.google.com"
    params = dict(parse_qsl(url.query))
    assert params["client_id"] == "gid" and params["response_type"] == "code"
    assert params["redirect_uri"] == f"{API_BASE}/auth/oauth/google/callback"
    assert params["scope"] == "openid email profile"
    assert params["code_challenge_method"] == "S256" and len(params["code_challenge"]) == 43
    assert len(params["state"]) >= 32 and len(params["nonce"]) >= 32


# ---------- Sign up / sign in through the dev provider ----------


def test_dev_sign_up_creates_passwordless_account_and_session(anon_client):
    response = dev_sign_in(anon_client, next_path="/habits", email="New.Person@Example.com", name="New Person")
    path, _ = frontend_target(response)
    assert path == "/habits"
    assert FLOW_COOKIE not in anon_client.cookies  # flow cookie cleared

    me = anon_client.get("/me").json()
    assert me["email"] == "new.person@example.com"
    assert me["display_name"] == "New Person"
    assert me["has_password"] is False

    accounts = anon_client.get("/me/identities").json()
    assert accounts["has_password"] is False
    assert [(i["provider"], i["email"]) for i in accounts["identities"]] == [("dev", "new.person@example.com")]


def test_sign_in_again_reuses_the_same_user(make_client):
    first = make_client()
    frontend_target(dev_sign_in(first, subject="abc-123"))
    user_id = first.get("/me").json()["id"]

    # Same provider subject, even with a changed email: same user, email snapshot updated.
    second = make_client()
    frontend_target(dev_sign_in(second, subject="abc-123", email="renamed@example.com"))
    assert second.get("/me").json()["id"] == user_id
    assert second.get("/me/identities").json()["identities"][0]["email"] == "renamed@example.com"


def test_unsafe_next_path_falls_back_to_today(anon_client):
    path, _ = frontend_target(dev_sign_in(anon_client, next_path="//evil.example.com"))
    assert path == "/"


def test_verified_email_links_to_existing_password_account(make_client):
    owner = make_client()
    ana = register(owner, "ana@example.com", display_name="Ana")

    browser = make_client()
    frontend_target(dev_sign_in(browser, email="ANA@example.com", verified=True))
    me = browser.get("/me").json()
    assert me["id"] == ana["id"] and me["has_password"] is True
    assert [i["provider"] for i in browser.get("/me/identities").json()["identities"]] == ["dev"]


def test_one_identity_per_provider_when_linking_by_email(make_client):
    owner = make_client()
    register(owner, "ana@example.com")
    frontend_target(dev_sign_in(make_client(), subject="first", email="ana@example.com"))

    # Another account at the same provider claiming the same verified email.
    browser = make_client()
    _, query = frontend_target(dev_sign_in(browser, subject="second", email="ana@example.com"))
    assert query["error"] == "provider_already_linked"
    assert browser.get("/me").status_code == 401
    assert len(owner.get("/me/identities").json()["identities"]) == 1


def test_unverified_email_does_not_take_over_existing_account(make_client):
    register(make_client(), "ana@example.com")
    browser = make_client()
    path, query = frontend_target(dev_sign_in(browser, email="ana@example.com", verified=False))
    assert (path, query["error"]) == ("/login", "email_in_use")
    assert browser.get("/me").status_code == 401


def test_cancel_on_provider_page(anon_client):
    path, query = frontend_target(dev_sign_in(anon_client, action="deny"))
    assert (path, query["error"], query["provider"]) == ("/login", "access_denied", "dev")
    assert anon_client.get("/me").status_code == 401


# ---------- State / nonce / PKCE / replay ----------


def test_state_mismatch_is_rejected(anon_client):
    path, query = frontend_target(dev_sign_in(anon_client, tamper={"state": "forged-state"}))
    assert query["error"] == "invalid_state"
    assert anon_client.get("/me").status_code == 401


def test_callback_without_flow_cookie_is_rejected(make_client):
    """Login CSRF: a callback URL started in another browser must not log this one in."""
    attacker = make_client()
    start = attacker.get("/auth/oauth/dev/start", follow_redirects=False)
    callback = consent(attacker, go_to_provider(attacker, start))

    victim = make_client()
    _, query = frontend_target(victim.get(api_path(callback), follow_redirects=False))
    assert query["error"] == "invalid_state"
    assert victim.get("/me").status_code == 401


def test_nonce_mismatch_is_rejected(anon_client):
    _, query = frontend_target(dev_sign_in(anon_client, tamper={"nonce": "replayed-nonce"}))
    assert query["error"] == "invalid_token"
    assert anon_client.get("/me").status_code == 401


def test_pkce_mismatch_is_rejected(anon_client):
    _, query = frontend_target(dev_sign_in(anon_client, tamper={"code_challenge": "A" * 43}))
    assert query["error"] == "provider_error"


def test_callback_cannot_be_replayed(anon_client):
    start = anon_client.get("/auth/oauth/dev/start", follow_redirects=False)
    callback = consent(anon_client, go_to_provider(anon_client, start))
    frontend_target(anon_client.get(api_path(callback), follow_redirects=False))
    anon_client.post("/auth/logout")
    _, query = frontend_target(anon_client.get(api_path(callback), follow_redirects=False))
    assert query["error"] == "invalid_state"


def test_expired_flow_is_rejected(anon_client, monkeypatch):
    import datetime as dt

    from app.routers import oauth

    start = anon_client.get("/auth/oauth/dev/start", follow_redirects=False)
    callback = consent(anon_client, go_to_provider(anon_client, start))
    later = oauth.utcnow() + dt.timedelta(minutes=config.OAUTH_FLOW_TTL_MINUTES + 1)
    monkeypatch.setattr(oauth, "utcnow", lambda: later)
    _, query = frontend_target(anon_client.get(api_path(callback), follow_redirects=False))
    assert query["error"] == "invalid_state"
    assert anon_client.get("/me").status_code == 401


# ---------- Connected accounts (link / unlink) ----------


def link_dev(client, **kwargs):
    start = client.post("/me/identities/dev")
    assert start.status_code == 200, start.text
    callback = consent(client, go_to_provider(client, start), **kwargs)
    return client.get(api_path(callback), follow_redirects=False)


def test_link_provider_from_settings(client):
    # Linking from Settings works with any email (the user proved both sides).
    path, query = frontend_target(link_dev(client, email="other-address@example.com", verified=False))
    assert (path, query) == ("/settings", {"linked": "dev"})
    accounts = client.get("/me/identities").json()
    assert accounts["has_password"] is True
    assert [(i["provider"], i["email"]) for i in accounts["identities"]] == [("dev", "other-address@example.com")]

    # Already linked: refuse to start a second one.
    assert client.post("/me/identities/dev").status_code == 409


def test_link_requires_login_and_known_provider(anon_client, client):
    assert anon_client.post("/me/identities/dev").status_code == 401
    assert client.post("/me/identities/google").status_code == 404


def test_cannot_link_identity_owned_by_someone_else(make_client):
    bea = make_client()
    frontend_target(dev_sign_in(bea, subject="shared-sub", email="bea@example.com"))

    ana = make_client()
    register(ana, "ana@example.com")
    path, query = frontend_target(link_dev(ana, subject="shared-sub", email="bea@example.com"))
    assert (path, query["error"]) == ("/settings", "identity_in_use")
    assert ana.get("/me/identities").json()["identities"] == []


def test_link_callback_must_come_from_the_same_user(client):
    start = client.post("/me/identities/dev")
    callback = consent(client, go_to_provider(client, start))
    client.post("/auth/logout")  # session gone before the provider answered
    path, query = frontend_target(client.get(api_path(callback), follow_redirects=False))
    assert (path, query["error"]) == ("/settings", "invalid_state")


def test_cannot_unlink_last_sign_in_method(anon_client):
    frontend_target(dev_sign_in(anon_client, email="solo@example.com"))
    response = anon_client.delete("/me/identities/dev")
    assert response.status_code == 409
    assert "only way to sign in" in response.json()["detail"]
    assert anon_client.delete("/me/identities/google").status_code == 404


def test_password_user_can_unlink(client):
    frontend_target(link_dev(client))
    assert client.delete("/me/identities/dev").status_code == 204
    assert client.get("/me/identities").json()["identities"] == []


# ---------- Social-only accounts and passwords ----------


def test_social_only_user_has_no_password_and_can_set_one(make_client):
    browser = make_client()
    frontend_target(dev_sign_in(browser, email="solo@example.com"))

    # No password: password login fails like a wrong password; email change needs one.
    other = make_client()
    assert other.post("/auth/login", json={"email": "solo@example.com", "password": PASSWORD}).status_code == 401
    assert other.post("/auth/login", json={"email": "solo@example.com", "password": ""}).status_code == 401
    change = browser.post("/me/email", json={"new_email": "x@example.com", "current_password": ""})
    assert change.status_code == 400

    # Setting the first password needs no current password.
    assert browser.post("/me/password", json={"new_password": "short"}).status_code == 422
    assert browser.post("/me/password", json={"new_password": "brand-new-pass"}).status_code == 204
    assert browser.get("/me").json()["has_password"] is True
    assert other.post("/auth/login", json={"email": "solo@example.com", "password": "brand-new-pass"}).status_code == 200

    # From now on the current password is required, and the identity may be removed.
    wrong = browser.post("/me/password", json={"current_password": "", "new_password": "another-pass"})
    assert wrong.status_code == 400
    assert browser.delete("/me/identities/dev").status_code == 204


def test_social_only_user_deletes_account_by_typing_email(anon_client):
    frontend_target(dev_sign_in(anon_client, email="solo@example.com"))
    assert anon_client.request("DELETE", "/me", json={"email": "wrong@example.com"}).status_code == 400
    assert anon_client.request("DELETE", "/me", json={"email": "Solo@example.com"}).status_code == 204
    assert anon_client.get("/me").status_code == 401


def test_export_lists_connected_accounts(client):
    frontend_target(link_dev(client))
    data = client.get("/me/export").json()
    assert [a["provider"] for a in data["connected_accounts"]] == ["dev"]


# ---------- Apple form_post ----------


def test_apple_form_post_without_cookie_is_bounced_same_site(anon_client, monkeypatch, tmp_path):
    key = ec.generate_private_key(ec.SECP256R1())
    pem = tmp_path / "AuthKey_TEST.p8"
    pem.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    monkeypatch.setattr(config, "APPLE_CLIENT_ID", "com.example.web")
    monkeypatch.setattr(config, "APPLE_TEAM_ID", "TEAM123456")
    monkeypatch.setattr(config, "APPLE_KEY_ID", "KEY1234567")
    monkeypatch.setattr(config, "APPLE_PRIVATE_KEY_PATH", str(pem))

    start = anon_client.get("/auth/oauth/apple/start", follow_redirects=False)
    params = dict(parse_qsl(urlsplit(start.headers["location"]).query))
    assert params["response_mode"] == "form_post" and params["scope"] == "name email"
    assert "code_challenge" not in params and params["nonce"]

    # Cross-site POST: the browser leaves out our Lax cookies, so we re-post from our origin.
    cookies = dict(anon_client.cookies)
    anon_client.cookies.clear()
    bounce = anon_client.post("/auth/oauth/apple/callback", data={"code": "c", "state": params["state"],
                                                                  "user": '{"name":{"firstName":"Ana"}}'})
    assert bounce.status_code == 200
    assert 'name="state"' in bounce.text and "document.forms[0].submit()" in bounce.text
    assert "&quot;firstName&quot;" in bounce.text  # escaped

    # The client secret is an ES256 JWT Apple can verify with our public key.
    secret = social.apple_client_secret()
    header = jwt.get_unverified_header(secret)
    assert header["alg"] == "ES256" and header["kid"] == "KEY1234567"
    claims = jwt.decode(secret, key.public_key(), algorithms=["ES256"], audience="https://appleid.apple.com")
    assert claims["iss"] == "TEAM123456" and claims["sub"] == "com.example.web"
    assert cookies  # (flow cookie had been set by /start)


def test_apple_name_only_comes_from_first_authorization():
    assert social._apple_name('{"name":{"firstName":"Ana","lastName":"Ruiz"},"email":"a@b.c"}') == "Ana Ruiz"
    assert social._apple_name(None) is None
    assert social._apple_name("not json") is None


# ---------- ID token verification for real providers (RS256 + JWKS) ----------


@pytest.fixture
def rsa_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def make_id_token(key, **overrides):
    now = int(time.time())
    claims = {"iss": "https://accounts.google.com", "aud": "gid", "sub": "g-1", "email": "g@example.com",
              "email_verified": True, "name": "Gee", "nonce": "n-1", "iat": now, "exp": now + 300}
    claims.update(overrides)
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm="RS256",
                      headers={"kid": "k1"})


def test_verify_id_token_checks_signature_and_claims(rsa_key, monkeypatch):
    monkeypatch.setattr(social, "_jwks_signing_key", lambda url, token: rsa_key.public_key())
    verify = lambda token, nonce="n-1": social.verify_id_token(  # noqa: E731
        token, issuers=social.GOOGLE_ISSUERS, audience="gid", nonce=nonce, jwks_url=social.GOOGLE_JWKS_URL
    )
    assert verify(make_id_token(rsa_key))["sub"] == "g-1"
    assert verify(make_id_token(rsa_key, iss="accounts.google.com"))["sub"] == "g-1"

    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    bad = [
        make_id_token(other_key),  # wrong signature
        make_id_token(rsa_key, aud="someone-else"),
        make_id_token(rsa_key, iss="https://evil.example.com"),
        make_id_token(rsa_key, exp=int(time.time()) - 3600),
        make_id_token(rsa_key, nonce="other"),
        make_id_token(rsa_key, nonce=None),
    ]
    for token in bad:
        with pytest.raises(social.SocialAuthError) as exc:
            verify(token)
        assert exc.value.code == "invalid_token"


def test_verify_id_token_fallback_without_cryptography_still_checks_claims(rsa_key, monkeypatch):
    monkeypatch.setattr(social, "has_crypto", False)
    verify = lambda token: social.verify_id_token(  # noqa: E731
        token, issuers=social.GOOGLE_ISSUERS, audience="gid", nonce="n-1", jwks_url=social.GOOGLE_JWKS_URL
    )
    assert verify(make_id_token(rsa_key))["sub"] == "g-1"
    for token in (make_id_token(rsa_key, aud="x"), make_id_token(rsa_key, exp=int(time.time()) - 3600),
                  make_id_token(rsa_key, nonce="x")):
        with pytest.raises(social.SocialAuthError):
            verify(token)


def test_google_flow_end_to_end_with_mocked_provider(anon_client, rsa_key, monkeypatch):
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "gid")
    monkeypatch.setattr(config, "GOOGLE_CLIENT_SECRET", "gsecret")
    monkeypatch.setattr(social, "_jwks_signing_key", lambda url, token: rsa_key.public_key())

    start = anon_client.get("/auth/oauth/google/start", follow_redirects=False)
    params = dict(parse_qsl(urlsplit(start.headers["location"]).query))
    sent: dict = {}

    def fake_token_endpoint(url, data=None):
        sent.update(url=url, data=data)
        return {"access_token": "at", "id_token": make_id_token(rsa_key, nonce=params["nonce"])}

    monkeypatch.setattr(social, "_http_json", fake_token_endpoint)
    response = anon_client.get(
        "/auth/oauth/google/callback", params={"code": "the-code", "state": params["state"]}, follow_redirects=False
    )
    assert frontend_target(response)[0] == "/"
    assert sent["url"] == social.GOOGLE_TOKEN_URL
    assert sent["data"]["code"] == "the-code" and sent["data"]["client_secret"] == "gsecret"
    assert social.pkce_challenge(sent["data"]["code_verifier"]) == params["code_challenge"]
    me = anon_client.get("/me").json()
    assert (me["email"], me["display_name"], me["has_password"]) == ("g@example.com", "Gee", False)


def test_facebook_email_is_never_trusted_for_linking(make_client, monkeypatch):
    monkeypatch.setattr(config, "FACEBOOK_APP_ID", "fbid")
    monkeypatch.setattr(config, "FACEBOOK_APP_SECRET", "fbsecret")
    register(make_client(), "ana@example.com")
    browser = make_client()
    start = browser.get("/auth/oauth/facebook/start", follow_redirects=False)
    params = dict(parse_qsl(urlsplit(start.headers["location"]).query))
    assert urlsplit(start.headers["location"]).netloc == "www.facebook.com"

    responses = iter([{"access_token": "at"}, {"id": "fb-1", "name": "Ana", "email": "ana@example.com"}])
    monkeypatch.setattr(social, "_http_json", lambda url, data=None: next(responses))
    response = browser.get(
        "/auth/oauth/facebook/callback", params={"code": "c", "state": params["state"]}, follow_redirects=False
    )
    assert frontend_target(response)[1]["error"] == "email_in_use"


def test_unknown_error_codes_are_provider_errors(anon_client):
    start = anon_client.get("/auth/oauth/dev/start", follow_redirects=False)
    params = dict(parse_qsl(urlsplit(start.headers["location"]).query))
    response = anon_client.get(
        "/auth/oauth/dev/callback", params={"error": "server_error", "state": params["state"]}, follow_redirects=False
    )
    assert frontend_target(response)[1]["error"] == "provider_error"

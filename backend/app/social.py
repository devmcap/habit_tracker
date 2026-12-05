"""Social sign-in providers (OAuth 2.0 authorization code flow / OpenID Connect).

Everything that talks to Google, Apple, Facebook (or the local dev provider) lives here:
the authorization URL, the code-for-token exchange and ID token verification. The router
(`routers/oauth.py`) only handles state, cookies and redirects; `identities.py` decides
which user an identity belongs to.

Security choices:
- state (CSRF), nonce (ID token replay) and PKCE S256 (code interception) on every flow
  that supports them. Apple does not document PKCE for the web flow, so it relies on its
  client secret + state + nonce.
- ID tokens are verified against the provider's JWKS (signature, iss, aud, exp, nonce).
  All of it goes through `verify_id_token`, the one place to change if the crypto backend
  must be swapped (see the fallback there).
- Facebook email addresses are treated as unverified: they never link to an existing
  account automatically (that would let someone who controls a Facebook account with your
  address take over your account).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import jwt
from jwt.algorithms import has_crypto

from app import config

log = logging.getLogger(__name__)

HTTP_TIMEOUT_SECONDS = 10
USER_AGENT = "habit-tracker-api"


class SocialAuthError(Exception):
    """A sign-in failed. `code` is the short reason sent to the frontend (`?error=code`)."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


@dataclass(frozen=True)
class Profile:
    """Who the provider says the user is."""

    subject: str
    email: str | None
    email_verified: bool
    name: str | None = None


@dataclass(frozen=True)
class Provider:
    id: str
    name: str
    authorize_url: str
    scope: str
    pkce: bool = True
    # Apple returns the code as a cross-site POST (response_mode=form_post).
    form_post: bool = False
    extra_params: dict[str, str] = field(default_factory=dict)


GOOGLE = Provider(
    id="google",
    name="Google",
    authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
    scope="openid email profile",
    extra_params={"prompt": "select_account"},
)
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")

APPLE = Provider(
    id="apple",
    name="Apple",
    authorize_url="https://appleid.apple.com/auth/authorize",
    scope="name email",
    pkce=False,
    form_post=True,
    extra_params={"response_mode": "form_post"},
)
APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token"
APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys"
APPLE_ISSUER = "https://appleid.apple.com"


def _facebook() -> Provider:
    return Provider(
        id="facebook",
        name="Facebook",
        authorize_url=f"https://www.facebook.com/{config.FACEBOOK_GRAPH_VERSION}/dialog/oauth",
        scope="email,public_profile",
    )


def _facebook_graph(path: str) -> str:
    return f"https://graph.facebook.com/{config.FACEBOOK_GRAPH_VERSION}{path}"


DEV = Provider(
    id="dev",
    name="Dev provider",
    authorize_url="",  # filled in from PUBLIC_BASE_URL, see authorization_url()
    scope="openid email profile",
)
DEV_ISSUER = "habit-tracker-dev-provider"
DEV_CLIENT_ID = "habit-tracker-dev"

# ---------- Which providers are on ----------


def dev_provider_enabled() -> bool:
    """The fake provider needs AUTH_DEV_PROVIDER=1 *and* a localhost PUBLIC_BASE_URL.

    The second check means a production deployment (which must have a real public URL
    for the real providers to work) cannot expose it even if the flag leaks into its env.
    """
    if not config.AUTH_DEV_PROVIDER:
        return False
    host = urllib.parse.urlsplit(config.PUBLIC_BASE_URL).hostname
    if host not in ("localhost", "127.0.0.1", "::1"):
        log.warning("AUTH_DEV_PROVIDER ignored: PUBLIC_BASE_URL is not a localhost URL")
        return False
    return True


def _apple_configured() -> bool:
    if not (config.APPLE_CLIENT_ID and config.APPLE_TEAM_ID and config.APPLE_KEY_ID and config.APPLE_PRIVATE_KEY_PATH):
        return False
    if not has_crypto:
        log.warning("Sign in with Apple disabled: the 'cryptography' package is not importable (ES256 needed)")
        return False
    return True


def configured_providers() -> list[Provider]:
    providers: list[Provider] = []
    if config.GOOGLE_CLIENT_ID and config.GOOGLE_CLIENT_SECRET:
        providers.append(GOOGLE)
    if _apple_configured():
        providers.append(APPLE)
    if config.FACEBOOK_APP_ID and config.FACEBOOK_APP_SECRET:
        providers.append(_facebook())
    if dev_provider_enabled():
        providers.append(DEV)
    return providers


def get_provider(provider_id: str) -> Provider | None:
    return next((p for p in configured_providers() if p.id == provider_id), None)


def provider_name(provider_id: str) -> str:
    names = {"google": "Google", "apple": "Apple", "facebook": "Facebook", "dev": "Dev provider"}
    return names.get(provider_id, provider_id)


# ---------- Authorization request ----------


def new_flow_secrets() -> tuple[str, str, str]:
    """(state, nonce, PKCE code_verifier), all URL-safe random strings."""
    return secrets.token_urlsafe(32), secrets.token_urlsafe(32), secrets.token_urlsafe(64)


def pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def redirect_uri(provider_id: str) -> str:
    """Must be registered verbatim in the provider's console."""
    return f"{config.PUBLIC_BASE_URL}/auth/oauth/{provider_id}/callback"


def _client_id(provider: Provider) -> str:
    return {
        "google": config.GOOGLE_CLIENT_ID,
        "apple": config.APPLE_CLIENT_ID,
        "facebook": config.FACEBOOK_APP_ID,
        "dev": DEV_CLIENT_ID,
    }[provider.id]


def authorization_url(provider: Provider, state: str, nonce: str, code_verifier: str) -> str:
    params = {
        "client_id": _client_id(provider),
        "redirect_uri": redirect_uri(provider.id),
        "response_type": "code",
        "scope": provider.scope,
        "state": state,
        **provider.extra_params,
    }
    if provider.id != "facebook":  # Facebook's classic flow has no ID token, so no nonce
        params["nonce"] = nonce
    if provider.pkce:
        params["code_challenge"] = pkce_challenge(code_verifier)
        params["code_challenge_method"] = "S256"
    base = provider.authorize_url or f"{config.PUBLIC_BASE_URL}/auth/dev-provider/authorize"
    return f"{base}?{urllib.parse.urlencode(params, quote_via=urllib.parse.quote)}"


# ---------- HTTP (server to provider) ----------


def _http_json(url: str, data: dict[str, str] | None = None) -> dict[str, Any]:
    """GET (or form POST when `data` is given) and parse a JSON response."""
    body = urllib.parse.urlencode(data).encode("ascii") if data is not None else None
    req = urllib.request.Request(url, data=body, headers={"Accept": "application/json", "User-Agent": USER_AGENT})
    if body is not None:
        req.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_SECONDS) as res:  # noqa: S310 (https URLs only)
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise SocialAuthError("provider_error", f"HTTP {exc.code} from provider: {detail}") from exc
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        raise SocialAuthError("provider_error", f"provider unreachable: {exc}") from exc


# ---------- ID token verification (the one swappable function) ----------

_jwks_clients: dict[str, jwt.PyJWKClient] = {}


def _jwks_signing_key(jwks_url: str, token: str) -> Any:
    """Public key for the token's `kid`, from the provider's JWKS (cached by PyJWT)."""
    client = _jwks_clients.get(jwks_url)
    if client is None:
        client = jwt.PyJWKClient(jwks_url, cache_keys=True, lifespan=3600, timeout=HTTP_TIMEOUT_SECONDS)
        _jwks_clients[jwks_url] = client
    try:
        return client.get_signing_key_from_jwt(token).key
    except jwt.PyJWKClientError as exc:
        raise SocialAuthError("provider_error", f"cannot load signing keys: {exc}") from exc


def verify_id_token(
    token: str,
    *,
    issuers: tuple[str, ...],
    audience: str,
    nonce: str,
    jwks_url: str | None = None,
    key: Any = None,
    algorithms: tuple[str, ...] = ("RS256",),
) -> dict[str, Any]:
    """Validate an OIDC ID token and return its claims.

    Checks signature, `iss`, `aud`, `exp` (60 s leeway) and that `nonce` matches the one
    we sent. Pass `jwks_url` for RS256/ES256 providers or `key` for a known key (dev).

    Fallback: if the `cryptography` package cannot be imported (Windows Application
    Control blocks some compiled wheels), RS256/ES256 signatures cannot be checked. OIDC
    Core 3.1.3.7 allows the client to rely on TLS instead when the ID token comes straight
    from the token endpoint in the code flow, which is the only way this app receives
    them, so the claims are still checked but the signature is not. A warning is logged.
    """
    options = {"require": ["iss", "aud", "exp", "sub"]}
    try:
        if key is None and not has_crypto:
            log.warning("ID token signature NOT verified: 'cryptography' unavailable (TLS-only trust)")
            claims = jwt.decode(
                token,
                options={**options, "verify_signature": False, "verify_exp": True, "verify_aud": True, "verify_iss": True},
                audience=audience,
                issuer=issuers,
                leeway=60,
            )
        else:
            signing_key = key if key is not None else _jwks_signing_key(jwks_url or "", token)
            claims = jwt.decode(
                token,
                signing_key,
                algorithms=list(algorithms),
                audience=audience,
                issuer=issuers,
                leeway=60,
                options=options,
            )
    except jwt.PyJWTError as exc:
        raise SocialAuthError("invalid_token", str(exc)) from exc
    if not hmac.compare_digest(str(claims.get("nonce", "")), nonce):
        raise SocialAuthError("invalid_token", "nonce mismatch")
    return claims


def _as_bool(value: Any) -> bool:
    """Apple sends email_verified as "true"/"false" strings, Google as booleans."""
    return value is True or (isinstance(value, str) and value.lower() == "true")


# ---------- Apple client secret ----------


def apple_client_secret(now: float | None = None) -> str:
    """Apple wants a short-lived ES256 JWT signed with the .p8 key instead of a fixed secret."""
    issued = int(now if now is not None else time.time())
    try:
        private_key = Path(config.APPLE_PRIVATE_KEY_PATH).read_text(encoding="utf-8")
    except OSError as exc:
        raise SocialAuthError("provider_error", f"cannot read APPLE_PRIVATE_KEY_PATH: {exc}") from exc
    return jwt.encode(
        {
            "iss": config.APPLE_TEAM_ID,
            "iat": issued,
            "exp": issued + 3600,  # Apple allows up to 6 months; keep it short
            "aud": APPLE_ISSUER,
            "sub": config.APPLE_CLIENT_ID,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": config.APPLE_KEY_ID},
    )


def _apple_name(user_field: str | None) -> str | None:
    """Apple sends the name only on the very first authorization, as a JSON form field."""
    if not user_field:
        return None
    try:
        name = json.loads(user_field).get("name") or {}
    except (ValueError, AttributeError):
        return None
    full = " ".join(part for part in (name.get("firstName"), name.get("lastName")) if part)
    return full or None


# ---------- Code exchange ----------


def exchange_code(provider: Provider, code: str, code_verifier: str, nonce: str, extra: dict[str, str]) -> Profile:
    """Trade the authorization code for the user's identity. Raises SocialAuthError."""
    uri = redirect_uri(provider.id)

    if provider.id == "google":
        tokens = _http_json(
            GOOGLE_TOKEN_URL,
            {
                "grant_type": "authorization_code",
                "code": code,
                "client_id": config.GOOGLE_CLIENT_ID,
                "client_secret": config.GOOGLE_CLIENT_SECRET,
                "redirect_uri": uri,
                "code_verifier": code_verifier,
            },
        )
        claims = verify_id_token(
            _id_token(tokens), issuers=GOOGLE_ISSUERS, audience=config.GOOGLE_CLIENT_ID, nonce=nonce, jwks_url=GOOGLE_JWKS_URL
        )
        return Profile(
            subject=str(claims["sub"]),
            email=claims.get("email"),
            email_verified=_as_bool(claims.get("email_verified")),
            name=claims.get("name"),
        )

    if provider.id == "apple":
        tokens = _http_json(
            APPLE_TOKEN_URL,
            {
                "grant_type": "authorization_code",
                "code": code,
                "client_id": config.APPLE_CLIENT_ID,
                "client_secret": apple_client_secret(),
                "redirect_uri": uri,
            },
        )
        claims = verify_id_token(
            _id_token(tokens),
            issuers=(APPLE_ISSUER,),
            audience=config.APPLE_CLIENT_ID,
            nonce=nonce,
            jwks_url=APPLE_JWKS_URL,
            algorithms=("RS256",),
        )
        return Profile(
            subject=str(claims["sub"]),
            email=claims.get("email"),
            email_verified=_as_bool(claims.get("email_verified")),
            name=_apple_name(extra.get("user")),
        )

    if provider.id == "facebook":
        tokens = _http_json(
            _facebook_graph("/oauth/access_token")
            + "?"
            + urllib.parse.urlencode(
                {
                    "client_id": config.FACEBOOK_APP_ID,
                    "client_secret": config.FACEBOOK_APP_SECRET,
                    "redirect_uri": uri,
                    "code": code,
                    "code_verifier": code_verifier,
                }
            )
        )
        access_token = tokens.get("access_token")
        if not isinstance(access_token, str):
            raise SocialAuthError("provider_error", "no access_token from Facebook")
        proof = hmac.new(config.FACEBOOK_APP_SECRET.encode(), access_token.encode(), hashlib.sha256).hexdigest()
        me = _http_json(
            _facebook_graph("/me")
            + "?"
            + urllib.parse.urlencode({"fields": "id,name,email", "access_token": access_token, "appsecret_proof": proof})
        )
        if not me.get("id"):
            raise SocialAuthError("provider_error", "no user id from Facebook")
        return Profile(subject=str(me["id"]), email=me.get("email"), email_verified=False, name=me.get("name"))

    if provider.id == "dev":
        from app import dev_provider  # local import: dev-only module

        id_token = dev_provider.exchange(code, code_verifier, uri)
        claims = verify_id_token(
            id_token,
            issuers=(DEV_ISSUER,),
            audience=DEV_CLIENT_ID,
            nonce=nonce,
            key=dev_provider.SIGNING_KEY,
            algorithms=("HS256",),
        )
        return Profile(
            subject=str(claims["sub"]),
            email=claims.get("email"),
            email_verified=_as_bool(claims.get("email_verified")),
            name=claims.get("name"),
        )

    raise SocialAuthError("unknown_provider")


def _id_token(tokens: dict[str, Any]) -> str:
    token = tokens.get("id_token")
    if not isinstance(token, str):
        raise SocialAuthError("provider_error", "no id_token in the token response")
    return token

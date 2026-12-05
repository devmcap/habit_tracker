"""Social sign-in endpoints (Google, Apple, Facebook, dev) and the user's connected accounts.

Flow (authorization code + state + nonce + PKCE, handled server-side):

1. `GET /auth/oauth/{provider}/start` (login) or `POST /me/identities/{provider}` (link)
   creates an `OAuthFlow` row and a short-lived HttpOnly cookie holding a random token
   that identifies it, then sends the browser to the provider.
2. The provider redirects back to `/auth/oauth/{provider}/callback` (GET, or POST for
   Apple's form_post). The row found through the cookie must match `state`; it is deleted
   right away so a callback works once. The code is exchanged and the ID token's nonce
   checked (`social.exchange_code`).
3. Login: the session cookie is set and the browser goes to FRONTEND_URL + next path.
   Link: the identity is added and the browser goes to /settings. Failures go to
   /login (or /settings) with `?error=<code>`.
"""

import datetime as dt
import hmac
import html
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import config, identities, models, social
from app.auth import CurrentUser, as_aware, find_session, start_session
from app.convert import as_utc
from app.db import get_db
from app.models import utcnow
from app.security import hash_token, new_session_token

router = APIRouter(tags=["social sign-in"])

DbSession = Annotated[Session, Depends(get_db)]

FLOW_COOKIE = "ht_oauth_flow"
# Marks the second (same-site) POST of Apple's callback, see `_bounce_form_post`.
BOUNCE_FIELD = "_same_site"

ERROR_MESSAGES = {
    "access_denied": "Sign-in was cancelled.",
    "invalid_state": "The sign-in expired or was started in another browser. Try again.",
    "invalid_token": "The provider's answer could not be verified. Try again.",
    "provider_error": "The provider could not complete the sign-in. Try again later.",
    "email_missing": "The provider did not share an email address.",
    "email_in_use": "An account with this email already exists.",
    "identity_in_use": "That account is already connected to another user.",
    "provider_already_linked": "You already have an account from this provider connected.",
    "not_configured": "That sign-in option is not available.",
    "try_again": "Something went wrong. Try again.",
}


class ProviderOut(BaseModel):
    id: str
    name: str


class IdentityOut(BaseModel):
    provider: str
    provider_name: str
    email: str | None
    created_at: dt.datetime


class ConnectedAccountsOut(BaseModel):
    has_password: bool
    identities: list[IdentityOut]


class AuthorizationUrlOut(BaseModel):
    authorization_url: str


# ---------- Helpers ----------


def _safe_next(path: str | None) -> str:
    """Only same-site paths, never `//evil.com` or back to the auth pages."""
    if (
        not path
        or not path.startswith("/")
        or path.startswith("//")
        or "\\" in path
        or len(path) > 200
        or path.startswith(("/login", "/register"))
    ):
        return "/"
    return path


def _frontend(path: str, **query: str) -> str:
    from urllib.parse import urlencode

    return f"{config.FRONTEND_URL}{path}{'?' + urlencode(query) if query else ''}"


def _set_flow_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=FLOW_COOKIE,
        value=token,
        max_age=config.OAUTH_FLOW_TTL_MINUTES * 60,
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def _clear_flow_cookie(response: Response) -> None:
    response.delete_cookie(key=FLOW_COOKIE, path="/", httponly=True, secure=config.COOKIE_SECURE, samesite="lax")


def _begin_flow(
    db: Session, provider: social.Provider, intent: str, user_id: int | None, next_path: str
) -> tuple[str, str]:
    """Store a new flow. Returns (cookie token, provider authorization URL)."""
    now = utcnow()
    db.execute(delete(models.OAuthFlow).where(models.OAuthFlow.expires_at < now))
    state, nonce, verifier = social.new_flow_secrets()
    token = new_session_token()
    db.add(
        models.OAuthFlow(
            token_hash=hash_token(token),
            provider=provider.id,
            state=state,
            nonce=nonce,
            code_verifier=verifier,
            intent=intent,
            user_id=user_id,
            next_path=next_path,
            created_at=now,
            expires_at=now + dt.timedelta(minutes=config.OAUTH_FLOW_TTL_MINUTES),
        )
    )
    db.commit()
    return token, social.authorization_url(provider, state, nonce, verifier)


def _take_flow(db: Session, request: Request, provider_id: str) -> models.OAuthFlow | None:
    """Find this browser's flow and delete it (single use)."""
    token = request.cookies.get(FLOW_COOKIE)
    if not token:
        return None
    flow = db.scalar(select(models.OAuthFlow).where(models.OAuthFlow.token_hash == hash_token(token)))
    if flow is None:
        return None
    db.delete(flow)
    db.commit()
    if flow.provider != provider_id or as_aware(flow.expires_at) <= utcnow():
        return None
    return flow


def _bounce_form_post(fields: dict[str, str]) -> HTMLResponse:
    """Re-submit Apple's cross-site POST from our own origin.

    Our cookies are SameSite=Lax, so the browser leaves them out of the cross-site POST
    Apple's form_post makes. This page posts the same fields back to the same URL; that
    second POST is same-site, so the flow (and session) cookies come along.
    """
    inputs = "".join(
        f'<input type="hidden" name="{html.escape(k, quote=True)}" value="{html.escape(v, quote=True)}">'
        for k, v in fields.items()
        if k != BOUNCE_FIELD
    )
    page = (
        "<!doctype html><meta charset='utf-8'><title>Signing in…</title>"
        f"<form method='post'>{inputs}<input type='hidden' name='{BOUNCE_FIELD}' value='1'>"
        "<noscript><button type='submit'>Continue</button></noscript></form>"
        "<script>document.forms[0].submit()</script>"
    )
    return HTMLResponse(page, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


def _fail(intent: str, code: str, provider_id: str) -> RedirectResponse:
    page = "/settings" if intent == "link" else "/login"
    response = RedirectResponse(_frontend(page, error=code, provider=provider_id), status_code=303)
    _clear_flow_cookie(response)
    return response


def _finish(db: Session, request: Request, provider_id: str, params: dict[str, str]) -> Response:
    provider = social.get_provider(provider_id)
    if provider is None:
        return _fail("login", "not_configured", provider_id)

    flow = _take_flow(db, request, provider_id)
    if flow is None:
        return _fail("login", "invalid_state", provider_id)
    intent = flow.intent
    if not hmac.compare_digest(params.get("state", ""), flow.state):
        return _fail(intent, "invalid_state", provider_id)
    if params.get("error"):
        cancelled = params["error"] in ("access_denied", "user_cancelled_authorize")
        return _fail(intent, "access_denied" if cancelled else "provider_error", provider_id)
    code = params.get("code")
    if not code:
        return _fail(intent, "provider_error", provider_id)

    try:
        profile = social.exchange_code(provider, code, flow.code_verifier, flow.nonce, params)
        if intent == "link":
            # The flow was started by this user, and this browser must still be them.
            session = find_session(db, request)
            if session is None or session.user_id != flow.user_id:
                return _fail(intent, "invalid_state", provider_id)
            identities.link(db, session.user, provider_id, profile)
            response = RedirectResponse(_frontend("/settings", linked=provider_id), status_code=303)
        else:
            user = identities.sign_in(db, provider_id, profile)
            response = RedirectResponse(_frontend(flow.next_path), status_code=303)
            start_session(db, user, request, response)
    except social.SocialAuthError as exc:
        return _fail(intent, exc.code, provider_id)

    _clear_flow_cookie(response)
    return response


# ---------- Endpoints ----------


@router.get("/auth/providers", response_model=list[ProviderOut])
def list_providers():
    """Social sign-in options that are configured on this server (the frontend shows only these)."""
    return [ProviderOut(id=p.id, name=p.name) for p in social.configured_providers()]


@router.get("/auth/oauth/{provider_id}/start")
def start_login(provider_id: str, db: DbSession, next: str = "/") -> RedirectResponse:
    """Send the browser to the provider to sign in or sign up."""
    provider = social.get_provider(provider_id)
    if provider is None:
        return _fail("login", "not_configured", provider_id)
    token, url = _begin_flow(db, provider, "login", None, _safe_next(next))
    response = RedirectResponse(url, status_code=303)
    _set_flow_cookie(response, token)
    return response


@router.get("/auth/oauth/{provider_id}/callback")
def callback_get(provider_id: str, request: Request, db: DbSession) -> Response:
    return _finish(db, request, provider_id, dict(request.query_params))


@router.post("/auth/oauth/{provider_id}/callback")
async def callback_post(provider_id: str, request: Request, db: DbSession) -> Response:
    """Apple (response_mode=form_post) posts the code here."""
    form = await request.form()
    fields = {k: v for k, v in form.items() if isinstance(v, str)}
    if FLOW_COOKIE not in request.cookies and BOUNCE_FIELD not in fields:
        return _bounce_form_post(fields)
    return _finish(db, request, provider_id, fields)


@router.get("/me/identities", response_model=ConnectedAccountsOut)
def connected_accounts(user: CurrentUser):
    return ConnectedAccountsOut(
        has_password=user.password_hash is not None,
        identities=[
            IdentityOut(
                provider=i.provider,
                provider_name=social.provider_name(i.provider),
                email=i.email,
                created_at=as_utc(i.created_at),
            )
            for i in user.identities
        ],
    )


@router.post("/me/identities/{provider_id}", response_model=AuthorizationUrlOut)
def start_link(provider_id: str, user: CurrentUser, db: DbSession, response: Response):
    """Start connecting a provider to the logged-in account; the client navigates to the URL."""
    provider = social.get_provider(provider_id)
    if provider is None:
        raise HTTPException(status_code=404, detail=ERROR_MESSAGES["not_configured"])
    if any(i.provider == provider_id for i in user.identities):
        raise HTTPException(status_code=409, detail=ERROR_MESSAGES["provider_already_linked"])
    token, url = _begin_flow(db, provider, "link", user.id, "/settings")
    _set_flow_cookie(response, token)
    return AuthorizationUrlOut(authorization_url=url)


@router.delete("/me/identities/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
def unlink(provider_id: str, user: CurrentUser, db: DbSession) -> None:
    try:
        removed = identities.unlink(db, user, provider_id)
    except identities.LastSignInMethod:
        raise HTTPException(
            status_code=409,
            detail="This is your only way to sign in. Set a password or connect another account first.",
        )
    if not removed:
        raise HTTPException(status_code=404, detail="That account is not connected")

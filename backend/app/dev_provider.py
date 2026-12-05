"""DEV ONLY: a fake OpenID provider to exercise the social sign-in flow locally.

Enabled only with AUTH_DEV_PROVIDER=1 and a localhost PUBLIC_BASE_URL
(`social.dev_provider_enabled`); otherwise every route here answers 404.

It behaves like a real provider from the browser's point of view: the app redirects to
`/auth/dev-provider/authorize`, which shows a small consent page where you type the
identity to "sign in" as; approving redirects back to the app's callback with a one-time
code. The code is then exchanged in-process (no HTTP round trip) for an HS256 ID token
that carries the nonce, after checking the PKCE verifier and redirect URI, so the same
state/nonce/PKCE checks run as for Google.
"""

from __future__ import annotations

import hashlib
import hmac
import html
import secrets
import time
import urllib.parse
from dataclasses import dataclass

import jwt
from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app import social

# Per-process key: tokens from a previous run are useless, and it never leaves memory.
SIGNING_KEY = secrets.token_bytes(32)
CODE_TTL_SECONDS = 120


@dataclass
class _Grant:
    subject: str
    email: str
    email_verified: bool
    name: str
    nonce: str
    code_challenge: str
    redirect_uri: str
    expires: float


_codes: dict[str, _Grant] = {}


def _require_enabled() -> None:
    if not social.dev_provider_enabled():
        raise HTTPException(status_code=404, detail="Not Found")


def exchange(code: str, code_verifier: str, redirect_uri: str) -> str:
    """The provider's token endpoint: one-time code (+ PKCE verifier) -> signed ID token."""
    grant = _codes.pop(code, None)
    if grant is None or grant.expires < time.time():
        raise social.SocialAuthError("provider_error", "unknown or expired code")
    if not hmac.compare_digest(social.pkce_challenge(code_verifier), grant.code_challenge):
        raise social.SocialAuthError("provider_error", "PKCE verification failed")
    if grant.redirect_uri != redirect_uri:
        raise social.SocialAuthError("provider_error", "redirect_uri mismatch")
    now = int(time.time())
    return jwt.encode(
        {
            "iss": social.DEV_ISSUER,
            "aud": social.DEV_CLIENT_ID,
            "sub": grant.subject,
            "email": grant.email,
            "email_verified": grant.email_verified,
            "name": grant.name,
            "nonce": grant.nonce,
            "iat": now,
            "exp": now + 300,
        },
        SIGNING_KEY,
        algorithm="HS256",
    )


router = APIRouter(prefix="/auth/dev-provider", tags=["dev provider (local only)"], include_in_schema=False)

_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dev provider: sign in</title>
<style>
  body {{ font: 16px/1.5 system-ui, sans-serif; background: #f6f3ec; color: #1d1b16; margin: 0; }}
  main {{ max-width: 380px; margin: 8vh auto; padding: 24px; background: #fff; border: 1px solid #1d1b16; border-radius: 12px; }}
  h1 {{ font-size: 20px; margin: 0 0 4px; }}
  p {{ margin: 0 0 16px; color: #5c574b; font-size: 14px; }}
  label {{ display: block; font-size: 14px; font-weight: 600; margin: 12px 0 4px; }}
  input[type=text], input[type=email] {{ width: 100%; box-sizing: border-box; padding: 8px 10px; font: inherit;
    border: 1px solid #1d1b16; border-radius: 8px; }}
  .check {{ display: flex; gap: 8px; align-items: center; font-weight: 400; }}
  .row {{ display: flex; gap: 8px; margin-top: 20px; }}
  button {{ flex: 1; padding: 10px; font: inherit; font-weight: 600; border-radius: 8px; border: 1px solid #1d1b16;
    background: #fff; cursor: pointer; }}
  button[value=allow] {{ background: #1d1b16; color: #fff; }}
  .warn {{ font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: #8a5a00; margin-bottom: 8px; }}
</style></head>
<body><main>
  <div class="warn">Local development only</div>
  <h1>Sign in with Dev provider</h1>
  <p>This fake provider stands in for Google, Apple or Facebook. Choose who to sign in as.</p>
  <form method="post">
    {hidden}
    <label for="email">Email</label>
    <input id="email" name="email" type="email" value="dev.user@example.com" required>
    <label for="name">Name</label>
    <input id="name" name="name" type="text" value="Dev User" required>
    <label for="subject">Provider user id (sub)</label>
    <input id="subject" name="subject" type="text" placeholder="defaults to one derived from the email">
    <label class="check"><input name="email_verified" type="checkbox" value="1" checked> Email is verified</label>
    <div class="row">
      <button type="submit" name="action" value="deny">Cancel</button>
      <button type="submit" name="action" value="allow">Allow</button>
    </div>
  </form>
</main></body></html>"""

_PASSED_THROUGH = ("client_id", "redirect_uri", "state", "nonce", "code_challenge", "code_challenge_method")


def _check_client(client_id: str, redirect_uri: str) -> None:
    # Like a real provider: only the registered client and redirect URI are accepted.
    if client_id != social.DEV_CLIENT_ID or redirect_uri != social.redirect_uri("dev"):
        raise HTTPException(status_code=400, detail="Unknown client_id or redirect_uri")


@router.get("/authorize", response_class=HTMLResponse)
def authorize_page(request: Request) -> HTMLResponse:
    _require_enabled()
    params = request.query_params
    _check_client(params.get("client_id", ""), params.get("redirect_uri", ""))
    if params.get("code_challenge_method") != "S256" or not params.get("code_challenge"):
        raise HTTPException(status_code=400, detail="PKCE (S256) is required")
    hidden = "\n    ".join(
        f'<input type="hidden" name="{name}" value="{html.escape(params.get(name, ""), quote=True)}">'
        for name in _PASSED_THROUGH
    )
    return HTMLResponse(_PAGE.format(hidden=hidden), headers={"Cache-Control": "no-store"})


@router.post("/authorize")
def authorize_submit(
    client_id: str = Form(),
    redirect_uri: str = Form(),
    state: str = Form(""),
    nonce: str = Form(""),
    code_challenge: str = Form(),
    code_challenge_method: str = Form("S256"),
    action: str = Form("deny"),
    email: str = Form(""),
    name: str = Form(""),
    subject: str = Form(""),
    email_verified: str = Form(""),
) -> RedirectResponse:
    _require_enabled()
    _check_client(client_id, redirect_uri)
    if action != "allow":
        query = {"error": "access_denied", "state": state}
    else:
        email = email.strip().lower()
        sub = subject.strip() or "dev-" + hashlib.sha256(email.encode()).hexdigest()[:16]
        code = secrets.token_urlsafe(24)
        _codes[code] = _Grant(
            subject=sub,
            email=email,
            email_verified=email_verified == "1",
            name=name.strip(),
            nonce=nonce,
            code_challenge=code_challenge,
            redirect_uri=redirect_uri,
            expires=time.time() + CODE_TTL_SECONDS,
        )
        query = {"code": code, "state": state}
    return RedirectResponse(f"{redirect_uri}?{urllib.parse.urlencode(query)}", status_code=303)

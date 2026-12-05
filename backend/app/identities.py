"""Which user a social identity belongs to: sign-in, sign-up, linking and unlinking rules.

- An identity is found by (provider, provider_subject), never by email.
- Sign-in with an unknown identity:
  * provider says the email is verified and a user has it -> link to that user;
  * a user has that email but the provider does not vouch for it -> refuse
    (`email_in_use`): log in with the password and link from Settings instead;
  * nobody has it -> create a user without a password.
- Linking (from Settings) attaches the identity to the logged-in user whatever its email,
  unless the identity already belongs to someone else (`identity_in_use`).
- A user must keep at least one way to sign in: a password or one identity.
"""

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models
from app.social import Profile, SocialAuthError


def find_identity(db: Session, provider: str, subject: str) -> models.UserIdentity | None:
    return db.scalar(
        select(models.UserIdentity).where(
            models.UserIdentity.provider == provider, models.UserIdentity.provider_subject == subject
        )
    )


def _normalized_email(profile: Profile) -> str | None:
    email = (profile.email or "").strip().lower()
    return email or None


def _display_name(profile: Profile, email: str) -> str:
    name = (profile.name or "").strip() or email.split("@", 1)[0]
    return name[:50] or "New user"


def sign_in(db: Session, provider: str, profile: Profile) -> models.User:
    """Return the user for this identity, linking or creating one as the rules say."""
    email = _normalized_email(profile)
    identity = find_identity(db, provider, profile.subject)
    if identity is not None:
        if email and identity.email != email:
            identity.email = email  # keep the snapshot shown in Settings current
            db.commit()
        return identity.user

    if email is None:
        raise SocialAuthError("email_missing")

    user = db.scalar(select(models.User).where(models.User.email == email))
    if user is None:
        user = models.User(email=email, password_hash=None, display_name=_display_name(profile, email))
        db.add(user)
    elif not profile.email_verified:
        raise SocialAuthError("email_in_use")
    elif any(i.provider == provider for i in user.identities):
        # Same email, but a different account at this provider than the one already linked.
        raise SocialAuthError("provider_already_linked")

    db.add(models.UserIdentity(user=user, provider=provider, provider_subject=profile.subject, email=email))
    try:
        db.commit()
    except IntegrityError:  # a concurrent request created the same user or identity
        db.rollback()
        raise SocialAuthError("try_again")
    db.refresh(user)
    return user


def link(db: Session, user: models.User, provider: str, profile: Profile) -> None:
    """Attach the identity to `user` (idempotent if it is already theirs)."""
    identity = find_identity(db, provider, profile.subject)
    if identity is not None:
        if identity.user_id != user.id:
            raise SocialAuthError("identity_in_use")
        return
    if any(i.provider == provider for i in user.identities):
        # One account per provider keeps "Connected accounts" simple to reason about.
        raise SocialAuthError("provider_already_linked")
    db.add(
        models.UserIdentity(
            user_id=user.id, provider=provider, provider_subject=profile.subject, email=_normalized_email(profile)
        )
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise SocialAuthError("identity_in_use")


def sign_in_methods(user: models.User) -> int:
    return (1 if user.password_hash else 0) + len(user.identities)


class LastSignInMethod(Exception):
    """Removing this identity would leave the user unable to sign in."""


def unlink(db: Session, user: models.User, provider: str) -> bool:
    """Remove the user's identity for `provider`. False if there was none."""
    identity = next((i for i in user.identities if i.provider == provider), None)
    if identity is None:
        return False
    if sign_in_methods(user) <= 1:
        raise LastSignInMethod()
    user.identities.remove(identity)
    db.commit()
    return True

import os

# Must be set before the app is imported so nothing touches the real database file.
os.environ["DATABASE_URL"] = "sqlite://"

from collections.abc import Callable, Iterator  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app import config  # noqa: E402
from app.db import Base, get_db, make_engine  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "correct-horse"


@pytest.fixture(autouse=True)
def upload_dir(tmp_path, monkeypatch):
    """Avatars go to a per-test temporary folder, never to backend/uploads."""
    folder = tmp_path / "uploads"
    monkeypatch.setattr(config, "UPLOAD_DIR", folder)
    return folder


@pytest.fixture
def make_client() -> Iterator[Callable[[], TestClient]]:
    """Factory for TestClients sharing one fresh in-memory database.

    Each client has its own cookie jar, so each one acts as a separate browser.
    """
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_get_db():
        with TestSession() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    clients: list[TestClient] = []

    def factory() -> TestClient:
        c = TestClient(app)
        c.__enter__()
        clients.append(c)
        return c

    yield factory
    for c in clients:
        c.__exit__(None, None, None)
    app.dependency_overrides.clear()
    engine.dispose()


def register(client: TestClient, email: str, password: str = PASSWORD, display_name: str = "Tester") -> dict:
    response = client.post(
        "/auth/register", json={"email": email, "password": password, "display_name": display_name}
    )
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def anon_client(make_client) -> TestClient:
    return make_client()


@pytest.fixture
def client(make_client) -> TestClient:
    """A logged-in client (registration starts a session)."""
    c = make_client()
    register(c, "ana@example.com", display_name="Ana")
    return c

"""FastAPI application: wiring only (CORS, routers, table creation)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import models  # noqa: F401  (registers the tables on Base.metadata)
from app.db import Base, engine
from app import dev_provider
from app.routers import auth, habits, me, oauth, tasks, today, uploads


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Temporary: Alembic migrations will replace this later.
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="Habit Tracker API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, str]:
    """Tell clients the API process is up and answering requests."""
    return {"status": "ok"}


app.include_router(auth.router)
app.include_router(oauth.router)
# DEV ONLY fake OAuth provider; every route answers 404 unless explicitly enabled.
app.include_router(dev_provider.router)
app.include_router(me.router)
app.include_router(habits.router)
app.include_router(tasks.router)
app.include_router(today.router)
app.include_router(uploads.router)

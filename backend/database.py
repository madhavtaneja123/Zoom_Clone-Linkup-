import logging
import os
from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

logger = logging.getLogger(__name__)

_raw_database_url = os.environ.get("DATABASE_URL", "").strip()
if _raw_database_url:
    if _raw_database_url.startswith("postgres://"):
        _raw_database_url = "postgresql://" + _raw_database_url[len("postgres://") :]
    if _raw_database_url.startswith("postgresql://"):
        _raw_database_url = "postgresql+psycopg2://" + _raw_database_url[len("postgresql://") :]
    SQLALCHEMY_DATABASE_URL = _raw_database_url
    _is_sqlite = False
else:
    if os.environ.get("RENDER"):
        logger.warning(
            "RENDER is set without DATABASE_URL; falling back to SQLite and data will be lost when the server sleeps or restarts."
        )
    DEFAULT_SQLITE_PATH = Path(__file__).resolve().parent / "linkup.db"
    _raw_sqlite_path = os.environ.get("SQLITE_PATH", "").strip()
    SQLITE_PATH = Path(_raw_sqlite_path) if _raw_sqlite_path else DEFAULT_SQLITE_PATH
    SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)
    SQLALCHEMY_DATABASE_URL = f"sqlite:///{SQLITE_PATH}"
    _is_sqlite = True

if _is_sqlite:
    engine = create_engine(
        SQLALCHEMY_DATABASE_URL,
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        """Enable SQLite foreign key enforcement and WAL mode on every connection."""
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()
else:
    engine = create_engine(
        SQLALCHEMY_DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=300,
    )

    @event.listens_for(engine, "connect")
    def _set_postgres_timezone(dbapi_connection, _connection_record) -> None:
        """Ensure PostgreSQL connections run in UTC."""
        cursor = dbapi_connection.cursor()
        cursor.execute("SET TIME ZONE 'UTC'")
        cursor.close()
        dbapi_connection.commit()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy ORM models."""


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request and close it reliably."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

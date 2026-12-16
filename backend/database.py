# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false

"""MongoDB-backed persistence with a small SQLite compatibility view.

The route layer already uses well-tested SQL-shaped operations. Each request
gets an in-memory SQLite view loaded from MongoDB, and changes are flushed back
to MongoDB when the context closes. MongoDB remains the source of truth while
the existing route behavior stays stable during the migration.
"""
import json
import os
import sqlite3
from contextlib import contextmanager
from typing import Any, Generator

from pymongo import MongoClient

MONGODB_URI = os.environ.get("MONGODB_URI")
MONGODB_DATABASE = os.environ.get("MONGODB_DATABASE", "resume_screening")
DB_PATH = os.path.abspath(os.environ.get(
    "DATABASE_PATH",
    os.path.join(os.path.dirname(__file__), "..", "data", "app.db"),
))
USE_MONGODB = bool(MONGODB_URI)

_mongo_client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=3000) if USE_MONGODB else None
_mongo_db = _mongo_client[MONGODB_DATABASE] if _mongo_client is not None else None

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'candidate')),
    created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_by INTEGER,
    title TEXT NOT NULL,
    department TEXT,
    description TEXT NOT NULL,
    required_skills TEXT NOT NULL,
    nice_to_have_skills TEXT,
    min_experience_years REAL DEFAULT 0,
    shortlist_threshold REAL DEFAULT 60,
    created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL,
    user_id INTEGER,
    filename TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    name TEXT,
    email TEXT,
    phone TEXT,
    raw_text TEXT,
    skills_found TEXT,
    experience_years REAL,
    education TEXT,
    overall_score REAL,
    skill_score REAL,
    experience_score REAL,
    semantic_score REAL,
    status TEXT DEFAULT 'new',
    created_at TEXT DEFAULT (datetime('now'))
);
"""
COLLECTIONS = ("users", "app_settings", "jobs", "candidates")


def _check_mongo() -> None:
    if _mongo_client is not None:
        _mongo_client.admin.command("ping")


def _create_view() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(SCHEMA)
    return conn


def _load_view(conn: sqlite3.Connection) -> None:
    for collection_name in COLLECTIONS:
        documents = list(_mongo_db[collection_name].find({}))
        if collection_name == "app_settings":
            rows = [(str(doc["_id"]), str(doc.get("value", ""))) for doc in documents]
            conn.executemany("INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)", rows)
            continue

        columns = {
            "users": ("id", "name", "email", "phone", "password_hash", "role", "created_at"),
            "jobs": ("id", "created_by", "title", "department", "description", "required_skills", "nice_to_have_skills", "min_experience_years", "shortlist_threshold", "created_at"),
            "candidates": ("id", "job_id", "user_id", "filename", "stored_path", "name", "email", "phone", "raw_text", "skills_found", "experience_years", "education", "overall_score", "skill_score", "experience_score", "semantic_score", "status", "created_at"),
        }[collection_name]
        if documents:
            placeholders = ",".join("?" for _ in columns)
            values = [tuple(doc.get(column) for column in columns) for doc in documents]
            conn.executemany(
                f"INSERT INTO {collection_name} ({','.join(columns)}) VALUES ({placeholders})",
                values,
            )
    conn.commit()


def _flush_view(conn: sqlite3.Connection) -> None:
    for collection_name in COLLECTIONS:
        _mongo_db[collection_name].delete_many({})
        if collection_name == "app_settings":
            documents = [{"_id": row["key"], "value": row["value"]} for row in conn.execute("SELECT * FROM app_settings")]
        else:
            rows = conn.execute(f"SELECT * FROM {collection_name}").fetchall()
            documents = []
            for row in rows:
                document = {key: row[key] for key in row.keys()}
                document["_id"] = document.pop("id")
                documents.append(document)
        if documents:
            _mongo_db[collection_name].insert_many(documents, ordered=False)


def _migrate_legacy_sqlite() -> None:
    if not os.path.exists(DB_PATH):
        return
    if any(_mongo_db[name].count_documents({}) for name in COLLECTIONS):
        return

    legacy = sqlite3.connect(DB_PATH)
    legacy.row_factory = sqlite3.Row
    try:
        for collection_name in COLLECTIONS:
            try:
                rows = legacy.execute(f"SELECT * FROM {collection_name}").fetchall()
            except sqlite3.OperationalError:
                continue
            documents: list[dict[str, Any]] = []
            for row in rows:
                if collection_name == "app_settings":
                    documents.append({"_id": row["key"], "value": row["value"]})
                else:
                    document = {key: row[key] for key in row.keys()}
                    document["_id"] = document.pop("id")
                    documents.append(document)
            if documents:
                _mongo_db[collection_name].insert_many(documents, ordered=False)
    finally:
        legacy.close()


def init_db() -> None:
    """Initialize MongoDB or the local SQLite database."""
    if USE_MONGODB:
        _check_mongo()
        _migrate_legacy_sqlite()
        _mongo_db.users.create_index("email", unique=True)
        _mongo_db.users.create_index("phone", unique=True, partialFilterExpression={"phone": {"$type": "string"}})
        _mongo_db.jobs.create_index([("created_by", 1), ("created_at", -1)])
        _mongo_db.candidates.create_index([("job_id", 1), ("overall_score", -1)])
        _mongo_db.candidates.create_index([("job_id", 1), ("created_at", -1)])
        return

    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        conn.executescript(SCHEMA)
        conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_created_by ON jobs(created_by)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_candidates_job_score ON candidates(job_id, overall_score)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_candidates_job_created ON candidates(job_id, created_at)")
        conn.commit()
    finally:
        conn.close()


@contextmanager
def get_conn() -> Generator[sqlite3.Connection, None, None]:
    if USE_MONGODB:
        _check_mongo()
        conn = _create_view()
        _load_view(conn)
    else:
        os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.executescript(SCHEMA)
    try:
        yield conn
        conn.commit()
        if USE_MONGODB:
            _flush_view(conn)
    finally:
        conn.close()


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return {key: row[key] for key in row.keys()} if row else None


def dumps(obj: Any) -> str:
    return json.dumps(obj if obj is not None else [])


def loads(text: str | None) -> list[Any]:
    try:
        return json.loads(text) if text else []
    except (TypeError, json.JSONDecodeError):
        return []


def get_setting(key: str, default: Any = None) -> Any:
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default


def set_setting(key: str, value: Any) -> None:
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
        conn.commit()

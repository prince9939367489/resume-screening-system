"""
Lightweight auth for the resume screening system.

Design choices, on purpose:
  - Password hashing uses stdlib `hashlib.pbkdf2_hmac` (no compiled deps like
    bcrypt) so `pip install` never fails on Windows without build tools.
  - Sessions are stateless JWTs. The frontend stores the token in
    localStorage and sends it as `Authorization: Bearer <token>`. "Logout"
    is simply the frontend discarding the token.
    - All accounts are admin accounts because this is a private recruiter
        workspace.
"""
import hashlib
import hmac
import os
import time
import secrets
from collections.abc import Callable
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Header

try:
    from . import database as db
except ImportError:  # pragma: no cover - direct backend-folder execution
    import database as db

# --- change these before any real deployment ---
SECRET_KEY = os.environ.get("APP_SECRET_KEY", "dev-secret-change-me-please")
# ------------------------------------------------

TOKEN_TTL_SECONDS = 7 * 24 * 3600  # 7 days
PBKDF2_ITERATIONS = 260_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), PBKDF2_ITERATIONS)
    return f"{salt}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, digest_hex = stored_hash.split("$")
    except ValueError:
        return False
    check = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), PBKDF2_ITERATIONS)
    return hmac.compare_digest(check.hex(), digest_hex)


def create_token(user_id: int, role: str) -> str:
    payload: dict[str, Any] = {"sub": user_id, "role": role, "exp": int(time.time()) + TOKEN_TTL_SECONDS}
    return str(jwt.encode(payload, SECRET_KEY, algorithm="HS256"))


def decode_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired, please log in again")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid session, please log in again")


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Not authenticated")
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_token(token)

    with db.get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (payload["sub"],)).fetchone()
        if not row:
            raise HTTPException(401, "User no longer exists")
        if row["role"] != "admin":
            raise HTTPException(403, "This workspace is restricted to admin accounts")
        return {"id": row["id"], "name": row["name"], "email": row["email"], "phone": row["phone"], "role": row["role"]}


def require_role(role: str) -> Callable[[dict[str, Any]], dict[str, Any]]:
    def dependency(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user["role"] != role:
            raise HTTPException(403, f"This action requires a {role} account")
        return user
    return dependency

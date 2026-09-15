import os
import sqlite3
import uuid
from contextlib import asynccontextmanager
from typing import Any, List, Optional

from fastapi import FastAPI, HTTPException, UploadFile, File, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, field_validator

try:
    from . import database as db
    from . import parser as resume_parser
    from . import scoring
    from . import auth
except ImportError:  # pragma: no cover - direct backend-folder execution
    import database as db
    import parser as resume_parser
    import scoring
    import auth

APP_DIR = os.path.dirname(__file__)
DATA_DIR = os.path.abspath(os.path.join(APP_DIR, "..", "data"))
RESUME_DIR = os.path.join(DATA_DIR, "resumes")
FRONTEND_DIR = os.path.abspath(os.path.join(APP_DIR, "..", "frontend"))

os.makedirs(RESUME_DIR, exist_ok=True)

@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="AI Resume Screening & Recruitment System", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# Auth
# ============================================================

def _validate_email(v: str) -> str:
    v = v.strip().lower()
    if "@" not in v or "." not in v.split("@")[-1] or len(v) < 5:
        raise ValueError("Enter a valid email address")
    return v


def _validate_phone(v: str) -> str:
    digits = "".join(char for char in v if char.isdigit())
    if len(digits) < 7 or len(digits) > 15:
        raise ValueError("Enter a valid mobile number")
    return digits


class SignupRequest(BaseModel):
    name: str
    email: str
    phone: str
    password: str

    _validate = field_validator("email")(_validate_email)
    _validate_phone_number = field_validator("phone")(_validate_phone)


class LoginRequest(BaseModel):
    identifier: str
    password: str


class ForgotPasswordRequest(BaseModel):
    identifier: str
    new_password: str


class ProfileUpdate(BaseModel):
    name: str
    email: str
    phone: str
    current_password: Optional[str] = None
    new_password: Optional[str] = None

    _validate = field_validator("email")(_validate_email)
    _validate_phone_number = field_validator("phone")(_validate_phone)


def _user_public(row: dict[str, Any]) -> dict[str, Any]:
    return {"id": row["id"], "name": row["name"], "email": row["email"], "phone": row["phone"], "role": row["role"]}


@app.post("/api/auth/signup")
def signup(payload: SignupRequest) -> dict[str, Any]:
    if len(payload.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")

    with db.get_conn() as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE email = ? OR phone = ?", (payload.email, payload.phone)
        ).fetchone()
        if existing:
            raise HTTPException(409, "An account with this email or mobile number already exists")

        cur = conn.execute(
            "INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)",
            (payload.name.strip(), payload.email.lower(), payload.phone, auth.hash_password(payload.password), "admin"),
        )
        conn.commit()
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()

    token = auth.create_token(user_row["id"], user_row["role"])
    return {"token": token, "user": _user_public(user_row)}


@app.post("/api/auth/login")
def login(payload: LoginRequest) -> dict[str, Any]:
    identifier = payload.identifier.strip()
    lookup = identifier.lower() if "@" in identifier else _validate_phone(identifier)
    with db.get_conn() as conn:
        column = "email" if "@" in identifier else "phone"
        row = conn.execute(f"SELECT * FROM users WHERE {column} = ?", (lookup,)).fetchone()
    if not row or row["role"] != "admin" or not auth.verify_password(payload.password, row["password_hash"]):
        raise HTTPException(401, "Incorrect email or password")

    token = auth.create_token(row["id"], row["role"])
    return {"token": token, "user": _user_public(row)}


@app.post("/api/auth/forgot-password")
def forgot_password(payload: ForgotPasswordRequest) -> dict[str, str]:
    if len(payload.new_password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")

    identifier = payload.identifier.strip()
    if not identifier:
        raise HTTPException(400, "Enter your email or mobile number")
    if "@" in identifier:
        lookup = _validate_email(identifier)
        column = "email"
    else:
        lookup = _validate_phone(identifier)
        column = "phone"

    with db.get_conn() as conn:
        row = conn.execute(
            f"SELECT id FROM users WHERE {column} = ? AND role = 'admin'", (lookup,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "No admin account found with that email or mobile number")
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (auth.hash_password(payload.new_password), row["id"]),
        )
        conn.commit()

    return {"message": "Password updated successfully"}


@app.get("/api/auth/me")
def me(user: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, Any]:
    return user


@app.patch("/api/auth/me")
def update_profile(payload: ProfileUpdate, user: dict[str, Any] = Depends(auth.get_current_user)) -> dict[str, Any]:
    name = payload.name.strip()
    email = payload.email.strip().lower()
    phone = payload.phone
    if not name:
        raise HTTPException(400, "Name cannot be empty")
    if payload.new_password and len(payload.new_password) < 6:
        raise HTTPException(400, "New password must be at least 6 characters")
    if payload.new_password and not payload.current_password:
        raise HTTPException(400, "Enter your current password to set a new one")
    with db.get_conn() as conn:
        duplicate = conn.execute(
            "SELECT id FROM users WHERE (email = ? OR phone = ?) AND id != ?", (email, phone, user["id"])
        ).fetchone()
        if duplicate:
            raise HTTPException(409, "That email or mobile number is already in use")

        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        if payload.new_password:
            current_password = payload.current_password
            if current_password is None:
                raise HTTPException(400, "Enter your current password to set a new one")
            if not auth.verify_password(current_password, row["password_hash"]):
                raise HTTPException(401, "Current password is incorrect")

        if payload.new_password:
            conn.execute(
                "UPDATE users SET name = ?, email = ?, phone = ?, password_hash = ? WHERE id = ?",
                (name, email, phone, auth.hash_password(payload.new_password), user["id"]),
            )
        else:
            conn.execute("UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?", (name, email, phone, user["id"]))
        conn.commit()
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()

    return _user_public(updated)


@app.get("/api/admin/overview")
def admin_overview(admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, Any]:
    with db.get_conn() as conn:
        totals = conn.execute(
            """SELECT COUNT(DISTINCT j.id) AS total_jobs,
                      COUNT(c.id) AS total_candidates,
                      SUM(CASE WHEN c.status = 'shortlisted' THEN 1 ELSE 0 END) AS shortlisted,
                      SUM(CASE WHEN c.status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
                      SUM(CASE WHEN c.status = 'interview' THEN 1 ELSE 0 END) AS interviews
               FROM jobs j LEFT JOIN candidates c ON c.job_id = j.id
               WHERE j.created_by = ?""",
            (admin["id"],),
        ).fetchone()
        recent = conn.execute(
            """SELECT c.id, c.name, c.email, c.overall_score, c.status, c.created_at,
                      j.title AS job_title
               FROM candidates c JOIN jobs j ON j.id = c.job_id
               WHERE j.created_by = ?
               ORDER BY c.created_at DESC LIMIT 6""",
            (admin["id"],),
        ).fetchall()
        skill_rows = conn.execute(
            "SELECT c.skills_found FROM candidates c JOIN jobs j ON j.id = c.job_id WHERE j.created_by = ?",
            (admin["id"],),
        ).fetchall()

    data: dict[str, Any] = db.row_to_dict(totals) or {}
    data["shortlisted"] = data.get("shortlisted") or 0
    data["rejected"] = data.get("rejected") or 0
    data["interviews"] = data.get("interviews") or 0
    data["review"] = (data.get("total_candidates") or 0) - data["shortlisted"] - data["rejected"] - data["interviews"]

    skill_counts: dict[str, int] = {}
    for row in skill_rows:
        for skill in db.loads(str(row["skills_found"])):
            if not isinstance(skill, str):
                continue
            key = skill.strip().lower()
            if key:
                skill_counts[key] = skill_counts.get(key, 0) + 1

    data["top_skills"] = [
        {"name": name, "count": count}
        for name, count in sorted(skill_counts.items(), key=lambda item: (-int(item[1]), str(item[0])))[:10]
    ]
    data["recent_candidates"] = [db.row_to_dict(row) for row in recent]
    return data


# ============================================================
# Admin: job requisitions
# ============================================================

class JobCreate(BaseModel):
    title: str
    department: Optional[str] = ""
    description: str
    required_skills: List[str] = []
    nice_to_have_skills: List[str] = []
    min_experience_years: float = 0
    shortlist_threshold: float = 60


class StatusUpdate(BaseModel):
    status: str


def serialize_job(row: sqlite3.Row | None) -> dict[str, Any] | None:
    d = db.row_to_dict(row)
    if d is None:
        return None
    d["required_skills"] = db.loads(str(d.get("required_skills")))
    d["nice_to_have_skills"] = db.loads(str(d.get("nice_to_have_skills")))
    return d


def _get_owned_job_or_404(conn: sqlite3.Connection, job_id: int, admin_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Job not found")
    if row["created_by"] is not None and row["created_by"] != admin_id:
        raise HTTPException(403, "You don't manage this requisition")
    return row


@app.post("/api/jobs")
def create_job(job: JobCreate, admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, Any] | None:
    with db.get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO jobs (created_by, title, department, description, required_skills,
               nice_to_have_skills, min_experience_years, shortlist_threshold)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                admin["id"], job.title, job.department, job.description,
                db.dumps(job.required_skills), db.dumps(job.nice_to_have_skills),
                job.min_experience_years, job.shortlist_threshold,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (cur.lastrowid,)).fetchone()
        return serialize_job(row)


@app.get("/api/jobs")
def list_jobs(admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> list[dict[str, Any]]:
    with db.get_conn() as conn:
        rows = conn.execute(
            """SELECT j.*,
               (SELECT COUNT(*) FROM candidates c WHERE c.job_id = j.id) as candidate_count
               FROM jobs j WHERE j.created_by = ? ORDER BY j.created_at DESC""",
            (admin["id"],),
        ).fetchall()
        jobs: list[dict[str, Any]] = []
        for r in rows:
            job = serialize_job(r)
            if job is not None:
                jobs.append(job)
        return jobs


@app.get("/api/jobs/{job_id}")
def get_job(job_id: int, admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, Any] | None:
    with db.get_conn() as conn:
        row = _get_owned_job_or_404(conn, job_id, admin["id"])
        return serialize_job(row)


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: int, admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, bool]:
    with db.get_conn() as conn:
        _get_owned_job_or_404(conn, job_id, admin["id"])
        candidates = conn.execute("SELECT stored_path FROM candidates WHERE job_id = ?", (job_id,)).fetchall()
        for c in candidates:
            try:
                os.remove(c["stored_path"])
            except OSError:
                pass
        conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
        conn.commit()
        return {"deleted": True}


# ============================================================
# Admin: resume upload & candidate management
# ============================================================

ALLOWED_EXT = (".pdf", ".docx", ".txt")


def serialize_candidate(row: sqlite3.Row | None) -> dict[str, Any] | None:
    d = db.row_to_dict(row)
    if d is None:
        return None
    d["skills_found"] = db.loads(str(d.get("skills_found")))
    d["education"] = db.loads(str(d.get("education")))
    d.pop("raw_text", None)
    return d


def _parse_score_store(job: dict[str, Any], job_id: int, filename: str, file_bytes: bytes, user_id: Optional[int]) -> dict[str, Any]:
    parsed: dict[str, Any] = resume_parser.parse_resume(filename, file_bytes)
    score: dict[str, Any] = scoring.score_candidate(job, parsed["raw_text"], parsed["skills_found"], parsed["experience_years"])
    decision = scoring.decision_for_score(score["overall_score"], job.get("shortlist_threshold", 60))

    stored_name = f"{uuid.uuid4().hex}_{filename}"
    stored_path = os.path.join(RESUME_DIR, stored_name)
    with open(stored_path, "wb") as out:
        out.write(file_bytes)

    initial_status = "shortlisted" if decision == "selected" else "new"

    with db.get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO candidates
               (job_id, user_id, filename, stored_path, name, email, phone, raw_text,
                skills_found, experience_years, education, overall_score,
                skill_score, experience_score, semantic_score, status)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                job_id, user_id, filename, stored_path, parsed["name"], parsed["email"],
                parsed["phone"], parsed["raw_text"], db.dumps(parsed["skills_found"]),
                parsed["experience_years"], db.dumps(parsed["education"]),
                score["overall_score"], score["skill_score"],
                score["experience_score"], score["semantic_score"], initial_status,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM candidates WHERE id = ?", (cur.lastrowid,)).fetchone()

    cand = serialize_candidate(row)
    if cand is None:
        raise HTTPException(500, "Could not store candidate record")
    cand["matched_skills"] = score["matched_skills"]
    cand["missing_skills"] = score["missing_skills"]
    cand["decision"] = decision
    return cand


@app.post("/api/jobs/{job_id}/resumes")
async def upload_resumes(job_id: int, files: List[UploadFile] = File(...),
                          admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, list[dict[str, Any]]]:
    with db.get_conn() as conn:
        job_row = _get_owned_job_or_404(conn, job_id, admin["id"])
        job = serialize_job(job_row)

    if job is None:
        raise HTTPException(404, "Job not found")

    results: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    for f in files:
        fname = f.filename or ""
        if not fname.lower().endswith(ALLOWED_EXT):
            errors.append({"filename": fname, "error": "Unsupported file type"})
            continue
        try:
            file_bytes = await f.read()
            cand = _parse_score_store(job, job_id, fname, file_bytes, user_id=None)
            results.append(cand)
        except Exception as e:
            errors.append({"filename": fname, "error": str(e)})

    return {"uploaded": results, "errors": errors}


@app.get("/api/jobs/{job_id}/candidates")
def list_candidates(job_id: int, sort: str = "score", admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> list[dict[str, Any]]:
    order_by = "overall_score DESC"
    if sort == "name":
        order_by = "name ASC"
    elif sort == "recent":
        order_by = "created_at DESC"

    with db.get_conn() as conn:
        job_row = _get_owned_job_or_404(conn, job_id, admin["id"])
        job = serialize_job(job_row)
        if job is None:
            raise HTTPException(404, "Job not found")
        rows = conn.execute(f"SELECT * FROM candidates WHERE job_id = ? ORDER BY {order_by}", (job_id,)).fetchall()
        candidates: list[dict[str, Any]] = []
        for r in rows:
            c = serialize_candidate(r)
            if c is None:
                continue
            _, matched, missing = scoring.skill_match_score(
                job["required_skills"], job["nice_to_have_skills"], c["skills_found"]
            )
            c["matched_skills"] = matched
            c["missing_skills"] = missing
            c["decision"] = scoring.decision_for_score(c["overall_score"], job.get("shortlist_threshold", 60))
            candidates.append(c)
        return candidates


def _candidate_owned_by_admin(conn: sqlite3.Connection, candidate_id: int, admin_id: int) -> tuple[sqlite3.Row, sqlite3.Row | None]:
    row = conn.execute("SELECT * FROM candidates WHERE id = ?", (candidate_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Candidate not found")
    job_row = conn.execute("SELECT * FROM jobs WHERE id = ?", (row["job_id"],)).fetchone()
    if job_row and job_row["created_by"] is not None and job_row["created_by"] != admin_id:
        raise HTTPException(403, "You don't manage this candidate")
    return row, job_row


@app.get("/api/candidates/{candidate_id}")
def get_candidate(candidate_id: int, admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, Any]:
    with db.get_conn() as conn:
        row, job_row = _candidate_owned_by_admin(conn, candidate_id, admin["id"])
        cand = serialize_candidate(row)
        if cand is None:
            raise HTTPException(404, "Candidate not found")
        cand["raw_text"] = row["raw_text"]
        job = serialize_job(job_row)
        if job is None:
            raise HTTPException(404, "Job not found")
        _, matched, missing = scoring.skill_match_score(
            job["required_skills"], job["nice_to_have_skills"], cand["skills_found"]
        )
        cand["matched_skills"] = matched
        cand["missing_skills"] = missing
        cand["decision"] = scoring.decision_for_score(cand["overall_score"], job.get("shortlist_threshold", 60))
        return cand


@app.patch("/api/candidates/{candidate_id}/status")
def update_status(candidate_id: int, update: StatusUpdate, admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, Any] | None:
    if update.status not in ("new", "shortlisted", "rejected", "interview"):
        raise HTTPException(400, "Invalid status")
    with db.get_conn() as conn:
        _candidate_owned_by_admin(conn, candidate_id, admin["id"])
        conn.execute("UPDATE candidates SET status = ? WHERE id = ?", (update.status, candidate_id))
        conn.commit()
        row = conn.execute("SELECT * FROM candidates WHERE id = ?", (candidate_id,)).fetchone()
        return serialize_candidate(row)


@app.delete("/api/candidates/{candidate_id}")
def delete_candidate(candidate_id: int, admin: dict[str, Any] = Depends(auth.require_role("admin"))) -> dict[str, bool]:
    with db.get_conn() as conn:
        row, _ = _candidate_owned_by_admin(conn, candidate_id, admin["id"])
        try:
            os.remove(row["stored_path"])
        except OSError:
            pass
        conn.execute("DELETE FROM candidates WHERE id = ?", (candidate_id,))
        conn.commit()
        return {"deleted": True}


@app.get("/api/candidates/{candidate_id}/download")
def download_resume(candidate_id: int, admin: dict[str, Any] = Depends(auth.require_role("admin"))):
    with db.get_conn() as conn:
        row, _ = _candidate_owned_by_admin(conn, candidate_id, admin["id"])
        if not os.path.exists(row["stored_path"]):
            raise HTTPException(404, "File not found")
        return FileResponse(row["stored_path"], filename=row["filename"])


# ============================================================
# Frontend (static)
# ============================================================

app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")

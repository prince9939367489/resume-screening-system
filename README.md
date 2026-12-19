# Intake — AI-Powered Resume Screening & Recruitment System

A full-stack app with an **Admin/Recruiter** dashboard for posting requisitions
and screening a ranked stack of candidates.

**Live portfolio demo:** [Explore the read-only recruiter dashboard](https://prince-intake-resume-demo.princekumar120207.chatgpt.site)

The public demo uses clearly labeled fictional data and does not upload or store resumes. The full FastAPI and MongoDB application runs locally; it needs no external API keys or paid services.

## Accounts & roles

- **Sign up once, log in anytime after** — admin accounts are stored in MongoDB
  with a hashed password (stdlib `pbkdf2_hmac`).
- Admins can post requisitions, bulk-upload resumes, review a ranked candidate
  stack, shortlist/reject, and download resumes.
- Sessions are JWTs stored in the browser's `localStorage`. "Log out" simply
  discards the token client-side.

## How scoring works

The score measures overlap with the job description and configured requirements. It is not a probability of success. Different wording or a parsing error can change the result. Review the original resume before making a hiring decision.

Every resume uploaded by an admin gets a composite 0–100 match score blending:
- **Text similarity** — TF-IDF cosine similarity between the resume and the job description
- **Skill match** — overlap between the job's required/nice-to-have skills and skills detected in the resume
- **Experience match** — detected years of experience vs. the job's minimum

Each requisition has an **auto-select threshold** (set by the admin when
creating it, default 60). An uploaded resume's score is compared against that
threshold as soon as it is processed:
- score ≥ threshold → **Selected**
- score < threshold → **Not selected**

The decision is returned with the scoring result and shown in the recruiter
workspace. Admins can still review the full ranked stack and manually
shortlist/reject regardless of the automatic decision.

This uses classical, fully local NLP (TF-IDF + cosine similarity via
scikit-learn, plus regex/keyword extraction) rather than a paid LLM API — it
runs offline, is fast, costs nothing per resume, and is easy to audit/tune.

## Project structure

```
resume-screening-system/
├── backend/
│   ├── main.py          # FastAPI app — auth and admin routes
│   ├── auth.py            # Password hashing + JWT issuing/verification
│   ├── database.py       # MongoDB persistence & compatibility helpers
│   ├── parser.py          # Resume text extraction + field parsing
│   ├── scoring.py        # TF-IDF + skill/experience scoring + decision
│   └── requirements.txt
├── frontend/
│   ├── index.html        # Auth screen + admin dashboard
│   ├── style.css
│   └── app.js             # Vanilla JS — no build step needed
└── data/                  # Created automatically: uploaded files
```

## Setup & run

Requires Python 3.10+. By default, the app uses SQLite at `data/app.db`.

To use MongoDB instead, set `MONGODB_URI`. The default database is `resume_screening`; set `MONGODB_DATABASE` to override it.

```bash
cd resume-screening-system/backend
pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```
(If your system has `uvicorn` directly on PATH, plain `uvicorn main:app --reload --port 8000` also works.)

Then open **http://localhost:8000** in your browser. The backend serves the
frontend directly — there's nothing else to start.

## Trying it out

1. Open the app — you'll land on the login/signup screen.
2. **Create an admin account**: click "Create account" and fill in your details.
3. As the admin, click **New requisition**, fill in the role, description,
   required skills, and leave the auto-select threshold at 60 (or adjust it).
4. Upload resumes to the requisition and review the ranked candidate stack.

## Notes on parsing accuracy

Name/skill/experience extraction is heuristic (regex + keyword matching on
extracted text), which works well for typical, text-based resumes but can
misfire on heavily designed/graphical resumes or scanned images (no OCR is
included).

## Extending it

- **Weights**: tune `SCORE_WEIGHTS` in `backend/scoring.py`.
- **Skill taxonomy**: extend `SKILL_TAXONOMY` in `backend/parser.py`.
- **JWT secret**: set `APP_SECRET_KEY` before deploying anywhere shared — the
  default in `backend/auth.py` is for local use only.
- **Per-job threshold**: already configurable per requisition at creation
  time via the "Auto-select score threshold" field.

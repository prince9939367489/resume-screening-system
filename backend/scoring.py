"""
Candidate scoring engine.

Composite score blends three signals:
  1. Semantic similarity  - TF-IDF cosine similarity between resume text and
                             job description (captures overall relevance,
                             phrasing, domain vocabulary).
  2. Skill match          - overlap between required/nice-to-have skills on
                             the job and skills detected in the resume.
  3. Experience match     - how the candidate's detected years of experience
                             compare against the job's minimum requirement.

Weights are tunable via SCORE_WEIGHTS. Everything runs locally with
scikit-learn's TfidfVectorizer -- no external API calls.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

SCORE_WEIGHTS = {
    "semantic": 0.40,
    "skill": 0.45,
    "experience": 0.15,
}


def semantic_similarity(job_description: str, resume_text: str) -> float:
    if not resume_text.strip():
        return 0.0
    try:
        vectorizer = TfidfVectorizer(stop_words="english", max_features=5000)
        tfidf = vectorizer.fit_transform([job_description, resume_text])
        dense_tfidf = tfidf.toarray()  # pyright: ignore[reportAttributeAccessIssue]
        sim = cosine_similarity(dense_tfidf[0:1], dense_tfidf[1:2])
        value = float(sim[0][0])
        return float(max(0.0, min(1.0, value)))
    except (ValueError, IndexError, TypeError):
        return 0.0


def skill_match_score(required_skills: list[str] | None, nice_to_have_skills: list[str] | None, resume_skills: list[str] | None) -> tuple[float, list[str], list[str]]:
    resume_items = resume_skills or []
    required_items = required_skills or []
    nice_items = nice_to_have_skills or []

    resume_set = {str(s).lower() for s in resume_items}
    required = {str(s).lower().strip() for s in required_items if str(s).strip()}
    nice = {str(s).lower().strip() for s in nice_items if str(s).strip()}

    if not required and not nice:
        return 1.0, [], []

    matched_required = required & resume_set
    matched_nice = nice & resume_set
    missing_required = required - resume_set

    required_ratio = (len(matched_required) / len(required)) if required else 1.0
    nice_ratio = (len(matched_nice) / len(nice)) if nice else 0.0

    score = 0.85 * required_ratio + 0.15 * nice_ratio
    return round(score, 4), sorted(matched_required | matched_nice), sorted(missing_required)


def experience_score(min_years: float, candidate_years: float) -> float:
    if min_years <= 0:
        return 1.0
    if candidate_years >= min_years:
        # small bonus for exceeding, capped
        return min(1.0, 0.9 + 0.02 * (candidate_years - min_years))
    # linear falloff below the requirement
    return max(0.0, candidate_years / min_years)


def decision_for_score(overall_score: float, threshold: float) -> str:
    """Turn a 0-100 score into the immediate verdict shown to a candidate."""
    return "selected" if overall_score >= threshold else "not_selected"


def score_candidate(job: dict[str, object], candidate_text: str, candidate_skills: list[str],
                     candidate_years: float) -> dict[str, float | list[str]]:
    description = str(job.get("description", ""))
    required_skill_value = job.get("required_skills")
    nice_skill_value = job.get("nice_to_have_skills")
    raw_min_experience = job.get("min_experience_years", 0) or 0

    required_skills: list[str] = required_skill_value if isinstance(required_skill_value, list) else []
    nice_skills: list[str] = nice_skill_value if isinstance(nice_skill_value, list) else []
    min_experience = float(raw_min_experience) if isinstance(raw_min_experience, (int, float, str)) else 0.0

    sem = semantic_similarity(description, candidate_text)
    skill_score, matched, missing = skill_match_score(
        required_skills,
        nice_skills,
        candidate_skills,
    )
    exp_score = experience_score(min_experience, candidate_years)

    overall = (
        SCORE_WEIGHTS["semantic"] * sem
        + SCORE_WEIGHTS["skill"] * skill_score
        + SCORE_WEIGHTS["experience"] * exp_score
    )

    return {
        "overall_score": round(overall * 100, 1),
        "semantic_score": round(sem * 100, 1),
        "skill_score": round(skill_score * 100, 1),
        "experience_score": round(exp_score * 100, 1),
        "matched_skills": matched,
        "missing_skills": missing,
    }

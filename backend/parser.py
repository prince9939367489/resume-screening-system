"""
Resume parsing: turns a raw PDF/DOCX/TXT file into plain text, then extracts
structured signals (contact info, skills, experience, education) using
regex and keyword heuristics. No external API calls -- everything runs locally.
"""
import re
import io

import pdfplumber
import docx

# A reasonably broad taxonomy of skills/tools spanning common tech & business
# roles. Extend this list to tune matching for a particular hiring domain.
SKILL_TAXONOMY = [
    # Programming languages
    "python", "java", "javascript", "typescript", "c++", "c#", "go", "golang",
    "rust", "ruby", "php", "swift", "kotlin", "scala", "r", "matlab", "sql",
    # Web / frameworks
    "react", "angular", "vue", "next.js", "node.js", "express", "django",
    "flask", "fastapi", "spring", "spring boot", ".net", "graphql", "rest api",
    "html", "css", "tailwind", "redux",
    # Data / ML
    "machine learning", "deep learning", "nlp", "computer vision",
    "tensorflow", "pytorch", "scikit-learn", "pandas", "numpy", "keras",
    "data analysis", "data science", "data engineering", "etl",
    "power bi", "tableau", "excel", "statistics",
    # Cloud / devops
    "aws", "azure", "gcp", "docker", "kubernetes", "terraform", "ci/cd",
    "jenkins", "linux", "git", "github", "gitlab", "ansible",
    # Databases
    "mysql", "postgresql", "mongodb", "redis", "elasticsearch", "oracle",
    "sqlite", "dynamodb", "snowflake", "bigquery",
    # Project / product
    "agile", "scrum", "kanban", "jira", "product management",
    "project management", "stakeholder management", "roadmapping",
    # Business / soft
    "leadership", "communication", "negotiation", "sales", "marketing",
    "seo", "content strategy", "financial modeling", "accounting",
    "budgeting", "recruiting", "customer success", "salesforce",
    "hubspot", "crm",
    # Design
    "figma", "sketch", "adobe xd", "photoshop", "illustrator", "ui/ux",
    "user research", "wireframing",
]

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(
    r"(?:\+?\d{1,3}[\s.\-]?)?(?:\(?\d{2,4}\)?[\s.\-]?){2,4}\d{3,4}"
)
YEARS_EXP_RE = re.compile(
    r"(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)\s*(?:of)?\s*experience",
    re.IGNORECASE,
)
EDUCATION_KEYWORDS = [
    "bachelor", "master", "phd", "ph.d", "b.sc", "m.sc", "b.tech", "m.tech",
    "mba", "b.e.", "bs ", "ms ", "associate degree", "diploma",
    "university", "college", "institute of technology",
]


def extract_text(filename: str, file_bytes: bytes) -> str:
    """Dispatch to the right extractor based on file extension."""
    lower = filename.lower()
    if lower.endswith(".pdf"):
        return _extract_pdf(file_bytes)
    if lower.endswith(".docx"):
        return _extract_docx(file_bytes)
    if lower.endswith(".txt"):
        return file_bytes.decode("utf-8", errors="ignore")
    raise ValueError(f"Unsupported file type: {filename}")


def _extract_pdf(file_bytes: bytes) -> str:
    text_chunks: list[str] = []
    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        for page in pdf.pages:
            page_text = page.extract_text() or ""
            text_chunks.append(page_text)
    return "\n".join(text_chunks)


def _extract_docx(file_bytes: bytes) -> str:
    document = docx.Document(io.BytesIO(file_bytes))
    paragraphs = [p.text for p in document.paragraphs]
    for table in document.tables:
        for row in table.rows:
            for cell in row.cells:
                paragraphs.append(cell.text)
    return "\n".join(paragraphs)


def guess_name(text: str, filename: str) -> str:
    """Heuristic: the candidate's name is usually the first non-empty line
    that isn't an email/phone/url and is short (2-4 words)."""
    for line in text.splitlines():
        line = line.strip()
        if not line or len(line) > 60:
            continue
        if EMAIL_RE.search(line) or "http" in line.lower():
            continue
        words = line.split()
        if 1 < len(words) <= 4 and all(w[0:1].isalpha() for w in words):
            # avoid lines that are clearly section headers
            if line.lower() not in ("resume", "curriculum vitae", "cv"):
                return line.title() if line.isupper() else line
    # fallback to filename
    base = filename.rsplit(".", 1)[0]
    return re.sub(r"[_\-]+", " ", base).strip().title()


def extract_email(text: str) -> str:
    match = EMAIL_RE.search(text)
    return match.group(0) if match else ""


def extract_phone(text: str) -> str:
    match = PHONE_RE.search(text)
    return match.group(0).strip() if match else ""


def extract_skills(text: str) -> list[str]:
    lower = text.lower()
    found: list[str] = []
    for skill in SKILL_TAXONOMY:
        # word-boundary-ish match, tolerant of punctuation like c++/c#
        pattern = re.escape(skill)
        if re.search(rf"(?<![a-z0-9]){pattern}(?![a-z0-9])", lower):
            found.append(skill)
    return sorted(set(found))


def extract_experience_years(text: str) -> float:
    matches = YEARS_EXP_RE.findall(text)
    if matches:
        return max(float(m) for m in matches)
    return 0.0


def extract_education(text: str) -> list[str]:
    lower = text.lower()
    found: list[str] = []
    for kw in EDUCATION_KEYWORDS:
        if kw in lower:
            found.append(kw.title().replace(".", "."))
    return sorted(set(found))


def parse_resume(filename: str, file_bytes: bytes) -> dict[str, object]:
    text = extract_text(filename, file_bytes)
    return {
        "raw_text": text,
        "name": guess_name(text, filename),
        "email": extract_email(text),
        "phone": extract_phone(text),
        "skills_found": extract_skills(text),
        "experience_years": extract_experience_years(text),
        "education": extract_education(text),
    }

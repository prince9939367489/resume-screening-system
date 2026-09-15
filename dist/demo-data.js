(() => {
  "use strict";

  const demoUser = {
    id: 1,
    name: "Prince Kumar",
    email: "demo@example.com",
    phone: "0000000000",
    role: "admin",
  };

  const jobs = [
    {
      id: 1,
      created_by: 1,
      title: "Senior Frontend Engineer",
      department: "Product Engineering",
      description: "Build accessible, reliable product interfaces with React and TypeScript.",
      required_skills: ["React", "TypeScript", "Accessibility"],
      nice_to_have_skills: ["Vite", "Playwright"],
      min_experience_years: 3,
      shortlist_threshold: 72,
      created_at: "Sep 12, 2026",
      candidate_count: 3,
    },
    {
      id: 2,
      created_by: 1,
      title: "Machine Learning Engineer",
      department: "Applied AI",
      description: "Develop explainable matching services and production-ready ML APIs.",
      required_skills: ["Python", "scikit-learn", "FastAPI"],
      nice_to_have_skills: ["TensorFlow", "Docker"],
      min_experience_years: 2,
      shortlist_threshold: 70,
      created_at: "Sep 10, 2026",
      candidate_count: 3,
    },
    {
      id: 3,
      created_by: 1,
      title: "Backend API Engineer",
      department: "Platform",
      description: "Design secure Python services and dependable data workflows.",
      required_skills: ["Python", "FastAPI", "MongoDB"],
      nice_to_have_skills: ["Docker", "Redis"],
      min_experience_years: 3,
      shortlist_threshold: 68,
      created_at: "Sep 08, 2026",
      candidate_count: 2,
    },
  ];

  const candidates = [
    {
      id: 101, job_id: 1, user_id: null, filename: "ananya-rao-resume.pdf",
      name: "Ananya Rao", email: "ananya@example.com", phone: "+91 90000 00001",
      experience_years: 6, education: ["B.Tech Computer Science"], overall_score: 91,
      semantic_score: 90, skill_score: 96, experience_score: 88, status: "interview",
      matched_skills: ["React", "TypeScript", "Accessibility", "Vite", "Playwright"],
      missing_skills: [], decision: "selected", created_at: "Sep 14, 2026",
      raw_text: "Sample profile: six years building accessible React and TypeScript design systems, tested with Playwright and delivered through Vite.",
    },
    {
      id: 102, job_id: 1, user_id: null, filename: "daniel-kim-resume.pdf",
      name: "Daniel Kim", email: "daniel@example.com", phone: "+1 555 0102",
      experience_years: 4, education: ["B.Sc. Software Engineering"], overall_score: 84,
      semantic_score: 83, skill_score: 89, experience_score: 78, status: "shortlisted",
      matched_skills: ["React", "TypeScript", "Vite"], missing_skills: ["Accessibility"],
      decision: "selected", created_at: "Sep 13, 2026",
      raw_text: "Sample profile: frontend engineer focused on React, TypeScript, component architecture, and modern Vite workflows.",
    },
    {
      id: 103, job_id: 1, user_id: null, filename: "sofia-patel-resume.pdf",
      name: "Sofia Patel", email: "sofia@example.com", phone: "+44 7700 900103",
      experience_years: 2, education: ["B.A. Interaction Design"], overall_score: 67,
      semantic_score: 72, skill_score: 68, experience_score: 54, status: "new",
      matched_skills: ["React", "Accessibility"], missing_skills: ["TypeScript"],
      decision: "not_selected", created_at: "Sep 12, 2026",
      raw_text: "Sample profile: interaction designer and junior React developer with strong accessibility fundamentals.",
    },
    {
      id: 201, job_id: 2, user_id: null, filename: "maya-chen-resume.pdf",
      name: "Maya Chen", email: "maya@example.com", phone: "+65 8000 0201",
      experience_years: 5, education: ["M.Sc. Data Science"], overall_score: 94,
      semantic_score: 95, skill_score: 97, experience_score: 88, status: "shortlisted",
      matched_skills: ["Python", "scikit-learn", "FastAPI", "TensorFlow", "Docker"],
      missing_skills: [], decision: "selected", created_at: "Sep 15, 2026",
      raw_text: "Sample profile: machine-learning engineer delivering explainable Python models and FastAPI services with scikit-learn, TensorFlow, and Docker.",
    },
    {
      id: 202, job_id: 2, user_id: null, filename: "lucas-martin-resume.pdf",
      name: "Lucas Martin", email: "lucas@example.com", phone: "+33 6 12 34 56 78",
      experience_years: 3, education: ["M.Eng. Artificial Intelligence"], overall_score: 82,
      semantic_score: 84, skill_score: 86, experience_score: 72, status: "interview",
      matched_skills: ["Python", "scikit-learn", "FastAPI", "Docker"], missing_skills: [],
      decision: "selected", created_at: "Sep 11, 2026",
      raw_text: "Sample profile: applied ML engineer experienced with Python pipelines, scikit-learn experimentation, FastAPI, and containerized delivery.",
    },
    {
      id: 203, job_id: 2, user_id: null, filename: "priya-nair-resume.pdf",
      name: "Priya Nair", email: "priya@example.com", phone: "+91 90000 00203",
      experience_years: 1, education: ["B.Sc. Mathematics"], overall_score: 58,
      semantic_score: 64, skill_score: 61, experience_score: 38, status: "rejected",
      matched_skills: ["Python", "scikit-learn"], missing_skills: ["FastAPI"],
      decision: "not_selected", created_at: "Sep 09, 2026",
      raw_text: "Sample profile: data-science graduate with Python and scikit-learn project experience, seeking a first production ML role.",
    },
    {
      id: 301, job_id: 3, user_id: null, filename: "omar-hassan-resume.pdf",
      name: "Omar Hassan", email: "omar@example.com", phone: "+971 50 000 0301",
      experience_years: 5, education: ["B.Sc. Computer Science"], overall_score: 88,
      semantic_score: 89, skill_score: 92, experience_score: 81, status: "shortlisted",
      matched_skills: ["Python", "FastAPI", "MongoDB", "Docker"], missing_skills: [],
      decision: "selected", created_at: "Sep 10, 2026",
      raw_text: "Sample profile: backend engineer building secure FastAPI platforms backed by MongoDB and deployed with Docker.",
    },
    {
      id: 302, job_id: 3, user_id: null, filename: "elena-garcia-resume.pdf",
      name: "Elena Garcia", email: "elena@example.com", phone: "+34 600 000 302",
      experience_years: 2, education: ["B.Eng. Information Systems"], overall_score: 65,
      semantic_score: 71, skill_score: 66, experience_score: 52, status: "new",
      matched_skills: ["Python", "FastAPI"], missing_skills: ["MongoDB"],
      decision: "not_selected", created_at: "Sep 08, 2026",
      raw_text: "Sample profile: Python API developer with two years of FastAPI experience and relational database work.",
    },
  ];

  const overview = {
    total_jobs: 3,
    total_candidates: 8,
    shortlisted: 3,
    rejected: 1,
    interviews: 2,
    review: 2,
    top_skills: [
      { name: "python", count: 5 },
      { name: "fastapi", count: 4 },
      { name: "react", count: 3 },
      { name: "typescript", count: 2 },
      { name: "scikit-learn", count: 3 },
      { name: "docker", count: 3 },
    ],
    recent_candidates: candidates.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6).map(candidate => ({
      id: candidate.id,
      name: candidate.name,
      email: candidate.email,
      overall_score: candidate.overall_score,
      status: candidate.status,
      created_at: candidate.created_at,
      job_title: jobs.find(job => job.id === candidate.job_id).title,
    })),
  };

  function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  function sortedCandidates(jobId, sort) {
    const rows = candidates.filter(candidate => candidate.job_id === jobId).map(candidate => ({ ...candidate }));
    if (sort === "name") rows.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "recent") rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
    else rows.sort((a, b) => b.overall_score - a.overall_score);
    return rows;
  }

  localStorage.setItem("intake_token", "portfolio-demo");
  window.__INTAKE_PORTFOLIO_DEMO__ = true;
  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, window.location.href);
    if (!url.pathname.startsWith("/api/")) return nativeFetch(input, init);

    const method = (init.method || "GET").toUpperCase();
    if (method !== "GET") return json({ detail: "This public portfolio demo is read-only." }, 405);
    if (url.pathname === "/api/auth/me") return json(demoUser);
    if (url.pathname === "/api/admin/overview") return json(overview);
    if (url.pathname === "/api/jobs") return json(jobs);

    const candidateListMatch = url.pathname.match(/^\/api\/jobs\/(\d+)\/candidates$/);
    if (candidateListMatch) {
      return json(sortedCandidates(Number(candidateListMatch[1]), url.searchParams.get("sort") || "score"));
    }

    const jobMatch = url.pathname.match(/^\/api\/jobs\/(\d+)$/);
    if (jobMatch) {
      const job = jobs.find(item => item.id === Number(jobMatch[1]));
      return job ? json(job) : json({ detail: "Job not found" }, 404);
    }

    const candidateMatch = url.pathname.match(/^\/api\/candidates\/(\d+)$/);
    if (candidateMatch) {
      const candidate = candidates.find(item => item.id === Number(candidateMatch[1]));
      return candidate ? json(candidate) : json({ detail: "Candidate not found" }, 404);
    }

    return json({ detail: "This route is not available in the portfolio demo." }, 404);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const profileButton = document.getElementById("btnAdminProfile");
    if (profileButton) {
      profileButton.disabled = true;
      profileButton.title = "Profile editing is disabled in this read-only demo";
    }
  });
})();

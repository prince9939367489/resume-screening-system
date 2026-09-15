const API_ROOTS = window.location.protocol === "file:"
  ? ["http://127.0.0.1:8000/api", "http://127.0.0.1:8765/api"]
  : window.location.port === "8765"
    ? ["/api", "http://127.0.0.1:8000/api"]
    : ["/api"];
const TOKEN_KEY = "intake_token";
const THEME_KEY = "pk_resume_theme";

const state = {
  token: localStorage.getItem(TOKEN_KEY) || null,
  user: null,
  // admin
  jobs: [],
  activeJobId: null,
  activeJob: null,
  candidates: [],
  sort: "score",
  candidateQuery: "",
  statusFilter: "all",
  overview: null,
};

// ---------------- generic helpers ----------------

async function api(path, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  if (state.token) headers["Authorization"] = `Bearer ${state.token}`;
  let lastError;
  for (const root of API_ROOTS) {
    try {
      const res = await fetch(root + path, { ...options, headers });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Request failed: ${res.status}`);
      }
      if (res.status === 204) return null;
      return res.json();
    } catch (err) {
      lastError = err;
      if (err instanceof Error && !err.message.includes("Failed to fetch")) throw err;
    }
  }
  throw new Error("Cannot connect to the backend. Start FastAPI with: cd backend; python -m uvicorn main:app --port 8000");
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function scoreTier(score) {
  if (score >= 75) return { cls: "tier-strong", label: "Strong match" };
  if (score >= 50) return { cls: "tier-review", label: "Review" };
  return { cls: "tier-low", label: "Low match" };
}

function stampEl(score) {
  const tier = scoreTier(score);
  return el("div", { class: `stamp ${tier.cls}` }, [
    el("div", { class: "stamp-score" }, `${Math.round(score)}`),
    el("div", { class: "stamp-label" }, tier.label),
  ]);
}

function decisionLabel(decision) {
  return decision === "selected" ? "Selected" : "Not selected";
}

function showOverlay(id) {
  const node = document.getElementById(id);
  node.style.display = "flex";
  node.hidden = false;
}

function hideOverlay(id) {
  const node = document.getElementById(id);
  node.style.display = "none";
  node.hidden = true;
}

function showScreen(id) {
  ["authScreen", "adminApp"].forEach(s => {
    const node = document.getElementById(s);
    if (s === id) {
      node.hidden = false;
      node.style.display = s === "authScreen" ? "flex" : (s === "adminApp" ? "grid" : "block");
    } else {
      node.hidden = true;
      node.style.display = "none";
    }
  });
}

function applyTheme(theme) {
  document.body.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  const toggle = document.getElementById("themeToggle");
  if (toggle) toggle.setAttribute("aria-label", theme === "light" ? "Switch to dark appearance" : "Switch to light appearance");
}

function toggleTheme() {
  applyTheme(document.body.dataset.theme === "light" ? "dark" : "light");
}

// ================================================================
// AUTH
// ================================================================

function setToken(token) {
  state.token = token;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function tryResumeSession() {
  if (!state.token) return showScreen("authScreen");
  try {
    state.user = await api("/auth/me");
    routeToApp();
  } catch (err) {
    setToken(null);
    showScreen("authScreen");
  }
}

function routeToApp() {
  if (!state.user) return showScreen("authScreen");
  if (state.user.role === "admin") {
    showScreen("adminApp");
    document.getElementById("adminWhoami").textContent = `${state.user.name} \u00b7 admin`;
    document.getElementById("adminAvatar").textContent = initialsFor(state.user.name);
    document.getElementById("overviewName").textContent = state.user.name.split(" ")[0];
    document.getElementById("workspaceTime").textContent = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date());
    loadJobs();
    loadOverview();
  } else {
    setToken(null);
    state.user = null;
    showScreen("authScreen");
    const error = document.getElementById("loginError");
    error.textContent = "This workspace is restricted to admin accounts.";
    error.hidden = false;
  }
}

function initialsFor(name) {
  return (name || "A").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

async function loadOverview() {
  state.overview = await api("/admin/overview");
  renderOverview();
}

function renderOverview() {
  const overview = state.overview;
  if (!overview) return;
  document.getElementById("metricJobs").textContent = overview.total_jobs;
  document.getElementById("metricCandidates").textContent = overview.total_candidates;
  document.getElementById("metricShortlisted").textContent = overview.shortlisted;
  document.getElementById("metricReview").textContent = overview.review;
  document.getElementById("metricInterviews").textContent = overview.interviews;
  document.getElementById("interviewCallout").textContent = overview.interviews;
  const skills = document.getElementById("topSkills");
  skills.innerHTML = "";
  (overview.top_skills || []).forEach(skill => {
    skills.appendChild(el("span", { class: "skill-stat" }, [
      el("strong", {}, skill.name),
      el("small", {}, `${skill.count} candidate${skill.count === 1 ? "" : "s"}`),
    ]));
  });
  document.getElementById("recentCount").textContent = `${overview.recent_candidates.length} recent`;
  const list = document.getElementById("recentActivity");
  list.innerHTML = "";
  document.getElementById("recentEmpty").hidden = overview.recent_candidates.length !== 0;
  overview.recent_candidates.forEach(candidate => {
    const status = candidate.status || "new";
    const item = el("button", { class: "activity-item", onclick: () => openCandidate(candidate.id) }, [
      el("span", { class: `activity-avatar activity-${status}` }, initialsFor(candidate.name || "C")),
      el("span", { class: "activity-copy" }, [
        el("strong", {}, candidate.name || "Unnamed candidate"),
        el("small", {}, `${candidate.job_title} · ${status === "new" ? "Needs review" : status}`),
      ]),
      el("span", { class: "activity-score" }, `${Math.round(candidate.overall_score || 0)}%`),
    ]);
    list.appendChild(item);
  });
}

function openProfileModal() {
  document.getElementById("profileName").value = state.user.name || "";
  document.getElementById("profileEmail").value = state.user.email || "";
  document.getElementById("profilePhone").value = state.user.phone || "";
  document.getElementById("profileAvatar").textContent = initialsFor(state.user.name);
  document.getElementById("profileRole").textContent = "Administrator · PK workspace";
  document.getElementById("currentPassword").value = "";
  document.getElementById("newPassword").value = "";
  document.getElementById("profileError").hidden = true;
  document.getElementById("profileSuccess").hidden = true;
  showOverlay("profileModalOverlay");
}

async function submitProfile(e) {
  e.preventDefault();
  const error = document.getElementById("profileError");
  const success = document.getElementById("profileSuccess");
  error.hidden = true;
  success.hidden = true;
  try {
    const user = await api("/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: document.getElementById("profileName").value.trim(),
        email: document.getElementById("profileEmail").value.trim(),
        phone: document.getElementById("profilePhone").value.trim(),
        current_password: document.getElementById("currentPassword").value || null,
        new_password: document.getElementById("newPassword").value || null,
      }),
    });
    state.user = user;
    document.getElementById("adminWhoami").textContent = `${user.name} \u00b7 admin`;
    document.getElementById("adminAvatar").textContent = initialsFor(user.name);
    document.getElementById("overviewName").textContent = user.name.split(" ")[0];
    document.getElementById("profileAvatar").textContent = initialsFor(user.name);
    document.getElementById("profileSuccess").hidden = false;
    document.getElementById("currentPassword").value = "";
    document.getElementById("newPassword").value = "";
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  }
}

function switchAuthTab(tab) {
  const isLogin = tab === "login";
  history.replaceState(null, "", isLogin ? "#login" : "#create-account");
  document.getElementById("tabLogin").classList.toggle("active", isLogin);
  document.getElementById("tabSignup").classList.toggle("active", !isLogin);
  document.getElementById("loginView").hidden = !isLogin;
  document.getElementById("signupView").hidden = isLogin;
  document.getElementById("authPageKicker").textContent = isLogin ? "Welcome back" : "Create your recruiter account";
  document.getElementById("authPageSubtitle").textContent = isLogin
    ? "Sign in to pick up where your hiring work left off."
    : "Set up your private workspace and start making sharper matches.";
  if (isLogin) showLoginForm();
}

function showRecoveryPanel() {
  document.getElementById("loginForm").querySelectorAll("label, .auth-form-meta, .auth-error, .btn-block, #forgotPassword").forEach(node => {
    node.hidden = true;
  });
  document.getElementById("recoveryPanel").hidden = false;
}

function showLoginForm() {
  const form = document.getElementById("loginForm");
  if (!form) return;
  form.querySelectorAll("label, .auth-form-meta, .auth-error, .btn-block, #forgotPassword").forEach(node => {
    node.hidden = false;
  });
  document.getElementById("recoveryPanel").hidden = true;
}

async function handleForgotPassword(e) {
  e.preventDefault();
  const error = document.getElementById("recoveryError");
  const success = document.getElementById("recoverySuccess");
  const password = document.getElementById("recoveryPassword").value;
  const confirmation = document.getElementById("recoveryPasswordConfirm").value;
  error.hidden = true;
  success.hidden = true;

  if (password !== confirmation) {
    error.textContent = "Passwords do not match";
    error.hidden = false;
    return;
  }

  try {
    await api("/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: document.getElementById("recoveryIdentifier").value.trim(),
        new_password: password,
      }),
    });
    success.hidden = false;
    document.getElementById("recoveryForm").reset();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const errEl = document.getElementById("loginError");
  errEl.hidden = true;
  try {
    const res = await api("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: document.getElementById("loginIdentifier").value.trim(),
        password: document.getElementById("loginPassword").value,
      }),
    });
    setToken(res.token);
    state.user = res.user;
    routeToApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
}

async function handleSignup(e) {
  e.preventDefault();
  const errEl = document.getElementById("signupError");
  errEl.hidden = true;
  try {
    const res = await api("/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: document.getElementById("signupName").value.trim(),
        email: document.getElementById("signupEmail").value.trim(),
        phone: document.getElementById("signupPhone").value.trim(),
        password: document.getElementById("signupPassword").value,
      }),
    });
    setToken(res.token);
    state.user = res.user;
    routeToApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
}

function logout() {
  setToken(null);
  state.user = null;
  state.jobs = [];
  state.activeJobId = null;
  state.activeJob = null;
  state.candidates = [];
  document.getElementById("loginForm").reset();
  document.getElementById("signupForm").reset();
  switchAuthTab("login");
  showScreen("authScreen");
}

// ================================================================
// ADMIN: jobs sidebar
// ================================================================

async function loadJobs() {
  state.jobs = await api("/jobs");
  renderJobList();
}

function renderJobList() {
  const list = document.getElementById("jobList");
  list.innerHTML = "";
  if (state.jobs.length === 0) {
    list.appendChild(el("div", { style: "color:#7a7d70;font-size:12.5px;padding:8px 4px;" }, "No requisitions yet."));
    return;
  }
  for (const job of state.jobs) {
    const tab = el("div", {
      class: "job-tab" + (job.id === state.activeJobId ? " active" : ""),
      onclick: () => selectJob(job.id),
    }, [
      el("div", { class: "job-tab-title" }, job.title),
      el("div", { class: "job-tab-meta" }, `${job.candidate_count} candidate${job.candidate_count === 1 ? "" : "s"}`),
    ]);
    list.appendChild(tab);
  }
}

async function selectJob(jobId) {
  state.activeJobId = jobId;
  state.activeJob = await api(`/jobs/${jobId}`);
  document.getElementById("adminOverview").hidden = true;
  document.getElementById("jobView").hidden = false;
  renderJobList();
  renderJobHeader();
  await loadCandidates();
}

function renderJobHeader() {
  const job = state.activeJob;
  document.getElementById("jobDept").textContent = job.department || "Open requisition";
  document.getElementById("jobTitle").textContent = job.title;
  document.getElementById("jobMeta").textContent = `Posted ${job.created_at}`;

  const reqWrap = document.getElementById("reqSkillsChips");
  reqWrap.innerHTML = "";
  (job.required_skills.length ? job.required_skills : ["\u2014"]).forEach(s =>
    reqWrap.appendChild(el("span", { class: "chip" }, s))
  );

  const niceWrap = document.getElementById("niceSkillsChips");
  niceWrap.innerHTML = "";
  (job.nice_to_have_skills.length ? job.nice_to_have_skills : ["\u2014"]).forEach(s =>
    niceWrap.appendChild(el("span", { class: "chip chip-nice" }, s))
  );

  document.getElementById("minExp").textContent =
    job.min_experience_years > 0 ? `${job.min_experience_years}+ yrs` : "None specified";
  document.getElementById("thresholdBadge").textContent = `${Math.round(job.shortlist_threshold)}+`;
}

// ================================================================
// ADMIN: candidates
// ================================================================

async function loadCandidates() {
  state.candidates = await api(`/jobs/${state.activeJobId}/candidates?sort=${state.sort}`);
  renderCandidates();
}

function renderCandidates() {
  const stack = document.getElementById("candidateStack");
  const emptyMsg = document.getElementById("stackEmpty");
  const count = document.getElementById("stackCount");

  stack.innerHTML = "";
  const query = state.candidateQuery.toLowerCase();
  const filtered = state.candidates.filter(candidate => {
    const matchesQuery = !query || [candidate.name, candidate.email, candidate.filename].filter(Boolean).join(" ").toLowerCase().includes(query);
    return matchesQuery && (state.statusFilter === "all" || candidate.status === state.statusFilter);
  });
  count.textContent = `${filtered.length} candidate${filtered.length === 1 ? "" : "s"}`;
  document.getElementById("stackSubcount").textContent = filtered.length !== state.candidates.length ? `Showing ${filtered.length} of ${state.candidates.length}` : "Ranked by match score";
  emptyMsg.hidden = filtered.length !== 0;

  filtered.forEach((c, idx) => {
    const chips = [];
    c.matched_skills.slice(0, 6).forEach(s => chips.push(el("span", { class: "chip" }, s)));
    c.missing_skills.slice(0, 4).forEach(s => chips.push(el("span", { class: "chip chip-missing" }, `\u2013 ${s}`)));

    const sourceTag = c.user_id
      ? el("span", { class: "cand-status-tag", style: "background:rgba(47,107,94,0.14);color:var(--stamp-teal);" }, "self-applied")
      : null;

    const card = el("div", {
      class: `cand-card status-${c.status}`,
      onclick: () => openCandidate(c.id),
    }, [
      el("div", { class: "cand-rank" }, state.sort === "score" ? String(idx + 1).padStart(2, "0") : "\u2022"),
      el("div", { class: "cand-main" }, [
        el("div", { class: "cand-name-row" }, [
          el("span", { class: "cand-name" }, c.name || c.filename),
              c.status !== "new" ? el("span", { class: `cand-status-tag ${c.status}` }, c.status) : null,
          sourceTag,
        ]),
        el("div", { class: "cand-sub" }, [c.email, c.experience_years ? `${c.experience_years} yrs exp` : null, decisionLabel(c.decision)].filter(Boolean).join("  \u00b7  ") || c.filename),
        el("div", { class: "cand-chips" }, chips),
      ]),
      stampEl(c.overall_score),
    ]);
    stack.appendChild(card);
  });
}

async function openCandidate(id) {
  const c = await api(`/candidates/${id}`);
  document.getElementById("candName").textContent = c.name || c.filename;

  const body = document.getElementById("candDetailBody");
  body.innerHTML = "";

  body.appendChild(el("div", { class: "cand-detail-head" }, [
    stampEl(c.overall_score),
    el("div", { class: "cand-detail-contact" }, [
      el("div", {}, c.email || "No email detected"),
      el("div", {}, c.phone || "No phone detected"),
      el("div", {}, `${c.experience_years || 0} years experience detected`),
      el("div", {}, c.education.length ? c.education.join(", ") : "No education keywords detected"),
      el("div", { style: `font-weight:700;color:${c.decision === "selected" ? "var(--stamp-teal)" : "var(--stamp-red)"};margin-top:4px;` }, decisionLabel(c.decision)),
    ]),
  ]));

  const scoreRows = [
    ["Semantic fit", c.semantic_score],
    ["Skill match", c.skill_score],
    ["Experience", c.experience_score],
  ];
  body.appendChild(el("div", { class: "detail-section" }, [
    el("h4", {}, "Score breakdown"),
    el("div", { class: "score-bars" }, scoreRows.map(([label, val]) =>
      el("div", { class: "score-bar-row" }, [
        el("span", {}, label),
        el("div", { class: "score-bar-track" }, [
          el("div", { class: "score-bar-fill", style: `width:${val}%` }),
        ]),
        el("span", {}, `${Math.round(val)}%`),
      ])
    )),
  ]));

  body.appendChild(el("div", { class: "detail-section" }, [
    el("h4", {}, "Matched skills"),
    el("div", { class: "chip-row" }, c.matched_skills.length
      ? c.matched_skills.map(s => el("span", { class: "chip chip-matched" }, s))
      : [el("span", { class: "chip" }, "No overlap detected")]),
  ]));

  if (c.missing_skills.length) {
    body.appendChild(el("div", { class: "detail-section" }, [
      el("h4", {}, "Missing required skills"),
      el("div", { class: "chip-row" }, c.missing_skills.map(s => el("span", { class: "chip chip-missing" }, s))),
    ]));
  }

  body.appendChild(el("div", { class: "detail-section" }, [
    el("h4", {}, "Actions"),
    el("div", { class: "detail-actions" }, [
      el("button", {
        class: "btn-small" + (c.status === "shortlisted" ? " active-shortlist" : ""),
        onclick: () => setStatus(c.id, c.status === "shortlisted" ? "new" : "shortlisted"),
      }, c.status === "shortlisted" ? "\u2713 Shortlisted" : "Shortlist"),
      el("button", {
        class: "btn-small" + (c.status === "rejected" ? " active-reject" : ""),
        onclick: () => setStatus(c.id, c.status === "rejected" ? "new" : "rejected"),
      }, c.status === "rejected" ? "\u2713 Rejected" : "Reject"),
      el("button", {
        class: "btn-small" + (c.status === "interview" ? " active-interview" : ""),
        onclick: () => setStatus(c.id, c.status === "interview" ? "new" : "interview"),
      }, c.status === "interview" ? "\u2713 Interview" : "Move to interview"),
      el("button", { class: "btn-small", onclick: () => downloadResume(c.id, c.filename) }, "Download resume"),
      el("button", { class: "btn-small", onclick: () => deleteCandidate(c.id) }, "Remove from stack"),
    ]),
  ]));

  body.appendChild(el("div", { class: "detail-section" }, [
    el("h4", {}, "Resume text (extracted)"),
    el("div", { class: "resume-preview" }, c.raw_text ? c.raw_text.slice(0, 4000) : "No text extracted."),
  ]));

  showOverlay("candModalOverlay");
}

async function downloadResume(id, filename) {
  const res = await fetch(`${API_ROOTS[0]}/candidates/${id}/download`, {
    headers: { Authorization: `Bearer ${state.token}` },
  });
  if (!res.ok) return alert("Couldn't download that file.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "resume";
  a.click();
  URL.revokeObjectURL(url);
}

async function setStatus(id, status) {
  await api(`/candidates/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  await loadCandidates();
  await openCandidate(id);
}

async function deleteCandidate(id) {
  if (!confirm("Remove this candidate from the stack? This can't be undone.")) return;
  await api(`/candidates/${id}`, { method: "DELETE" });
  hideOverlay("candModalOverlay");
  await loadCandidates();
  await loadJobs();
}

// ================================================================
// ADMIN: new job modal
// ================================================================

function openJobModal() {
  document.getElementById("jobForm").reset();
  document.getElementById("fThreshold").value = 60;
  showOverlay("jobModalOverlay");
}

async function submitJobForm(e) {
  e.preventDefault();
  const payload = {
    title: document.getElementById("fTitle").value.trim(),
    department: document.getElementById("fDept").value.trim(),
    description: document.getElementById("fDescription").value.trim(),
    required_skills: document.getElementById("fRequired").value.split(",").map(s => s.trim()).filter(Boolean),
    nice_to_have_skills: document.getElementById("fNice").value.split(",").map(s => s.trim()).filter(Boolean),
    min_experience_years: parseFloat(document.getElementById("fMinExp").value) || 0,
    shortlist_threshold: parseFloat(document.getElementById("fThreshold").value) || 60,
  };
  const job = await api("/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  hideOverlay("jobModalOverlay");
  await loadJobs();
  await loadOverview();
  await selectJob(job.id);
}

async function deleteActiveJob() {
  if (!state.activeJobId) return;
  if (!confirm("Close this requisition and delete all of its candidates? This can't be undone.")) return;
  await api(`/jobs/${state.activeJobId}`, { method: "DELETE" });
  state.activeJobId = null;
  state.activeJob = null;
  document.getElementById("jobView").hidden = true;
  document.getElementById("adminOverview").hidden = false;
  await loadJobs();
  await loadOverview();
}

// ================================================================
// ADMIN: bulk resume upload
// ================================================================

async function handleFiles(fileList) {
  if (!state.activeJobId || fileList.length === 0) return;
  const formData = new FormData();
  [...fileList].forEach(f => formData.append("files", f));

  document.getElementById("uploadProgress").hidden = false;
  try {
    const result = await api(`/jobs/${state.activeJobId}/resumes`, { method: "POST", body: formData });
    if (result.errors && result.errors.length) {
      alert("Some files couldn't be processed:\n" + result.errors.map(e => `${e.filename}: ${e.error}`).join("\n"));
    }
  } catch (err) {
    alert("Upload failed: " + err.message);
  } finally {
    document.getElementById("uploadProgress").hidden = true;
  }
  await loadCandidates();
  await loadJobs();
  await loadOverview();
}

// ================================================================
// CANDIDATE: browse jobs
// ================================================================

function switchCandTab(tab) {
  const isBrowse = tab === "browse";
  document.getElementById("navBrowse").classList.toggle("active", isBrowse);
  document.getElementById("navApplications").classList.toggle("active", !isBrowse);
  document.getElementById("browseView").hidden = !isBrowse;
  document.getElementById("applicationsView").hidden = isBrowse;
  if (!isBrowse) loadMyApplications();
}

async function loadPublicJobs() {
  state.publicJobs = await api("/public/jobs");
  renderJobBrowse();
}

function appliedInfoFor(jobId) {
  return state.myApplications.find(a => a.job_id === jobId) || null;
}

function renderJobBrowse() {
  const grid = document.getElementById("jobBrowseGrid");
  const emptyMsg = document.getElementById("browseEmpty");
  grid.innerHTML = "";
  emptyMsg.hidden = state.publicJobs.length !== 0;

  for (const job of state.publicJobs) {
    const applied = appliedInfoFor(job.id);
    const chips = job.required_skills.slice(0, 5).map(s => el("span", { class: "chip" }, s));

    const actionEl = applied
      ? el("span", { class: `applied-tag decision-${applied.decision}` }, `Applied \u00b7 ${decisionLabel(applied.decision)}`)
      : el("button", { class: "btn-primary", onclick: () => openApplyModal(job) }, "Apply with resume");

    grid.appendChild(el("div", { class: "job-browse-card" }, [
      el("div", { class: "job-browse-eyebrow" }, job.department || "Open requisition"),
      el("h3", {}, job.title),
      el("div", { class: "job-browse-desc" }, job.description),
      el("div", { class: "chip-row" }, chips),
      actionEl,
    ]));
  }
}

// ================================================================
// CANDIDATE: apply modal
// ================================================================

function openApplyModal(job) {
  state.applyJobId = job.id;
  state.applyFile = null;
  document.getElementById("applyJobTitle").textContent = `Apply \u2014 ${job.title}`;
  document.getElementById("applySelectedFile").textContent = "No file selected";
  document.getElementById("applyError").hidden = true;
  showOverlay("applyModalOverlay");
}

async function submitApplication() {
  const errEl = document.getElementById("applyError");
  errEl.hidden = true;
  if (!state.applyFile) {
    errEl.textContent = "Please choose a resume file first.";
    errEl.hidden = false;
    return;
  }
  const formData = new FormData();
  formData.append("file", state.applyFile);

  const btn = document.getElementById("btnSubmitApply");
  btn.disabled = true;
  btn.textContent = "Scoring\u2026";
  try {
    const cand = await api(`/public/jobs/${state.applyJobId}/apply`, { method: "POST", body: formData });
    hideOverlay("applyModalOverlay");
    await loadMyApplications();
    await loadPublicJobs();
    showResult(cand);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Submit application";
  }
}

function showResult(c) {
  const body = document.getElementById("resultBody");
  body.innerHTML = "";

  body.appendChild(el("div", { class: "verdict-wrap" }, [
    el("div", { class: `verdict-stamp decision-${c.decision}` }, [
      el("div", { class: "verdict-score" }, `${Math.round(c.overall_score)}`),
      el("div", { class: "verdict-word" }, decisionLabel(c.decision)),
    ]),
    el("div", { class: "verdict-headline" }, c.decision === "selected"
      ? "You're a strong match for this role"
      : "This one isn't a strong match yet"),
    el("div", { class: "verdict-sub" }, c.decision === "selected"
      ? "Your resume met the requisition's match threshold."
      : "Your score fell below this requisition's match threshold."),
  ]));

  const scoreRows = [
    ["Semantic fit", c.semantic_score],
    ["Skill match", c.skill_score],
    ["Experience", c.experience_score],
  ];
  body.appendChild(el("div", { class: "detail-section" }, [
    el("h4", {}, "Score breakdown"),
    el("div", { class: "score-bars" }, scoreRows.map(([label, val]) =>
      el("div", { class: "score-bar-row" }, [
        el("span", {}, label),
        el("div", { class: "score-bar-track" }, [
          el("div", { class: "score-bar-fill", style: `width:${val}%` }),
        ]),
        el("span", {}, `${Math.round(val)}%`),
      ])
    )),
  ]));

  body.appendChild(el("div", { class: "detail-section" }, [
    el("h4", {}, "Matched skills"),
    el("div", { class: "chip-row" }, c.matched_skills.length
      ? c.matched_skills.map(s => el("span", { class: "chip chip-matched" }, s))
      : [el("span", { class: "chip" }, "No overlap detected")]),
  ]));

  if (c.missing_skills.length) {
    body.appendChild(el("div", { class: "detail-section" }, [
      el("h4", {}, "Skills this role is looking for that we didn't find on your resume"),
      el("div", { class: "chip-row" }, c.missing_skills.map(s => el("span", { class: "chip chip-missing" }, s))),
    ]));
  }

  showOverlay("resultModalOverlay");
}

// ================================================================
// CANDIDATE: my applications
// ================================================================

async function loadMyApplications() {
  state.myApplications = await api("/public/my-applications");
  renderApplications();
  renderJobBrowse();
}

function renderApplications() {
  const list = document.getElementById("applicationsList");
  const emptyMsg = document.getElementById("applicationsEmpty");
  list.innerHTML = "";
  emptyMsg.hidden = state.myApplications.length !== 0;

  for (const a of state.myApplications) {
    list.appendChild(el("div", {
      class: "application-card",
      onclick: () => showResult({ ...a }),
    }, [
      stampEl(a.overall_score),
      el("div", {}, [
        el("h4", {}, a.job_title),
        el("div", { class: "cand-sub" }, [a.job_department, `Applied ${a.created_at}`].filter(Boolean).join("  \u00b7  ")),
      ]),
      el("span", { class: `applied-tag decision-${a.decision}` }, decisionLabel(a.decision)),
    ]));
  }
}

// ================================================================
// Wiring
// ================================================================

function init() {
  applyTheme(localStorage.getItem(THEME_KEY) || "dark");
  document.getElementById("themeToggle").onclick = toggleTheme;
  // Auth screen
  document.getElementById("tabLogin").onclick = () => switchAuthTab("login");
  document.getElementById("tabSignup").onclick = () => switchAuthTab("signup");
  document.getElementById("loginForm").onsubmit = handleLogin;
  document.getElementById("signupForm").onsubmit = handleSignup;
  document.getElementById("recoveryForm").onsubmit = handleForgotPassword;
  document.getElementById("forgotPassword").onclick = showRecoveryPanel;
  document.getElementById("backToLogin").onclick = showLoginForm;

  // Admin app
  document.getElementById("btnNewJob").onclick = openJobModal;
  document.getElementById("btnOverviewNewJob").onclick = openJobModal;
  document.getElementById("recentEmptyAction").onclick = openJobModal;
  document.getElementById("closeJobModal").onclick = () => hideOverlay("jobModalOverlay");
  document.getElementById("cancelJobModal").onclick = () => hideOverlay("jobModalOverlay");
  document.getElementById("jobForm").onsubmit = submitJobForm;
  document.getElementById("btnDeleteJob").onclick = deleteActiveJob;
  document.getElementById("closeCandModal").onclick = () => hideOverlay("candModalOverlay");
  document.getElementById("btnAdminLogout").onclick = logout;
  document.getElementById("btnAdminProfile").onclick = openProfileModal;
  document.getElementById("closeProfileModal").onclick = () => hideOverlay("profileModalOverlay");
  document.getElementById("cancelProfileModal").onclick = () => hideOverlay("profileModalOverlay");
  document.getElementById("profileForm").onsubmit = submitProfile;

  document.getElementById("candidateSearch").oninput = (e) => {
    state.candidateQuery = e.target.value.trim();
    renderCandidates();
  };
  document.getElementById("statusFilter").onchange = (e) => {
    state.statusFilter = e.target.value;
    renderCandidates();
  };

  document.getElementById("sortSelect").onchange = (e) => {
    state.sort = e.target.value;
    loadCandidates();
  };

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  document.getElementById("btnBrowse").onclick = () => fileInput.click();
  fileInput.onchange = () => handleFiles(fileInput.files);
  ["dragenter", "dragover"].forEach(evt =>
    dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.add("drag-over"); })
  );
  ["dragleave", "drop"].forEach(evt =>
    dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.remove("drag-over"); })
  );
  dropzone.addEventListener("drop", (e) => handleFiles(e.dataTransfer.files));

  // All overlays start hidden regardless of CSS load order
  ["jobModalOverlay", "candModalOverlay", "profileModalOverlay"].forEach(hideOverlay);
  document.querySelectorAll(".modal-overlay").forEach(overlay => {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) hideOverlay(overlay.id);
    });
  });

  if (location.hash === "#create-account") switchAuthTab("signup");
  else switchAuthTab("login");
  tryResumeSession();
}

document.addEventListener("DOMContentLoaded", init);

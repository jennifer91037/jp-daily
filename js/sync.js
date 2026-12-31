/**
 * Multi-device progress sync backed by GitHub Contents API + localStorage cache.
 * Zero secrets are ever committed to source code; each device stores its PAT in localStorage.
 */

const CONFIG_KEY = "jp_boat_sync_config";
const LOCAL_PROGRESS_KEY = "jp_boat_progress_local";
const PROGRESS_PATH = "data/progress.json";
const SRS_INTERVALS_DAYS = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 };

let lastRemoteSha = null;

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const clean = (b64 || "").replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

export function detectRepoFromLocation() {
  try {
    const host = window.location.hostname || "";
    const path = window.location.pathname || "";
    if (host.endsWith(".github.io")) {
      const owner = host.replace(".github.io", "");
      const segs = path.split("/").filter(Boolean);
      const repo = segs[0] || "";
      if (owner && repo) {
        return { owner, repo };
      }
    }
  } catch {
    // Ignore non-browser environments
  }
  return { owner: "", repo: "" };
}

export function getSyncConfig() {
  const detected = detectRepoFromLocation();
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        owner: parsed.owner || detected.owner || "",
        repo: parsed.repo || detected.repo || "",
        branch: parsed.branch || "main",
        token: parsed.token || "",
      };
    }
  } catch {
    // Ignore parse errors
  }
  return {
    owner: detected.owner || "",
    repo: detected.repo || "",
    branch: "main",
    token: "",
  };
}

export function saveSyncConfig(config) {
  const clean = {
    owner: (config.owner || "").trim(),
    repo: (config.repo || "").trim(),
    branch: (config.branch || "main").trim() || "main",
    token: (config.token || "").trim(),
  };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(clean));
  return clean;
}

export function clearSyncConfig() {
  localStorage.removeItem(CONFIG_KEY);
  lastRemoteSha = null;
}

export function isRemoteSyncConfigured(cfg = getSyncConfig()) {
  return Boolean(cfg.owner && cfg.repo && cfg.token);
}

export function getLocalTodayIso() {
  // Format YYYY-MM-DD in Asia/Taipei local time (matches user timezone)
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDaysIso(dateStr, days) {
  const base = new Date(`${dateStr}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function createEmptyProgress() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    learnerLevel: "N5->N4",
    streakDays: 0,
    lastStudyDate: null,
    items: {},
    quizHistory: [],
    writingSubmissions: [],
    notes: [],
  };
}

export function mergeProgress(base, incoming) {
  const a = base || createEmptyProgress();
  const b = incoming || createEmptyProgress();

  const mergedItems = { ...(a.items || {}) };
  for (const [id, itemB] of Object.entries(b.items || {})) {
    const itemA = mergedItems[id];
    if (!itemA) {
      mergedItems[id] = { ...itemB };
      continue;
    }
    const attemptsA = (itemA.correct || 0) + (itemA.wrong || 0);
    const attemptsB = (itemB.correct || 0) + (itemB.wrong || 0);
    const dateA = itemA.lastReviewed || "";
    const dateB = itemB.lastReviewed || "";
    if (dateB > dateA || (dateB === dateA && attemptsB >= attemptsA)) {
      mergedItems[id] = { ...itemA, ...itemB };
    } else {
      mergedItems[id] = { ...itemB, ...itemA };
    }
  }

  const dedupeByKey = (arrA, arrB, keyFn) => {
    const map = new Map();
    for (const row of [...(arrA || []), ...(arrB || [])]) {
      map.set(keyFn(row), row);
    }
    return Array.from(map.values()).sort((x, y) =>
      String(x.timestamp || x.date || "").localeCompare(String(y.timestamp || y.date || ""))
    );
  };

  const mergedHistory = dedupeByKey(
    a.quizHistory,
    b.quizHistory,
    (r) => r.timestamp || `${r.date}-${r.score}-${r.total}`
  );
  const mergedWriting = dedupeByKey(
    a.writingSubmissions,
    b.writingSubmissions,
    (r) => r.timestamp || `${r.date}-${r.text}`
  );
  const mergedNotes = Array.from(new Set([...(a.notes || []), ...(b.notes || [])]));

  const lastA = a.lastStudyDate || "";
  const lastB = b.lastStudyDate || "";
  const latestStudy = lastB > lastA ? lastB : lastA || null;
  const streak = Math.max(a.streakDays || 0, b.streakDays || 0);
  const updatedAt = (b.updatedAt || "") > (a.updatedAt || "") ? b.updatedAt : a.updatedAt || new Date().toISOString();

  return {
    version: 1,
    updatedAt,
    learnerLevel: b.learnerLevel || a.learnerLevel || "N5->N4",
    streakDays: streak,
    lastStudyDate: latestStudy,
    items: mergedItems,
    quizHistory: mergedHistory,
    writingSubmissions: mergedWriting,
    notes: mergedNotes,
  };
}

function readLocalCache() {
  try {
    const raw = localStorage.getItem(LOCAL_PROGRESS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalCache(progress) {
  try {
    localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchRemoteFile(cfg) {
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${PROGRESS_PATH}?ref=${encodeURIComponent(cfg.branch)}`;
  const res = await fetch(url, {
    method: "GET",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
    },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`GitHub 讀取失敗 (HTTP ${res.status}) ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  const parsed = JSON.parse(base64ToUtf8(data.content));
  return { sha: data.sha, progress: parsed };
}

async function putRemoteFile(cfg, progress, sha, commitMessage) {
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${PROGRESS_PATH}`;
  const contentStr = JSON.stringify(progress, null, 2) + "\n";
  const body = {
    message: commitMessage,
    content: utf8ToBase64(contentStr),
    branch: cfg.branch,
  };
  if (sha) body.sha = sha;

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = new Error(`GitHub 寫入失敗 (HTTP ${res.status})`);
    err.status = res.status;
    throw err;
  }
  const result = await res.json();
  return result?.content?.sha || null;
}

export async function loadProgress() {
  const localCached = readLocalCache();
  let repoSeed = null;

  try {
    const seedRes = await fetch(`./${PROGRESS_PATH}?t=${Date.now()}`, { cache: "no-store" });
    if (seedRes.ok) {
      repoSeed = await seedRes.json();
    }
  } catch {
    // Seed may be unavailable offline
  }

  const cfg = getSyncConfig();
  if (isRemoteSyncConfigured(cfg)) {
    try {
      const remote = await fetchRemoteFile(cfg);
      lastRemoteSha = remote.sha;
      const merged = mergeProgress(mergeProgress(repoSeed, localCached), remote.progress);
      writeLocalCache(merged);
      return { progress: merged, status: "synced", message: "已從 GitHub 同步最新進度" };
    } catch (err) {
      const fallback = mergeProgress(repoSeed, localCached);
      writeLocalCache(fallback);
      return { progress: fallback, status: "error", message: err.message || "GitHub 同步失敗，已暫用本機紀錄" };
    }
  }

  const mergedLocal = mergeProgress(repoSeed, localCached);
  writeLocalCache(mergedLocal);
  return { progress: mergedLocal, status: "local", message: "本機模式（可點右上角連接 GitHub 跨裝置同步）" };
}

export async function saveProgress(progress, lessonDate = null) {
  progress.updatedAt = new Date().toISOString();
  writeLocalCache(progress);

  const cfg = getSyncConfig();
  if (!isRemoteSyncConfigured(cfg)) {
    return { status: "local", message: "已儲存在這台裝置（設定 GitHub 後可自動跨裝置同步）" };
  }

  const labelDate = lessonDate || getLocalTodayIso();
  const commitMsg = `chore(progress): update study progress (${labelDate})`;

  try {
    if (!lastRemoteSha) {
      const remote = await fetchRemoteFile(cfg);
      lastRemoteSha = remote.sha;
      progress = mergeProgress(remote.progress, progress);
      writeLocalCache(progress);
    }
    const newSha = await putRemoteFile(cfg, progress, lastRemoteSha, commitMsg);
    if (newSha) lastRemoteSha = newSha;
    return { status: "synced", progress, message: "進度已同步回 GitHub！" };
  } catch (err) {
    if (err && err.status === 409) {
      try {
        const latest = await fetchRemoteFile(cfg);
        lastRemoteSha = latest.sha;
        const merged = mergeProgress(latest.progress, progress);
        merged.updatedAt = new Date().toISOString();
        const retrySha = await putRemoteFile(cfg, merged, lastRemoteSha, commitMsg);
        if (retrySha) lastRemoteSha = retrySha;
        writeLocalCache(merged);
        return { status: "synced", progress: merged, message: "已自動合併多裝置進度並同步回 GitHub！" };
      } catch (retryErr) {
        return { status: "error", message: retryErr.message || "GitHub 合併同步失敗，已先保留於本機" };
      }
    }
    return { status: "error", message: err.message || "GitHub 寫入失敗，已先保留於本機" };
  }
}

export async function testAndSyncConnection(config, localProgress) {
  const cfg = saveSyncConfig(config);
  if (!isRemoteSyncConfigured(cfg)) {
    throw new Error("請填寫完整的 Owner、Repository 名稱與 Token。");
  }
  const remote = await fetchRemoteFile(cfg);
  lastRemoteSha = remote.sha;
  const merged = mergeProgress(localProgress, remote.progress);
  merged.updatedAt = new Date().toISOString();
  const newSha = await putRemoteFile(
    cfg,
    merged,
    lastRemoteSha,
    `chore(progress): connect device sync (${getLocalTodayIso()})`
  );
  if (newSha) lastRemoteSha = newSha;
  writeLocalCache(merged);
  return { progress: merged, status: "synced", message: "連線成功！已雙向同步進度到 GitHub。" };
}

export function ensureLessonItemsInProgress(progress, lesson) {
  const p = progress || createEmptyProgress();
  if (!p.items) p.items = {};
  const today = lesson?.date || getLocalTodayIso();
  const tomorrow = addDaysIso(today, 1);

  for (const v of lesson?.vocab || []) {
    if (!p.items[v.id]) {
      p.items[v.id] = {
        id: v.id,
        type: "vocab",
        word: v.word,
        reading: v.reading,
        meaning: v.meaning,
        level: 1,
        correct: 0,
        wrong: 0,
        introducedOn: today,
        lastReviewed: null,
        nextReview: tomorrow,
      };
    }
  }
  if (lesson?.grammar?.id && !p.items[lesson.grammar.id]) {
    p.items[lesson.grammar.id] = {
      id: lesson.grammar.id,
      type: "grammar",
      word: lesson.grammar.pattern,
      reading: lesson.grammar.pattern.replace(/[〜～]/g, ""),
      meaning: lesson.grammar.meaning,
      level: 1,
      correct: 0,
      wrong: 0,
      introducedOn: today,
      lastReviewed: null,
      nextReview: tomorrow,
    };
  }
  return p;
}

export function applyQuizResultsToProgress(progress, lesson, { itemResults, score, total, writingText }) {
  const p = ensureLessonItemsInProgress(progress, lesson);
  const today = getLocalTodayIso();
  const yesterday = addDaysIso(today, -1);

  for (const res of itemResults || []) {
    if (!res.targetId) continue;
    const item = p.items[res.targetId];
    if (!item) continue;
    if (res.correct) {
      item.correct = (item.correct || 0) + 1;
      item.level = Math.min(5, (item.level || 1) + 1);
      item.nextReview = addDaysIso(today, SRS_INTERVALS_DAYS[item.level] || 7);
    } else {
      item.wrong = (item.wrong || 0) + 1;
      item.level = 1;
      item.nextReview = addDaysIso(today, 1);
    }
    item.lastReviewed = today;
  }

  // Update streak days
  if (p.lastStudyDate === today) {
    // Already counted today
    p.streakDays = Math.max(1, p.streakDays || 1);
  } else if (p.lastStudyDate === yesterday) {
    p.streakDays = (p.streakDays || 0) + 1;
    p.lastStudyDate = today;
  } else {
    p.streakDays = 1;
    p.lastStudyDate = today;
  }

  const nowIso = new Date().toISOString();
  p.quizHistory = p.quizHistory || [];
  p.quizHistory.push({
    date: lesson?.date || today,
    score,
    total,
    timestamp: nowIso,
  });
  if (p.quizHistory.length > 120) {
    p.quizHistory = p.quizHistory.slice(-120);
  }

  const trimmedWriting = (writingText || "").trim();
  if (trimmedWriting) {
    p.writingSubmissions = p.writingSubmissions || [];
    p.writingSubmissions.push({
      date: lesson?.date || today,
      grammar: lesson?.grammar?.pattern || "",
      text: trimmedWriting,
      timestamp: nowIso,
    });
    if (p.writingSubmissions.length > 80) {
      p.writingSubmissions = p.writingSubmissions.slice(-80);
    }
  }

  p.updatedAt = nowIso;
  return p;
}

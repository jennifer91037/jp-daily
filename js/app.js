/**
 * Main controller for 日語舟 (N5->N4 Interactive Daily Japanese Web App).
 */

import { SpeechPlayer, escapeHtml, renderRubyHtml, stripRubyToPlain } from "./speech.js";
import {
  applyQuizResultsToProgress,
  clearSyncConfig,
  ensureLessonItemsInProgress,
  getLocalTodayIso,
  getSyncConfig,
  isRemoteSyncConfigured,
  loadProgress,
  mergeProgress,
  saveProgress,
  testAndSyncConnection,
} from "./sync.js";
import { renderQuizSection } from "./quiz.js";

const speech = new SpeechPlayer();
const appState = {
  index: null,
  lesson: null,
  progress: null,
  syncStatus: "local",
  furiganaVisible: true,
  zhVisible: false,
  blindMode: false,
  libraryFilter: "all",
};

const $ = (sel) => document.querySelector(sel);

let toastTimer = null;
function showToast(msg, duration = 2800) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), duration);
}

async function copyTextWithFallback(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function updateSyncBadge(status, message = "") {
  appState.syncStatus = status;
  const dot = $("#sync-dot");
  const label = $("#sync-label");
  if (dot) {
    dot.className = "sync-dot";
    if (status === "synced") dot.classList.add("sync-ok");
    else if (status === "busy") dot.classList.add("sync-busy");
    else if (status === "error") dot.classList.add("sync-err");
    else dot.classList.add("sync-local");
  }
  if (label) {
    label.textContent =
      status === "synced"
        ? "已同步"
        : status === "busy"
          ? "同步中…"
          : status === "error"
            ? "同步異常"
            : "本機模式";
  }

  const box = $("#sync-status-box");
  if (box) {
    const cfg = getSyncConfig();
    if (status === "synced") {
      box.innerHTML = `✅ <strong>GitHub 跨裝置同步啟用中</strong><br>Repo：<code>${escapeHtml(cfg.owner)}/${escapeHtml(cfg.repo)}</code>（分支：<code>${escapeHtml(cfg.branch)}</code>）${message ? `<br>${escapeHtml(message)}` : ""}`;
    } else if (status === "error") {
      box.innerHTML = `⚠️ <strong>連線異常</strong><br>${escapeHtml(message || "請確認 Repo 名稱與 Token 權限。")}`;
    } else {
      box.innerHTML = `💾 <strong>目前為本機模式</strong><br>作答紀錄已儲存在這台裝置；填寫下方 GitHub Token 即可讓手機、平板、電腦自動記憶互通。`;
    }
  }
}

function renderLessonSelector(indexData, currentDate) {
  const select = $("#lesson-select");
  if (!select) return;
  const lessons = indexData?.lessons || [];
  select.innerHTML = lessons
    .map(
      (item) =>
        `<option value="${escapeHtml(item.date)}" ${item.date === currentDate ? "selected" : ""}>${escapeHtml(item.date.replace(/-/g, "."))}（${escapeHtml(item.category)}）</option>`
    )
    .join("");
}

function renderLesson(lesson) {
  appState.lesson = lesson;
  appState.progress = ensureLessonItemsInProgress(appState.progress, lesson);
  document.title = `日語舟｜${lesson.date} ${lesson.category}`;

  // Meta row
  $("#lesson-date-pill").textContent = `${lesson.date.replace(/-/g, ".")} (${lesson.weekday || ""})`;
  $("#lesson-issue").textContent = `Vol. ${String(lesson.issueNo || 1).padStart(2, "0")}`;
  $("#lesson-level").textContent = lesson.difficultyLabel || "N5 → N4";
  $("#streak-pill").textContent = `連續 ${appState.progress?.streakDays || 0} 天`;

  // Headline card
  const tags = [
    `<span class="tag-chip tag-chip-cat">${escapeHtml(lesson.category || "日本新知")}</span>`,
    ...(lesson.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`),
  ];
  $("#headline-tags").innerHTML = tags.join("");
  $("#headline-jp").innerHTML = renderRubyHtml(lesson.headline);
  $("#headline-zh").textContent = lesson.headlineZh || "";

  const src = lesson.source || {};
  $("#headline-source").innerHTML = src.url
    ? `新聞來源：<a href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.name || src.url)}</a>${src.publishedNote ? `（${escapeHtml(src.publishedNote)}）` : ""}`
    : `新聞來源：${escapeHtml(src.name || "日本公開報導")}`;

  // Review words banner (Day 2+)
  const reviewWords = Array.isArray(lesson.reviewWords) ? lesson.reviewWords : [];
  const reviewBanner = $("#review-banner");
  if (reviewWords.length > 0) {
    reviewBanner.classList.remove("hidden");
    reviewBanner.innerHTML = `
      <strong>♻️ 本篇自然回流複習單字：</strong>
      ${reviewWords
        .map(
          (rw) =>
            `<span class="review-chip">${escapeHtml(rw.word)}<small>（${escapeHtml(rw.meaning)}）</small></span>`
        )
        .join("")}
      <div style="font-size:0.78rem;margin-top:3px;color:#7D4938;">文中以淡橘底線標記，看看還記不記得！</div>
    `;
  } else {
    reviewBanner.classList.add("hidden");
  }

  // Speech support warning & load Neural MP3 manifest asynchronously
  const warn = $("#speech-warning");
  if (!speech.isSupported()) {
    warn.classList.remove("hidden");
  } else {
    warn.classList.add("hidden");
  }
  const engineBadge = $("#audio-engine-badge");
  if (engineBadge) engineBadge.classList.add("hidden");
  speech.loadLessonAudio(lesson.date).then((info) => {
    if (appState.lesson?.date !== lesson.date) return;
    if (engineBadge && info.hasNeuralAudio) {
      engineBadge.textContent = "🎙️ 真人神經語音";
      engineBadge.classList.remove("hidden");
    }
  });

  // Lead article sentences
  const sentences = lesson.article?.sentences || [];
  const listEl = $("#article-sentences");
  listEl.classList.toggle("blind-mode", appState.blindMode);
  listEl.innerHTML = sentences
    .map((s, idx) => {
      const hasBreakdown = Array.isArray(s.breakdown) && s.breakdown.length > 0;
      const breakdownHtml = hasBreakdown
        ? `
          <div class="sentence-breakdown hidden" id="breakdown-${idx}">
            <ul class="breakdown-list">
              ${s.breakdown
                .map(
                  (item) =>
                    `<li class="breakdown-item"><span class="breakdown-part">${escapeHtml(item.part)}</span><span class="breakdown-note">${escapeHtml(item.note)}</span></li>`
                )
                .join("")}
            </ul>
            <div class="breakdown-footer">
              <button type="button" class="btn-ghost" data-ask-idx="${idx}">📋 複製這句去問 Antigravity</button>
            </div>
          </div>
        `
        : "";
      return `
      <li class="sentence-item" data-sentence-idx="${idx}">
        <div class="sentence-content">
          <p class="sentence-jp" data-blind-toggle="true">${renderRubyHtml(s.jp, reviewWords)}</p>
          <p class="sentence-zh ${appState.zhVisible ? "" : "hidden"}">${escapeHtml(s.zh)}</p>
        </div>
        <div class="sentence-actions">
          ${hasBreakdown ? `<button type="button" class="inline-play-btn inline-grammar-btn" data-grammar-idx="${idx}" aria-expanded="false" aria-controls="breakdown-${idx}" title="展開文法拆解" aria-label="展開第 ${idx + 1} 句文法拆解">💡</button>` : ""}
          <button type="button" class="inline-play-btn" data-play-idx="${idx}" title="朗讀此句" aria-label="朗讀第 ${idx + 1} 句">🔊</button>
        </div>
        ${breakdownHtml}
      </li>
    `;
    })
    .join("");

  // Toggle per-sentence grammar breakdown drawer
  listEl.querySelectorAll("[data-grammar-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.grammarIdx);
      const panel = listEl.querySelector(`#breakdown-${idx}`);
      if (!panel) return;
      const isNowOpen = panel.classList.toggle("hidden") === false;
      btn.classList.toggle("active", isNowOpen);
      btn.setAttribute("aria-expanded", String(isNowOpen));
    });
  });

  // Copy sentence prompt for Antigravity follow-up question
  listEl.querySelectorAll("[data-ask-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.askIdx);
      const s = sentences[idx];
      if (!s) return;
      const promptText = [
        `請問《日語舟》${lesson.date} 這一句的文法：`,
        `- 日文原句：${stripRubyToPlain(s.jp)}`,
        `- 中文翻譯：${s.zh || ""}`,
        `- 新聞背景：${lesson.headlineZh || ""}`,
        `- 我的程度：N5 → N4`,
        "",
        "我不太懂這句的文法／助詞用法（請用白話舉例說明，並補充一個生活例句）：",
      ].join("\n");
      const ok = await copyTextWithFallback(promptText);
      showToast(
        ok
          ? "已複製這句！直接貼給手機或電腦的 Antigravity 就能追問"
          : "無法自動複製，請手動選取文字複製"
      );
    });
  });

  // Blind mode tap to reveal individual sentence
  listEl.querySelectorAll("[data-blind-toggle]").forEach((p) => {
    p.addEventListener("click", (e) => {
      if (!appState.blindMode) return;
      if (e.target.closest("ruby.kanji-word")) return;
      p.classList.toggle("revealed");
    });
  });

  // Per-sentence play button
  listEl.querySelectorAll("[data-play-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.playIdx);
      const s = sentences[idx];
      if (!s) return;
      clearSpeakingHighlight();
      const li = listEl.querySelector(`[data-sentence-idx="${idx}"]`);
      li?.classList.add("speaking");
      $("#btn-stop-audio").classList.remove("hidden");
      speech.speakClip(`s${idx}`, s.jp, () => {
        li?.classList.remove("speaking");
        $("#btn-stop-audio").classList.add("hidden");
      });
    });
  });

  // Key points & Impact
  $("#key-points-list").innerHTML = (lesson.keyPoints || [])
    .map((pt) => `<li>${escapeHtml(pt)}</li>`)
    .join("");
  $("#impact-list").innerHTML = (lesson.impact || [])
    .map((pt) => `<li>${escapeHtml(pt)}</li>`)
    .join("");

  // Vocabulary cards
  const vocabList = lesson.vocab || [];
  $("#vocab-count").textContent = String(vocabList.length);
  $("#vocab-grid").innerHTML = vocabList
    .map(
      (v) => `
      <div class="vocab-card">
        <div class="vocab-head">
          <div>
            <div class="vocab-word-row">
              <span class="vocab-word">${escapeHtml(v.word)}</span>
              <span class="vocab-reading">${escapeHtml(v.reading)}</span>
            </div>
            <div class="vocab-meta-row">
              <span class="pos-tag">${escapeHtml(v.pos)}</span>
              <span class="jlpt-tag">${escapeHtml(v.jlpt || "N4")}</span>
            </div>
            <div class="vocab-meaning">${escapeHtml(v.meaning)}</div>
          </div>
          <button type="button" class="inline-play-btn" data-clip-key="${escapeHtml(v.id.startsWith("v_") ? v.id : `v_${v.id}`)}" data-speak="${escapeHtml(v.word)}" title="發音：${escapeHtml(v.word)}" aria-label="朗讀 ${escapeHtml(v.word)}">🔊</button>
        </div>

        <div class="vocab-detail-row">
          <span class="pill pill-article">文中</span>
          <div class="detail-body">
            <div class="detail-jp">${renderRubyHtml(v.inArticle?.jp || "")}</div>
            <div class="detail-zh">${escapeHtml(v.inArticle?.zh || "")}</div>
          </div>
        </div>

        <div class="vocab-detail-row">
          <span class="pill pill-colloc">搭配</span>
          <div class="detail-body">
            <div class="colloc-list">
              ${(v.collocations || [])
                .map(
                  (c) => `
                <button type="button" class="colloc-chip" data-speak="${escapeHtml(stripRubyToPlain(c.jp))}" title="點擊聽發音">
                  <span>${renderRubyHtml(c.jp)}</span>
                  <span class="colloc-chip-zh">${escapeHtml(c.zh)}</span>
                </button>
              `
                )
                .join("")}
            </div>
          </div>
        </div>

        <div class="vocab-detail-row">
          <span class="pill pill-example">例句</span>
          <div class="detail-body" style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div>
              <div class="detail-jp">${renderRubyHtml(v.example?.jp || "")}</div>
              <div class="detail-zh">${escapeHtml(v.example?.zh || "")}</div>
              ${v.example?.contextNote ? `<div class="detail-zh" style="color:var(--sage);margin-top:2px;">💡 ${escapeHtml(v.example.contextNote)}</div>` : ""}
            </div>
            <button type="button" class="inline-play-btn inline-play-btn-sm" data-clip-key="${escapeHtml(`${v.id.startsWith("v_") ? v.id : `v_${v.id}`}_ex`)}" data-speak="${escapeHtml(stripRubyToPlain(v.example?.jp || ""))}" title="朗讀例句">🔊</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  // Grammar card
  const g = lesson.grammar;
  if (g) {
    $("#grammar-jlpt-tag").textContent = g.jlpt || "N4 核心";
    $("#grammar-card").innerHTML = `
      <h3 class="grammar-pattern">${escapeHtml(g.pattern)}</h3>
      <p class="grammar-meaning">${escapeHtml(g.meaning)}</p>
      <div class="grammar-box"><strong>接續方式：</strong>${escapeHtml(g.connection)}</div>
      <div class="grammar-box"><strong>語感解析：</strong>${escapeHtml(g.nuance)}</div>
      <div class="grammar-examples">
        ${(g.examples || [])
          .map(
            (ex, exIdx) => `
          <div class="grammar-ex-item">
            <div>
              <div class="detail-jp">${renderRubyHtml(ex.jp)}</div>
              <div class="detail-zh">${escapeHtml(ex.zh)}</div>
            </div>
            <button type="button" class="inline-play-btn inline-play-btn-sm" data-clip-key="g_ex${exIdx}" data-speak="${escapeHtml(stripRubyToPlain(ex.jp))}" title="朗讀例句">🔊</button>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  }

  // Bind speak buttons in Page 2
  document.querySelectorAll("[data-speak]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const clipKey = btn.dataset.clipKey;
      if (clipKey) {
        speech.speakClip(clipKey, btn.dataset.speak);
      } else {
        speech.speakText(btn.dataset.speak);
      }
    });
  });

  // Render Quiz
  renderQuizSection({
    container: $("#quiz-section"),
    lesson,
    progress: appState.progress,
    speech,
    onSubmit: async (evt) => {
      if (evt.type === "copy-toast") {
        showToast(evt.message);
        return;
      }
      if (evt.type === "graded") {
        appState.progress = applyQuizResultsToProgress(appState.progress, lesson, evt);
        $("#streak-pill").textContent = `連續 ${appState.progress.streakDays || 0} 天`;

        updateSyncBadge("busy");
        const syncBadge = $("#quiz-sync-badge");
        const result = await saveProgress(appState.progress, lesson.date);
        if (result.progress) appState.progress = result.progress;
        updateSyncBadge(result.status, result.message);

        if (syncBadge) {
          syncBadge.textContent =
            result.status === "synced"
              ? "☁️ 已同步至 GitHub"
              : result.status === "error"
                ? "⚠️ 已存本機（雲端異常）"
                : "💾 已存於本機";
        }
        showToast(result.message);
      }
    },
  });
}

function clearSpeakingHighlight() {
  document.querySelectorAll(".sentence-item.speaking").forEach((el) => el.classList.remove("speaking"));
}

function renderLibraryModal() {
  const progress = appState.progress || { items: {}, streakDays: 0, quizHistory: [] };
  const allItems = Object.values(progress.items || {});
  const today = getLocalTodayIso();
  const dueItems = allItems.filter(
    (it) => (it.nextReview && it.nextReview <= today) || (it.wrong || 0) > 0
  );
  const masteredItems = allItems.filter((it) => (it.level || 1) >= 3);

  $("#library-stats").innerHTML = `
    <div class="stat-box">
      <div class="stat-val">${allItems.length}</div>
      <div class="stat-lbl">累計學習項目</div>
    </div>
    <div class="stat-box">
      <div class="stat-val">${progress.streakDays || 0}</div>
      <div class="stat-lbl">連續練習天數</div>
    </div>
    <div class="stat-box">
      <div class="stat-val">${dueItems.length}</div>
      <div class="stat-lbl">待複習／加強</div>
    </div>
  `;

  let shown = allItems;
  if (appState.libraryFilter === "due") shown = dueItems;
  if (appState.libraryFilter === "mastered") shown = masteredItems;

  shown.sort((a, b) => (a.level || 1) - (b.level || 1) || String(a.nextReview || "").localeCompare(String(b.nextReview || "")));

  const listEl = $("#library-list");
  if (shown.length === 0) {
    listEl.innerHTML = `<div class="status-card" style="padding:24px;">目前這個分類還沒有項目喔！</div>`;
    return;
  }

  listEl.innerHTML = shown
    .map((it) => {
      const lv = Math.max(1, Math.min(5, it.level || 1));
      const bars = Array.from({ length: 5 }, (_, i) => `<span class="lv-bar ${i < lv ? "filled" : ""}"></span>`).join("");
      const typeTag = it.type === "grammar" ? `<span class="jlpt-tag">句型</span>` : `<span class="pos-tag">單字</span>`;
      return `
        <div class="lib-item">
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${typeTag}
              <span class="lib-word">${escapeHtml(it.word)}</span>
              <span class="vocab-reading">${escapeHtml(it.reading || "")}</span>
            </div>
            <div class="lib-meta">${escapeHtml(it.meaning)}</div>
            <div class="lib-meta" style="margin-top:3px;">
              <span class="lv-bars" title="熟悉度 Lv.${lv}">${bars}</span>Lv.${lv}
              ｜對 ${it.correct || 0} / 錯 ${it.wrong || 0}
              ｜下次複習：${escapeHtml(it.nextReview || "—")}
            </div>
          </div>
          <button type="button" class="inline-play-btn inline-play-btn-sm" data-lib-speak="${escapeHtml(it.word.replace(/[〜～]/g, ""))}" title="朗讀">🔊</button>
        </div>
      `;
    })
    .join("");

  listEl.querySelectorAll("[data-lib-speak]").forEach((b) => {
    b.addEventListener("click", () => speech.speakText(b.dataset.libSpeak));
  });
}

async function fetchLessonByDate(date) {
  const entry = appState.index?.lessons?.find((l) => l.date === date) || appState.index?.lessons?.[0];
  if (!entry) throw new Error("找不到任何練習資料。");
  const res = await fetch(`./${entry.path}?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`無法讀取教材 (${entry.path})`);
  const lesson = await res.json();
  renderLessonSelector(appState.index, lesson.date);
  renderLesson(lesson);

  const url = new URL(window.location.href);
  url.searchParams.set("date", lesson.date);
  window.history.replaceState({}, "", url.toString());
}

function wireGlobalControls() {
  // Furigana toggle
  const furiBtn = $("#toggle-furigana");
  furiBtn.addEventListener("click", () => {
    appState.furiganaVisible = !appState.furiganaVisible;
    document.body.classList.toggle("hide-furigana", !appState.furiganaVisible);
    furiBtn.classList.toggle("ctrl-btn-active", appState.furiganaVisible);
    furiBtn.querySelector(".ctrl-label").textContent = appState.furiganaVisible ? "假名：開" : "假名：關";
    if (!appState.furiganaVisible) {
      showToast("已隱藏假名！點擊任意漢字可偷看讀音");
    }
  });

  // Tap-to-peek individual kanji when furigana is hidden
  document.addEventListener("click", (e) => {
    const ruby = e.target.closest("ruby.kanji-word");
    if (ruby && !appState.furiganaVisible) {
      ruby.classList.toggle("peek");
    }
  });
  document.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && !appState.furiganaVisible) {
      const ruby = e.target.closest?.("ruby.kanji-word");
      if (ruby) {
        e.preventDefault();
        ruby.classList.toggle("peek");
      }
    }
  });

  // Lesson switcher
  $("#lesson-select").addEventListener("change", async (e) => {
    speech.stop();
    clearSpeakingHighlight();
    try {
      await fetchLessonByDate(e.target.value);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      showToast(err.message);
    }
  });

  // Audio toolbar
  $("#btn-play-article").addEventListener("click", () => {
    const items = (appState.lesson?.article?.sentences || []).map((s, idx) => ({
      clipKey: `s${idx}`,
      text: s.jp,
    }));
    if (items.length === 0) return;
    $("#btn-stop-audio").classList.remove("hidden");
    speech.playSequence(
      items,
      (idx) => {
        clearSpeakingHighlight();
        const li = document.querySelector(`[data-sentence-idx="${idx}"]`);
        li?.classList.add("speaking");
      },
      () => {
        clearSpeakingHighlight();
        $("#btn-stop-audio").classList.add("hidden");
      }
    );
  });

  $("#btn-stop-audio").addEventListener("click", () => {
    speech.stop();
    clearSpeakingHighlight();
    $("#btn-stop-audio").classList.add("hidden");
  });

  document.querySelectorAll(".rate-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      speech.setRate(btn.dataset.rate);
      document.querySelectorAll(".rate-btn").forEach((b) => b.classList.toggle("active", b === btn));
      showToast(`語速切換為 ${btn.dataset.rate}x`);
    });
  });

  $("#btn-blind-mode").addEventListener("click", (e) => {
    appState.blindMode = !appState.blindMode;
    e.currentTarget.classList.toggle("active", appState.blindMode);
    const listEl = $("#article-sentences");
    listEl.classList.toggle("blind-mode", appState.blindMode);
    if (!appState.blindMode) {
      listEl.querySelectorAll(".revealed").forEach((el) => el.classList.remove("revealed"));
    } else {
      showToast("盲聽模式開啟：先按朗讀純聽，點單句可揭曉文字");
    }
  });

  $("#btn-toggle-zh").addEventListener("click", (e) => {
    appState.zhVisible = !appState.zhVisible;
    e.currentTarget.classList.toggle("active", appState.zhVisible);
    document.querySelectorAll(".sentence-zh").forEach((el) => el.classList.toggle("hidden", !appState.zhVisible));
  });

  // Modals open / close
  $("#open-library").addEventListener("click", () => {
    renderLibraryModal();
    $("#library-modal").classList.remove("hidden");
  });

  $("#open-sync").addEventListener("click", () => {
    const cfg = getSyncConfig();
    $("#sync-owner").value = cfg.owner;
    $("#sync-repo").value = cfg.repo;
    $("#sync-branch").value = cfg.branch;
    $("#sync-token").value = cfg.token;
    updateSyncBadge(appState.syncStatus);
    $("#sync-modal").classList.remove("hidden");
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.closeModal)?.classList.add("hidden");
    });
  });

  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.classList.add("hidden");
    });
  });

  // Library filter tabs
  document.querySelectorAll(".tab-btn").forEach((tab) => {
    tab.addEventListener("click", () => {
      appState.libraryFilter = tab.dataset.filter;
      document.querySelectorAll(".tab-btn").forEach((t) => t.classList.toggle("active", t === tab));
      renderLibraryModal();
    });
  });

  // Sync form submit
  $("#sync-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const cfg = {
      owner: $("#sync-owner").value,
      repo: $("#sync-repo").value,
      branch: $("#sync-branch").value,
      token: $("#sync-token").value,
    };
    updateSyncBadge("busy");
    try {
      const res = await testAndSyncConnection(cfg, appState.progress);
      appState.progress = res.progress;
      updateSyncBadge("synced", res.message);
      $("#streak-pill").textContent = `連續 ${appState.progress?.streakDays || 0} 天`;
      showToast(res.message);
    } catch (err) {
      updateSyncBadge("error", err.message);
      showToast(err.message, 4000);
    }
  });

  $("#btn-sync-clear").addEventListener("click", () => {
    clearSyncConfig();
    $("#sync-token").value = "";
    updateSyncBadge("local");
    showToast("已清除這台裝置的 GitHub Token 設定");
  });

  // JSON Export / Import backup
  $("#btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(appState.progress, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `jp-boat-progress-${getLocalTodayIso()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("已匯出進度 JSON");
  });

  $("#input-import-json").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      appState.progress = mergeProgress(appState.progress, imported);
      const res = await saveProgress(appState.progress);
      updateSyncBadge(res.status, res.message);
      $("#streak-pill").textContent = `連續 ${appState.progress?.streakDays || 0} 天`;
      showToast("已匯入並合併進度紀錄！");
    } catch {
      showToast("匯入失敗：檔案不是有效的進度 JSON");
    } finally {
      e.target.value = "";
    }
  });

  $("#retry-load").addEventListener("click", () => initApp());
}

async function initApp() {
  $("#loading-state").classList.remove("hidden");
  $("#error-state").classList.add("hidden");
  $("#lesson-container").classList.add("hidden");

  try {
    const [indexRes, progressRes] = await Promise.all([
      fetch(`./data/lessons/index.json?t=${Date.now()}`, { cache: "no-store" }),
      loadProgress(),
    ]);
    if (!indexRes.ok) throw new Error("找不到教材目錄 data/lessons/index.json");

    appState.index = await indexRes.json();
    appState.progress = progressRes.progress;
    updateSyncBadge(progressRes.status, progressRes.message);

    const urlDate = new URLSearchParams(window.location.search).get("date");
    const targetDate = urlDate || appState.index.latest;
    await fetchLessonByDate(targetDate);

    $("#loading-state").classList.add("hidden");
    $("#lesson-container").classList.remove("hidden");

    if (!isRemoteSyncConfigured()) {
      // Quietly keep local status
    }
  } catch (err) {
    $("#loading-state").classList.add("hidden");
    $("#error-state").classList.remove("hidden");
    $("#error-message").textContent = err.message || "無法載入教材";
  }
}

wireGlobalControls();
initApp();

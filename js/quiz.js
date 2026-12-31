/**
 * 5-part interactive quiz renderer & grader for 日語舟.
 * Sections:
 *  1. 單字情境填空 (vocabFill)
 *  2. 今日句型應用 (grammarChoice + interactive grammarScramble)
 *  3. 新聞閱讀理解 (readingComp)
 *  4. 舊詞／錯題快閃回顧 (reviewRecall — auto-pulls due items on Day 2+, or Day 1 interactive recall)
 *  5. 造句小挑戰 (writingChallenge + 1-click copy for Antigravity grading)
 */

import { escapeHtml, renderRubyHtml, stripRubyToPlain } from "./speech.js";
import { getLocalTodayIso } from "./sync.js";

function buildDynamicReviewQuestions(lesson, progress) {
  const explicit = Array.isArray(lesson?.quiz?.reviewRecall) ? lesson.quiz.reviewRecall : [];
  if (explicit.length > 0) return explicit;

  const today = getLocalTodayIso();
  const lessonIds = new Set([
    ...(lesson?.vocab || []).map((v) => v.id),
    lesson?.grammar?.id,
  ]);
  const allItems = Object.values(progress?.items || {});
  const pastItems = allItems.filter((it) => !lessonIds.has(it.id));
  if (pastItems.length < 1) return [];

  const due = pastItems
    .filter((it) => (it.nextReview && it.nextReview <= today) || (it.wrong || 0) > 0)
    .sort((a, b) => (b.wrong || 0) - (a.wrong || 0) || String(a.nextReview || "").localeCompare(String(b.nextReview || "")))
    .slice(0, 2);

  if (due.length === 0) return [];

  const poolMeanings = Array.from(new Set(allItems.map((i) => i.meaning))).filter(Boolean);
  return due.map((target, idx) => {
    const distractors = poolMeanings.filter((m) => m !== target.meaning).slice(0, 3);
    const options = [target.meaning, ...distractors];
    // Deterministic shuffle per lesson date
    const shift = (idx + 1) % options.length;
    const rotated = options.map((_, i) => options[(i + shift) % options.length]);
    const answerIndex = rotated.indexOf(target.meaning);
    return {
      id: `q_rev_dyn_${idx}`,
      targetId: target.id,
      promptJp: `【複習回顧】「${target.word}（${target.reading}）」的意思是什麼？`,
      options: rotated,
      answerIndex,
      explanation: `「${target.word}（${target.reading}）」的意思是「${target.meaning}」。這題來自你先前學過的進度庫！`,
    };
  });
}

export function renderQuizSection({ container, lesson, progress, speech, onSubmit }) {
  const quiz = lesson.quiz || {};
  const vocabFill = Array.isArray(quiz.vocabFill) ? quiz.vocabFill : [];
  const grammarChoice = quiz.grammarChoice || null;
  const scramble = quiz.grammarScramble || null;
  const readingComp = quiz.readingComp || null;
  const reviewQuestions = buildDynamicReviewQuestions(lesson, progress);
  const writing = quiz.writingChallenge || null;

  const state = {
    mcq: {}, // qId -> selectedOptionIndex
    scramblePicked: [], // array of token indices
    submitted: false,
  };

  const parts = [];

  // 1. Vocab Fill-in
  if (vocabFill.length > 0) {
    parts.push(`
      <div class="quiz-block">
        <h3 class="quiz-block-title">① 單字情境填空</h3>
        ${vocabFill.map((q, i) => renderMcqHtml(q, `${i + 1}. `)).join("")}
      </div>
    `);
  }

  // 2. Grammar Choice + Scramble
  if (grammarChoice || scramble) {
    let gHtml = `<div class="quiz-block"><h3 class="quiz-block-title">② 今日句型應用（${escapeHtml(lesson.grammar?.pattern || "")}）</h3>`;
    if (grammarChoice) {
      gHtml += renderMcqHtml(grammarChoice, "1. ");
    }
    if (scramble) {
      const tokens = scramble.tokens || [];
      gHtml += `
        <div class="quiz-q" data-qid="${escapeHtml(scramble.id)}">
          <p class="quiz-prompt-jp">2. ${escapeHtml(scramble.instructionZh)}</p>
          <div class="scramble-answer-zone" id="scramble-answer">
            <span class="scramble-placeholder">請依序點擊下方詞塊拼出完整句子…</span>
          </div>
          <div class="scramble-pool" id="scramble-pool">
            ${tokens
              .map(
                (t, idx) =>
                  `<button type="button" class="token-chip" data-token-idx="${idx}">${renderRubyHtml(t)}</button>`
              )
              .join("")}
          </div>
          <div class="scramble-actions">
            <button type="button" class="btn-ghost" id="scramble-undo">↩ 退回上一個</button>
            <button type="button" class="btn-ghost" id="scramble-reset">↺ 全部重排</button>
          </div>
          <div class="quiz-feedback hidden" id="fb-${escapeHtml(scramble.id)}"></div>
        </div>
      `;
    }
    gHtml += `</div>`;
    parts.push(gHtml);
  }

  // 3. Reading Comprehension
  if (readingComp) {
    parts.push(`
      <div class="quiz-block">
        <h3 class="quiz-block-title">③ 新聞閱讀理解</h3>
        ${renderMcqHtml(readingComp, "")}
      </div>
    `);
  }

  // 4. Review Recall
  if (reviewQuestions.length > 0) {
    parts.push(`
      <div class="quiz-block">
        <h3 class="quiz-block-title">④ ♻️ 舊詞／錯題快閃回顧</h3>
        ${reviewQuestions.map((q, i) => renderMcqHtml(q, `${i + 1}. `)).join("")}
      </div>
    `);
  } else {
    parts.push(`
      <div class="quiz-block">
        <h3 class="quiz-block-title">④ ♻️ 舊詞／錯題快閃回顧（翻牌暖身）</h3>
        <p class="quiz-prompt-hint">
          今天是第 1 篇！從明天起，系統會自動從你的進度庫抓出到期或曾答錯的舊單字來出選擇題。先點下面的翻牌卡片快速抽考自己今天的 5 個新字吧：
        </p>
        <div class="flash-grid">
          ${(lesson.vocab || [])
            .map(
              (v) => `
            <button type="button" class="flash-card" data-flash-word="${escapeHtml(v.word)}">
              <span class="flash-front">${escapeHtml(v.word)}</span>
              <span class="flash-back hidden">${escapeHtml(v.reading)}｜${escapeHtml(v.meaning)}</span>
            </button>
          `
            )
            .join("")}
        </div>
      </div>
    `);
  }

  // 5. Writing Challenge
  if (writing) {
    parts.push(`
      <div class="quiz-block">
        <h3 class="quiz-block-title">⑤ 造句小挑戰（附 Antigravity 批改模板）</h3>
        <div class="quiz-q">
          <p class="quiz-prompt-jp" style="font-size:0.95rem;">${escapeHtml(writing.promptZh)}</p>
          <p class="quiz-prompt-hint">
            指定句型：<strong>${escapeHtml(writing.requiredGrammar)}</strong>｜建議單字：${(writing.suggestedVocab || [])
              .map((w) => `<span class="pos-tag">${escapeHtml(w)}</span>`)
              .join(" ")}
          </p>
          <textarea id="writing-input" class="writing-textarea" placeholder="在這裡寫下你的日文句子（漢字或平假名都可以）…"></textarea>
          <div class="writing-tools">
            <button type="button" class="btn-secondary" id="btn-copy-writing">📋 複製給 Antigravity 批改</button>
            <button type="button" class="btn-ghost" id="btn-listen-writing">🔊 朗讀我的句子</button>
          </div>
          <details class="writing-samples">
            <summary>👀 查看參考範句與常見錯誤提醒</summary>
            ${(writing.samples || [])
              .map(
                (s) => `
              <div class="sample-item">
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                  <div>
                    <div class="detail-jp">${renderRubyHtml(s.jp)}</div>
                    <div class="detail-zh">${escapeHtml(s.zh)}${s.note ? `（${escapeHtml(s.note)}）` : ""}</div>
                  </div>
                  <button type="button" class="inline-play-btn inline-play-btn-sm" data-speak-text="${escapeHtml(stripRubyToPlain(s.jp))}" title="朗讀範句">🔊</button>
                </div>
              </div>
            `
              )
              .join("")}
            ${writing.commonMistakeZh ? `<p class="disclaimer-note" style="color:var(--terracotta);margin-top:8px;">⚠️ 小提醒：${escapeHtml(writing.commonMistakeZh)}</p>` : ""}
          </details>
        </div>
      </div>
    `);
  }

  parts.push(`
    <div class="submit-bar">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn-primary" id="btn-submit-quiz">✅ 交卷批改並同步進度</button>
        <button type="button" class="btn-secondary hidden" id="btn-reset-quiz">↺ 重新作答</button>
      </div>
      <span class="section-subnote" id="quiz-progress-hint">作答後會立即顯示詳解與發音</span>
    </div>
    <div id="score-banner" class="score-banner hidden"></div>
  `);

  container.innerHTML = parts.join("");

  // Wire MCQ option clicks
  container.querySelectorAll(".quiz-option-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.submitted) return;
      const qid = btn.dataset.qid;
      const idx = Number(btn.dataset.optIdx);
      state.mcq[qid] = idx;
      container
        .querySelectorAll(`.quiz-option-btn[data-qid="${CSS.escape(qid)}"]`)
        .forEach((b) => b.classList.toggle("selected", b === btn));
    });
  });

  // Wire scramble interactions
  const updateScrambleView = () => {
    if (!scramble) return;
    const answerEl = container.querySelector("#scramble-answer");
    const poolEl = container.querySelector("#scramble-pool");
    if (!answerEl || !poolEl) return;

    const tokens = scramble.tokens || [];
    if (state.scramblePicked.length === 0) {
      answerEl.classList.remove("has-items");
      answerEl.innerHTML = `<span class="scramble-placeholder">請依序點擊下方詞塊拼出完整句子…</span>`;
    } else {
      answerEl.classList.add("has-items");
      answerEl.innerHTML = state.scramblePicked
        .map(
          (tokIdx, pos) =>
            `<button type="button" class="token-chip placed" data-placed-pos="${pos}" ${state.submitted ? "disabled" : ""}>${renderRubyHtml(tokens[tokIdx])}</button>`
        )
        .join("");
      answerEl.querySelectorAll(".token-chip.placed").forEach((b) => {
        b.addEventListener("click", () => {
          if (state.submitted) return;
          const pos = Number(b.dataset.placedPos);
          state.scramblePicked.splice(pos, 1);
          updateScrambleView();
        });
      });
    }

    poolEl.querySelectorAll(".token-chip").forEach((btn) => {
      const idx = Number(btn.dataset.tokenIdx);
      const isUsed = state.scramblePicked.includes(idx);
      btn.classList.toggle("used", isUsed);
      btn.disabled = isUsed || state.submitted;
    });
  };

  if (scramble) {
    container.querySelectorAll("#scramble-pool .token-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.submitted) return;
        const idx = Number(btn.dataset.tokenIdx);
        if (!state.scramblePicked.includes(idx)) {
          state.scramblePicked.push(idx);
          updateScrambleView();
        }
      });
    });
    container.querySelector("#scramble-undo")?.addEventListener("click", () => {
      if (state.submitted) return;
      state.scramblePicked.pop();
      updateScrambleView();
    });
    container.querySelector("#scramble-reset")?.addEventListener("click", () => {
      if (state.submitted) return;
      state.scramblePicked = [];
      updateScrambleView();
    });
  }

  // Wire Day 1 flash review cards
  container.querySelectorAll(".flash-card").forEach((card) => {
    card.addEventListener("click", () => {
      const flipped = card.classList.toggle("flipped");
      card.querySelector(".flash-back")?.classList.toggle("hidden", !flipped);
      if (flipped && card.dataset.flashWord) {
        speech.speakText(card.dataset.flashWord);
      }
    });
  });

  // Wire writing tools
  container.querySelector("#btn-listen-writing")?.addEventListener("click", () => {
    const text = (container.querySelector("#writing-input")?.value || "").trim();
    if (!text) {
      showLocalFeedback("請先輸入句子再按朗讀喔！");
      return;
    }
    speech.speakText(text);
  });

  container.querySelector("#btn-copy-writing")?.addEventListener("click", async () => {
    const text = (container.querySelector("#writing-input")?.value || "").trim();
    const promptText = [
      `請幫我批改《日語舟》${lesson.date}（N5→N4）的造句小挑戰：`,
      `- 新聞主題：${lesson.headlineZh}`,
      `- 指定句型：${writing.requiredGrammar}`,
      `- 建議單字：${(writing.suggestedVocab || []).join("、")}`,
      `- 我的造句：${text || "（我還沒寫，請給我一個提示引導）"}`,
      "",
      "請告訴我：① 文法接續是否正確 ② 自然度評分（1-5★）③ 更道地的日文說法 ④ 一個 N5→N4 小提醒。",
    ].join("\n");

    const copied = await copyToClipboard(promptText);
    if (onSubmit) {
      onSubmit({
        type: "copy-toast",
        message: copied
          ? "已複製！直接貼給手機或電腦的 Antigravity 即可批改"
          : "無法自動複製，請手動選取文字複製",
      });
    }
  });

  // Wire sample speak buttons inside quiz
  container.querySelectorAll("[data-speak-text]").forEach((btn) => {
    btn.addEventListener("click", () => speech.speakText(btn.dataset.speakText));
  });

  const showLocalFeedback = (msg) => {
    if (onSubmit) onSubmit({ type: "copy-toast", message: msg });
  };

  // Submit quiz
  const allMcqs = [
    ...vocabFill,
    ...(grammarChoice ? [grammarChoice] : []),
    ...(readingComp ? [readingComp] : []),
    ...reviewQuestions,
  ];

  container.querySelector("#btn-submit-quiz")?.addEventListener("click", () => {
    if (state.submitted) return;
    state.submitted = true;

    let score = 0;
    let total = 0;
    const itemResults = [];

    for (const q of allMcqs) {
      total += 1;
      const picked = state.mcq[q.id];
      const isCorrect = picked === q.answerIndex;
      if (isCorrect) score += 1;
      itemResults.push({ targetId: q.targetId, correct: isCorrect });

      const btns = container.querySelectorAll(`.quiz-option-btn[data-qid="${CSS.escape(q.id)}"]`);
      btns.forEach((b, idx) => {
        b.disabled = true;
        if (idx === q.answerIndex) b.classList.add("correct");
        if (idx === picked && !isCorrect) b.classList.add("wrong");
      });

      const fb = container.querySelector(`#fb-${CSS.escape(q.id)}`);
      if (fb) {
        fb.classList.remove("hidden");
        fb.classList.add(isCorrect ? "ok" : "err");
        fb.innerHTML = `${isCorrect ? "✅ 答對了！" : picked === undefined ? "⏳ 尚未作答。" : "❌ 再看一次喔！"} ${escapeHtml(q.explanation)}`;
      }
    }

    if (scramble) {
      total += 1;
      const expected = scramble.correctOrder || [];
      const isCorrect =
        state.scramblePicked.length === expected.length &&
        state.scramblePicked.every((val, idx) => val === expected[idx]);
      if (isCorrect) score += 1;
      itemResults.push({ targetId: scramble.targetId, correct: isCorrect });
      updateScrambleView();

      const fb = container.querySelector(`#fb-${CSS.escape(scramble.id)}`);
      if (fb) {
        fb.classList.remove("hidden");
        fb.classList.add(isCorrect ? "ok" : "err");
        fb.innerHTML = `
          <div>${isCorrect ? "✅ 語序完全正確！" : "❌ 正確句子是："} <strong>${renderRubyHtml(scramble.fullSentenceJp)}</strong>（${escapeHtml(scramble.fullSentenceZh)}）</div>
          <div style="margin-top:4px;">${escapeHtml(scramble.explanation)}</div>
          <button type="button" class="btn-ghost" style="margin-top:6px;" data-speak-fb="${escapeHtml(stripRubyToPlain(scramble.fullSentenceJp))}">🔊 聽正確語序</button>
        `;
        fb.querySelector("[data-speak-fb]")?.addEventListener("click", (e) => {
          speech.speakText(e.currentTarget.dataset.speakFb);
        });
      }
    }

    const writingText = (container.querySelector("#writing-input")?.value || "").trim();
    const ratio = total > 0 ? Math.round((score / total) * 100) : 100;
    const cheer =
      ratio === 100
        ? "滿分通關！太強了 🎉"
        : ratio >= 70
          ? "吸收得很好，錯題明天會再複習！"
          : "沒關係，每天前進一點點，錯題隔天會自動出現喔！";

    const banner = container.querySelector("#score-banner");
    if (banner) {
      banner.classList.remove("hidden");
      banner.innerHTML = `
        <div>
          <div class="score-num">本次得分：${score} / ${total}（${ratio}%）</div>
          <div style="font-size:0.86rem;color:var(--text-muted);">${cheer}</div>
        </div>
        <span class="level-badge" id="quiz-sync-badge">紀錄更新中…</span>
      `;
    }

    container.querySelector("#btn-submit-quiz")?.classList.add("hidden");
    container.querySelector("#btn-reset-quiz")?.classList.remove("hidden");
    const hint = container.querySelector("#quiz-progress-hint");
    if (hint) hint.textContent = "已批改完成，往上滑即可核對每題詳解。";

    if (onSubmit) {
      onSubmit({
        type: "graded",
        score,
        total,
        itemResults,
        writingText,
      });
    }
  });

  container.querySelector("#btn-reset-quiz")?.addEventListener("click", () => {
    renderQuizSection({ container, lesson, progress, speech, onSubmit });
  });
}

function renderMcqHtml(q, prefix = "") {
  return `
    <div class="quiz-q" data-qid="${escapeHtml(q.id)}">
      <p class="quiz-prompt-jp">${escapeHtml(prefix)}${renderRubyHtml(q.promptJp)}</p>
      ${q.promptZhHint ? `<p class="quiz-prompt-hint">${escapeHtml(q.promptZhHint)}</p>` : ""}
      <div class="quiz-options">
        ${(q.options || [])
          .map(
            (opt, idx) =>
              `<button type="button" class="quiz-option-btn" data-qid="${escapeHtml(q.id)}" data-opt-idx="${idx}">${String.fromCharCode(65 + idx)}. ${renderRubyHtml(opt)}</button>`
          )
          .join("")}
      </div>
      <div class="quiz-feedback hidden" id="fb-${escapeHtml(q.id)}"></div>
    </div>
  `;
}

async function copyToClipboard(text) {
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

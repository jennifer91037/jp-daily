---
name: daily-japanese
description: Generate authentic N5->N4 daily Japanese lessons (「日語舟」) from real Japanese news with spaced-repetition review, update progress/curriculum/index, validate with Python, commit/push to GitHub, and grade user writing challenges.
---

# 日語舟 Daily Japanese Playbook

適用於桌面版與手機版 Antigravity（Remote Agents 連接本 GitHub Repo 時）。

---

## Workflow A：產出今日練習（每日 18:00 排程 或 使用者手動點菜）

當使用者說「出今天的練習」、「加練一篇」、「想看日本娛樂／經濟／商業新聞」或由排程觸發時，依序執行：

### 1. 同步最新進度
- 若已設定 git remote `origin`，先執行 `git pull --rebase origin main`，確保讀到手機／平板／電腦剛同步回 GitHub 的最新 `data/progress.json`。

### 2. 讀取狀態檔
同時讀取：
- `data/progress.json`（掌握度 `level`、`wrong`、`nextReview`、`items`）
- `data/lessons/index.json`（避免日期衝突與重複新聞）
- `data/curriculum_n5_n4.json`（挑選下一個 `status: "pending"` 的句型）

### 3. 規劃今日複習與新課目標
- **句型**：挑 `curriculum_n5_n4.json` 中第一個 `"status": "pending"` 的句型（嚴格遵守 N5 → N4 漸進順序，不跳級、不重複）。
- **自然回流複習詞（`reviewWords`）**：從 `progress.json` 的 `vocab` 項目中，挑選 **2–3 個** `nextReview <= 今日` 或 `wrong > 0` 的舊單字，寫進 `reviewWords` 並**自然融入今日新聞導讀短文中**（若目前舊詞不足，有多少帶多少）。
- **快閃回顧測驗（`quiz.reviewRecall`）**：挑選 **1–2 個**到期或曾答錯的舊項目，出成選擇題放進 `reviewRecall`。

### 4. 取材真實日本新知（嚴禁瞎掰）
- 使用 `search_web` 尋找 **1 則真實、近期**的日本新聞（預設輪替：経済、商業、エンタメ、生活トレンド；若使用者指定主題則優先配合）。
- 確認有**真實的公開來源連結**（`https://...`，例如 NHK、METI、JNTO、新聞媒體官網等）與真實數據／事實。
- 若遇到網站要求驗證或無法瀏覽，換一則有完整公開資訊的新聞。

### 5. 撰寫新教材 `data/lessons/YYYY-MM-DD.json`
- 若今天已有 `YYYY-MM-DD.json` 且使用者要求「加練一篇」，檔名使用 `YYYY-MM-DD-2.json`（依序遞增）。
- **難度守則**：
  - 使用 **N5 骨架**（短句、です／ます體、約 150–220 字、6 句左右），讓目前 N5 的學習者能讀懂約 80%，建立成就感。
  - **所有日本漢字必須標註 `{漢字|かんじ}`**（例如 `{日本|にほん}`、`{増|ふ}えました`），不可漏掉 `{` 或 `}`，不可讓豎線兩側空白。
  - **每句必附 `breakdown` 逐句文法拆解**：`article.sentences[]` 的每一句都要加上 `breakdown` 陣列（2–4 條 `{ "part": "...", "note": "..." }`），以 N5 視角白話說明助詞、活用、句型接續，讓學習者點開 `💡` 就能立刻讀懂。
  - 5 個新單字配比：**3–4 個 N5 進階～N4 核心詞 ＋ 1–2 個主題實用的現代生活／商業／娛樂詞**，且不可與 `progress.json` 已有單字重複。
  - 每個單字皆包含：`id`（如 `v_romaji`）、`word`、`reading`、`pos`、`jlpt`、`meaning`、`inArticle`（引用今日短文原句＋繁中翻譯）、`collocations`（2–3 個實用搭配詞）、`example`（自然生活例句＋繁中＋簡短使用提醒）。
  - 1 個句型包含：`id`、`pattern`、`jlpt`、`meaning`、`connection`、`nuance`（繁中語感比較）、`examples`（3 句自然例句）。
  - `quiz` 完整包含 5 大區塊：
    1. `vocabFill`：2 題**全新生活情境**填空選擇題（設定 `targetId` 對應單字 id）
    2. `grammarChoice`：1 題句型接續／語意選擇題（`targetId` 對應句型 id）
    3. `grammarScramble`：1 題句子重組，`correctOrder` 必須是 `0..len(tokens)-1` 的合法排列
    4. `readingComp`：1 題簡單日文閱讀理解確認
    5. `reviewRecall`：1–2 題到期／錯題複習（Day 1 以後盡量填滿）
    6. `writingChallenge`：引導句、`requiredGrammar`、`suggestedVocab`、2 句 `samples`、`commonMistakeZh`

### 6. 更新索引、課綱與進度檔
- **`data/lessons/index.json`**：將新教材加到 `lessons` 陣列**最前面**，並更新 `latest`。
- **`data/curriculum_n5_n4.json`**：把本次句型改為 `"status": "introduced"`、填入 `"introducedOn": "YYYY-MM-DD"`。
- **`data/progress.json`**：**完整保留**既有 `items` 的 `level`/`correct`/`wrong`/`lastReviewed`/`quizHistory`/`writingSubmissions`，僅**新增**這次的 5 個新單字與 1 個新句型（初始 `level: 1`、`nextReview: 隔天`）。

### 7. 驗證、產生神經語音並推送
1. 執行 `python3 scripts/validate_lesson.py`，**必須退出碼為 0** 才能繼續（若失敗立刻修正）。
2. 若本機存在 `.venv/bin/python3`，執行 `.venv/bin/python3 scripts/generate_audio.py YYYY-MM-DD` 產生自然的日文神經語音 MP3（若在雲端環境無 `.venv` 則可略過，網頁會自動退回瀏覽器語音）。
3. 若已設定 git remote `origin`：
   ```bash
   git add data/ audio/
   git commit -m "feat(lesson): add YYYY-MM-DD daily Japanese lesson"
   git push origin main
   ```
4. 最後用繁體中文精簡回報：今日新聞主題與來源、5 個新單字、1 個句型、本篇回流複習的舊詞清單。

---

## Workflow B：批改造句小挑戰

當使用者貼上網頁一鍵複製的「批改《日語舟》YYYY-MM-DD 造句小挑戰」訊息時：
1. 用溫暖、鼓勵且具體的繁體中文回覆，固定包含 4 項：
   - **① 文法接續確認**：逐字指出哪裡正確、哪裡需微調（例如助詞、動詞活用）。
   - **② 自然度評分**：`1–5★`（以 N5→N4 標準給分，兼顧鼓勵與精準）。
   - **③ 更道地的日文說法**：給 1–2 句自然改寫，並標註假名讀音。
   - **④ 一個 N5→N4 小提醒**：幫助下次寫得更順。
2. 若使用者希望留下紀錄（或處於有寫入權限的專案環境），可把這次造句與簡短弱點提醒追記到 `data/progress.json` 的 `notes` / `writingSubmissions`，驗證後 commit & push。

---

## Workflow C：回答逐句文法追問

當使用者貼上網頁 `💡 文法拆解` 抽屜裡的「請問《日語舟》YYYY-MM-DD 這一句的文法」訊息時：
1. 以 N5 → N4 程度用白話繁體中文直接解答：
   - 先用一句話破題（這個文法／助詞在句子裡扮演什麼角色）。
   - 拆解容易混淆的點（例如 `が` vs `は`、`ずに` vs `ないで`、自動詞 vs 他動詞）。
   - 補充 **1–2 句超貼近日常生活的例句**（標註讀音與中文）。
2. 若使用者追問的用法在過去也常出現，順手點出它在日常對話或新聞裡的使用頻率。

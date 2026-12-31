# 日語舟 Workspace Rules

這是一個個人化「**日語舟・N5→N4 每日日文練習**」網站與學習紀錄庫（GitHub Pages + 多裝置 `data/progress.json` 同步）。

當使用者要求：
- 「出今天的練習」、「加練一篇」、或指定某主題（經濟／商業／娛樂／生活）產出日文教材
- 貼上網頁產生的「批改造句小挑戰」訊息
- 檢查或調整學習進度、複習舊單字

請務必先閱讀並遵循 `.agents/skills/daily-japanese/SKILL.md` 的完整規範：
1. 所有日文取材必須為**真實日本新聞並附 `https://` 來源連結**，不可捏造新聞內容。
2. 語言難度維持 **N5 骨架 → N4 漸進**，所有漢字統一使用 `{漢字|かんじ}` 標註格式。
3. 修改 `data/` 後務必執行 `python3 scripts/validate_lesson.py` 確認零錯誤再 commit / push。
4. 絕對不要修改或刪除 `data/progress.json` 中既有的學習熟悉度與作答歷史。

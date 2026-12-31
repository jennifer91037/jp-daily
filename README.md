# 日語舟 · N5→N4 每日互動日文練習

> **言葉の海を渡る** — 每天一則真實日本新知，用 N5 骨架逐步前進到 N4。

這是一套免建置（Zero-build）的多載具 RWD 網頁練習系統，支援 **iPhone / Android / iPad / Mac / Windows**，可搭配 GitHub Pages 免費部署與多裝置進度同步。

---

## 核心特色

- **真實日本新知改寫**：取材經濟、商業、娛樂與生活趨勢，附上真實原始來源連結，拒絕無意義瞎掰。
- **假名自由切換**：一鍵顯示／隱藏假名；隱藏模式下**點擊單一漢字**就能偷看讀音。
- **完整聽力與跟讀**：全文朗讀、單句點擊跟讀、`0.75x / 1.0x` 語速切換、**盲聽遮罩模式**（先聽兩遍再點開文字）。
- **5 單字 ＋ 1 句型 ＋ 5 大測驗**：情境填空、句型選擇、句子重組、新聞理解、舊詞快閃回顧、造句小挑戰（附一鍵複製給 Antigravity 批改）。
- **跨裝置 SRS 間隔複習**：答對自動拉長複習間隔（`Lv.1 → Lv.5`），答錯隔天再出現；未來產出新文章時，也會把到期舊單字自然融入新聞中並標示 `♻️ 複習`。

---

## 在手機／平板加入主畫面（像 App 一樣點開）

- **iPhone / iPad (Safari)**：打開專屬網址 → 分享按鈕 → 「加入主畫面」
- **Android (Chrome)**：打開專屬網址 → 右上角選單 → 「加到主畫面 / 安裝應用程式」

---

## 設定 GitHub 多裝置進度同步（約 1 分鐘）

為了保護帳號安全，網頁**不會**把 Token 寫死在公開程式碼中。每台要同步紀錄的裝置只需要設定一次：

1. 登入 GitHub → 右上角頭像 → **Settings** → 左側最下方 **Developer settings**
2. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
3. **Repository access** 選擇 **Only select repositories**，只勾選這個 Repo（例如 `jp-daily`）
4. **Permissions → Repository permissions → Contents** 設為 **Read and write**
5. 產生後複製 Token，打開網站右上角的「**本機模式**」按鈕貼上並按「**測試連線並同步**」即可！

之後你在任何裝置交卷，進度都會自動寫回 `data/progress.json`，下一次產新教材時也能精準抓到你的錯題。

---

## 手機版 Antigravity 隨時加練與批改

1. 在手機打開 **Antigravity App**（連接這個 GitHub Repo）。
2. **隨時點菜加練**：直接輸入「出今天的練習」或「幫我加練一篇日本動畫／商業新聞」。
3. **批改造句小挑戰**：在網站第 5 題寫完句子 → 按「**📋 複製給 Antigravity 批改**」→ 貼到手機或電腦的 Antigravity 對話即可取得詳解與改寫建議！

*(Antigravity 會自動載入 `.agents/skills/daily-japanese/SKILL.md` 遵循完整規範並推送更新。)*

---

## 本機驗證指令

修改教材或進度資料後，可執行：

```bash
python3 scripts/validate_lesson.py
```

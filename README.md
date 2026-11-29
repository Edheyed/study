# CFA L1 自學 App（MVP）

將 `CFA_L1_2027_繁中筆記_總冊.html` 變成一個手機用的網頁 App（PWA）。
純前端、冇後端、冇登入；進度存喺用戶瀏覽器嘅 localStorage。

## 功能

| 功能 | 內容 |
|---|---|
| 課程 | 10 卷、103 課，每課有目錄、可跳段、記住讀到邊 |
| 進度 | 標記完成；首頁顯示完成課數、估算時數、「繼續」按鈕 |
| 自我檢查 | 2,912 條題目。V4、V8、V9 及部分 V7、V10 有答案；其餘顯示「返去相關段落」 |
| 易錯位卡 | 1,317 張，由每課「易錯位」段落抽出 |
| 錯題本 | 答錯／未記住嘅題自動收集，可以一次過重做 |
| 搜尋 | 全文搜尋所有段落，中英文都得 |
| 深淺色 | 跟系統，或者右上角切換 |
| 溫卡 | 底部「🧠 溫卡」：App 內建 Anki 式間隔重複（唔記得／困難／記得／容易），可揀範圍、只出讀過嘅課、每日新卡上限；離線可用 |
| Anki 卡組 | App 冇入口；直接開 `#/anki` 網址：下載 `.apkg`（全部或分卷），匯入 Anki 用間隔重複溫習 |
| 離線 | 首頁撳「下載全部課程」（約 14 MB），之後冇網都可以讀課、做題、搜尋（`public/sw.js`） |

離線功能要用 HTTPS 網址或者 `localhost` 先生效；用 `http://192.168.x.x` 呢類區域網絡地址開，瀏覽器唔會啟用 service worker。

## 本機運行

```bash
python3 -m http.server 5178 --directory public
```

然後開 http://localhost:5178 。

## 更新筆記內容

筆記改咗之後，重新產生資料：

```bash
python3 build.py "/path/to/CFA_L1_2027_繁中筆記_總冊.html"
```

公開發佈前要加 `--exclude-practice`，刪走引用 CFA Institute 原文練習題嘅段落：

```bash
python3 build.py "/path/to/總冊.html" --exclude-practice
```

## 更新 Anki 卡組

每次行完 `build.py`，再產生卡組。第一次要先裝 genanki：

```bash
python3 -m venv .venv && .venv/bin/pip install genanki
```

```bash
.venv/bin/python build_anki.py
```

輸出到 `public/anki/`。每張卡有固定 GUID，用戶重新匯入會更新舊卡，唔會重複，亦會保留溫習紀錄。
卡入面嘅「喺 App 打開」連結指向 `build_anki.py` 入面嘅 `APP_URL`，換網址要改呢度。

## 部署（免費）

`public/` 係純靜態檔案，可以放上任何靜態網站服務：

- **Vercel／Netlify**：拖 `public/` 資料夾入網頁介面就上線。
- **GitHub Pages**：將 `public/` 推上 repo，喺 Settings → Pages 開啟。

用戶喺 iPhone Safari 打開網址 → 分享 → 「加入主畫面」，就會好似 App 咁用。

## 公開發佈前要處理（版權）

- 筆記有「Practice Problems／PP」段落，引用咗 CFA Institute 原文練習題同英文答案解說。呢啲屬 CFA Institute 版權內容，公開前用 `--exclude-practice` 刪走。
- 其他段落都有零星英文原文引用（`<code>` 入面嘅英文句子）。公開前要逐課檢查，改寫成自己嘅講解。
- 唔好用 CFA Institute 嘅商標暗示官方認可。App 名同頁面要加免責聲明，例如：「CFA® 及 Chartered Financial Analyst® 係 CFA Institute 嘅商標。本 App 與 CFA Institute 無關，亦未獲其認可。」
- 以上係一般提示，唔係法律意見。收費之前請搵律師睇一次。

## 下一步（第二版）

1. AI 導師：用戶問問題、AI 批改冇標準答案嘅自我檢查題（要加 Supabase Edge Function + Claude API）。
2. 帳號同雲端進度：換手機都保留進度（Supabase Auth + 資料庫）。
3. 收費：網頁版用 Stripe；上架版用 RevenueCat。

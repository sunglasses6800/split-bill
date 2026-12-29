# Design

## Context

App 是沒有建置步驟的靜態檔案，資源都使用相對路徑，並以一般 `<script>` 載入。資料存在 localStorage 的 `split-bill` 鍵。專案還不是 git 儲存庫，電腦上有 git，但沒有 GitHub CLI，也未設定 git 的 email。

GitHub Pages 的專案網站位於子路徑，例如 `https://<帳號>.github.io/split-bill/`，而且同一帳號的所有專案網站屬於同一個來源，會共用 Cache Storage 和 localStorage。

## Goals / Non-Goals

**Goals:**

- 維持沒有相依套件和建置步驟。
- 安裝與離線相關程式和記帳邏輯分開，失敗時不影響記帳。
- 首次下載的 App 檔案（含圖示）合計不超過 150 KB。

**Non-Goals:**

- 不快取 App 以外的內容，也不處理背景同步。
- 不以 CI 自動部署。

## Decisions

### 檔案

```
manifest.webmanifest   name, icons, display
sw.js                  offline cache
pwa.js                 registration, update bar, install help
icons/                 icon.svg, 180, 192, 512, 512 maskable
```

`pwa.js` 在 `app.js` 之後載入，只在 `https:` 或 `localhost` 且瀏覽器支援時註冊 service worker。

`index.html` 直接以 `<link>` 引用 manifest，讓 iOS 能可靠讀取。`file://` 下瀏覽器可能在 console 顯示無法載入 manifest 的訊息，不影響功能，因此接受。考慮過以程式動態插入，但會增加 iOS 讀不到的風險。

### Manifest

`start_url` 和 `scope` 都是 `./`，`display` 為 `standalone`，因此在子路徑下也正確。iOS 另外使用 `apple-touch-icon`。

### 圖示

以一個簡單的 SVG 為來源，用電腦上現有的瀏覽器輸出 PNG，不加入圖片工具套件。maskable 圖示保留安全邊界，避免被裁切。現有的空白 favicon 改用同一圖示。

### 快取策略：整版預先快取，快取優先

安裝 service worker 時一次下載全部 App 檔案；任何一個失敗，整個版本就不安裝，因此不會混用版本。之後只處理清單內的同源 GET 請求，從目前版本的快取回應，開啟頁面時回應 `index.html`。

- 下載時使用 `cache: 'reload'`，避免 GitHub Pages 的 HTTP 快取混入舊檔。
- 快取名稱為 `split-bill-<版本>`。啟用新版時只刪除 `split-bill-` 開頭的舊快取，不得動到同來源的其他專案。
- 考慮過網路優先：訊號不佳時會卡住等待，也可能混用新舊檔案。

### 版本號由檔案內容決定

`sw.js` 中的版本字串是所有快取檔案內容的雜湊值。自動測試重新計算並比對，不符時失敗並顯示正確的值。這樣不需要建置步驟，也不會忘記更新版本。計算前統一換行字元，並以 `.gitattributes` 固定為 LF，避免 Windows 造成差異。

### 更新流程

新版下載完成後進入等待，不自動接手。`pwa.js` 顯示更新列，使用者按下後才要求新版接手，並在接手完成時重新載入該分頁。其他分頁偵測到接手但不是自己要求的，只顯示重新載入提示。首次安裝不顯示提示。

App 從背景回到前景時檢查一次更新，因為安裝後的 App 可能長時間不會重新載入。

更新列使用獨立元素，不沿用錯誤用的 `banner`，避免被 `app.js` 的成功訊息清除。

### 部署

使用公開儲存庫，從 `main` 分支的根目錄發布，並加入 `.nojekyll`。考慮過以 GitHub Actions 只發布 App 檔案：設定較多，而儲存庫本來就公開，實際好處有限。

建立帳號、登入、建立儲存庫和開啟 Pages 由使用者操作。首次公開推送前，必須先列出將公開的檔案並取得使用者同意。

git 提交會公開作者名稱和 email，因此只在此儲存庫設定 GitHub 提供的 noreply email，不使用個人 email。

## Risks / Trade-offs

- [網站版與電腦檔案版、Safari 與 iPhone 主畫面 App 各存各的資料] → 在安裝說明提醒先安裝再記帳；README 說明檔案版的帳不會搬移。
- [移除 App 或清除網站資料會遺失帳] → 維持既有的保存說明；匯出備份留待後續 change。
- [service worker 有錯誤時，使用者可能停留在舊版] → 更新流程以自動化瀏覽器測試涵蓋，回復方式見下方。
- [同帳號的其他 GitHub Pages 網站技術上可讀取同來源的資料] → 只在自己控制的帳號發布可信任的專案，並寫入 README。
- [Android 返回鍵可能直接離開 App，未儲存的表單內容會遺失] → 已保存的資料不受影響；列為後續改善。
- [iPhone 和 Android 的實際安裝無法在電腦上完整驗證] → 由使用者以實機檢查；沒有的機型標示為未測試。

## Migration Plan

1. 在本機以子路徑和 `localhost` 驗證安裝資訊、離線和更新。
2. 使用者同意後推送到公開儲存庫，開啟 GitHub Pages。
3. 以實際網址和手機驗證。

回復：還原有問題的提交、更新版本號並重新推送，使用者會收到更新提示。旅行資料不受部署影響。

## Open Questions

- GitHub 帳號名稱與最終網址；不影響實作，部署時再填入 README。

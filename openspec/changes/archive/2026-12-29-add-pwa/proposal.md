# Proposal

## Why

App 目前只能在電腦上直接開啟檔案使用，手機無法安裝，但旅行途中記帳主要是用手機，而且常常沒有網路。需要讓手機可以把 App 加到主畫面，並在離線時照常記帳。

## What Changes

- 可以安裝：提供 App 名稱、圖示和獨立視窗設定，可加到 iPhone、Android 主畫面，也可從支援的電腦瀏覽器安裝。
- 安裝說明：在旅行清單顯示 iPhone 和 Android 的安裝步驟，已安裝時不顯示。
- 離線使用：連網開啟過一次後，沒有網路也能開啟和使用全部功能。
- 更新提示：有新版本時顯示提示，由使用者決定何時更新，不會自行重新載入。
- 部署：以 GitHub Pages 提供 HTTPS 網址，只放程式，不包含任何旅行資料。
- 電腦直接開啟 `index.html` 的用法不變。

不包含：

- 裝置間同步、帳號、後端
- 匯出或匯入資料，包含把電腦檔案版的帳搬到網站版
- 上架 App Store 或 Google Play、包裝成 APK
- 推播通知
- 自訂網域
- Android 返回鍵在 App 內回上一頁

## Capabilities

### New Capabilities

- `app-installation`: 將 App 安裝到裝置主畫面，以及安裝說明與安裝後的資料說明
- `offline-access`: 沒有網路時開啟和使用 App，以及版本更新的行為

### Modified Capabilities

無。

## Impact

- 新增檔案：`manifest.webmanifest`、`sw.js`、`pwa.js`、`icons/`、`README.md`、`.nojekyll`、`.gitignore`。
- 修改檔案：`index.html`、`style.css`；計算與資料邏輯不變。
- 沒有新增執行期相依套件或建置步驟。
- 外部服務：需要使用者的 GitHub 帳號與一個公開儲存庫。整個儲存庫（含規格文件）都會公開。
- 專案會成為 git 儲存庫；目前還不是。
- 網址來源不同，因此電腦檔案版現有的帳不會出現在網站版。

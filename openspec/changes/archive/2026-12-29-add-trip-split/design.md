# Design

## Context

專案目前只有 OpenSpec 設定，沒有程式碼。動機見 proposal.md 的 Why，行為要求見 specs/。

主要限制：

- 必須能從 `file://` 直接開啟，因此不能依賴本機伺服器或 ES modules。
- 後續的 `add-pwa` 會把同一份檔案放到 HTTPS 靜態空間，因此資源一律使用相對路徑。

## Goals / Non-Goals

**Goals:**

- 計算邏輯與畫面分離，可以單獨自動測試。
- 沒有執行期相依套件和建置步驟；未壓縮的 App 檔案合計不超過 100 KB。

**Non-Goals:**

- 不為同步、外幣或自訂分攤預留抽象層。
- 不支援已停止更新的舊瀏覽器。

## Decisions

### 檔案結構

```
index.html     page structure
style.css      mobile-first styles
calc.js        pure functions: split, balances, transfers
store.js       validation, load/save, data changes
app.js         rendering and events
tests/         node --test
```

使用一般 `<script>` 依序載入，每個檔案只公開一個全域物件。`calc.js` 和 `store.js` 在偵測到 `module.exports` 時也匯出，供 Node 測試使用。

- 考慮過 ES modules：瀏覽器通常會在 `file://` 下擋住載入。
- 考慮過全部放在一個 HTML：檔案最少，但計算邏輯不易測試。
- 考慮過框架：對這個規模沒有必要，也會增加體量和建置步驟。

### 資料格式

以一個 localStorage 鍵 `split-bill` 保存全部資料：

```json
{
  "version": 1,
  "trips": [{
    "id": "t1",
    "name": "花蓮三日",
    "members": [{ "id": "m1", "name": "A" }],
    "expenses": [{
      "id": "e1",
      "title": "晚餐",
      "amount": 900,
      "payerId": "m1",
      "participantIds": ["m1"]
    }]
  }]
}
```

- 支出以 ID 參照成員，改名時不必更新支出。
- 只保存原始資料；應付、差額和轉帳每次重新計算，避免數字不一致。
- `version` 供未來變更格式時判斷；目前不是 1 就視為無法辨識。
- ID 以時間加亂數產生，不使用 `crypto.randomUUID()`，因為它只在安全環境提供，`file://` 下的支援不一定一致。
- 考慮過 IndexedDB：資料量很小，非同步 API 只會增加複雜度。

### 每次變更都重新讀取再寫入

變更流程為：讀取最新資料、在副本上驗證並修改、寫入、成功後才更新畫面。寫入失敗時畫面和表單維持原狀。重新讀取也能避免同時開兩個分頁時，用舊資料蓋掉另一頁的變更。若目標已在另一分頁刪除，則顯示錯誤並重新整理清單。

### 均分

`base = floor(amount / n)`、`remainder = amount % n`，分攤成員先依成員名單排序，前 `remainder` 位各加 1。全程使用整數，沒有浮點誤差。

### 轉帳建議採用貪婪法

每次讓欠最多的人付給應收最多的人，金額取兩者較小值，重複到全部歸零；同額時依成員名單順序，確保結果固定。每次至少有一人歸零，最後一次兩人同時歸零，因此最多 N-1 筆。

- 考慮過求絕對最少筆數：需要搜尋可互相抵銷的子集合，複雜度高，對旅行人數的實際好處有限。

### 畫面

兩個畫面：旅行清單，以及旅行內頁。內頁依序為成員、支出、結算，新增和編輯共用同一個支出表單。目前開啟的旅行只存在記憶體，重新整理後回到旅行清單。

- 以 360 px 寬為基準設計，不得出現水平捲動；觸控目標至少 44 px 高。
- 使用者輸入一律以 `textContent` 顯示，不組成 HTML，避免名稱中的標記被執行。
- 刪除確認使用瀏覽器內建 `confirm()`，不另做對話框。

## Risks / Trade-offs

- [清除瀏覽資料、使用無痕模式或換手機會遺失資料] → 在旅行清單顯示說明；匯出備份留待後續 change。
- [電腦直接開檔案與之後的 HTTPS 網站屬於不同來源，資料不會互通] → 符合各自獨立的決定，在 `add-pwa` 時說明。
- [餘數固定由名單前面的人負擔，多筆累積後可能多付幾元] → 換取規則簡單、結果可預期。
- [貪婪法不保證每種情況都是最少筆數] → 規格只承諾不超過 N-1 筆。

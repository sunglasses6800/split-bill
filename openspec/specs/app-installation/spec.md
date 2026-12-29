# app-installation Specification

## Purpose

讓使用者從 HTTPS 網址把分帳 App 安裝到手機主畫面或電腦，像一般 App 一樣開啟，不需要經過應用程式商店，並清楚知道安裝後的資料存放在哪裡。

## Requirements

### Requirement: 安裝到主畫面
系統 SHALL 在 HTTPS 網址上提供安裝所需的資訊，讓使用者能將 App 加到主畫面，並以「旅行分帳」的名稱和專屬圖示顯示。

#### Scenario: 在 Android 安裝
- **WHEN** 使用者以 Android 的 Chrome 開啟網址，並選擇安裝或加到主畫面
- **THEN** 主畫面出現「旅行分帳」和專屬圖示

#### Scenario: 在 iPhone 安裝
- **WHEN** 使用者以 iPhone 的 Safari 開啟網址，並從分享選單選擇加入主畫面
- **THEN** 主畫面出現「旅行分帳」和專屬圖示

### Requirement: 以獨立視窗開啟
系統 SHALL 在使用者從主畫面圖示開啟時，以沒有瀏覽器網址列的獨立視窗顯示，並從旅行清單開始。

#### Scenario: 從圖示開啟
- **WHEN** 使用者點選主畫面上的圖示
- **THEN** App 在獨立視窗中開啟，並顯示旅行清單

### Requirement: 安裝說明
系統 SHALL 在以瀏覽器開啟網址時，於旅行清單提供 iPhone 和 Android 的安裝步驟。

#### Scenario: 在瀏覽器中查看
- **WHEN** 使用者以瀏覽器開啟網址並展開安裝說明
- **THEN** 系統顯示 iPhone 和 Android 各自的安裝步驟

#### Scenario: 已從主畫面開啟
- **WHEN** 使用者從主畫面圖示開啟 App
- **THEN** 系統不顯示安裝說明

#### Scenario: 直接開啟本機檔案
- **WHEN** 使用者在電腦上直接開啟 `index.html`
- **THEN** 系統不顯示安裝說明，其他功能照常運作

### Requirement: 安裝前的資料提醒
系統 SHALL 在安裝說明中告知使用者，主畫面的 App 可能不會帶入瀏覽器中已有的帳，並建議先安裝再開始記帳。

#### Scenario: 閱讀安裝說明
- **WHEN** 使用者展開安裝說明
- **THEN** 說明中包含先安裝再記帳的提醒

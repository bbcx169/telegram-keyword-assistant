# Telegram 群組關鍵字助手

群組裡有人打到關鍵字，機器人自動回覆文字、照片相簿或 PDF。規則用管理後台維護，免費跑在 Google Apps Script，不用自己架伺服器。

## 它怎麼運作

三個零件：

| 零件 | 角色 | 放在哪 |
|---|---|---|
| 管理後台（Space） | 新增／編輯／開關規則、上傳照片與 PDF、比對試打、看命中統計 | Muse Space（規格見 `space/Space規格.md`，請你的 Muse 照規格建） |
| 規則正本（Google Sheet） | 存規則、命中紀錄、設定 | 你的 Google Drive，安裝時自動建立 |
| 店員程式（GAS） | 守群組：收到訊息比對關鍵字、自動回覆；接收後台同步寫入 Sheet | Google Apps Script，程式在 `gas/Code.gs` |

流程：後台改規則 → 按同步 → 店員把規則寫進 Sheet → 群組訊息進來，店員照 Sheet 比對回覆。比對邏輯：完全符合優先，其次包含比對（長詞優先）；一個關鍵字可用、或逗號分隔多個別名。

照片照 Telegram 原生相簿規則：2–10 張一本、超過自動拆本、PDF 另外傳。照片第一次同步時存一份到 Drive 備份並上傳 Telegram，之後直接報編號秒傳。

## 安裝

### 1. 建機器人

1. Telegram 找 **@BotFather**，傳 `/newbot`，username 以 `bot` 結尾，拿到 token（不要公開、不要貼聊天室）。
2. 傳 `/setprivacy` 給 BotFather，選你的機器人，設 **Disable**（它才看得到群組所有訊息）。群組成員應知道機器人會看到所有訊息。
3. 跟你的機器人私訊按「開始」，打 `/id` 先記下你的 user id（稍後填 owner_chat_id；這步要等店員部署完才有回應，也可以部署後再打）。

### 2. 部署店員程式（GAS）

1. 開 [script.google.com](https://script.google.com) 新增專案，貼上 `gas/Code.gs` 全部內容。
2. 「專案設定 → 指令碼屬性」新增三個：
   - `BOT_TOKEN`：BotFather 給的 token
   - `SYNC_KEY`：自訂一串隨機字（後台同步用）
   - `WEBHOOK_SECRET`：再自訂一串不同的隨機字
3. 執行一次 `setupSpreadsheet()`，自動建立規則正本試算表；打開它，在「設定」分頁把 `owner_chat_id` 填你的 Telegram user id。
4. 「部署 → 新增部署 → 網頁應用程式」：執行身分選**我**、存取權選**任何人**，照流程授權。
5. 把部署的 /exec 網址存進 Script Properties（名稱 `WEB_APP_URL`），執行一次 `setWebhook()`，把 Telegram 訊息接進來。注意：不要用 `ScriptApp.getService().getUrl()` 自動抓網址，編輯器執行時抓到的是需登入的 /dev 測試網址，Telegram 推不進來。

### 3. 建管理後台（Space）

把 `space/Space規格.md` 的內容交給你的 Muse，請它照規格建一個 Space。建好後在設定頁貼上 GAS 網址和 SYNC_KEY，按同步，新增一條測試規則再同步。

### 4. 測試與加群組

1. 私訊機器人打測試關鍵字，應立刻回覆。
2. 把機器人加進目標群組，在群組打 `/id` 拿群組 ID，填進後台白名單並同步。不在白名單的群組完全不回。

## 注意事項

- token 只放 GAS 指令碼屬性，不要寫進程式碼或公開 repo。
- 同關鍵字、同比對方式的兩條規則，排前面那條贏，後面那條不會觸發；請合併或刪除重複規則。
- 刪規則只停傳，Telegram 上已上傳的照片無法刪除，適合公開用照片。
- 改店員程式後要重新部署新版本（部署 → 管理部署 → 編輯 → 新版本），網址不變。
- 機器人沒反應：GAS 編輯器執行 `getMe()` 確認 token，查看「執行作業」紀錄找錯誤。

## 授權

MIT License，見 `LICENSE`。

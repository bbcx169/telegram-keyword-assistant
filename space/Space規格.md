# 管理後台 Space 規格（交給你的 Muse 照此建置）

請建立一個 fullstack Space「Telegram 關鍵字助手」，功能如下。資料先存 Space 本地鏡像，按「同步」才經 GAS 店員程式寫入 Google Sheet 正本；不要直接寫 Sheet，不要靠叫醒 Muse 同步。

## 頁面與功能

- **規則列表**：新增／編輯／刪除／啟用停用規則；欄位：關鍵字（可用、或逗號分隔多個別名）、比對方式（exact 完全符合／contains 包含，長詞優先）、回覆文字、上傳照片或 PDF（多檔）。
- **比對試打**：輸入一句話，預覽命中哪條規則、會回什麼。
- **命中統計**：同步時從 Sheet 拉回命中紀錄，顯示總次數與最近紀錄。
- **CSV 匯入匯出**：欄位 keyword,match_type,reply_text,is_active；匯入同關鍵字覆寫；匯出 UTF-8 BOM。
- **設定與安裝頁**：填 GAS 網址、SYNC_KEY、老闆私訊 ID（owner_chat_id）、群組白名單（allowed_chat_ids，逗號分隔）、機器人 username；顯示安裝步驟與 `gas/Code.gs` 程式碼供複製。
- 所有寫入操作只允許 Space owner；非 owner 只看到鎖定提示。

## 同步協定（與 GAS 店員程式的介面）

Space server 對 GAS 網址 POST JSON：

- 拉取：`{"action":"sync_pull","key":"<SYNC_KEY>"}` → 回 `{ok, rules, settings, hits}`
- 推送：`{"action":"sync_push","key":"<SYNC_KEY>","rules":[...],"settings":{...}}` → 回同上（推送後最新狀態）

rule 物件欄位：`id, keyword, match_type, reply_type, reply_text, file_ids[], file_names[], is_active, updated_at, drive_file_ids[]`。
新上傳的檔案放在 rule 的 `new_files: [{name, mime, dataBase64}]`，GAS 會存 Drive 備份、上傳 Telegram 拿 file_id，寫回 file_ids／file_names／drive_file_ids 後回傳。
settings 欄位：`allowed_chat_ids, bot_username, owner_chat_id`。

## 顯示規則

- 照片 10 張一本相簿、超過拆本、PDF 另外傳（店員程式已處理，後台只負責上傳與排序）。
- 刪規則提示：同步後店員不再傳；已上傳 Telegram 的檔案無法從 Telegram 刪除。

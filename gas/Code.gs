/**
 * Telegram 關鍵字助手 — 店員程式（Google Apps Script）
 * 安裝步驟見 repo 的 README.md。
 * Script Properties 要先設定：BOT_TOKEN、SYNC_KEY、WEBHOOK_SECRET、WEB_APP_URL（部署後填 /exec 網址）
 * 第一次使用先執行 setupSpreadsheet()，它會自動建立規則正本試算表，
 * 並把試算表 ID 存進 Script Properties 的 SPREADSHEET_ID。
 */
var DRIVE_FOLDER_NAME = 'Telegram 關鍵字助手檔案';

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function sheet_(name) {
  var id = prop_('SPREADSHEET_ID');
  if (!id) throw new Error('尚未設定 SPREADSHEET_ID，請先執行 setupSpreadsheet()');
  return SpreadsheetApp.openById(id).getSheetByName(name);
}

/** 第一次使用執行一次：建立規則正本試算表（規則／命中紀錄／設定三個分頁）。 */
function setupSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SPREADSHEET_ID')) {
    Logger.log('已設定 SPREADSHEET_ID，不重複建立：' + props.getProperty('SPREADSHEET_ID'));
    return;
  }
  var ss = SpreadsheetApp.create('Telegram 關鍵字助手－規則正本');
  var rules = ss.getSheets()[0];
  rules.setName('規則');
  rules.appendRow(['id', 'keyword', 'match_type', 'reply_type', 'reply_text',
    'file_ids', 'file_names', 'is_active', 'updated_at', 'drive_file_ids']);
  rules.appendRow(['example-1', '運費、宅配費', 'contains', 'text',
    '（範例規則，預設停用）運費請私訊詢問', '', '', 'FALSE', '', '']);
  var hits = ss.insertSheet('命中紀錄');
  hits.appendRow(['time', 'keyword', 'rule_id', 'chat_id', 'chat_title', 'user_name']);
  var settings = ss.insertSheet('設定');
  settings.appendRow(['key', 'value']);
  settings.appendRow(['allowed_chat_ids', '']);
  settings.appendRow(['bot_username', '']);
  settings.appendRow(['owner_chat_id', '']); // 填你自己的 Telegram user id（私訊機器人打 /id 可查）
  props.setProperty('SPREADSHEET_ID', ss.getId());
  Logger.log('規則正本已建立：' + ss.getUrl());
}
function tg_(method, payload) {
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + prop_('BOT_TOKEN') + '/' + method, {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  return JSON.parse(res.getContentText() || '{}');
}

/** 部署後手動執行一次：把 webhook 指到這個 GAS */
function setWebhook() {
  // 注意：ScriptApp.getService().getUrl() 在編輯器執行時會拿到 /dev 測試網址（需登入，Telegram 推不進來），
  // 必須用部署的正式 /exec 網址：先把 /exec 網址存進 Script Properties 的 WEB_APP_URL。
  var base = prop_('WEB_APP_URL');
  if (!base || base.indexOf('/exec') < 0) { Logger.log('請先在 Script Properties 設定 WEB_APP_URL = 部署的 /exec 網址'); return; }
  var url = base + '?key=' + encodeURIComponent(prop_('WEBHOOK_SECRET'));
  var r = tg_('setWebhook', { url: url, allowed_updates: ['message'] });
  Logger.log(JSON.stringify(r));
}
function debug_(msg) { // 診斷記錄寫進 Sheet「除錯」分頁（沒有會自動建）
  try {
    var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
    var sh = ss.getSheetByName('除錯') || ss.insertSheet('除錯');
    sh.appendRow([Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss'), String(msg)]);
  } catch (e) {}
}
function testMatch() { // 診斷用：模擬私訊打「運費」，看設定、規則、比對結果
  var settings = readSettings_(), rules = readRules_();
  Logger.log('settings: ' + JSON.stringify(settings));
  Logger.log('rules: ' + JSON.stringify(rules));
  Logger.log('match 運費: ' + JSON.stringify(matchRule_(rules, '運費')));
}
function getMe() { Logger.log(JSON.stringify(tg_('getMe', {}))); }
/** 訊息卡住不回時執行一次：清掉 Telegram 佇列裡積壓的舊訊息，再重新設定 webhook */
function resetWebhook() {
  Logger.log(JSON.stringify(tg_('deleteWebhook', { drop_pending_updates: true })));
  setWebhook();
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    if (body.action === 'sync_pull' || body.action === 'sync_push') {
      if (!prop_('SYNC_KEY') || body.key !== prop_('SYNC_KEY')) return json_({ ok: false, error: 'sync key 不正確' });
      return json_(body.action === 'sync_pull' ? syncPull_() : syncPush_(body));
    }
    if ((e.parameter.key || '') !== prop_('WEBHOOK_SECRET')) { debug_('skip: webhook secret 不符'); return json_({ ok: false }); }
    // Telegram 若沒及時收到回應會重送同一則 update（GAS 冷啟動慢時常見），用 update_id 去重，避免重複回覆
    if (body.update_id !== undefined) {
      var cache = CacheService.getScriptCache(), ukey = 'upd_' + body.update_id;
      if (cache.get(ukey)) return json_({ ok: true, dup: true });
      cache.put(ukey, '1', 600);
    }
    if (body.message) handleMessage_(body.message);
    return json_({ ok: true });
  } catch (err) {
    debug_('doPost error: ' + err);
    return json_({ ok: false, error: String(err) });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- 規則讀寫（Sheet 正本） ---------- */
var RULE_HEADERS = ['id','keyword','match_type','reply_type','reply_text','file_ids','file_names','is_active','updated_at','drive_file_ids'];
function readRules_() {
  var rows = sheet_('規則').getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    out.push({ id: String(r[0]), keyword: String(r[1] || ''), match_type: String(r[2] || 'contains'),
      reply_type: String(r[3] || 'text'), reply_text: String(r[4] || ''),
      file_ids: splitList_(r[5]), file_names: splitList_(r[6]),
      is_active: String(r[7]).toUpperCase() === 'TRUE',
      updated_at: String(r[8] || ''), drive_file_ids: splitList_(r[9]) });
  }
  return out;
}
function splitList_(v) { var s = String(v || '').trim(); return s ? s.split('\n') : []; }
function writeRules_(rules) {
  var sh = sheet_('規則');
  sh.clearContents();
  var rows = [RULE_HEADERS];
  rules.forEach(function (r) {
    rows.push([r.id, r.keyword, r.match_type, r.reply_type, r.reply_text,
      (r.file_ids || []).join('\n'), (r.file_names || []).join('\n'),
      r.is_active ? 'TRUE' : 'FALSE', r.updated_at || '', (r.drive_file_ids || []).join('\n')]);
  });
  sh.getRange(1, 1, rows.length, RULE_HEADERS.length).setValues(rows);
}
function readSettings_() {
  var rows = sheet_('設定').getDataRange().getValues(), out = {};
  for (var i = 1; i < rows.length; i++) if (rows[i][0]) out[String(rows[i][0])] = String(rows[i][1] || '');
  return out;
}
function writeSettings_(s) {
  var sh = sheet_('設定');
  var cur = readSettings_();
  Object.keys(s).forEach(function (k) { cur[k] = s[k]; });
  var rows = [['key', 'value']];
  Object.keys(cur).forEach(function (k) { rows.push([k, cur[k]]); });
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
}
function readHits_() {
  var rows = sheet_('命中紀錄').getDataRange().getValues(), out = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i]; if (!r[0] && !r[1]) continue;
    out.push({ time: String(r[0] || ''), keyword: String(r[1] || ''), rule_id: String(r[2] || ''),
      chat_id: String(r[3] || ''), chat_title: String(r[4] || ''), user_name: String(r[5] || '') });
  }
  return out.slice(-500);
}

/* ---------- Space 同步 ---------- */
function syncPull_() {
  return { ok: true, rules: readRules_(), settings: readSettings_(), hits: readHits_() };
}
function syncPush_(body) {
  var rules = body.rules || [];
  // 新上傳的檔案：存 Drive 備份 + 傳給老闆私聊拿 file_id（傳完刪掉那則）
  var owner = readSettings_().owner_chat_id;
  rules.forEach(function (r) {
    r.file_ids = r.file_ids || []; r.file_names = r.file_names || []; r.drive_file_ids = r.drive_file_ids || [];
    (r.new_files || []).forEach(function (f) {
      var blob = Utilities.newBlob(Utilities.base64Decode(f.dataBase64), f.mime, f.name);
      var driveId = saveToDrive_(blob, f.name);
      var fid = uploadToTelegram_(blob, f, owner);
      r.file_ids.push(fid); r.file_names.push(f.name); r.drive_file_ids.push(driveId);
    });
    delete r.new_files;
  });
  writeRules_(rules);
  if (body.settings) writeSettings_(body.settings);
  return { ok: true, rules: readRules_(), settings: readSettings_(), hits: readHits_() };
}
function saveToDrive_(blob, name) {
  var it = DriveApp.getFoldersByName(DRIVE_FOLDER_NAME);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(DRIVE_FOLDER_NAME);
  return folder.createFile(blob.setName(name)).getId();
}
function uploadToTelegram_(blob, f, ownerChatId) {
  var isPhoto = String(f.mime).indexOf('image/') === 0;
  var method = isPhoto ? 'sendPhoto' : 'sendDocument';
  var payload = { chat_id: ownerChatId };
  payload[isPhoto ? 'photo' : 'document'] = blob.setName(f.name);
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + prop_('BOT_TOKEN') + '/' + method,
    { method: 'post', payload: payload, muteHttpExceptions: true });
  var data = JSON.parse(res.getContentText() || '{}');
  if (!data.ok) throw new Error('Telegram 上傳失敗：' + (data.description || res.getContentText()));
  var msg = data.result, fid = '';
  if (msg.photo && msg.photo.length) fid = msg.photo[msg.photo.length - 1].file_id;
  else if (msg.document) fid = msg.document.file_id;
  tg_('deleteMessage', { chat_id: ownerChatId, message_id: msg.message_id });
  return fid;
}

/* ---------- 群組訊息處理 ---------- */
function aliases_(keyword) {
  return String(keyword || '').split(/[,，、\/／|\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
}
function matchRule_(rules, text) {
  var t = String(text || '').trim(), i, j, list;
  // 1) exact 完全符合優先
  for (i = 0; i < rules.length; i++) {
    if (!rules[i].is_active || rules[i].match_type !== 'exact') continue;
    list = aliases_(rules[i].keyword);
    for (j = 0; j < list.length; j++) if (t === list[j]) return { rule: rules[i], alias: list[j] };
  }
  // 2) contains：長詞優先
  var best = null;
  for (i = 0; i < rules.length; i++) {
    if (!rules[i].is_active || rules[i].match_type !== 'contains') continue;
    list = aliases_(rules[i].keyword);
    for (j = 0; j < list.length; j++) {
      if (list[j] && t.indexOf(list[j]) >= 0 && (!best || list[j].length > best.alias.length)) {
        best = { rule: rules[i], alias: list[j] };
      }
    }
  }
  return best;
}
function handleMessage_(msg) {
  var chat = msg.chat || {}, text = msg.text || '';
  debug_('msg: ' + JSON.stringify({ chat_id: chat.id, type: chat.type, text: text, from_bot: !!(msg.from && msg.from.is_bot) }));
  var settings = readSettings_();
  if (text.trim() === '/id') { // 查群組 ID，填白名單用
    tg_('sendMessage', { chat_id: chat.id, text: '這個聊天的 ID：' + chat.id, reply_to_message_id: msg.message_id });
    return;
  }
  if (!text || (msg.from && msg.from.is_bot)) return;
  var allowed = String(settings.allowed_chat_ids || '').split(/[,，\s]+/).filter(Boolean);
  var isOwnerPrivate = chat.type === 'private' && String(chat.id) === String(settings.owner_chat_id || '');
  debug_('isOwnerPrivate: ' + isOwnerPrivate + ', allowed: ' + JSON.stringify(allowed));
  if (!isOwnerPrivate && allowed.indexOf(String(chat.id)) < 0) { debug_('skip: 不在白名單'); return; } // 不在白名單：完全不回
  var hit = matchRule_(readRules_(), text);
  debug_('hit: ' + JSON.stringify(hit && hit.alias));
  if (!hit) return;
  reply_(chat.id, msg.message_id, hit.rule);
  sheet_('命中紀錄').appendRow([
    Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss'),
    hit.alias, hit.rule.id, String(chat.id), chat.title || '',
    ((msg.from && (msg.from.first_name || msg.from.username)) || '')]);
}
function reply_(chatId, replyTo, rule) {
  var photos = [], docs = [];
  (rule.file_ids || []).forEach(function (fid, i) {
    var name = (rule.file_names || [])[i] || '';
    if (/\.pdf$/i.test(name)) docs.push(fid); else photos.push(fid);
  });
  var caption = rule.reply_text || '';
  if (photos.length === 1) {
    tg_('sendPhoto', { chat_id: chatId, photo: photos[0], caption: caption, reply_to_message_id: replyTo });
  } else if (photos.length > 1) {
    for (var i = 0; i < photos.length; i += 10) { // Telegram 相簿一本最多 10 張
      var chunk = photos.slice(i, i + 10);
      if (chunk.length === 1) {
        tg_('sendPhoto', { chat_id: chatId, photo: chunk[0], caption: i === 0 ? caption : '', reply_to_message_id: replyTo });
      } else {
        tg_('sendMediaGroup', { chat_id: chatId, reply_to_message_id: replyTo,
          media: chunk.map(function (fid, j) {
            return { type: 'photo', media: fid, caption: (i === 0 && j === 0) ? caption : '' };
          }) });
      }
    }
  } else if (caption && docs.length === 0) {
    tg_('sendMessage', { chat_id: chatId, text: caption, reply_to_message_id: replyTo });
  }
  docs.forEach(function (fid, i) { // PDF 不能進相簿，另外傳
    tg_('sendDocument', { chat_id: chatId, document: fid,
      caption: (photos.length === 0 && i === 0) ? caption : '', reply_to_message_id: replyTo });
  });
}

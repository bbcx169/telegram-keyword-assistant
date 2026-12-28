// Telegram 關鍵字助手 — Cloudflare Worker 門口轉發
// 為什麼需要它：GAS 網頁應用程式回的是 302 轉址，Telegram 判定送達失敗會一直重送、卡住佇列。
// Worker 先回 Telegram 200，再把訊息轉交 GAS 處理。
// 環境變數（Worker 設定 → Variables and Secrets）：
//   GAS_URL        = GAS 部署的 /exec 網址
//   WEBHOOK_SECRET = 跟 GAS 指令碼屬性同一串隨機字
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.searchParams.get('key') !== env.WEBHOOK_SECRET) {
      return new Response('ok', { status: 200 });
    }
    const body = await request.text();
    ctx.waitUntil(fetch(env.GAS_URL + '?key=' + encodeURIComponent(env.WEBHOOK_SECRET), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }).catch(() => {}));
    return new Response('ok', { status: 200 });
  },
};

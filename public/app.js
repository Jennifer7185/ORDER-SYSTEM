/* 小森食堂 前端共用程式：呼叫後端 API、金額與時間的顯示。前端只呼叫自己的後端，不直接連資料庫。 */

const POLL_MS = 5000; // 客人頁、廚房頁每 5 秒向後端查一次

/* 訂單狀態：客人看到的字與廚房的按鈕。只能照順序往下走 */
const STATUS = {
  pending:   { label: '待接單', customerText: '訂單已送出，等廚房接單', next: 'preparing', action: '接單' },
  preparing: { label: '準備中', customerText: '準備中',                 next: 'completed', action: '已送餐' },
  completed: { label: '已完成', customerText: '訂單已完成，請到櫃檯結帳', next: null,        action: null },
};

const CONNECTION_LOST = '連線中斷，重新連線中';

// 金額顯示成 NT$180
function money(n) { return 'NT$' + n; }

// 把時間字串轉成台灣時間的 時:分
function timeText(iso) {
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso));
}

// 把文字轉成可安全放進 HTML 的內容
function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// 呼叫後端 API；失敗時丟出 Error（連不上時 network 為 true，後端回錯誤時帶 status）
async function api(path, options) {
  let res;
  try {
    res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options));
  } catch (_) {
    const err = new Error('連不上伺服器，請確認網路後再試一次。');
    err.network = true;
    throw err;
  }
  let data = null;
  try { data = await res.json(); } catch (_) { /* 沒有內容就算了 */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || '伺服器發生問題，請稍後再試');
    err.status = res.status;
    throw err;
  }
  return data;
}

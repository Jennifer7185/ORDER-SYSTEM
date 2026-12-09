// 測試用的資料庫連線：讀 .env 的金鑰，只在測試程式裡使用，不印出來
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// 取得測試用的資料庫連線
function testDb() {
  try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch (_) { /* 沒有 .env 時下面會報錯 */ }
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// 資料庫裡目前有幾筆訂單
async function countOrders() {
  const { count, error } = await testDb().from('orders').select('id', { count: 'exact', head: true });
  if (error) throw new Error('查詢訂單數失敗：' + error.message);
  return count;
}

// 資料庫裡目前最大的訂單編號（沒有訂單回 0）
async function maxOrderId() {
  const { data, error } = await testDb().from('orders').select('id').order('id', { ascending: false }).limit(1);
  if (error) throw new Error('查詢訂單編號失敗：' + error.message);
  return data.length ? data[0].id : 0;
}

module.exports = { testDb, countOrders, maxOrderId };

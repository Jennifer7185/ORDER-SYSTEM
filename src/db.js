// 建立 Supabase 連線（只在後端使用，金鑰不會送到前端）
const { createClient } = require('@supabase/supabase-js');

// 用設定值建立連線；不保存登入狀態，因為後端只用 secret key
function createDb(config) {
  return createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

module.exports = { createDb };

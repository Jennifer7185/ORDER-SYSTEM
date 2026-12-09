// 讀取根目錄的 .env；缺少哪個變數就用白話說清楚，然後結束
const path = require('path');

const ENV_FILE = path.join(__dirname, '..', '.env');

// 讀 .env 並檢查必要的變數，回傳設定值；不完整時印出說明並結束程式
function loadConfig() {
  try {
    process.loadEnvFile(ENV_FILE);
  } catch (_) {
    // 找不到 .env 檔時，下面的檢查會一併說明
  }

  const required = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'];
  const missing = required.filter((name) => !process.env[name] || !process.env[name].trim());

  if (missing.length) {
    console.error('');
    console.error('伺服器沒有啟動：.env 還沒設定好。');
    console.error('缺少的變數：' + missing.join('、'));
    console.error('請這樣做：');
    console.error('  1. 把 .env.example 複製一份，檔名改成 .env（放在專案根目錄）');
    console.error('  2. 在 .env 裡把上面缺少的變數填好（值從 Supabase 專案的 API 頁面複製）');
    console.error('  3. 存檔後再執行一次 npm start');
    console.error('');
    process.exit(1);
  }

  return {
    supabaseUrl: process.env.SUPABASE_URL.trim(),
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY.trim(),
    port: Number(process.env.PORT) || 3000,
  };
}

module.exports = { loadConfig };

// 測試結束後：刪掉測試期間新增的訂單（品項會一起刪）
const fs = require('fs');
const path = require('path');
const { testDb } = require('./db');

module.exports = async () => {
  const file = path.join(__dirname, '..', 'test-results', 'max-order-id.txt');
  const max = Number(fs.readFileSync(file, 'utf8'));
  const { error } = await testDb().from('orders').delete().gt('id', max);
  if (error) console.error('清理測試訂單失敗：' + error.message);
};

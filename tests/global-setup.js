// 測試開始前：記下目前最大的訂單編號，測試結束後只刪掉比它大的（測試產生的）訂單
const fs = require('fs');
const path = require('path');
const { maxOrderId } = require('./db');

module.exports = async () => {
  const max = await maxOrderId();
  fs.mkdirSync(path.join(__dirname, '..', 'test-results'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'test-results', 'max-order-id.txt'), String(max));
};

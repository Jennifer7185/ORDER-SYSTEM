// 小森食堂 點餐系統：後端進入點
const path = require('path');
const express = require('express');
const { loadConfig } = require('./src/config');
const { createDb } = require('./src/db');
const { createRouter } = require('./src/routes');

const config = loadConfig();
const app = express();

app.use(express.json());

// 請求內容不是合法的 JSON 時，回 400 而不是丟出程式錯誤
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: '請求內容格式不正確' });
  }
  next(err);
});

app.use('/api', createRouter(createDb(config)));
app.use('/api', (req, res) => res.status(404).json({ error: '找不到這個網址' }));

app.use(express.static(path.join(__dirname, 'public')));

// 沒被接住的錯誤，回白話訊息，不把細節給前端
app.use((err, req, res, next) => {
  console.error('未預期的錯誤：', err.message);
  res.status(500).json({ error: '伺服器發生問題，請稍後再試' });
});

app.listen(config.port, () => {
  console.log('小森食堂已啟動：http://localhost:' + config.port);
  console.log('客人點餐頁：http://localhost:' + config.port + '/order.html');
  console.log('廚房頁：http://localhost:' + config.port + '/kitchen.html');
});

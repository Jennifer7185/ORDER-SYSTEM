// 所有 API。錯誤一律回 { error: '白話原因' }
const express = require('express');
const { validateOrder } = require('./validate');

const DB_DOWN = '資料庫暫時連不上，請稍後再試';
const NEXT = { pending: 'preparing', preparing: 'completed' };
const ORDER_COLUMNS =
  'id, table_no, status, total, created_at, accepted_at, completed_at, order_items(id, name, unit_price, quantity)';

// 把資料庫的訂單列轉成前端用的格式
function toOrder(row) {
  const items = (row.order_items || [])
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((l) => ({ name: l.name, price: l.unit_price, qty: l.quantity }));
  return {
    id: row.id,
    tableNo: row.table_no,
    status: row.status,
    total: row.total,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    completedAt: row.completed_at,
    items,
  };
}

// 訂單編號必須是正整數的字串，否則回傳 null
function parseId(text) {
  return /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null;
}

// 說明為什麼不能從目前狀態改成目標狀態
function transitionError(current, target) {
  if (current === target) {
    return target === 'preparing' ? '這筆訂單已經接單' : '這筆訂單已經完成';
  }
  if (NEXT[current] === undefined) return '這筆訂單已經完成，不能再改狀態';
  if (NEXT[current] !== target) {
    const order = ['pending', 'preparing', 'completed'];
    return order.indexOf(target) < order.indexOf(current)
      ? '狀態不能往回改'
      : '狀態只能照順序往下走，不能跳過';
  }
  return null;
}

// 建立所有 API 的路由
function createRouter(db) {
  const router = express.Router();

  // 取得菜單
  router.get('/menu', async (req, res) => {
    const { data, error } = await db
      .from('menu_items').select('id, name, price').order('sort_order');
    if (error) return res.status(500).json({ error: DB_DOWN });
    res.json(data);
  });

  // 送出訂單：後端再檢查一次，金額由資料庫的下單函式照菜單價格重算
  router.post('/orders', async (req, res) => {
    const checked = validateOrder(req.body);
    if (checked.error) return res.status(400).json({ error: checked.error });

    const { data, error } = await db.rpc('create_order', {
      p_table_no: checked.tableNo,
      p_items: checked.items,
    });
    if (error) {
      if (error.code === 'P0001') return res.status(400).json({ error: error.message });
      return res.status(500).json({ error: DB_DOWN });
    }
    res.status(201).json({ id: data.id, total: data.total });
  });

  // 查單筆訂單（客人的狀態頁用）
  router.get('/orders/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(404).json({ error: '找不到這筆訂單' });
    const { data, error } = await db
      .from('orders').select(ORDER_COLUMNS).eq('id', id).maybeSingle();
    if (error) return res.status(500).json({ error: DB_DOWN });
    if (!data) return res.status(404).json({ error: '找不到這筆訂單' });
    res.json(toOrder(data));
  });

  // 廚房清單：待處理依送出時間（最早在上），已完成區依完成時間（最新在上）
  router.get('/kitchen/orders', async (req, res) => {
    const [todo, done] = await Promise.all([
      db.from('orders').select(ORDER_COLUMNS)
        .in('status', ['pending', 'preparing']).order('created_at').order('id'),
      db.from('orders').select(ORDER_COLUMNS)
        .eq('status', 'completed').order('completed_at', { ascending: false }).limit(50),
    ]);
    if (todo.error || done.error) return res.status(500).json({ error: DB_DOWN });
    res.json({ todo: todo.data.map(toOrder), done: done.data.map(toOrder) });
  });

  // 廚房改狀態：只能往下一步；同時按時，只有第一個成功
  router.patch('/orders/:id/status', async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(404).json({ error: '找不到這筆訂單' });
    const target = req.body && req.body.status;
    if (!['pending', 'preparing', 'completed'].includes(target)) {
      return res.status(400).json({ error: '狀態只能是待接單、準備中或已完成' });
    }

    const found = await db.from('orders').select('id, status').eq('id', id).maybeSingle();
    if (found.error) return res.status(500).json({ error: DB_DOWN });
    if (!found.data) return res.status(404).json({ error: '找不到這筆訂單' });

    const current = found.data.status;
    const problem = transitionError(current, target);
    if (problem) return res.status(400).json({ error: problem });

    const stamp = new Date().toISOString();
    const patch = { status: target };
    patch[target === 'preparing' ? 'accepted_at' : 'completed_at'] = stamp;

    // 只有「目前狀態沒變」才更新；沒更新到代表別台剛改過
    const updated = await db.from('orders').update(patch)
      .eq('id', id).eq('status', current).select(ORDER_COLUMNS);
    if (updated.error) return res.status(500).json({ error: DB_DOWN });
    if (updated.data.length === 0) {
      const again = await db.from('orders').select('status').eq('id', id).maybeSingle();
      const now = again.data ? again.data.status : current;
      return res.status(400).json({ error: transitionError(now, target) || '訂單狀態剛剛已被更新，請重新整理' });
    }
    res.json(toOrder(updated.data[0]));
  });

  return router;
}

module.exports = { createRouter };

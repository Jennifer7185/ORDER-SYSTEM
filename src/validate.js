// 送出訂單的欄位檢查（規則見 PRD 6.6）。菜單上有沒有這項餐點，由資料庫的下單函式再檢查
const MAX_QTY = 20;

// 檢查送出訂單的內容；合規回傳 { items }（同一項餐點會合併數量），不合規回傳 { error }
function validateOrder(body) {
  const tableNo = body && body.tableNo;
  if (!Number.isInteger(tableNo) || tableNo < 1 || tableNo > 10) {
    return { error: '請選擇桌號' };
  }

  const items = body.items;
  if (!Array.isArray(items) || items.length === 0) {
    return { error: '請至少選一項餐點' };
  }

  const merged = new Map();
  for (const it of items) {
    if (!it || !Number.isInteger(it.id)) return { error: '菜單上沒有這項餐點' };
    if (!Number.isInteger(it.qty) || it.qty < 1) return { error: '數量至少要 1' };
    merged.set(it.id, (merged.get(it.id) || 0) + it.qty);
  }
  for (const qty of merged.values()) {
    if (qty > MAX_QTY) return { error: '單項最多 20 份' };
  }

  return {
    tableNo,
    items: [...merged].map(([id, qty]) => ({ id, qty })),
  };
}

module.exports = { validateOrder };

// 驗收情境.md 的自動測試：一條情境一個測試，測試名稱就是情境名稱（不含「情境」兩字）
const path = require('path');
const { spawn } = require('child_process');
const { test, expect } = require('@playwright/test');
const { countOrders, testDb } = require('./db');

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const ROOT = path.join(__dirname, '..');

// ── 共用小工具 ──

// 直接呼叫後端建立一筆訂單，回傳訂單編號
async function createOrder(request, tableNo = 3, items = [{ id: 1, qty: 1 }]) {
  const res = await request.post('/api/orders', { data: { tableNo, items } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

// 直接呼叫後端改狀態
function setStatus(request, id, status) {
  return request.patch(`/api/orders/${id}/status`, { data: { status } });
}

// 從資料庫查一筆訂單
async function dbOrder(id) {
  const { data, error } = await testDb().from('orders').select('*').eq('id', id).single();
  if (error) throw new Error(error.message);
  return data;
}

// 打開點餐頁，等菜單載入完成
async function openOrderPage(page) {
  await page.goto('/order.html');
  await expect(page.locator('.menu-item')).toHaveCount(5);
}

// 在點餐頁把某項餐點加幾份
async function addItem(page, name, times = 1) {
  for (let i = 0; i < times; i++) await page.getByLabel(`${name} 加一份`).click();
}

// 廚房頁上某筆訂單的卡片（待處理區）
function todoTicket(page, id) { return page.locator('#todo .ticket', { hasText: `#${id}・` }); }
function doneTicket(page, id) { return page.locator('#done .ticket', { hasText: `#${id}・` }); }

// 一張假的待處理訂單（模擬後端回應用）
function fakeOrder(id, status = 'pending') {
  return {
    id, tableNo: 3, status, total: 180, createdAt: new Date().toISOString(),
    acceptedAt: null, completedAt: null, items: [{ name: '牛肉麵', price: 180, qty: 1 }],
  };
}

// ═════════ 一、客人端 ═════════

test('AC-01-成功：菜單載入完成', async ({ page }) => {
  await page.route('**/api/menu', async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.goto('/order.html');
  await expect(page.getByText('菜單載入中')).toBeVisible();
  await expect(page.locator('.menu-item')).toHaveCount(5);
  for (const t of ['牛肉麵', 'NT$180', '餛飩湯', 'NT$90', '滷肉飯', 'NT$60', '燙青菜', 'NT$50', '紅茶', 'NT$30']) {
    await expect(page.locator('#menuBox')).toContainText(t);
  }
  await expect(page.getByText('菜單載入中')).toHaveCount(0);
});

test('AC-01-空的：菜單沒有任何餐點', async ({ page }) => {
  await page.route('**/api/menu', (route) => route.fulfill({ status: 200, headers: JSON_HEADERS, body: '[]' }));
  await page.goto('/order.html');
  await expect(page.getByText('今天的餐點都賣完了')).toBeVisible();
  await expect(page.getByRole('button', { name: '送出訂單' })).toBeDisabled();
});

test('AC-01-出錯：菜單載入失敗', async ({ page }) => {
  await page.route('**/api/menu', (route) => route.abort());
  await page.goto('/order.html');
  await expect(page.getByText('菜單載入失敗')).toBeVisible();
  await expect(page.locator('#menuBox')).toContainText('連不上伺服器');
  await expect(page.getByRole('button', { name: '重試' })).toBeVisible();
  await expect(page.getByRole('button', { name: '送出訂單' })).toBeDisabled();
});

test('AC-01-出錯後重試成功', async ({ page }) => {
  await page.route('**/api/menu', (route) => route.abort());
  await page.goto('/order.html');
  await expect(page.getByText('菜單載入失敗')).toBeVisible();
  await page.unroute('**/api/menu');
  await page.getByRole('button', { name: '重試' }).click();
  await expect(page.locator('.menu-item')).toHaveCount(5);
  await expect(page.getByText('菜單載入失敗')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '重試' })).toHaveCount(0);
});

test('AC-02-空的：還沒選任何餐點', async ({ page }) => {
  const before = await countOrders();
  let posted = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/orders')) posted++; });
  await openOrderPage(page);
  const submit = page.getByRole('button', { name: '送出訂單' });
  await expect(submit).toBeDisabled();
  await expect(page.locator('#sumCount')).toHaveText('已選 0 項');
  await expect(page.locator('#sumTotal')).toHaveText('NT$0');
  await submit.click({ force: true });
  expect(posted).toBe(0);
  expect(await countOrders()).toBe(before);
});

test('AC-02-成功：選了餐點後可以送出', async ({ page }) => {
  await openOrderPage(page);
  const submit = page.getByRole('button', { name: '送出訂單' });
  await addItem(page, '牛肉麵');
  await expect(submit).toBeEnabled();
  await expect(page.locator('#sumCount')).toHaveText('已選 1 項');
  await expect(page.locator('#sumTotal')).toHaveText('NT$180');
  await addItem(page, '紅茶', 2);
  await expect(page.locator('#sumCount')).toHaveText('已選 3 項');
  await expect(page.locator('#sumTotal')).toHaveText('NT$240');
});

test('AC-02-被擋下：把已選餐點全部減到 0', async ({ page }) => {
  const before = await countOrders();
  await openOrderPage(page);
  await addItem(page, '牛肉麵');
  await expect(page.locator('.qty').first()).toHaveText('1');
  await page.getByLabel('牛肉麵 減一份').click();
  await expect(page.locator('.qty').first()).toHaveText('0');
  await expect(page.getByRole('button', { name: '送出訂單' })).toBeDisabled();
  await expect(page.locator('#sumTotal')).toHaveText('NT$0');
  expect(await countOrders()).toBe(before);
});

test('AC-03-被擋下：沒選桌號就送出', async ({ page }) => {
  const before = await countOrders();
  let posted = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/orders')) posted++; });
  await openOrderPage(page);
  await addItem(page, '牛肉麵');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page.locator('#tableErr')).toBeVisible();
  await expect(page.locator('#tableErr')).toHaveText('請選擇桌號');
  await expect(page.locator('.qty').first()).toHaveText('1');
  await expect(page).toHaveURL(/order\.html/);
  expect(posted).toBe(0);
  expect(await countOrders()).toBe(before);
});

test('AC-03-成功：選好桌號後可以送出', async ({ page }) => {
  const before = await countOrders();
  await openOrderPage(page);
  await addItem(page, '牛肉麵');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page.locator('#tableErr')).toBeVisible();
  await page.locator('#tableNo').selectOption('3');
  await expect(page.locator('#tableErr')).toBeHidden();
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page).toHaveURL(/status\.html\?id=\d+/);
  const id = Number(new URL(page.url()).searchParams.get('id'));
  expect(await countOrders()).toBe(before + 1);
  expect((await dbOrder(id)).table_no).toBe(3);
});

test('AC-04-成功：送出訂單', async ({ page }) => {
  const before = await countOrders();
  await openOrderPage(page);
  await page.locator('#tableNo').selectOption('3');
  await addItem(page, '牛肉麵');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page).toHaveURL(/status\.html\?id=\d+/);
  const id = Number(new URL(page.url()).searchParams.get('id'));
  await expect(page.locator('#statusText')).toHaveText('訂單已送出，等廚房接單');
  await expect(page.getByText(`訂單編號 #${id}`)).toBeVisible();
  await expect(page.getByText('3 號桌')).toBeVisible();
  await expect(page.getByText('牛肉麵 ×1')).toBeVisible();
  await expect(page.locator('.r.total')).toContainText('NT$180');
  expect(await countOrders()).toBe(before + 1);
  const o = await dbOrder(id);
  expect(o.status).toBe('pending');
  expect(o.total).toBe(180);
  const { data: items } = await testDb().from('order_items').select('name, unit_price, quantity').eq('order_id', id);
  expect(items).toEqual([{ name: '牛肉麵', unit_price: 180, quantity: 1 }]);
});

test('AC-04-成功：合計由後端重算', async ({ page, request }) => {
  const res = await request.post('/api/orders', {
    data: { tableNo: 6, total: 1, items: [{ id: 1, qty: 1 }, { id: 5, qty: 2 }] },
  });
  expect(res.status()).toBe(201);
  const id = (await res.json()).id;
  expect((await dbOrder(id)).total).toBe(240);
  await page.goto(`/status.html?id=${id}`);
  await expect(page.locator('.r.total')).toContainText('NT$240');
});

test('AC-04-被擋下：連按兩次送出', async ({ page }) => {
  const before = await countOrders();
  let posted = 0;
  await page.route('**/api/orders', async (route) => {
    if (route.request().method() === 'POST') {
      posted++;
      await new Promise((r) => setTimeout(r, 800));
    }
    await route.continue();
  });
  await openOrderPage(page);
  await page.locator('#tableNo').selectOption('4');
  await addItem(page, '滷肉飯');
  await page.getByRole('button', { name: '送出訂單' }).dblclick();
  await expect(page.getByRole('button', { name: '送出中' })).toBeDisabled();
  await expect(page).toHaveURL(/status\.html/);
  expect(posted).toBe(1);
  expect(await countOrders()).toBe(before + 1);
});

test('AC-05-成功：廚房接單', async ({ browser }) => {
  const customer = await (await browser.newContext()).newPage();
  const kitchen = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await customer.goto('/order.html');
  await expect(customer.locator('.menu-item')).toHaveCount(5);
  await customer.locator('#tableNo').selectOption('3');
  await addItem(customer, '牛肉麵');
  await customer.getByRole('button', { name: '送出訂單' }).click();
  await expect(customer).toHaveURL(/status\.html\?id=\d+/);
  const id = Number(new URL(customer.url()).searchParams.get('id'));
  await expect(customer.locator('#statusText')).toHaveText('訂單已送出，等廚房接單');

  await kitchen.goto('/kitchen.html');
  await todoTicket(kitchen, id).getByRole('button', { name: '接單' }).click();
  await expect(customer.locator('#statusText')).toHaveText('準備中', { timeout: 8000 });
  const o = await dbOrder(id);
  expect(o.status).toBe('preparing');
  expect(o.accepted_at).not.toBeNull();
});

test('AC-05-出錯：查詢時網路中斷', async ({ page, request }) => {
  const id = await createOrder(request);
  await setStatus(request, id, 'preparing');
  await page.goto(`/status.html?id=${id}`);
  await expect(page.locator('#statusText')).toHaveText('準備中');
  await page.route('**/api/orders/*', (route) => route.abort());
  await expect(page.getByText('連線中斷，重新連線中')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#statusText')).toHaveText('準備中');
  await setStatus(request, id, 'completed'); // 中斷期間廚房已送餐
  await page.unroute('**/api/orders/*');
  await expect(page.getByText('連線中斷，重新連線中')).toBeHidden({ timeout: 8000 });
  await expect(page.locator('#statusText')).toContainText('訂單已完成', { timeout: 8000 });
});

test('AC-05-被擋下：不存在的訂單編號', async ({ page }) => {
  const before = await countOrders();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/orders/99999999')),
    page.goto('/status.html?id=99999999'),
  ]);
  expect(res.status()).toBe(404);
  await expect(page.getByText('找不到這筆訂單')).toBeVisible();
  await expect(page.getByRole('link', { name: '回到點餐頁' })).toHaveAttribute('href', 'order.html');
  expect(await countOrders()).toBe(before);
});

test('AC-06-成功：廚房按已送餐', async ({ page, request }) => {
  const id = await createOrder(request, 3, [{ id: 1, qty: 1 }]);
  await setStatus(request, id, 'preparing');
  await page.goto(`/status.html?id=${id}`);
  await expect(page.locator('#statusText')).toHaveText('準備中');
  const kitchen = await (await page.context().browser().newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await kitchen.goto('/kitchen.html');
  await todoTicket(kitchen, id).getByRole('button', { name: '已送餐' }).click();
  await expect(page.locator('#statusText')).toHaveText('訂單已完成，請到櫃檯結帳 NT$180', { timeout: 8000 });
  const o = await dbOrder(id);
  expect(o.status).toBe('completed');
  expect(o.completed_at).not.toBeNull();
  // 已完成後，狀態頁不再每 5 秒查詢
  let polls = 0;
  page.on('request', (r) => { if (r.url().includes(`/api/orders/${id}`)) polls++; });
  await page.waitForTimeout(6500);
  expect(polls).toBe(0);
});

test('AC-06-成功：重新整理仍看得到訂單', async ({ page, request }) => {
  const id = await createOrder(request, 3, [{ id: 1, qty: 1 }]);
  await setStatus(request, id, 'preparing');
  const before = await countOrders();
  await page.goto(`/status.html?id=${id}`);
  await expect(page.locator('#statusText')).toHaveText('準備中');
  await page.reload();
  await expect(page.getByText(`訂單編號 #${id}`)).toBeVisible();
  await expect(page.locator('#statusText')).toHaveText('準備中');
  expect(await countOrders()).toBe(before);
});

test('AC-09-出錯：送出時連不上後端', async ({ page }) => {
  const before = await countOrders();
  await page.route('**/api/orders', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await openOrderPage(page);
  await page.locator('#tableNo').selectOption('5');
  await addItem(page, '牛肉麵');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page.locator('#submitErr')).toHaveText('送出失敗，請再試一次');
  await expect(page.locator('#tableNo')).toHaveValue('5');
  await expect(page.locator('.qty').first()).toHaveText('1');
  await expect(page.getByRole('button', { name: '送出訂單' })).toBeEnabled();
  expect(await countOrders()).toBe(before);
});

test('AC-09-成功：失敗後再送一次', async ({ page }) => {
  const before = await countOrders();
  await page.route('**/api/orders', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await openOrderPage(page);
  await page.locator('#tableNo').selectOption('5');
  await addItem(page, '牛肉麵');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page.locator('#submitErr')).toHaveText('送出失敗，請再試一次');
  await page.unroute('**/api/orders');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page).toHaveURL(/status\.html\?id=\d+/);
  await expect(page.getByText(/訂單編號 #\d+/)).toBeVisible();
  expect(await countOrders()).toBe(before + 1);
});

// ═════════ 二、廚房端 ═════════

test('AC-07-成功：新訂單出現', async ({ page, request }) => {
  await page.goto('/kitchen.html');
  const id = await createOrder(request, 3, [{ id: 1, qty: 1 }]);
  const ticket = todoTicket(page, id);
  await expect(ticket).toBeVisible({ timeout: 8000 });
  await expect(ticket).toContainText('3 號桌');
  await expect(ticket).toContainText('牛肉麵');
  await expect(ticket).toContainText('×1');
  await expect(ticket).toContainText('待接單');
  await expect(ticket.getByRole('button', { name: '接單' })).toBeVisible();
  expect((await dbOrder(id)).status).toBe('pending');
});

test('AC-07-成功：依送出時間排列', async ({ page, request }) => {
  const first = await createOrder(request, 8);
  const second = await createOrder(request, 3);
  const third = await createOrder(request, 5);
  await setStatus(request, second, 'preparing'); // 準備中的訂單與待接單的混在同一清單
  await page.goto('/kitchen.html');
  await expect(todoTicket(page, third)).toBeVisible();
  const text = await page.locator('#todo').innerText();
  expect(text.indexOf(`#${first}・`)).toBeLessThan(text.indexOf(`#${second}・`));
  expect(text.indexOf(`#${second}・`)).toBeLessThan(text.indexOf(`#${third}・`));
});

test('AC-07-空的：沒有待處理訂單', async ({ page }) => {
  await page.route('**/api/kitchen/orders', (route) =>
    route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ todo: [], done: [] }) }));
  await page.goto('/kitchen.html');
  await expect(page.getByText('目前沒有待處理的訂單')).toBeVisible();
  await expect(page.locator('#done .ticket')).toHaveCount(0);
  await expect(page.locator('.banner.show')).toHaveCount(0);
});

test('AC-07-出錯：廚房頁查詢失敗', async ({ page, request }) => {
  const id = await createOrder(request, 6);
  await page.goto('/kitchen.html');
  await expect(todoTicket(page, id)).toBeVisible();
  await page.route('**/api/kitchen/orders', (route) => route.abort());
  await expect(page.getByText('連線中斷，重新連線中')).toBeVisible({ timeout: 8000 });
  await expect(todoTicket(page, id)).toBeVisible();
  await page.unroute('**/api/kitchen/orders');
  await expect(page.getByText('連線中斷，重新連線中')).toBeHidden({ timeout: 8000 });
});

test('AC-07-被擋下：兩台平板同時按接單', async ({ browser, request }) => {
  const before = await countOrders();
  const id = await createOrder(request, 7);
  const a = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  const b = await (await browser.newContext({ viewport: { width: 1100, height: 900 } })).newPage();
  await a.goto('/kitchen.html');
  await b.goto('/kitchen.html');
  await expect(todoTicket(a, id)).toBeVisible();
  await expect(todoTicket(b, id)).toBeVisible();
  await Promise.all([
    todoTicket(a, id).getByRole('button', { name: '接單' }).click(),
    todoTicket(b, id).getByRole('button', { name: '接單' }).click(),
  ]);
  // 只有一台收到「這筆訂單已經接單」
  await expect.poll(async () => {
    const texts = [await a.locator('#actionErr').innerText(), await b.locator('#actionErr').innerText()];
    return texts.filter((t) => t === '這筆訂單已經接單').length;
  }, { timeout: 8000 }).toBe(1);
  await expect(todoTicket(a, id)).toContainText('準備中', { timeout: 8000 });
  await expect(todoTicket(b, id)).toContainText('準備中', { timeout: 8000 });
  const o = await dbOrder(id);
  expect(o.status).toBe('preparing');
  expect(o.accepted_at).not.toBeNull();
  expect(await countOrders()).toBe(before + 1);
});

test('AC-08-成功：按已送餐', async ({ page, request }) => {
  const id = await createOrder(request, 3);
  await setStatus(request, id, 'preparing');
  await page.goto('/kitchen.html');
  await todoTicket(page, id).getByRole('button', { name: '已送餐' }).click();
  await expect(todoTicket(page, id)).toHaveCount(0, { timeout: 8000 });
  await expect(doneTicket(page, id)).toBeVisible();
  await expect(doneTicket(page, id).getByRole('button')).toHaveCount(0);
});

test('AC-08-空的：已完成區還沒有訂單', async ({ page }) => {
  await page.route('**/api/kitchen/orders', (route) =>
    route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ todo: [fakeOrder(9001)], done: [] }) }));
  await page.goto('/kitchen.html');
  await expect(page.locator('#done .ticket')).toHaveCount(0);
  await expect(page.locator('.banner.show')).toHaveCount(0);
  await expect(page.locator('#todo .ticket')).toHaveCount(1);
});

test('AC-08-出錯：按已送餐時連不上後端', async ({ page, request }) => {
  const id = await createOrder(request, 9);
  await setStatus(request, id, 'preparing');
  await page.goto('/kitchen.html');
  await expect(todoTicket(page, id)).toBeVisible();
  await page.route('**/api/orders/*/status', (route) => route.abort());
  await todoTicket(page, id).getByRole('button', { name: '已送餐' }).click();
  await expect(page.locator('#actionErr')).toBeVisible();
  await expect(page.locator('#actionErr')).toContainText('操作失敗');
  await expect(todoTicket(page, id)).toBeVisible();
  expect((await dbOrder(id)).status).toBe('preparing');
});

// ═════════ 三、後端 ═════════

test('AC-10-成功：合規的請求', async ({ request }) => {
  const before = await countOrders();
  const res = await request.post('/api/orders', { data: { tableNo: 3, items: [{ id: 1, qty: 1 }] } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  expect(body.total).toBe(180);
  expect(body.id).toBeGreaterThan(0);
  expect(await countOrders()).toBe(before + 1);
});

// 直接送一個不合規的訂單，檢查回 400、原因，以及資料庫沒有新增訂單
async function expectBlocked(request, body, message) {
  const before = await countOrders();
  const res = await request.post('/api/orders', { data: body });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe(message);
  expect(await countOrders()).toBe(before);
}

test('AC-10-被擋下：數量為 0', async ({ request }) => {
  await expectBlocked(request, { tableNo: 3, items: [{ id: 1, qty: 0 }] }, '數量至少要 1');
});

test('AC-10-被擋下：數量超過上限', async ({ request }) => {
  await expectBlocked(request, { tableNo: 3, items: [{ id: 1, qty: 21 }] }, '單項最多 20 份');
  await expectBlocked(request, { tableNo: 3, items: [{ id: 1, qty: 1.5 }] }, '數量至少要 1');
});

test('AC-10-被擋下：沒有桌號', async ({ request }) => {
  await expectBlocked(request, { items: [{ id: 1, qty: 1 }] }, '請選擇桌號');
  await expectBlocked(request, { tableNo: 0, items: [{ id: 1, qty: 1 }] }, '請選擇桌號');
  await expectBlocked(request, { tableNo: 11, items: [{ id: 1, qty: 1 }] }, '請選擇桌號');
  await expectBlocked(request, { tableNo: 3.5, items: [{ id: 1, qty: 1 }] }, '請選擇桌號');
});

test('AC-10-被擋下：菜單上沒有的餐點', async ({ request }) => {
  await expectBlocked(request, { tableNo: 3, items: [{ id: 99, qty: 1 }] }, '菜單上沒有這項餐點');
});

test('AC-10-被擋下：沒有任何餐點', async ({ request }) => {
  await expectBlocked(request, { tableNo: 3, items: [] }, '請至少選一項餐點');
  await expectBlocked(request, { tableNo: 3 }, '請至少選一項餐點');
});

test('AC-10-出錯：資料庫寫入失敗', async ({ page }) => {
  const before = await countOrders();
  // 另外啟動一個連不上資料庫的後端（用假的網址與金鑰，只在 3101 埠），送合規的請求
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SECRET_KEY: 'test-invalid-key', PORT: '3101' },
    stdio: 'ignore',
  });
  try {
    let res;
    for (let i = 0; i < 30 && !res; i++) {
      try {
        res = await fetch('http://127.0.0.1:3101/api/orders', {
          method: 'POST', headers: JSON_HEADERS,
          body: JSON.stringify({ tableNo: 3, items: [{ id: 1, qty: 1 }] }),
        });
      } catch (_) { await new Promise((r) => setTimeout(r, 300)); }
    }
    expect(res, '連不上資料庫的後端沒有啟動').toBeTruthy();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain('資料庫');
  } finally {
    child.kill();
  }
  // 前端收到伺服器錯誤時，顯示「送出失敗，請再試一次」
  await page.route('**/api/orders', (route) => (route.request().method() === 'POST'
    ? route.fulfill({ status: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: '資料庫暫時連不上，請稍後再試' }) })
    : route.continue()));
  await openOrderPage(page);
  await page.locator('#tableNo').selectOption('3');
  await addItem(page, '牛肉麵');
  await page.getByRole('button', { name: '送出訂單' }).click();
  await expect(page.locator('#submitErr')).toHaveText('送出失敗，請再試一次');
  // 資料庫沒有新增訂單，也沒有「只有訂單、沒有品項」的訂單
  expect(await countOrders()).toBe(before);
  const { data } = await testDb().from('orders').select('id, order_items(id)');
  expect(data.filter((o) => o.order_items.length === 0)).toEqual([]);
});

test('AC-11-成功：照順序往下一步', async ({ request }) => {
  const id = await createOrder(request);
  const a = await setStatus(request, id, 'preparing');
  expect(a.status()).toBe(200);
  expect((await a.json()).status).toBe('preparing');
  const b = await setStatus(request, id, 'completed');
  expect(b.status()).toBe(200);
  expect((await b.json()).status).toBe('completed');
  const o = await dbOrder(id);
  expect(o.accepted_at).not.toBeNull();
  expect(o.completed_at).not.toBeNull();
});

test('AC-11-被擋下：待接單直接改成已完成', async ({ request }) => {
  const id = await createOrder(request);
  const res = await setStatus(request, id, 'completed');
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toContain('跳過');
  const o = await dbOrder(id);
  expect(o.status).toBe('pending');
  expect(o.completed_at).toBeNull();
});

test('AC-11-被擋下：往回改', async ({ request }) => {
  const id = await createOrder(request);
  await setStatus(request, id, 'preparing');
  const back1 = await setStatus(request, id, 'pending');
  expect(back1.status()).toBe(400);
  expect((await back1.json()).error).toContain('往回');
  expect((await dbOrder(id)).status).toBe('preparing');
  await setStatus(request, id, 'completed');
  const back2 = await setStatus(request, id, 'preparing');
  expect(back2.status()).toBe(400);
  expect((await dbOrder(id)).status).toBe('completed');
});

test('AC-11-被擋下：不存在的訂單', async ({ request }) => {
  const before = await countOrders();
  const patch = await setStatus(request, 99999999, 'preparing');
  expect(patch.status()).toBe(404);
  expect((await patch.json()).error).toBe('找不到這筆訂單');
  expect((await request.get('/api/orders/99999999')).status()).toBe(404);
  expect(await countOrders()).toBe(before);
});

test('AC-11-被擋下：客人端改狀態', async ({ page, request }) => {
  const id = await createOrder(request);
  const methods = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) methods.push(r.method()); });
  await page.goto(`/status.html?id=${id}`);
  await expect(page.locator('#statusText')).toHaveText('訂單已送出，等廚房接單');
  await expect(page.locator('button, input, select, textarea')).toHaveCount(0);
  await page.waitForTimeout(5500);
  expect(methods.length).toBeGreaterThan(0);
  expect(methods.every((m) => m === 'GET')).toBe(true);
  expect((await dbOrder(id)).status).toBe('pending');
});

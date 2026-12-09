-- 小森食堂 點餐系統：資料庫建表語法（可重複執行，不會重複建立或覆蓋已有資料）
-- 使用方式：Supabase 專案 → SQL Editor → 貼上整份 → Run

-- ── 資料表 ──

-- 菜單餐點（這一版沒有圖片，也沒有修改畫面）
create table if not exists menu_items (
  id         integer primary key,
  name       text    not null,
  price      integer not null check (price >= 0),
  sort_order integer not null
);

-- 訂單（編號是從 1 開始的流水號；時間以 UTC 存，畫面再轉台灣時間）
create table if not exists orders (
  id           bigint generated always as identity primary key,
  table_no     integer not null check (table_no between 1 and 10),
  status       text    not null default 'pending'
               check (status in ('pending', 'preparing', 'completed')),
  total        integer not null check (total >= 0),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  completed_at timestamptz
);

-- 訂單品項（名稱與單價在送出時抄一份，之後菜單改價不影響舊訂單）
create table if not exists order_items (
  id           bigint generated always as identity primary key,
  order_id     bigint  not null references orders(id) on delete cascade,
  menu_item_id integer not null,
  name         text    not null,
  unit_price   integer not null check (unit_price >= 0),
  quantity     integer not null check (quantity between 1 and 20)
);

create index if not exists order_items_order_id_idx on order_items(order_id);
create index if not exists orders_status_created_idx on orders(status, created_at);

-- ── 菜單的五筆示範資料（虛構） ──
insert into menu_items (id, name, price, sort_order) values
  (1, '牛肉麵', 180, 1),
  (2, '餛飩湯',  90, 2),
  (3, '滷肉飯',  60, 3),
  (4, '燙青菜',  50, 4),
  (5, '紅茶',    30, 5)
on conflict (id) do nothing;

-- ── 下單函式：訂單與品項在同一個交易裡寫入，任何一步失敗就整筆不存 ──
-- p_items 的格式：[{"id": 1, "qty": 2}, ...]；金額由這裡依菜單價格重算
create or replace function create_order(p_table_no integer, p_items jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_order_id bigint;
  v_total    integer;
  v_expected integer;
  v_found    integer;
begin
  if p_table_no is null or p_table_no < 1 or p_table_no > 10 then
    raise exception '請選擇桌號' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception '請至少選一項餐點' using errcode = 'P0001';
  end if;

  select count(*) into v_expected from jsonb_array_elements(p_items);
  select count(*), coalesce(sum(m.price * (i.value->>'qty')::integer), 0)
    into v_found, v_total
    from jsonb_array_elements(p_items) i
    join menu_items m on m.id = (i.value->>'id')::integer;
  if v_found <> v_expected then
    raise exception '菜單上沒有這項餐點' using errcode = 'P0001';
  end if;

  insert into orders (table_no, total) values (p_table_no, v_total)
    returning id into v_order_id;

  insert into order_items (order_id, menu_item_id, name, unit_price, quantity)
    select v_order_id, m.id, m.name, m.price, (i.value->>'qty')::integer
      from jsonb_array_elements(p_items) i
      join menu_items m on m.id = (i.value->>'id')::integer;

  return jsonb_build_object('id', v_order_id, 'total', v_total);
end;
$$;

-- 只讓後端（secret key）呼叫下單函式
revoke all on function create_order(integer, jsonb) from public, anon, authenticated;

-- ── Row Level Security（資料表的存取鎖）：開啟，且不建立任何 policy ──
-- 結果：一般的公開金鑰完全讀寫不到；只有後端用 secret key 才能存取。
alter table menu_items  enable row level security;
alter table orders      enable row level security;
alter table order_items enable row level security;

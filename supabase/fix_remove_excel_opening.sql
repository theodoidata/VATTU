-- =====================================================================
-- GỠ TỒN ĐẦU KỲ EXCEL BỊ NẠP LẠI NHẦM
-- Sau khi đưa dữ liệu về 0, các lần chạy lại setup.sql đã tự nạp lại "Tồn đầu kỳ từ file Excel"
-- vào Kho tổng và các chi nhánh. File này trừ đúng số đó ra.
-- GIỮ NGUYÊN: mọi phiếu nhập / xuất / điều chuyển / kiểm kê đã ghi thật.
-- Chạy 1 lần trong Supabase → SQL Editor (chạy lại lần 2 sẽ tự bỏ qua).
-- =====================================================================
create table if not exists app.flags (key text primary key, at timestamptz not null default now());

create temp table if not exists _go_ton (chi_nhanh text, ma text, vat_tu text, can_tru numeric, da_tru numeric, ghi_chu text) on commit preserve rows;
truncate _go_ton;

do $$
declare
  r      record;
  v_lot  bigint;
  v_have numeric;
  v_take numeric;
begin
  if not exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'stock_lots') then
    raise exception 'DỪNG: đây không phải database Kho vật tư.';
  end if;
  if exists (select 1 from app.flags where key = 'excel_opening_removed') then
    insert into _go_ton values ('—', '—', 'Đã gỡ từ lần chạy trước, không làm gì thêm', 0, 0, '');
    return;
  end if;

  for r in
    select m.branch_id, m.item_id, sum(m.qty_change) q
      from movements m
     where m.reason = 'Tồn đầu kỳ từ file Excel'
     group by m.branch_id, m.item_id
  loop
    -- Tồn đầu kỳ được ghi vào lô "không số lô, không hạn dùng"
    v_lot := null; v_have := 0;
    select id, qty into v_lot, v_have from stock_lots
     where branch_id = r.branch_id and item_id = r.item_id and lot_no = '' and expiry_date is null;
    v_take := least(r.q, coalesce(v_have, 0));
    if v_take > 0 then
      perform app.take_stock(r.branch_id, r.item_id, v_take, 'adjust', app.today(),
        'Gỡ tồn đầu kỳ Excel bị nạp lại nhầm', null, null, v_lot, true);
    end if;
    if v_take < r.q then
      insert into _go_ton select app.branch_name(r.branch_id), i.code, i.name, r.q, v_take,
        'Hàng này đã được dùng / chuyển đi một phần — phần còn lại cần Kiểm kê điều chỉnh'
        from items i where i.id = r.item_id;
    end if;
  end loop;

  insert into app.flags (key) values ('excel_opening_removed') on conflict do nothing;
  insert into app.flags (key) values ('excel_opening_stock') on conflict do nothing;  -- chặn nạp lại về sau
end $$;

-- Kết quả: nếu bảng trống nghĩa là đã gỡ hết sạch. Có dòng nào thì đó là vật tư cần kiểm kê lại.
select * from _go_ton;

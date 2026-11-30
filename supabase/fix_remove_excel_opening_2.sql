-- =====================================================================
-- GỠ TỒN EXCEL — BƯỚC 2 (chạy sau fix_remove_excel_opening.sql)
-- Bước 1 chỉ trừ được ở lô "không số lô". Phần còn thiếu (do hàng đã xuất dùng / chuyển đi
-- lấy vào số Excel nạp nhầm) được trừ tiếp ở các lô khác của cùng vật tư, cùng chi nhánh.
-- Nếu chi nhánh không còn đủ hàng để trừ thì để 0 và ghi tên vào danh sách cần KIỂM KÊ.
-- Chạy 1 lần (chạy lại tự bỏ qua). Không đụng tới phiếu nào.
-- =====================================================================
create temp table if not exists _go_ton2 (chi_nhanh text, ma text, vat_tu text, excel_nap_nham numeric,
  da_go numeric, chua_go_duoc numeric, ton_hien_tai numeric, ghi_chu text) on commit preserve rows;
truncate _go_ton2;

do $$
declare
  r      record;
  v_avail numeric;
  v_take numeric;
begin
  if exists (select 1 from app.flags where key = 'excel_opening_removed_2') then
    insert into _go_ton2 (chi_nhanh, ghi_chu) values ('—', 'Đã chạy bước 2 từ trước, không làm gì thêm');
    return;
  end if;

  for r in
    select branch_id, item_id,
           sum(qty_change) filter (where reason = 'Tồn đầu kỳ từ file Excel') nap,
           -coalesce(sum(qty_change) filter (where reason = 'Gỡ tồn đầu kỳ Excel bị nạp lại nhầm'), 0) go
      from movements
     where reason in ('Tồn đầu kỳ từ file Excel', 'Gỡ tồn đầu kỳ Excel bị nạp lại nhầm')
     group by branch_id, item_id
    having sum(qty_change) > 0   -- còn phần nạp nhầm chưa gỡ hết
  loop
    select coalesce(sum(qty), 0) into v_avail from stock_lots
     where branch_id = r.branch_id and item_id = r.item_id and qty > 0;
    v_take := least(r.nap - r.go, v_avail);
    if v_take > 0 then
      perform app.take_stock(r.branch_id, r.item_id, v_take, 'adjust', app.today(),
        'Gỡ tồn đầu kỳ Excel bị nạp lại nhầm', null, null, null, true);
    end if;
    insert into _go_ton2
    select app.branch_name(r.branch_id), i.code, i.name, r.nap, r.go + v_take, r.nap - r.go - v_take,
           (select coalesce(sum(qty), 0) from stock_lots where branch_id = r.branch_id and item_id = r.item_id),
           case when r.nap - r.go - v_take > 0
                then 'Đã xuất / chuyển nhiều hơn số nhập thật — cần KIỂM KÊ để ghi đúng số thực tế'
                else 'Đã gỡ hết' end
      from items i where i.id = r.item_id;
  end loop;

  insert into app.flags (key) values ('excel_opening_removed_2') on conflict do nothing;
end $$;

-- Danh sách theo chi nhánh: "chua_go_duoc" > 0 là vật tư cần kiểm kê lại
select * from _go_ton2 order by chua_go_duoc desc nulls last, chi_nhanh, vat_tu;

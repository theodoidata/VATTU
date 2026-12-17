-- =====================================================================
-- XÓA HẲN các vật tư có tổng tồn = 0 ở tất cả chi nhánh / kho VÀ chưa từng có trong phiếu nào.
-- KHÔNG HOÀN TÁC ĐƯỢC. Vật tư đã có trong phiếu (nhập / xuất / điều chuyển / kiểm kê) được GIỮ LẠI.
-- Chạy file preview_zero_stock_items.sql trước để xem danh sách.
-- =====================================================================
create temp table if not exists _da_xoa (ma text, vat_tu text, nhom text) on commit preserve rows;
truncate _da_xoa;

do $$
declare r record;
begin
  for r in
    select i.id, i.code, i.name, g.name nhom
      from items i left join item_groups g on g.id = i.group_id
     where coalesce((select sum(qty) from stock_lots l where l.item_id = i.id), 0) = 0
       and not exists (select 1 from receipt_lines where item_id = i.id)
       and not exists (select 1 from usage_lines where item_id = i.id)
       and not exists (select 1 from transfer_lines where item_id = i.id)
       and not exists (select 1 from stocktake_lines where item_id = i.id)
  loop
    delete from movements where item_id = r.id;      -- sổ cũ đã cộng trừ về 0 (vd tồn Excel đã gỡ)
    delete from stock_lots where item_id = r.id;     -- các lô đã về 0
    delete from items where id = r.id;               -- mức tối thiểu riêng chi nhánh tự xóa theo
    insert into _da_xoa values (r.code, r.name, r.nhom);
  end loop;
end $$;

select count(*) over () as tong_da_xoa, * from _da_xoa order by nhom, vat_tu;

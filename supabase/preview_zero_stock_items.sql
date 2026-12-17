-- XEM TRƯỚC (CHỈ ĐỌC, không xóa gì): các vật tư đang có tổng tồn = 0 ở TẤT CẢ chi nhánh / kho
-- "Sẽ xóa"   = chưa từng có trong phiếu nào → xóa được hẳn khỏi danh mục
-- "Giữ lại"  = đã có trong phiếu nhập / xuất / điều chuyển / kiểm kê → không xóa được (giữ lịch sử)
with z as (
  select i.id, i.code, i.name, g.name as nhom, i.unit
    from items i left join item_groups g on g.id = i.group_id
   where coalesce((select sum(qty) from stock_lots l where l.item_id = i.id), 0) = 0
), refs as (
  select z.*,
    (select count(*) from receipt_lines where item_id = z.id) n_nhap,
    (select count(*) from usage_lines where item_id = z.id) n_xuat,
    (select count(*) from transfer_lines where item_id = z.id) n_dc,
    (select count(*) from stocktake_lines where item_id = z.id) n_kk
  from z
)
select case when n_nhap + n_xuat + n_dc + n_kk = 0 then 'Sẽ xóa' else 'Giữ lại (đã có trong phiếu)' end as ket_qua,
       code as ma, name as vat_tu, nhom, unit as dvt,
       n_nhap as phieu_nhap, n_xuat as phieu_xuat, n_dc as dieu_chuyen, n_kk as kiem_ke,
       count(*) filter (where n_nhap + n_xuat + n_dc + n_kk = 0) over () as tong_se_xoa,
       count(*) over () as tong_ton_0
  from refs
 order by 1 desc, nhom, vat_tu;

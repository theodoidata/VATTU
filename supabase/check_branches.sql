-- =====================================================================
-- KIỂM TRA (CHỈ ĐỌC, không sửa gì): tồn kho từng chi nhánh có khớp với phiếu đã ghi không
-- "theo_phieu" = nhập kho + nhận điều chuyển − gửi điều chuyển − xuất dùng ± kiểm kê / sửa phiếu
--               (không tính phần tồn Excel bị nạp nhầm và phần đã gỡ)
-- "ton_he_thong" = tồn đang hiện trên web
-- Dòng nào "lech" khác 0 là vật tư bị ảnh hưởng.
-- =====================================================================
with phieu as (
  select branch_id, item_id,
         sum(qty_change) filter (where reason is distinct from 'Tồn đầu kỳ từ file Excel'
                                   and reason is distinct from 'Gỡ tồn đầu kỳ Excel bị nạp lại nhầm') as theo_phieu,
         sum(qty_change) filter (where reason = 'Tồn đầu kỳ từ file Excel') as excel_nap,
         -sum(qty_change) filter (where reason = 'Gỡ tồn đầu kỳ Excel bị nạp lại nhầm') as excel_go
    from movements group by branch_id, item_id
), ton as (
  select branch_id, item_id, sum(qty) as ton_he_thong from stock_lots group by branch_id, item_id
), gop as (
  select coalesce(p.branch_id, t.branch_id) branch_id, coalesce(p.item_id, t.item_id) item_id,
         coalesce(p.theo_phieu, 0) theo_phieu, coalesce(t.ton_he_thong, 0) ton_he_thong,
         coalesce(p.excel_nap, 0) excel_nap, coalesce(p.excel_go, 0) excel_go
    from phieu p full join ton t on t.branch_id = p.branch_id and t.item_id = p.item_id
)
select app.branch_name(g.branch_id) as chi_nhanh, i.code as ma, i.name as vat_tu,
       g.theo_phieu, g.ton_he_thong, g.ton_he_thong - g.theo_phieu as lech,
       g.excel_nap, g.excel_go,
       case when g.theo_phieu < 0 then 'Đã xuất / chuyển NHIỀU hơn số nhập thật (lấy vào tồn Excel) — cần KIỂM KÊ'
            when g.ton_he_thong > g.theo_phieu then 'Tồn đang NHIỀU hơn số theo phiếu (còn sót tồn Excel)'
            when g.ton_he_thong < g.theo_phieu then 'Tồn đang ÍT hơn số theo phiếu (đã xuất / chuyển lấy vào tồn Excel) — cần kiểm kê'
       end as ghi_chu
  from gop g join items i on i.id = g.item_id
 where g.ton_he_thong <> g.theo_phieu
 order by chi_nhanh, vat_tu;
-- Bảng TRỐNG = tất cả chi nhánh đều khớp đúng với phiếu nhập / xuất / điều chuyển / kiểm kê.

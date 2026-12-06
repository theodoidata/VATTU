-- KIỂM TRA (CHỈ ĐỌC): một vật tư đang có tồn từ đâu ra — liệt kê từng lần cộng / trừ trong sổ kho.
-- Đổi chữ trong '%samsung%' thành tên vật tư cần tra (gõ một phần tên, không phân biệt hoa thường).
select to_char(m.created_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY') as luc_ghi,
       app.branch_name(m.branch_id) as chi_nhanh,
       i.code as ma, i.name as vat_tu,
       m.qty_change as cong_tru,
       sum(m.qty_change) over (partition by m.branch_id, m.item_id order by m.id) as ton_sau,
       m.kind as loai,
       coalesce(m.reason, '') as ly_do,
       case m.doc_type when 'receipt' then 'Phiếu nhập #' when 'usage' then 'Phiếu xuất #'
                       when 'transfer' then 'Điều chuyển #' when 'stocktake' then 'Kiểm kê #' else '' end
         || coalesce(m.doc_id::text, '') as phieu,
       coalesce(app.person(m.user_id), '') as nguoi
  from movements m join items i on i.id = m.item_id
 where i.name ilike '%samsung%'
 order by chi_nhanh, vat_tu, m.id;

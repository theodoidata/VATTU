-- KIỂM TRA (CHỈ ĐỌC): hôm nay có phiếu nào được tạo, và vật tư "core" đang ở đâu
-- Chạy trong Supabase → SQL Editor. Không sửa gì.
select 'Điều chuyển' as loai, t.code as phieu, to_char(t.requested_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM') as luc,
       app.branch_name(t.from_branch_id) || ' → ' || app.branch_name(t.to_branch_id) as tu_den,
       t.status as trang_thai, app.person(t.requested_by) as nguoi_tao,
       (select string_agg(i.name || ' × ' || app.fmt(l.qty_requested), '; ') from transfer_lines l join items i on i.id = l.item_id where l.transfer_id = t.id) as vat_tu
  from transfers t
 where (t.requested_at at time zone 'Asia/Ho_Chi_Minh')::date >= app.today() - 1
union all
select 'Nhập kho', '#' || d.id, to_char(d.created_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM'),
       app.branch_name(d.branch_id), d.source, app.person(d.created_by),
       (select string_agg(i.name || ' × ' || app.fmt(l.qty), '; ') from receipt_lines l join items i on i.id = l.item_id where l.doc_id = d.id)
  from receipt_docs d
 where (d.created_at at time zone 'Asia/Ho_Chi_Minh')::date >= app.today() - 1
union all
select 'Tồn vật tư core', i.code, '', app.branch_name(b.id), '', '',
       i.name || ': còn ' || app.fmt(coalesce((select sum(qty) from stock_lots l where l.branch_id = b.id and l.item_id = i.id), 0)) || ' ' || i.unit
  from items i cross join branches b
 where i.active and i.name ilike '%core%' and b.code = 'KT'
 order by 1, 3 desc;

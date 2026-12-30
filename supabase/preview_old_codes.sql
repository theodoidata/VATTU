-- CHỈ XEM, không thay đổi gì: vật tư có mã cũ (không bắt đầu bằng VT-) đang còn tồn,
-- và vật tư mã VT- trùng tên (nếu có) để chuyển tồn sang.
with per_branch as (
  select l.item_id, b.name as branch, sum(l.qty) as q
    from stock_lots l join branches b on b.id = l.branch_id
   where l.qty > 0
   group by 1, 2
), old as (
  select i.id, i.code, i.name, i.unit,
         sum(p.q) as ton,
         string_agg(p.branch || ': ' || trim_scale(p.q)::text, ', ' order by p.branch) as noi_ton
    from items i join per_branch p on p.item_id = i.id
   where i.code not ilike 'VT-%'
   group by i.id
)
select o.code as "Mã cũ", o.name as "Tên vật tư", o.unit as "ĐVT",
       trim_scale(o.ton)::text as "Tổng tồn", o.noi_ton as "Tồn ở",
       coalesce((select string_agg(v.code || ' (' || v.unit || case when v.active then '' else ', ngưng dùng' end || ')', ', ')
                   from items v where v.code ilike 'VT-%' and lower(trim(v.name)) = lower(trim(o.name))), '— chưa có') as "Mã VT- trùng tên"
  from old o
 order by (select count(*) from items v where v.code ilike 'VT-%' and lower(trim(v.name)) = lower(trim(o.name))) desc, o.name;

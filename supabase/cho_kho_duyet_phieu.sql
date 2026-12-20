-- Cho vị trí "Nhân viên kho / Phụ tá" được duyệt / từ chối phiếu lấy hàng từ kho chi nhánh mình. Chạy lại nhiều lần vẫn an toàn.
insert into department_permissions (department_id, permission_key, enabled)
select id, 'inv_transfer_approve', true from departments where code = 'KHO'
on conflict (department_id, permission_key) do update set enabled = true;

-- Kết quả: cột "Được duyệt phiếu" của Nhân viên kho phải là true
select d.name as "Vị trí", coalesce(dp.enabled, false) as "Được duyệt phiếu"
from departments d left join department_permissions dp on dp.department_id = d.id and dp.permission_key = 'inv_transfer_approve'
order by d.id;
